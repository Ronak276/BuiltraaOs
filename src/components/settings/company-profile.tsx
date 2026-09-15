import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Building2, Upload, Image as ImageIcon, Trash2, FileText, IdCard } from "lucide-react";
import { PaneHeader, SectionCard, Field } from "./shared";

type Company = {
  id: string;
  owner_id: string;
  name: string;
  legal_name: string | null;
  dba_name: string | null;
  entity_type: string | null;
  tax_id: string | null;
  logo_url: string | null;
  documents_logo_url: string | null;
  address: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  phone: string | null;
  email: string | null;
  license_number: string | null;
  license_state: string | null;
  license_expires_on: string | null;
  bid_limit: number | null;
  year_founded: number | null;
  trade_focus: string | null;
  website: string | null;
};

const ENTITY_TYPES = ["LLC", "S-Corp", "C-Corp", "Partnership", "Sole Proprietor", "Other"];

type Form = {
  name: string;
  legal_name: string;
  dba_name: string;
  entity_type: string;
  tax_id: string;
  address: string;
  address_line2: string;
  city: string;
  state: string;
  postal_code: string;
  phone: string;
  email: string;
  website: string;
  license_number: string;
  license_state: string;
  license_expires_on: string;
  bid_limit: string;
  year_founded: string;
  trade_focus: string;
};

const EMPTY: Form = {
  name: "", legal_name: "", dba_name: "", entity_type: "", tax_id: "",
  address: "", address_line2: "", city: "", state: "", postal_code: "",
  phone: "", email: "", website: "", license_number: "", license_state: "",
  license_expires_on: "", bid_limit: "", year_founded: "", trade_focus: "",
};

