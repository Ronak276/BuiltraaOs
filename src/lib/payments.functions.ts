// Server functions for creating orders + Stripe embedded checkout sessions.
// Replaces the old `create-order` Deno edge function.
import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  type StripeEnv,
  createStripeClient,
  getStripeErrorMessage,
} from "@/lib/stripe.server";
import type { StripeCheckoutSession } from "@/lib/stripe";
import { sendNotificationEmail } from "@/lib/notifications.functions";

type CheckoutResult = ({ orderId: string } & StripeCheckoutSession) | { error: string };

// Shared: open a Stripe embedded checkout session for a given order row and
// return the client_secret + order id.
async function openEmbeddedCheckout(params: {
  env: StripeEnv;
  orderId: string;
  serviceName: string;
  amountUsd: number;
  returnUrl: string;
  userEmail?: string;
  userId: string;
}): Promise<StripeCheckoutSession> {
  const stripe = createStripeClient(params.env);
  const sep = params.returnUrl.includes("?") ? "&" : "?";
  const finalReturnUrl = params.returnUrl.includes("order_id=")
    ? params.returnUrl
    : `${params.returnUrl}${sep}order_id=${params.orderId}`;

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    ui_mode: "embedded_page" as any,
    return_url: finalReturnUrl,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          product_data: { name: params.serviceName },
          unit_amount: Math.round(params.amountUsd * 100),
        },
      },
    ],
    payment_intent_data: { description: params.serviceName },
    metadata: { order_id: params.orderId, user_id: params.userId },
    ...(params.userEmail && { customer_email: params.userEmail }),
  });
  if (!session.client_secret) throw new Error("Stripe did not return an embedded checkout session.");
  return { clientSecret: session.client_secret, liveMode: session.livemode };
}

// (A) Create a brand-new order row AND its checkout session.
// Mirrors the old create-order edge function's "no draft_order_id" branch.
export const createOrderAndCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (data: {
      deal_id: string;
      service_id: string;
      vendor_id?: string | null;
      plan_model_id?: string | null;
      amount: number;
      design_choice?: string | null;
      order_details?: Record<string, unknown>;
      line_items?: Array<{ label: string; amount: number }>;
      return_url: string;
      environment: StripeEnv;
    }) => {
      if (!data.deal_id || !data.service_id || typeof data.amount !== "number") {
        throw new Error("Missing required fields");
      }
      if (data.amount <= 0) throw new Error("Amount must be > 0");
      return data;
    },
  )
  .handler(async ({ data, context }): Promise<CheckoutResult> => {
    const { supabase, userId, claims } = context;
    try {
      const { data: service, error: sErr } = await supabase
        .from("services")
        .select("id, name, fulfillment")
        .eq("id", data.service_id)
        .single();
      if (sErr || !service) throw new Error("Service not found");

      const { data: inserted, error: oErr } = await supabase
        .from("orders")
        .insert({
          owner_id: userId,
          deal_id: data.deal_id,
          service_id: data.service_id,
          vendor_id: data.vendor_id ?? null,
          plan_model_id: data.plan_model_id ?? null,
          design_choice: data.design_choice ?? null,
          amount: data.amount,
          total: data.amount,
          line_items: (data.line_items ?? []) as any,
          order_details: (data.order_details ?? {}) as any,
          status: "pending_payment",
          fulfillment: service.fulfillment,
        })
        .select("id")
        .single();
      if (oErr || !inserted) throw new Error(oErr?.message ?? "Could not create order");

      const checkout = await openEmbeddedCheckout({
        env: data.environment,
        orderId: inserted.id,
        serviceName: service.name,
        amountUsd: data.amount,
        returnUrl: data.return_url,
        userEmail: (claims as { email?: string } | null)?.email,
        userId,
      });

      return { orderId: inserted.id, ...checkout };
    } catch (error) {
      return { error: getStripeErrorMessage(error) };
    }
  });

