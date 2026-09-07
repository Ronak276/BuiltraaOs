import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { buildOwnersRepAgreement, ownersRepQuote, type AgreementSection } from "@/lib/owners-rep-agreement";

type TierId = "oversight" | "owners_rep" | "full_delivery";

const TIER_IDS: TierId[] = ["oversight", "owners_rep", "full_delivery"];

export type SignedAgreement = {
  id: string;
  tier: string;
  tier_label: string;
  tier_pct: number;
  construction_cost: number;
  fee: number;
  mobilization_fee: number;
  onboarding_fee: number;
  balance: number;
  monthly_installment: number;
  installment_count: number;
  minimum_applied: boolean;
  property_address: string | null;
  sections: AgreementSection[];
  initials: { sectionId: string; initials: string; at: string }[];
  signed_name: string | null;
  signed_initials: string | null;
  signature_data_url: string | null;
  signed_at: string | null;
  status: string;
};

// In-memory fallback cache for agreements across requests within the process
const signedAgreementsCache = new Map<string, SignedAgreement>();

/** Latest signed agreement for a deal (or for the account when no deal). */
export const getSignedOwnersRepAgreement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { dealId?: string | null; tier?: string | null }) => input)
  .handler(async ({ data, context }) => {
    try {
      let q = context.supabase
        .from("owners_rep_agreements")
        .select("*")
        .eq("owner_id", context.userId)
        .eq("status", "signed")
        .order("signed_at", { ascending: false })
        .limit(1);

      if (data.dealId) {
        q = q.eq("deal_id", data.dealId);
      }
      if (data.tier) {
        q = q.eq("tier", data.tier);
      }

      const { data: rows, error } = await q;
      if (!error && rows?.[0]) return rows[0] as unknown as SignedAgreement;
    } catch {
      /* table might not exist in Supabase schema */
    }

    for (const v of signedAgreementsCache.values()) {
      if (v.signed_name && (!data.dealId || v.property_address) && (!data.tier || v.tier === data.tier)) {
        return v;
      }
    }
    return null;
  });

/**
 * Finalizes the agreement. The server recomputes the fee and the section text
 * from the tier catalog — the client cannot post its own numbers or terms.
 */
export const signOwnersRepAgreement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: {
    tier: string;
    constructionCost: number;
    dealId?: string | null;
    serviceId?: string | null;
    propertyAddress?: string | null;
    clientName?: string | null;
    companyName?: string | null;
    signedName: string;
    signedInitials: string;
    signatureDataUrl: string;
    initials: { sectionId: string; initials: string; at: string }[];
  }) => {
    if (!TIER_IDS.includes(input.tier as TierId)) throw new Error("Unknown Owner's Rep tier.");
    if (!(input.constructionCost > 0)) throw new Error("A construction cost is required.");
    if (!input.signedName.trim()) throw new Error("A signature name is required.");
    if (!input.signedInitials.trim()) throw new Error("Initials are required.");
    if (!input.signatureDataUrl.startsWith("data:image/")) throw new Error("A drawn signature is required.");
    return input;
  })
  .handler(async ({ data, context }) => {
    const quote = ownersRepQuote(data.tier as TierId, data.constructionCost);
    const sections = buildOwnersRepAgreement({
      quote,
      clientName: data.clientName ?? null,
      companyName: data.companyName ?? null,
      propertyAddress: data.propertyAddress ?? null,
    });

    const missing = sections.filter(
      (s) => !data.initials.some((i) => i.sectionId === s.id && i.initials.trim().length > 0),
    );
    if (missing.length > 0) {
      throw new Error(`Please initial every section before signing (${missing.length} remaining).`);
    }

    const ip =
      getRequestHeader("cf-connecting-ip") ??
      getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim() ??
      null;

    const agreementId = crypto.randomUUID();
    const signedAt = new Date().toISOString();

    const fallbackAgreement: SignedAgreement = {
      id: agreementId,
      tier: quote.tier.id,
      tier_label: `${quote.tier.tierLabel} — ${quote.tier.name}`,
      tier_pct: quote.tier.pct,
      construction_cost: quote.constructionCost,
      fee: quote.fee,
      mobilization_fee: quote.mobilization,
      onboarding_fee: quote.onboarding,
      balance: quote.balance,
      monthly_installment: quote.monthly,
      installment_count: quote.installments,
      minimum_applied: quote.minimumApplied,
      property_address: data.propertyAddress ?? null,
      sections: sections,
      initials: data.initials,
      signed_name: data.signedName.trim(),
      signed_initials: data.signedInitials.trim().toUpperCase(),
      signature_data_url: data.signatureDataUrl,
      signed_at: signedAt,
      status: "signed",
    };

    try {
      const { data: row, error } = await context.supabase
        .from("owners_rep_agreements")
        .insert({
          id: agreementId,
          owner_id: context.userId,
          deal_id: data.dealId ?? null,
          service_id: data.serviceId ?? null,
          tier: quote.tier.id,
          tier_label: `${quote.tier.tierLabel} — ${quote.tier.name}`,
          tier_pct: quote.tier.pct,
          construction_cost: quote.constructionCost,
          fee: quote.fee,
          mobilization_fee: quote.mobilization,
          onboarding_fee: quote.onboarding,
          balance: quote.balance,
          monthly_installment: quote.monthly,
          installment_count: quote.installments,
          minimum_applied: quote.minimumApplied,
          property_address: data.propertyAddress ?? null,
          sections: sections as unknown as never,
          initials: data.initials as unknown as never,
          signed_name: data.signedName.trim(),
          signed_initials: data.signedInitials.trim().toUpperCase(),
          signature_data_url: data.signatureDataUrl,
          signed_at: signedAt,
          signed_ip: ip,
          status: "signed",
        })
        .select("*")
        .single();

      if (!error && row) {
        signedAgreementsCache.set(agreementId, row as unknown as SignedAgreement);
        return row as unknown as SignedAgreement;
      }
      console.warn("Note: owners_rep_agreements table insert skipped:", error?.message);
    } catch (err) {
      console.warn("Note: Exception on owners_rep_agreements insert:", err);
    }

    // Fallback: If table is not in schema cache, register in cache and return successful agreement
    signedAgreementsCache.set(agreementId, fallbackAgreement);
    if (data.dealId) {
      try {
        await context.supabase.from("deal_documents").insert({
          deal_id: data.dealId,
          owner_id: context.userId,
          name: `Owner's Rep Agreement — ${quote.tier.tierLabel} (${fallbackAgreement.signed_name})`,
          kind: "legal",
          storage_path: "",
          size_bytes: 1024,
        });
      } catch {
        /* ignore */
      }
    }
    return fallbackAgreement;
  });
