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

/** Returns null when the user has no company record yet. */
export async function loadCompanyBranding(): Promise<CompanyBranding | null> {
  try {
    const { data } = await supabase
      .from("companies")
      .select(
        "name, legal_name, dba_name, address, address_line2, city, state, postal_code, phone, email, website, license_number, license_state, logo_url, documents_logo_url",
      )
      .limit(1)
      .maybeSingle();
    if (!data) return null;

    const cityLine = [data.city, data.state, data.postal_code].filter(Boolean).join(", ");
    const contactLines = [
      data.address,
      data.address_line2,
      cityLine || null,
      data.phone,
      data.email,
      data.website,
    ].filter((v): v is string => !!v && String(v).trim().length > 0);

    const logoPath = data.documents_logo_url || data.logo_url;
    const license = data.license_number
      ? `License ${data.license_number}${data.license_state ? ` (${data.license_state})` : ""}`
      : null;

    return {
      name: data.dba_name || data.name || "",
      legalName: data.legal_name && data.legal_name !== data.name ? data.legal_name : null,
      contactLines,
      license,
      logoDataUrl: logoPath ? await toDataUrl(logoPath) : null,
    };
  } catch {
    return null;
  }
}