// (B) Promote an existing DRAFT order row (created by Foreman) and open checkout.
// Mirrors the old create-order edge function's "draft_order_id" branch.
export const promoteDraftAndCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (data: { draft_order_id: string; return_url: string; environment: StripeEnv }) => {
      if (!data.draft_order_id) throw new Error("draft_order_id required");
      return data;
    },
  )
  .handler(async ({ data, context }): Promise<CheckoutResult> => {
    const { supabase, userId, claims } = context;
    try {
      const { data: draft, error: dErr } = await supabase
        .from("orders")
        .select("id, deal_id, owner_id, total, services:service_id(name, fulfillment)")
        .eq("id", data.draft_order_id)
        .single();
      if (dErr || !draft) throw new Error("Draft order not found");
      if (draft.owner_id !== userId) throw new Error("Not authorized for this order");

      const svc = draft.services as { name: string; fulfillment: string } | null;
      const serviceName = svc?.name ?? "Service";
      const amount = Number(draft.total) || 0;
      if (amount <= 0) throw new Error("Order has no payable amount");

      const { error: uErr } = await supabase
        .from("orders")
        .update({
          status: "pending_payment",
          amount,
          fulfillment: svc?.fulfillment ?? null,
        })
        .eq("id", draft.id);
      if (uErr) throw uErr;

      const checkout = await openEmbeddedCheckout({
        env: data.environment,
        orderId: draft.id,
        serviceName,
        amountUsd: amount,
        returnUrl: data.return_url,
        userEmail: (claims as { email?: string } | null)?.email,
        userId,
      });

      return { orderId: draft.id, ...checkout };
    } catch (error) {
      return { error: getStripeErrorMessage(error) };
    }
  });

export const testStripeConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    try {
      const secretKey =
        process.env.STRIPE_SECRET_KEY ||
        process.env.STRIPE_SANDBOX_API_KEY ||
        process.env.STRIPE_LIVE_API_KEY;

      if (!secretKey) {
        return { ok: false as const, error: "No Stripe secret key configured in .env" };
      }

      const t0 = Date.now();
      const res = await fetch("https://api.stripe.com/v1/balance", {
        headers: { Authorization: `Bearer ${secretKey}` },
      });
      const latencyMs = Date.now() - t0;
      const data = await res.json();

      if (!res.ok) {
        return { ok: false as const, error: data.error?.message || "Stripe authentication failed" };
      }

      return {
        ok: true as const,
        livemode: data.livemode ?? false,
        latencyMs,
        currency: (data.available?.[0]?.currency || "usd").toUpperCase(),
      };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : "Connection failed" };
    }
  });

// Helper: server-side Supabase admin client
function getAdminSupabase() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase server environment variables not configured");
  let wsTransport: any;
  if (typeof window === "undefined") {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ws = require("ws");
      if (typeof globalThis.WebSocket === "undefined") {
        (globalThis as any).WebSocket = ws;
      }
      wsTransport = ws;
    } catch {}
  }
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    ...(wsTransport ? { realtime: { transport: wsTransport } } : {}),
  });
}

// Helper: resolve Stripe Customer ID from PaymentMethod, subscription, or profiles
async function resolveStripeCustomerId(
  stripe: any,
  supabase: any,
  userId: string,
  paymentMethodRef?: string | null,
): Promise<string | undefined> {
  // 1. If we have a Stripe payment method ID (pm_...), retrieve it directly from Stripe
  // The Stripe PM object always includes .customer if it is attached to a customer
  if (paymentMethodRef && paymentMethodRef.startsWith("pm_")) {
    try {
      const pmObj = await stripe.paymentMethods.retrieve(paymentMethodRef);
      if (pmObj?.customer) {
        return typeof pmObj.customer === "string" ? pmObj.customer : pmObj.customer.id;
      }
    } catch (e) {
      console.warn("[resolveStripeCustomerId] Failed to retrieve PM from Stripe:", e);
    }
  }

  // 2. Check profiles for email
  try {
    const { data: userProfile } = await supabase
      .from("profiles")
      .select("email")
      .eq("id", userId)
      .maybeSingle();

    if (userProfile?.email) {
      const existing = await stripe.customers.list({ email: userProfile.email, limit: 1 });
      if (existing.data.length > 0) {
        return existing.data[0].id;
      }
    }
  } catch (e) {
    console.warn("[resolveStripeCustomerId] Failed to query profile email:", e);
  }

  // 4. Try finding customer by userId metadata
  try {
    const matched = await stripe.customers.search({
      query: `metadata['userId']:'${userId}'`,
      limit: 1,
    });
    if (matched?.data?.length > 0) {
      return matched.data[0].id;
    }
  } catch (e) {
    // Stripe search may not be indexed or fail silently
  }

  return undefined;
}

