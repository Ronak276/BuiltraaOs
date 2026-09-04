import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type CompanyVendor = {
  id: string;
  owner_id: string;
  company_id: string | null;
  name: string;
  category: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  website: string | null;
  license_number: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export const VENDORS_QUERY_KEY = ["company-vendors"] as const;

/** The company the current user belongs to (first membership / owned company). */
export async function resolveCompanyId(): Promise<string | null> {
  const { data: owned } = await supabase.from("companies").select("id").limit(1);
  if (owned?.length) return owned[0].id;
  const { data: member } = await supabase
    .from("company_members")
    .select("company_id")
    .eq("status", "active")
    .limit(1);
  return member?.[0]?.company_id ?? null;
}

const LOCAL_VENDORS_KEY = "buildos_company_vendors_v1";

const DEFAULT_SEED_VENDORS: CompanyVendor[] = [
  {
    id: "v-apex-concrete",
    owner_id: "system",
    company_id: null,
    name: "Apex Concrete & Foundations",
    category: "Concrete & Foundation",
    contact_name: "Marco Vance",
    email: "marco@apexconcrete.com",
    phone: "(626) 555-0142",
    address: "2410 N Lincoln Ave",
    city: "Altadena",
    state: "CA",
    website: "https://apexconcrete.example.com",
    license_number: "CSLB #981240",
    notes: "Preferred trade partner for foundation and flatwork.",
    is_active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "v-sierra-framing",
    owner_id: "system",
    company_id: null,
    name: "Sierra Framing Contractors",
    category: "Framing & Carpentry",
    contact_name: "David Silva",
    email: "david@sierraframing.com",
    phone: "(626) 555-0189",
    address: "740 E Colorado Blvd",
    city: "Pasadena",
    state: "CA",
    website: "https://sierraframing.example.com",
    license_number: "CSLB #102456",
    notes: "Specialized in structural framing and roof trusses.",
    is_active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "v-golden-plumbing",
    owner_id: "system",
    company_id: null,
    name: "Golden State Plumbing & Mechanical",
    category: "Plumbing & HVAC",
    contact_name: "Carlos Reyes",
    email: "carlos@gsplumbing.com",
    phone: "(213) 555-0193",
    address: "1850 N Main St",
    city: "Los Angeles",
    state: "CA",
    website: "https://gsplumbing.example.com",
    license_number: "CSLB #847291",
    notes: "Rough and finish plumbing, water main, sewer tie-ins.",
    is_active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "v-allied-drywall",
    owner_id: "system",
    company_id: null,
    name: "Allied Drywall & Insulation",
    category: "Drywall & Insulation",
    contact_name: "Elena Rostova",
    email: "elena@allieddrywall.com",
    phone: "(818) 555-0122",
    address: "410 S Brand Blvd",
    city: "Glendale",
    state: "CA",
    website: "https://allieddrywall.example.com",
    license_number: "CSLB #923481",
    notes: "Level 4/5 drywall finishes, sound attenuation insulation.",
    is_active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "v-summit-electrical",
    owner_id: "system",
    company_id: null,
    name: "Summit Electrical Pros",
    category: "Electrical",
    contact_name: "Ray Mitchell",
    email: "ray@summitelectrical.com",
    phone: "(818) 555-0177",
    address: "1100 W Magnolia Blvd",
    city: "Burbank",
    state: "CA",
    website: "https://summitelectrical.example.com",
    license_number: "CSLB #782910",
    notes: "200A service upgrade, smart panel, EV chargers.",
    is_active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

function getStoredVendors(): CompanyVendor[] {
  if (typeof window === "undefined") return DEFAULT_SEED_VENDORS;
  try {
    const raw = localStorage.getItem(LOCAL_VENDORS_KEY);
    if (!raw) {
      localStorage.setItem(LOCAL_VENDORS_KEY, JSON.stringify(DEFAULT_SEED_VENDORS));
      return DEFAULT_SEED_VENDORS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_SEED_VENDORS;
  } catch {
    return DEFAULT_SEED_VENDORS;
  }
}

function saveStoredVendors(list: CompanyVendor[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LOCAL_VENDORS_KEY, JSON.stringify(list));
  } catch (err) {
    console.error("Failed saving vendors to localStorage", err);
  }
}

export function useCompanyVendors(opts?: { activeOnly?: boolean }) {
  const activeOnly = opts?.activeOnly ?? false;
  return useQuery({
    queryKey: [...VENDORS_QUERY_KEY, { activeOnly }],
    queryFn: async () => {
      let remoteVendors: CompanyVendor[] = [];
      try {
        let q = supabase.from("company_vendors").select("*").order("name");
        if (activeOnly) q = q.eq("is_active", true);
        const { data, error } = await q;
        if (!error && data && data.length > 0) {
          remoteVendors = data as CompanyVendor[];
        }
      } catch {
        // Fallback gracefully if company_vendors table is not migrated in Supabase
      }

      const localVendors = getStoredVendors();
      const byId = new Map<string, CompanyVendor>();

      // Merge local and remote, local preserves user additions if remote isn't migrated
      for (const v of localVendors) {
        if (!activeOnly || v.is_active) byId.set(v.id, v);
      }
      for (const v of remoteVendors) {
        if (!activeOnly || v.is_active) byId.set(v.id, { ...(byId.get(v.id) || {}), ...v });
      }

      return Array.from(byId.values());
    },
  });
}

export function useVendorActions() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: VENDORS_QUERY_KEY });

  const create = async (patch: Partial<CompanyVendor> & { name: string }) => {
    const company_id = patch.company_id ?? (await resolveCompanyId().catch(() => null));
    const newId = crypto.randomUUID();
    const now = new Date().toISOString();

    const newVendor: CompanyVendor = {
      id: newId,
      owner_id: "user",
      company_id: company_id ?? null,
      name: patch.name.trim(),
      category: patch.category ?? "Subcontractor",
      contact_name: patch.contact_name ?? null,
      email: patch.email ?? null,
      phone: patch.phone ?? null,
      address: patch.address ?? null,
      city: patch.city ?? null,
      state: patch.state ?? null,
      website: patch.website ?? null,
      license_number: patch.license_number ?? null,
      notes: patch.notes ?? null,
      is_active: patch.is_active ?? true,
      created_at: now,
      updated_at: now,
    };

    // 1. Try saving remotely
    try {
      await supabase.from("company_vendors").insert({ ...newVendor, company_id } as never);
    } catch {
      // Supabase table may not exist
    }

    // 2. Always persist locally
    const existing = getStoredVendors();
    saveStoredVendors([newVendor, ...existing]);

    invalidate();
    return newVendor;
  };

  const update = async (id: string, patch: Partial<CompanyVendor>) => {
    try {
      await supabase.from("company_vendors").update(patch as never).eq("id", id);
    } catch {
      // Supabase table may not exist
    }

    const existing = getStoredVendors();
    const updated = existing.map((v) =>
      v.id === id ? { ...v, ...patch, updated_at: new Date().toISOString() } : v
    );
    saveStoredVendors(updated);
    invalidate();
  };

  const remove = async (id: string) => {
    try {
      await supabase.from("company_vendors").delete().eq("id", id);
    } catch {
      // Supabase table may not exist
    }

    const existing = getStoredVendors();
    saveStoredVendors(existing.filter((v) => v.id !== id));
    invalidate();
  };

  return { create, update, remove, invalidate };
}

