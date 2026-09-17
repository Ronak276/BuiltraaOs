import { supabase } from "@/integrations/supabase/client";

/**
 * The company header block that every generated document (estimate, budget,
 * schedule, memo) prints at the top. Resolved from the single company record in
 * Settings → Company Profile so branding lives in exactly one place.
 */
export type CompanyBranding = {
  name: string;
  /** Legal entity name, when it differs from the trading name. */
  legalName: string | null;
  /** Address / contact lines, already formatted for printing. */
  contactLines: string[];
  license: string | null;
  /** Base64 data URL of the documents header logo, when one is uploaded. */
  logoDataUrl: string | null;
};

async function toDataUrl(path: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.storage
      .from("company-assets")
      .createSignedUrl(path, 600);
    if (error || !data?.signedUrl) return null;
    const res = await fetch(data.signedUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function loadCompanyBranding(): Promise<CompanyBranding | null> {
  try {
    // 1. Try selecting existing company record
    let data: any = null;
    const { data: direct, error } = await supabase
      .from("companies")
      .select("*")
      .limit(1)
      .maybeSingle();

    if (!error && direct) {
      data = direct;
    }

    // If direct failed or returned null, try getting profile fallback from app_settings
    let extended: Record<string, any> = {};
    if (data?.id) {
      try {
        const { data: setting } = await (supabase as any)
          .from("app_settings")
          .select("value")
          .eq("key", `company_profile_${data.id}`)
          .maybeSingle();
        if (setting?.value) {
          extended = JSON.parse(setting.value);
        }
      } catch {
        // ignore
      }
    }

    if (!data && !extended.name) {
      return null;
    }

    const name = extended.name || data?.name || "";
    const legalName = extended.legal_name || data?.legal_name || null;
    const dbaName = extended.dba_name || data?.dba_name || null;
    const address = extended.address || data?.address || null;
    const address2 = extended.address_line2 || data?.address_line2 || null;
    const city = extended.city || data?.city || null;
    const state = extended.state || data?.state || null;
    const postalCode = extended.postal_code || data?.postal_code || null;
    const phone = extended.phone || data?.phone || null;
    const email = extended.email || data?.email || null;
    const website = extended.website || data?.website || null;
    const licenseNum = extended.license_number || data?.license_number || null;
    const licenseState = extended.license_state || data?.license_state || null;
    const logoPath = extended.documents_logo_url || data?.documents_logo_url || extended.logo_url || data?.logo_url;

    const cityLine = [city, state, postalCode].filter(Boolean).join(", ");
    const contactLines = [
      address,
      address2,
      cityLine || null,
      phone,
      email,
      website,
    ].filter((v): v is string => !!v && String(v).trim().length > 0);

    const license = licenseNum
      ? `License ${licenseNum}${licenseState ? ` (${licenseState})` : ""}`
      : null;

    return {
      name: dbaName || name || "Company",
      legalName: legalName && legalName !== name ? legalName : null,
      contactLines,
      license,
      logoDataUrl: logoPath ? await toDataUrl(logoPath) : null,
    };
  } catch (err) {
    console.warn("[loadCompanyBranding] Error resolving branding:", err);
    return null;
  }
}