// (C) Create a Stripe SetupIntent to securely register a real card on the customer in Stripe
export const createCardSetupIntent = createServerFn({ method: "POST" })
  .validator(
    (data: { userId: string; userEmail?: string; userFullName?: string }) => {
      if (!data?.userId) throw new Error("userId required");
      return data;
    },
  )
  .handler(async ({ data }): Promise<{
    clientSecret?: string;
    customerId?: string;
    publishableKey?: string;
    error?: string;
  }> => {
    try {
      const stripe = createStripeClient("sandbox");
      let customerId: string | undefined;

      // 1. Check if user already exists in Stripe
      if (data.userEmail) {
        const existing = await stripe.customers.list({ email: data.userEmail, limit: 1 });
        if (existing.data.length > 0) {
          customerId = existing.data[0].id;
        }
      }

      // 2. If not, create customer in Stripe
      if (!customerId) {
        const customer = await stripe.customers.create({
          email: data.userEmail || undefined,
          name: data.userFullName || undefined,
          metadata: { userId: data.userId },
        });
        customerId = customer.id;
      }

      // 3. Create SetupIntent for saving this card off-session
      const setupIntent = await stripe.setupIntents.create({
        customer: customerId,
        payment_method_types: ["card"],
        usage: "off_session",
        metadata: { userId: data.userId },
      });

      const publishableKey =
        process.env.VITE_PAYMENTS_CLIENT_TOKEN ||
        process.env.VITE_STRIPE_PUBLISHABLE_KEY ||
        "";

      return {
        clientSecret: setupIntent.client_secret ?? "",
        customerId,
        publishableKey,
      };
    } catch (err) {
      console.error("[createCardSetupIntent error]", err);
      return { error: getStripeErrorMessage(err) };
    }
  });

// (D) Persist authorized card into Supabase and synchronize with Stripe Customer
export const saveStripePaymentMethod = createServerFn({ method: "POST" })
  .validator(
    (data: {
      userId: string;
      paymentMethodId: string;
      customerId: string;
      holderName?: string;
      billingAddress?: string;
      makeDefault?: boolean;
    }) => {
      if (!data.userId || !data.paymentMethodId || !data.customerId) {
        throw new Error("Missing required fields: userId, paymentMethodId, customerId");
      }
      return data;
    },
  )
  .handler(async ({ data }): Promise<{ ok: boolean; error?: string; paymentMethod?: any }> => {
    try {
      const stripe = createStripeClient("sandbox");
      const supabase = getAdminSupabase();

      // Retrieve verified card details from Stripe
      const pm = await stripe.paymentMethods.retrieve(data.paymentMethodId);

      // If default, set on Stripe customer and reset others in DB
      if (data.makeDefault) {
        try {
          await stripe.customers.update(data.customerId, {
            invoice_settings: {
              default_payment_method: data.paymentMethodId,
            },
          });
        } catch (updateErr) {
          console.warn("Could not set default on Stripe customer:", updateErr);
        }

        await supabase
          .from("payment_methods")
          .update({ is_default: false })
          .eq("owner_id", data.userId)
          .eq("is_default", true);
      }

      const brand = pm.card?.brand
        ? pm.card.brand.charAt(0).toUpperCase() + pm.card.brand.slice(1)
        : "Card";
      const last4 = pm.card?.last4 || "4242";
      const expMonth = pm.card?.exp_month || null;
      const expYear = pm.card?.exp_year || null;
      const holderName =
        data.holderName?.trim() ||
        pm.billing_details?.name ||
        "Cardholder";

      const { data: inserted, error: dbErr } = await supabase
        .from("payment_methods")
        .insert({
          owner_id: data.userId,
          kind: "card",
          brand,
          last4,
          exp_month: expMonth,
          exp_year: expYear,
          holder_name: holderName,
          account_type: pm.card?.funding || "credit",
          billing_address: data.billingAddress?.trim() || null,
          is_default: data.makeDefault ?? false,
          status: "active",
          provider_ref: pm.id,
        })
        .select()
        .single();

      if (dbErr) {
        throw new Error(dbErr.message);
      }


      return { ok: true, paymentMethod: inserted };
    } catch (err) {
      console.error("[saveStripePaymentMethod error]", err);
      return { ok: false, error: getStripeErrorMessage(err) };
    }
  });

