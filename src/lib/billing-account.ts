/**
 * Payment methods, marketplace purchases and charge disputes.
 *
 * SAFETY: full card numbers, CVV codes and bank account/routing numbers are
 * never stored here. Only display details (brand, last four digits, expiry,
 * name on the account) are kept so the account can show which method is on
 * file. The real card or bank details are held by the payment processor once
 * live billing is switched on.
 */
import { supabase } from "@/integrations/supabase/client";

export const GRACE_DAYS = 5;

export type PaymentMethodRow = {
  id: string;
  kind: string;
  brand: string | null;
  last4: string;
  exp_month: number | null;
  exp_year: number | null;
  holder_name: string;
  bank_name: string | null;
  account_type: string | null;
  billing_address: string | null;
  is_default: boolean;
  status: string;
  provider_ref?: string | null;
  created_at: string;
};

const PM_SELECT =
  "id, kind, brand, last4, exp_month, exp_year, holder_name, bank_name, account_type, billing_address, is_default, status, provider_ref, created_at";

export async function loadPaymentMethods(userId: string): Promise<PaymentMethodRow[]> {
  const { data, error } = await supabase
    .from("payment_methods")
    .select(PM_SELECT)
    .eq("owner_id", userId)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as PaymentMethodRow[];
}

export type NewPaymentMethod = {
  kind: "card" | "bank";
  holder_name: string;
  last4: string;
  brand?: string | null;
  exp_month?: number | null;
  exp_year?: number | null;
  bank_name?: string | null;
  account_type?: string | null;
  billing_address?: string | null;
  makeDefault: boolean;
};

export async function addPaymentMethod(userId: string, input: NewPaymentMethod) {
  if (input.makeDefault) await clearDefaults(userId);
  const { error } = await supabase.from("payment_methods").insert({
    owner_id: userId,
    kind: input.kind,
    holder_name: input.holder_name.trim(),
    last4: input.last4.trim().slice(-4),
    brand: input.brand ?? null,
    exp_month: input.exp_month ?? null,
    exp_year: input.exp_year ?? null,
    bank_name: input.bank_name ?? null,
    account_type: input.account_type ?? null,
    billing_address: input.billing_address?.trim() || null,
    is_default: input.makeDefault,
  });
  if (error) throw new Error(error.message);
}

async function clearDefaults(userId: string) {
  const { error } = await supabase
    .from("payment_methods")
    .update({ is_default: false })
    .eq("owner_id", userId)
    .eq("is_default", true);
  if (error) throw new Error(error.message);
}

export async function makeDefaultPaymentMethod(userId: string, id: string) {
  await clearDefaults(userId);
  const { error } = await supabase.from("payment_methods").update({ is_default: true }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function removePaymentMethod(id: string) {
  const { error } = await supabase.from("payment_methods").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function setAutopay(subscriptionId: string, enabled: boolean) {
  const { error } = await supabase
    .from("account_subscriptions")
    .update({ autopay_enabled: enabled })
    .eq("id", subscriptionId);
  if (error) throw new Error(error.message);
}

/* ---------------------------------------------------------------- purchases */

export type PurchaseRow = {
  id: string;
  label: string;
  amount: number;
  status: string;
  created_at: string;
};

/** Marketplace service purchases made outside the monthly membership. */
export async function loadPurchases(userId: string): Promise<PurchaseRow[]> {
  const { data, error } = await supabase
    .from("orders")
    .select("id, amount, total, status, created_at, design_choice, services(name)")
    .eq("owner_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((o) => {
    const service = (o as { services?: { name?: string } | null }).services;
    return {
      id: o.id as string,
      label: service?.name || (o.design_choice as string) || "BuildOS service",
      amount: Number(o.total ?? o.amount ?? 0),
      status: (o.status as string) ?? "paid",
      created_at: o.created_at as string,
    };
  });
}

/* ---------------------------------------------------------------- disputes */

export type DisputeRow = {
  id: string;
  charge_label: string;
  amount: number;
  charged_on: string | null;
  reason: string;
  details: string;
  desired_outcome: string | null;
  attachments: { name: string; path: string }[];
  status: string;
  response_due_at: string;
  resolution: string | null;
  created_at: string;
};

const DISPUTE_SELECT =
  "id, charge_label, amount, charged_on, reason, details, desired_outcome, attachments, status, response_due_at, resolution, created_at";

export async function loadDisputes(userId: string): Promise<DisputeRow[]> {
  const { data, error } = await supabase
    .from("billing_disputes")
    .select(DISPUTE_SELECT)
    .eq("owner_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((d) => ({
    ...(d as unknown as DisputeRow),
    attachments: Array.isArray(d.attachments) ? (d.attachments as DisputeRow["attachments"]) : [],
  }));
}

export async function uploadDisputeFile(userId: string, file: File) {
  const path = `${userId}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
  const { error } = await supabase.storage.from("billing-files").upload(path, file);
  if (error) throw new Error(error.message);
  return { name: file.name, path };
}

export async function disputeFileUrl(path: string) {
  const { data, error } = await supabase.storage.from("billing-files").createSignedUrl(path, 600);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}

export async function raiseDispute(
  userId: string,
  input: {
    charge_label: string;
    amount: number;
    charged_on?: string | null;
    reason: string;
    details: string;
    desired_outcome?: string | null;
    invoice_id?: string | null;
    order_id?: string | null;
    attachments: { name: string; path: string }[];
  },
) {
  const { error } = await supabase.from("billing_disputes").insert({
    owner_id: userId,
    charge_label: input.charge_label,
    amount: input.amount,
    charged_on: input.charged_on ?? null,
    reason: input.reason,
    details: input.details.trim(),
    desired_outcome: input.desired_outcome?.trim() || null,
    invoice_id: input.invoice_id ?? null,
    order_id: input.order_id ?? null,
    attachments: input.attachments,
  });
  if (error) throw new Error(error.message);
}

export const DISPUTE_REASONS = [
  "The service wasn't delivered",
  "The work wasn't what I ordered",
  "Quality of the work",
  "Charged the wrong amount",
  "Duplicate or unexpected charge",
  "Something else",
] as const;

/* ------------------------------------------------------------- past due */

export type PastDue = {
  isPastDue: boolean;
  daysPastDue: number;
  daysLeft: number;
  suspended: boolean;
  dueSince: string | null;
};

/** How far past due an account is, and whether the grace period has run out. */
export function pastDueState(
  row: { past_due_since?: string | null; suspended_at?: string | null } | null | undefined,
  today = new Date(),
): PastDue {
  const since = row?.past_due_since ?? null;
  if (!since) {
    return { isPastDue: false, daysPastDue: 0, daysLeft: GRACE_DAYS, suspended: false, dueSince: null };
  }
  const start = new Date(`${since.slice(0, 10)}T00:00:00Z`).getTime();
  const days = Math.max(0, Math.floor((today.getTime() - start) / 86400000));
  return {
    isPastDue: true,
    daysPastDue: days,
    daysLeft: Math.max(0, GRACE_DAYS - days),
    suspended: Boolean(row?.suspended_at) || days >= GRACE_DAYS,
    dueSince: since,
  };
}
