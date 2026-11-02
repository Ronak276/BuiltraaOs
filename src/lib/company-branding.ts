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

export function clearCachedCompanyBranding(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem("buildbuddy:company_branding");
    localStorage.removeItem("buildbuddy:company_name");
    localStorage.removeItem("buildbuddy:company_branding_user");
  } catch {}
}

export function getCachedCompanyBranding(): CompanyBranding | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("buildbuddy:company_branding");
    if (raw) return JSON.parse(raw);
    const name = localStorage.getItem("buildbuddy:company_name");
    if (name) {
      return {
        name,
        legalName: null,
        contactLines: [],
        license: null,
        logoDataUrl: null,
      };
    }
  } catch {}
  return null;
}

export async function loadCompanyBranding(): Promise<CompanyBranding | null> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    let data: any = null;

    if (user) {
      // 1. Try finding company where current user is owner
      const { data: owned, error: ownedErr } = await supabase
        .from("companies")
        .select("*")
        .eq("owner_id", user.id)
        .maybeSingle();

      if (!ownedErr && owned) {
        data = owned;
      } else {
        // 2. Try company membership
        const { data: member } = await (supabase as any)
          .from("company_members")
          .select("company_id")
          .eq("user_id", user.id)
          .eq("status", "active")
          .maybeSingle();

        if (member?.company_id) {
          const { data: memberComp } = await supabase
            .from("companies")
            .select("*")
            .eq("id", member.company_id)
            .maybeSingle();
          if (memberComp) data = memberComp;
        }
      }
    }

    // If no company exists, return null safely and clear stale cache
    if (!data) {
      clearCachedCompanyBranding();
      return null;
    }

    // If direct succeeded, try getting profile extended fields from app_settings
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

    let profileCompany: string | null = null;
    if (user && (!data || !data.name)) {
      try {
        const { data: profile } = await supabase
          .from("profiles")
          .select("company")
          .eq("id", user.id)
          .maybeSingle();
        if (profile?.company?.trim()) {
          profileCompany = profile.company.trim();
        }
      } catch {
        // ignore
      }
    }

    if (!data && !extended.name && !profileCompany) {
      return null;
    }

    const name = data?.name || extended.name || profileCompany || "";
    const legalName = data?.legal_name || extended.legal_name || null;
    const dbaName = data?.dba_name || extended.dba_name || null;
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

    const branding: CompanyBranding = {
      name: name || dbaName || "Company Workspace",
      legalName: legalName && legalName !== name ? legalName : null,
      contactLines,
      license,
      logoDataUrl: logoPath ? await toDataUrl(logoPath) : null,
    };

    if (typeof window !== "undefined" && branding.name && branding.name !== "Company Name") {
      try {
        localStorage.setItem("buildbuddy:company_branding", JSON.stringify(branding));
        localStorage.setItem("buildbuddy:company_name", branding.name);
        if (user?.id) {
          localStorage.setItem("buildbuddy:company_branding_user", user.id);
        }
      } catch {}
    }

    return branding;
  } catch (err) {
    console.warn("[loadCompanyBranding] Error resolving branding:", err);
    return null;
  }
}