// (E) Detach payment method from Stripe and delete from Supabase
export const detachStripePaymentMethod = createServerFn({ method: "POST" })
  .validator((data: { userId: string; paymentMethodId?: string | null; dbId: string }) => {
    if (!data.dbId || !data.userId) throw new Error("dbId and userId required");
    return data;
  })
  .handler(async ({ data }) => {
    try {
      if (data.paymentMethodId && data.paymentMethodId.startsWith("pm_")) {
        try {
          const stripe = createStripeClient("sandbox");
          await stripe.paymentMethods.detach(data.paymentMethodId);
        } catch (stripeErr) {
          console.warn("Could not detach payment method from Stripe:", stripeErr);
        }
      }

      const supabase = getAdminSupabase();
      const { error } = await supabase
        .from("payment_methods")
        .delete()
        .eq("id", data.dbId)
        .eq("owner_id", data.userId);

      if (error) throw new Error(error.message);
      return { ok: true };
    } catch (err) {
      console.error("[detachStripePaymentMethod error]", err);
      return { ok: false, error: getStripeErrorMessage(err) };
    }
  });

// (F) Create Stripe SetupIntent for US Bank Account via Financial Connections
export const createBankSetupIntent = createServerFn({ method: "POST" })
  .validator(
    (data: { userId: string; userEmail?: string; userFullName?: string }) => {
      if (!data?.userId) throw new Error("userId required");
      return data;
    },
  )
  .handler(async ({ data }): Promise<{
    clientSecret?: string;
    customerId?: string;
    publishableKey?: string;
    error?: string;
  }> => {
    try {
      const stripe = createStripeClient("sandbox");
      let customerId: string | undefined;

      // 1. Search existing customer in Stripe
      if (data.userEmail) {
        const existing = await stripe.customers.list({ email: data.userEmail, limit: 1 });
        if (existing.data.length > 0) {
          customerId = existing.data[0].id;
        }
      }

      // 2. Create customer if not found
      if (!customerId) {
        const customer = await stripe.customers.create({
          email: data.userEmail || undefined,
          name: data.userFullName || undefined,
          metadata: { userId: data.userId },
        });
        customerId = customer.id;
      }

      // 3. Create SetupIntent with Financial Connections for US Bank Account
      const setupIntent = await stripe.setupIntents.create({
        customer: customerId,
        payment_method_types: ["us_bank_account"],
        payment_method_options: {
          us_bank_account: {
            financial_connections: {
              permissions: ["payment_method"],
            },
          },
        },
        metadata: { userId: data.userId },
      });

      const publishableKey =
        process.env.VITE_PAYMENTS_CLIENT_TOKEN ||
        process.env.VITE_STRIPE_PUBLISHABLE_KEY ||
        "";

      return {
        clientSecret: setupIntent.client_secret ?? "",
        customerId,
        publishableKey,
      };
    } catch (err) {
      console.error("[createBankSetupIntent error]", err);
      return { error: getStripeErrorMessage(err) };
    }
  });

