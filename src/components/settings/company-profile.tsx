import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Building2, Upload, Image as ImageIcon, Trash2 } from "lucide-react";
import { PaneHeader, SectionCard, Field } from "./shared";


type Company = {
  id: string;
  owner_id: string;
  name: string;
  logo_url: string | null;
  address: string | null;
  phone: string | null;
  license_number: string | null;
  website: string | null;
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
      // Auto-create on first visit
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

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [license, setLicense] = useState("");
  const [website, setWebsite] = useState("");
  const [saving, setSaving] = useState(false);
  const [logoSignedUrl, setLogoSignedUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (company) {
      setName(company.name ?? "");
      setAddress(company.address ?? "");
      setPhone(company.phone ?? "");
      setLicense(company.license_number ?? "");
      setWebsite(company.website ?? "");
    }
  }, [company]);

  // Resolve signed URL for the logo (private bucket)
  useEffect(() => {
    let active = true;
    (async () => {
      if (!company?.logo_url) { setLogoSignedUrl(null); return; }
      const { data, error } = await supabase.storage
        .from("company-assets")
        .createSignedUrl(company.logo_url, 60 * 60);
      if (active) setLogoSignedUrl(error ? null : data?.signedUrl ?? null);
    })();
    return () => { active = false; };
  }, [company?.logo_url]);

  const save = async () => {
    if (!company) return;
    setSaving(true);
    try {
      const { error } = await supabase.from("companies").update({
        name: name.trim() || "My Company",
        address: address.trim() || null,
        phone: phone.trim() || null,
        license_number: license.trim() || null,
        website: website.trim() || null,
      }).eq("id", company.id);
      if (error) throw error;
      qc.invalidateQueries({ queryKey: ["company"] });
      toast.success("Company profile saved");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally { setSaving(false); }
  };

  const uploadLogo = async (file: File) => {
    if (!company || !userId) return;
    if (file.size > 5 * 1024 * 1024) return toast.error("Logo must be under 5MB");
    setUploading(true);
    try {
      const ext = file.name.split(".").pop() || "png";
      const path = `${userId}/${company.id}/logo-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("company-assets")
        .upload(path, file, { upsert: false, contentType: file.type });
      if (upErr) throw upErr;
      // Best-effort: remove the prior logo
      if (company.logo_url) {
        await supabase.storage.from("company-assets").remove([company.logo_url]);
      }
      const { error: dbErr } = await supabase
        .from("companies").update({ logo_url: path }).eq("id", company.id);
      if (dbErr) throw dbErr;
      qc.invalidateQueries({ queryKey: ["company"] });
      toast.success("Logo updated");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally { setUploading(false); }
  };

  const removeLogo = async () => {
    if (!company?.logo_url) return;
    await supabase.storage.from("company-assets").remove([company.logo_url]);
    await supabase.from("companies").update({ logo_url: null }).eq("id", company.id);
    qc.invalidateQueries({ queryKey: ["company"] });
  };

  if (isLoading) {
    return <div className="text-sm text-muted-foreground p-6">Loading…</div>;
  }

  return (
    <div className="space-y-6">
      <PaneHeader
        icon={Building2}
        title="Company Profile"
        subtitle="This info appears on the headers of your branded estimates, schedules, and reports."
      />

      {/* Logo */}
      <SectionCard
        icon={ImageIcon}
        title="Company Logo"
        description="Shown on branded documents and the workspace header."
      >
        <div className="flex items-center gap-5 flex-wrap">
          <div className="size-24 rounded-2xl border border-border bg-muted/40 grid place-items-center overflow-hidden shrink-0">
            {logoSignedUrl ? (
              <img src={logoSignedUrl} alt="Company logo" className="w-full h-full object-contain" />
            ) : (
              <Building2 className="size-8 text-muted-foreground/60" />
            )}
          </div>
          <div className="flex flex-col gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/svg+xml,image/webp"
              hidden
              onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadLogo(f); e.target.value = ""; }}
            />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm disabled:opacity-60"
            >
              <Upload className="size-3.5" /> {uploading ? "Uploading…" : "Upload Logo"}
            </button>
            {company?.logo_url && (
              <button
                onClick={removeLogo}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] text-muted-foreground hover:text-red-600"
              >
                <Trash2 className="size-3" /> Remove
              </button>
            )}
            <p className="text-[10px] font-mono text-muted-foreground">PNG, JPG, SVG, or WEBP up to 5MB.</p>
          </div>
        </div>
      </SectionCard>

      {/* Details */}
      <SectionCard
        icon={Building2}
        title="Business Details"
        description="Legal name, contact, and license info for your company."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Company Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Development" />
          </Field>
          <Field label="Website">
            <Input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://example.com" />
          </Field>
          <Field label="Phone">
            <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="License Number">
            <Input value={license} onChange={(e) => setLicense(e.target.value)} placeholder="e.g. CGC1234567" />
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <textarea
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              rows={2}
              placeholder="123 Main St, Suite 100, City, State ZIP"
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10 resize-none"
            />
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

function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10"
    />
  );
}