export function CompanyProfilePane() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["company"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const { data: existing } = await supabase
        .from("companies")
        .select("*")
        .eq("owner_id", user.id)
        .maybeSingle();
      if (existing) return { user, company: existing as Company };
      const { data: created, error } = await supabase
        .from("companies")
        .insert({ owner_id: user.id, name: "My Company" })
        .select()
        .single();
      if (error) throw error;
      return { user, company: created as Company };
    },
  });

  const company = data?.company;
  const userId = data?.user.id;

  const [form, setForm] = useState<Form>(EMPTY);
  const set = <K extends keyof Form>(k: K, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!company) return;
    setForm({
      name: company.name ?? "",
      legal_name: company.legal_name ?? "",
      dba_name: company.dba_name ?? "",
      entity_type: company.entity_type ?? "",
      tax_id: company.tax_id ?? "",
      address: company.address ?? "",
      address_line2: company.address_line2 ?? "",
      city: company.city ?? "",
      state: company.state ?? "",
      postal_code: company.postal_code ?? "",
      phone: company.phone ?? "",
      email: company.email ?? "",
      website: company.website ?? "",
      license_number: company.license_number ?? "",
      license_state: company.license_state ?? "",
      license_expires_on: company.license_expires_on ?? "",
      bid_limit: company.bid_limit != null ? String(company.bid_limit) : "",
      year_founded: company.year_founded != null ? String(company.year_founded) : "",
      trade_focus: company.trade_focus ?? "",
    });
  }, [company]);

  const save = async () => {
    if (!company) return;
    setSaving(true);
    try {
      const t = (v: string) => (v.trim() ? v.trim() : null);
      const n = (v: string) => {
        const parsed = Number(v.replace(/[^0-9.]/g, ""));
        return v.trim() && Number.isFinite(parsed) ? parsed : null;
      };
      const { error } = await supabase.from("companies").update({
        name: form.name.trim() || "My Company",
        legal_name: t(form.legal_name),
        dba_name: t(form.dba_name),
        entity_type: t(form.entity_type),
        tax_id: t(form.tax_id),
        address: t(form.address),
        address_line2: t(form.address_line2),
        city: t(form.city),
        state: t(form.state),
        postal_code: t(form.postal_code),
        phone: t(form.phone),
        email: t(form.email),
        website: t(form.website),
        license_number: t(form.license_number),
        license_state: t(form.license_state),
        license_expires_on: t(form.license_expires_on),
        bid_limit: n(form.bid_limit),
        year_founded: n(form.year_founded),
        trade_focus: t(form.trade_focus),
      }).eq("id", company.id);
      if (error) throw error;
      qc.invalidateQueries({ queryKey: ["company"] });
      toast.success("Company profile saved");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally { setSaving(false); }
  };

  if (isLoading) {
    return <div className="text-sm text-muted-foreground p-6">Loading…</div>;
  }

  return (
    <div className="space-y-6">
      <PaneHeader
        icon={Building2}
        title="Company Profile"
        subtitle="Everything here is pulled automatically onto your estimates, bids, contracts, RFIs and reports — fill it in once and every document comes out branded and correct."
      />

      <SectionCard
        icon={ImageIcon}
        title="Logos"
        description="Your company logo appears in the workspace. The documents header logo prints at the top of everything you generate."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <LogoSlot
            title="Company Logo"
            hint="Shown in the workspace and on client-facing screens."
            companyId={company?.id}
            userId={userId}
            column="logo_url"
            path={company?.logo_url ?? null}
          />
          <LogoSlot
            title="Documents Header Logo"
            hint="Printed on estimates, budgets, schedules and reports."
            companyId={company?.id}
            userId={userId}
            column="documents_logo_url"
            path={company?.documents_logo_url ?? null}
          />
        </div>
      </SectionCard>

      <SectionCard
        icon={Building2}
        title="Legal Identity"
        description="The names and tax details that appear on contracts and agreements."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Company Name" hint="How your company is shown across the platform.">
            <Input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Acme Development" />
          </Field>
          <Field label="Legal Entity Name" hint="Used on contracts if it differs from the name above.">
            <Input value={form.legal_name} onChange={(e) => set("legal_name", e.target.value)} placeholder="Acme Development Holdings LLC" />
          </Field>
          <Field label="Doing Business As (DBA)">
            <Input value={form.dba_name} onChange={(e) => set("dba_name", e.target.value)} placeholder="Acme Homes" />
          </Field>
          <Field label="Entity Type">
            <select
              value={form.entity_type}
              onChange={(e) => set("entity_type", e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10"
            >
              <option value="">Select…</option>
              {ENTITY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Tax ID / EIN">
            <Input value={form.tax_id} onChange={(e) => set("tax_id", e.target.value)} placeholder="12-3456789" />
          </Field>
          <Field label="Year Founded">
            <Input value={form.year_founded} onChange={(e) => set("year_founded", e.target.value)} placeholder="2016" inputMode="numeric" />
          </Field>
        </div>
      </SectionCard>

      <SectionCard
        icon={FileText}
        title="Contact & Address"
        description="Appears in the header of every document you share with clients and subs."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Phone">
            <Input type="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
          </Field>
          <Field label="Email">
            <Input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="office@example.com" />
          </Field>
          <Field label="Website" className="sm:col-span-2">
            <Input value={form.website} onChange={(e) => set("website", e.target.value)} placeholder="https://example.com" />
          </Field>
          <Field label="Address Line 1" className="sm:col-span-2">
            <Input value={form.address} onChange={(e) => set("address", e.target.value)} placeholder="300 S Orange Ave Suite 1000" />
          </Field>
          <Field label="Address Line 2" className="sm:col-span-2">
            <Input value={form.address_line2} onChange={(e) => set("address_line2", e.target.value)} />
          </Field>
          <Field label="City">
            <Input value={form.city} onChange={(e) => set("city", e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="State">
              <Input value={form.state} onChange={(e) => set("state", e.target.value)} placeholder="FL" />
            </Field>
            <Field label="ZIP">
              <Input value={form.postal_code} onChange={(e) => set("postal_code", e.target.value)} />
            </Field>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        icon={IdCard}
        title="License & Capacity"
        description="Your license prints on permits, bids and contracts. Your bid limit is used when sizing work."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="License Number">
            <Input value={form.license_number} onChange={(e) => set("license_number", e.target.value)} placeholder="e.g. CGC1234567" />
          </Field>
          <Field label="Issuing State">
            <Input value={form.license_state} onChange={(e) => set("license_state", e.target.value)} placeholder="FL" />
          </Field>
          <Field label="License Expires" hint="Tracked alongside your insurance on the Compliance screen.">
            <Input type="date" value={form.license_expires_on} onChange={(e) => set("license_expires_on", e.target.value)} />
          </Field>
          <Field label="Bid Limit" hint="The largest single job your license or bonding allows.">
            <Input value={form.bid_limit} onChange={(e) => set("bid_limit", e.target.value)} placeholder="2,000,000" inputMode="numeric" />
          </Field>
          <Field label="Trade Focus" className="sm:col-span-2" hint="e.g. single-family new construction, coastal remodels.">
            <Input value={form.trade_focus} onChange={(e) => set("trade_focus", e.target.value)} />
          </Field>
        </div>
        <div className="pt-1">
          <button
            onClick={save}
            disabled={saving}
            className="bg-primary text-primary-foreground hover:bg-primary/90 font-display font-bold text-xs uppercase tracking-wider px-5 py-2.5 rounded-lg shadow-sm disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save Company Profile"}
          </button>
        </div>
      </SectionCard>
    </div>
  );
}

function LogoSlot({
  title, hint, companyId, userId, column, path,
}: {
  title: string;
  hint: string;
  companyId?: string;
  userId?: string;
  column: "logo_url" | "documents_logo_url";
  path: string | null;
}) {
  const qc = useQueryClient();
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!path) { setSignedUrl(null); return; }
      const { data, error } = await supabase.storage
        .from("company-assets")
        .createSignedUrl(path, 60 * 60);
      if (active) setSignedUrl(error ? null : data?.signedUrl ?? null);
    })();
    return () => { active = false; };
  }, [path]);

  const upload = async (file: File) => {
    if (!companyId || !userId) return;
    if (file.size > 5 * 1024 * 1024) return toast.error("Logo must be under 5MB");
    setUploading(true);
    try {
      const ext = file.name.split(".").pop() || "png";
      const key = `${userId}/${companyId}/${column}-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("company-assets")
        .upload(key, file, { upsert: false, contentType: file.type });
      if (upErr) throw upErr;
      if (path) await supabase.storage.from("company-assets").remove([path]);
      const { error: dbErr } = await supabase
        .from("companies").update({ [column]: key } as never).eq("id", companyId);
      if (dbErr) throw dbErr;
      qc.invalidateQueries({ queryKey: ["company"] });
      toast.success("Logo updated");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally { setUploading(false); }
  };

  const remove = async () => {
    if (!path || !companyId) return;
    await supabase.storage.from("company-assets").remove([path]);
    await supabase.from("companies").update({ [column]: null } as never).eq("id", companyId);
    qc.invalidateQueries({ queryKey: ["company"] });
  };

  return (
    <div className="flex gap-4">
      <div className="size-24 rounded-2xl border border-border bg-muted/40 grid place-items-center overflow-hidden shrink-0">
        {signedUrl ? (
          <img src={signedUrl} alt={title} className="w-full h-full object-contain" />
        ) : (
          <Building2 className="size-8 text-muted-foreground/60" />
        )}
      </div>
      <div className="flex flex-col gap-2 min-w-0">
        <p className="text-sm font-display font-bold text-foreground">{title}</p>
        <p className="text-[11px] text-muted-foreground leading-relaxed">{hint}</p>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/svg+xml,image/webp"
          hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }}
        />
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-[11px] font-display font-bold uppercase tracking-wider shadow-sm disabled:opacity-60"
          >
            <Upload className="size-3.5" /> {uploading ? "Uploading…" : "Upload"}
          </button>
          {path && (
            <button onClick={remove} className="inline-flex items-center gap-1.5 px-2 py-1.5 text-[11px] text-muted-foreground hover:text-destructive">
              <Trash2 className="size-3" /> Remove
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10"
    />
  );
}