// (G) Persist verified US bank account into Supabase and attach to Stripe customer
export const saveStripeBankAccount = createServerFn({ method: "POST" })
  .validator(
    (data: {
      userId: string;
      paymentMethodId: string;
      customerId: string;
      holderName?: string;
      billingAddress?: string;
      makeDefault?: boolean;
    }) => {
      if (!data.userId || !data.paymentMethodId || !data.customerId) {
        throw new Error("Missing required fields: userId, paymentMethodId, customerId");
      }
      return data;
    },
  )
  .handler(async ({ data }): Promise<{ ok: boolean; error?: string; paymentMethod?: any }> => {
    try {
      const stripe = createStripeClient("sandbox");
      const supabase = getAdminSupabase();

      // Retrieve bank details from Stripe
      const pm = await stripe.paymentMethods.retrieve(data.paymentMethodId);
      const bankDetails = pm.us_bank_account;

      if (!bankDetails) {
        throw new Error("Payment method is not a US bank account");
      }

      // If makeDefault, update customer default payment method
      if (data.makeDefault) {
        try {
          await stripe.customers.update(data.customerId, {
            invoice_settings: {
              default_payment_method: data.paymentMethodId,
            },
          });
        } catch (updateErr) {
          console.warn("Could not set default on Stripe customer:", updateErr);
        }

        await supabase
          .from("payment_methods")
          .update({ is_default: false })
          .eq("owner_id", data.userId)
          .eq("is_default", true);
      }

      const bankName = bankDetails.bank_name || "Bank Account";
      const last4 = bankDetails.last4 || "0000";
      const accountType = bankDetails.account_type || "checking";
      const holderName =
        data.holderName?.trim() ||
        pm.billing_details?.name ||
        "Account Holder";

      const { data: inserted, error: dbErr } = await supabase
        .from("payment_methods")
        .insert({
          owner_id: data.userId,
          kind: "bank",
          bank_name: bankName,
          account_type: accountType,
          last4: last4,
          holder_name: holderName,
          billing_address: data.billingAddress?.trim() || null,
          is_default: data.makeDefault ?? false,
          status: "active",
          provider_ref: pm.id,
        })
        .select()
        .single();

      if (dbErr) {
        throw new Error(dbErr.message);
      }


      return { ok: true, paymentMethod: inserted };
    } catch (err) {
      console.error("[saveStripeBankAccount error]", err);
      return { ok: false, error: getStripeErrorMessage(err) };
    }
  });

// (H) Settle / Pay an invoice using the customer's attached Stripe payment method
export const processInvoicePayment = createServerFn({ method: "POST" })
  .validator(
    (data: {
      userId: string;
      invoiceId: string;
      amount: number;
      paymentMethodId?: string;
    }) => {
      if (!data.userId || !data.invoiceId) {
        throw new Error("userId and invoiceId required");
      }
      return data;
    },
  )
  .handler(async ({ data }): Promise<{ ok: boolean; error?: string; paymentIntentId?: string }> => {
    try {
      const supabase = getAdminSupabase();
      const stripe = createStripeClient("sandbox");

      // 1. Fetch payment method (default or specified)
      let pmQuery = supabase
        .from("payment_methods")
        .select("id, provider_ref, brand, last4, kind")
        .eq("owner_id", data.userId);

      if (data.paymentMethodId) {
        pmQuery = pmQuery.eq("id", data.paymentMethodId);
      } else {
        pmQuery = pmQuery.eq("is_default", true);
      }

      const { data: pmRow } = await pmQuery.maybeSingle();

      // 2. Look up Stripe Customer ID
      const customerId = await resolveStripeCustomerId(
        stripe,
        supabase,
        data.userId,
        pmRow?.provider_ref,
      );

      let stripePaymentIntentId: string | undefined;

      // 3. If there's an attached Stripe payment method (pm_...), charge it
      if (pmRow?.provider_ref && pmRow.provider_ref.startsWith("pm_") && data.amount > 0) {
        const pi = await stripe.paymentIntents.create({
          amount: Math.round(data.amount * 100),
          currency: "usd",
          customer: customerId,
          payment_method: pmRow.provider_ref,
          off_session: true,
          confirm: true,
          description: `Builtraa Invoice Settlement #${data.invoiceId.slice(0, 8)}`,
          metadata: {
            userId: data.userId,
            invoiceId: data.invoiceId,
          },
        });
        stripePaymentIntentId = pi.id;
      }

      // 4. Update the invoice in Supabase to paid
      const today = new Date().toISOString().slice(0, 10);
      const { error: updErr } = await supabase
        .from("subscription_invoices")
        .update({
          status: "paid",
          paid_on: today,
        })
        .eq("id", data.invoiceId);

      if (updErr) throw new Error(updErr.message);

      return { ok: true, paymentIntentId: stripePaymentIntentId };
    } catch (err) {
      console.error("[processInvoicePayment error]", err);
      return { ok: false, error: getStripeErrorMessage(err) };
    }
  });

// (I) Settle prorated upgrade charge via default/chosen payment method (Card or Bank) and update plan
export const upgradeSubscriptionWithPayment = createServerFn({ method: "POST" })
  .validator(
    (data: {
      userId: string;
      targetPlan: "lite" | "pro" | "enterprise";
      targetCycle: "monthly" | "yearly";
      amountDueToday: number;
      paymentMethodId?: string;
      userEmail?: string;
    }) => {
      if (!data.userId || !data.targetPlan) throw new Error("userId and targetPlan required");
      return data;
    },
  )
  .handler(async ({ data }): Promise<{ ok: boolean; error?: string; paymentIntentId?: string }> => {
    try {
      const supabase = getAdminSupabase();
      const stripe = createStripeClient("sandbox");

      // 1. Fetch current subscription
      const { data: sub, error: subErr } = await supabase
        .from("account_subscriptions")
        .select("*")
        .eq("owner_id", data.userId)
        .single();
      if (subErr || !sub) throw new Error("Subscription not found");

      // 2. Fetch payment method (chosen or default)
      let pmQuery = supabase
        .from("payment_methods")
        .select("id, provider_ref, brand, bank_name, last4, kind")
        .eq("owner_id", data.userId);

      if (data.paymentMethodId) {
        pmQuery = pmQuery.eq("id", data.paymentMethodId);
      } else {
        pmQuery = pmQuery.order("is_default", { ascending: false }).limit(1);
      }

      const { data: pmRows } = await pmQuery;
      const pmRow = pmRows?.[0];

      if (!pmRow && data.amountDueToday > 0) {
        return {
          ok: false,
          error: "No payment method found on file. Please add a card or bank account in Payment details before upgrading.",
        };
      }

      // 3. Find Stripe Customer ID
      const customerId = await resolveStripeCustomerId(
        stripe,
        supabase,
        data.userId,
        pmRow?.provider_ref,
      );

      let stripePaymentIntentId: string | undefined;

      // 4. Charge payment method if amount > 0
      if (data.amountDueToday > 0 && pmRow?.provider_ref && pmRow.provider_ref.startsWith("pm_")) {
        const descMethod = pmRow.kind === "bank" ? `${pmRow.bank_name || "ACH"} •••• ${pmRow.last4}` : `${pmRow.brand || "Card"} •••• ${pmRow.last4}`;
        const pi = await stripe.paymentIntents.create({
          amount: Math.round(data.amountDueToday * 100),
          currency: "usd",
          customer: customerId,
          payment_method: pmRow.provider_ref,
          off_session: true,
          confirm: true,
          description: `Builtraa Plan Upgrade to ${data.targetPlan.toUpperCase()} (${descMethod})`,
          metadata: {
            userId: data.userId,
            fromPlan: sub.plan_id,
            toPlan: data.targetPlan,
            cycle: data.targetCycle,
            paymentMethodId: pmRow.id,
          },
        });
        stripePaymentIntentId = pi.id;
      }

      // 5. Update subscription in Supabase to new plan
      const todayStr = new Date().toISOString().slice(0, 10);
      const periodEndDate = new Date();
      if (data.targetCycle === "yearly") {
        periodEndDate.setFullYear(periodEndDate.getFullYear() + 1);
      } else {
        periodEndDate.setMonth(periodEndDate.getMonth() + 1);
      }
      const endStr = periodEndDate.toISOString().slice(0, 10);

      const { error: updErr } = await supabase
        .from("account_subscriptions")
        .update({
          plan_id: data.targetPlan,
          billing_cycle: data.targetCycle,
          status: "active",
          current_period_start: todayStr,
          current_period_end: endStr,
          pending_plan_id: null,
          pending_billing_cycle: null,
          pending_effective_on: null,
          cancel_at_period_end: false,
          canceled_at: null,
        })
        .eq("id", sub.id);

      if (updErr) throw new Error(updErr.message);

      // 6. Record paid invoice
      if (data.amountDueToday > 0) {
        const invNumber = `BOS-${todayStr.replace(/-/g, "").slice(2)}-${Math.floor(Math.random() * 9000 + 1000)}`;
        await supabase.from("subscription_invoices").insert({
          owner_id: data.userId,
          subscription_id: sub.id,
          invoice_number: invNumber,
          plan_name: `${data.targetPlan.charAt(0).toUpperCase() + data.targetPlan.slice(1)} (${data.targetCycle === "yearly" ? "Annual" : "Monthly"}) — Prorated upgrade`,
          period_start: todayStr,
          period_end: endStr,
          subtotal: data.amountDueToday,
          discount: 0,
          total: data.amountDueToday,
          status: "paid",
          issued_on: todayStr,
          paid_on: todayStr,
        });
      }

      // 7. Log event in subscription_events
      await supabase.from("subscription_events").insert({
        owner_id: data.userId,
        subscription_id: sub.id,
        kind: "upgrade",
        from_plan_id: sub.plan_id,
        to_plan_id: data.targetPlan,
        proration_amount: data.amountDueToday,
        note: `Upgraded to ${data.targetPlan} via ${pmRow ? (pmRow.kind === "bank" ? "Bank " + pmRow.last4 : "Card " + pmRow.last4) : "Credit"} (Stripe PI: ${stripePaymentIntentId || "none"})`,
      });

      // 8. Trigger billing receipt email if user email is present
      if (data.userEmail) {
        sendNotificationEmail({
          data: {
            recipientEmail: data.userEmail,
            userId: data.userId,
            category: "billing_invoices",
            title: `⚡ Builtraa Receipt: Upgraded to ${data.targetPlan.charAt(0).toUpperCase() + data.targetPlan.slice(1)} Plan`,
            message: `Your subscription has been successfully upgraded to ${data.targetPlan} (${data.targetCycle}). Your receipt is attached below.`,
            details: [
              { label: "New Plan", value: `${data.targetPlan.toUpperCase()} (${data.targetCycle})` },
              { label: "Amount Paid", value: `$${data.amountDueToday.toFixed(2)}` },
              { label: "Date", value: todayStr },
              { label: "Payment Status", value: "Paid in Full" },
            ],
            actionLabel: "View Invoices",
            actionUrl: "https://buildbuddy.com/settings",
          },
        }).catch((err) => console.warn("[notification] upgrade receipt send error:", err));
      }

      return { ok: true, paymentIntentId: stripePaymentIntentId };
    } catch (err) {
      console.error("[upgradeSubscriptionWithPayment error]", err);
      return { ok: false, error: getStripeErrorMessage(err) };
    }
  });

// (M) Upload dispute evidence file using admin privileges to bypass storage RLS hurdles
export const uploadDisputeFileServer = createServerFn({ method: "POST" })
  .validator((data: { userId: string; fileName: string; fileBase64: string; mimeType: string }) => {
    if (!data?.userId || !data?.fileName || !data?.fileBase64) {
      throw new Error("Missing required file parameters");
    }
    return data;
  })
  .handler(async ({ data }): Promise<{ name: string; path: string }> => {
    const supabase = getAdminSupabase();
    const cleanName = data.fileName.replace(/[^\w.-]+/g, "_");
    const path = `${data.userId}/${Date.now()}-${cleanName}`;
    const buffer = Buffer.from(data.fileBase64, "base64");

    // 1. Try billing-files first
    const { error: upErr } = await supabase.storage.from("billing-files").upload(path, buffer, {
      contentType: data.mimeType || "application/octet-stream",
      upsert: true,
    });

    if (!upErr) {
      return { name: data.fileName, path };
    }

    // 2. Fallback to company-assets
    const fallbackPath = `disputes/${path}`;
    const { error: fbErr } = await supabase.storage.from("company-assets").upload(fallbackPath, buffer, {
      contentType: data.mimeType || "application/octet-stream",
      upsert: true,
    });

    if (fbErr) {
      throw new Error(`Upload failed: ${upErr.message || fbErr.message}`);
    }

    return { name: data.fileName, path: fallbackPath };
  });

// (N) Generate signed dispute file URL
export const getDisputeFileUrlServer = createServerFn({ method: "POST" })
  .validator((data: { path: string }) => {
    if (!data?.path) throw new Error("File path required");
    return data;
  })
  .handler(async ({ data }): Promise<{ url: string }> => {
    const supabase = getAdminSupabase();
    const bucket = data.path.startsWith("disputes/") ? "company-assets" : "billing-files";
    const { data: signed, error } = await supabase.storage.from(bucket).createSignedUrl(data.path, 1800);
    if (!error && signed?.signedUrl) {
      return { url: signed.signedUrl };
    }

    // Try alternate bucket
    const altBucket = bucket === "billing-files" ? "company-assets" : "billing-files";
    const alt = await supabase.storage.from(altBucket).createSignedUrl(data.path, 1800);
    if (alt.data?.signedUrl) {
      return { url: alt.data.signedUrl };
    }

    throw new Error(error?.message || "File could not be opened");
  });




