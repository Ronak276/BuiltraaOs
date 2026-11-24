import { projectPhaseLabel } from "@/lib/project-phase-label";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Building2,
  Upload,
  Image as ImageIcon,
  Trash2,
  FileText,
  IdCard,
  Check,
  RotateCcw,
  Eye,
  Loader2,
  Sparkles,
  AlertCircle,
  Calendar,
  DollarSign,
  ChevronDown,
  Layers,
  ArrowUp,
  ArrowDown,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCompanyConfiguration, useUpdateCompanyConfiguration } from "@/hooks/use-company-configuration";
import { PaneHeader, SectionCard, Field } from "./shared";
import {
  getCompanyProfile,
  saveCompanyProfile,
  updateCompanyLogo,
} from "@/lib/company-profile.functions";

export const US_STATES = [
  { code: "AL", name: "Alabama" },
  { code: "AK", name: "Alaska" },
  { code: "AZ", name: "Arizona" },
  { code: "AR", name: "Arkansas" },
  { code: "CA", name: "California" },
  { code: "CO", name: "Colorado" },
  { code: "CT", name: "Connecticut" },
  { code: "DE", name: "Delaware" },
  { code: "DC", name: "District of Columbia" },
  { code: "FL", name: "Florida" },
  { code: "GA", name: "Georgia" },
  { code: "HI", name: "Hawaii" },
  { code: "ID", name: "Idaho" },
  { code: "IL", name: "Illinois" },
  { code: "IN", name: "Indiana" },
  { code: "IA", name: "Iowa" },
  { code: "KS", name: "Kansas" },
  { code: "KY", name: "Kentucky" },
  { code: "LA", name: "Louisiana" },
  { code: "ME", name: "Maine" },
  { code: "MD", name: "Maryland" },
  { code: "MA", name: "Massachusetts" },
  { code: "MI", name: "Michigan" },
  { code: "MN", name: "Minnesota" },
  { code: "MS", name: "Mississippi" },
  { code: "MO", name: "Missouri" },
  { code: "MT", name: "Montana" },
  { code: "NE", name: "Nebraska" },
  { code: "NV", name: "Nevada" },
  { code: "NH", name: "New Hampshire" },
  { code: "NJ", name: "New Jersey" },
  { code: "NM", name: "New Mexico" },
  { code: "NY", name: "New York" },
  { code: "NC", name: "North Carolina" },
  { code: "ND", name: "North Dakota" },
  { code: "OH", name: "Ohio" },
  { code: "OK", name: "Oklahoma" },
  { code: "OR", name: "Oregon" },
  { code: "PA", name: "Pennsylvania" },
  { code: "RI", name: "Rhode Island" },
  { code: "SC", name: "South Carolina" },
  { code: "SD", name: "South Dakota" },
  { code: "TN", name: "Tennessee" },
  { code: "TX", name: "Texas" },
  { code: "UT", name: "Utah" },
  { code: "VT", name: "Vermont" },
  { code: "VA", name: "Virginia" },
  { code: "WA", name: "Washington" },
  { code: "WV", name: "West Virginia" },
  { code: "WI", name: "Wisconsin" },
  { code: "WY", name: "Wyoming" },
];

export const ENTITY_TYPES = [
  { value: "LLC", label: "Limited Liability Company (LLC)" },
  { value: "S-Corp", label: "S-Corporation (S-Corp)" },
  { value: "C-Corp", label: "C-Corporation (C-Corp)" },
  { value: "Partnership", label: "Partnership (General / Limited)" },
  { value: "Sole Proprietor", label: "Sole Proprietorship" },
  { value: "Joint Venture", label: "Joint Venture (JV)" },
  { value: "Non-Profit", label: "Non-Profit Corporation" },
  { value: "Other", label: "Other" },
];

export const TRADE_FOCUS_PRESETS = [
  "Residential Custom Single-Family",
  "Residential Production / Tract",
  "Residential Remodeling & Additions",
  "Multi-Family Residential (2-4 Units)",
  "Multi-Family Residential (5+ Units)",
  "Commercial General Contracting",
  "Commercial Tenant Improvement (TI)",
  "Industrial & Warehouse Construction",
  "Civil / Heavy / Infrastructure",
  "Specialty Trade Contractor",
  "Mixed-Use Development",
  "Owner-Builder / Self-Development",
];

const BID_LIMIT_PRESETS = [
  { label: "$250k", value: "250,000" },
  { label: "$500k", value: "500,000" },
  { label: "$1M", value: "1,000,000" },
  { label: "$2.5M", value: "2,500,000" },
  { label: "$5M", value: "5,000,000" },
  { label: "$10M", value: "10,000,000" },
  { label: "$25M+", value: "25,000,000" },
];

const CURRENT_YEAR = new Date().getFullYear();
const FOUNDED_YEARS = Array.from({ length: CURRENT_YEAR - 1969 }, (_, i) => String(CURRENT_YEAR - i));

// Formatting helpers
function formatPhoneNumber(val: string): string {
  const digits = val.replace(/\D/g, "").slice(0, 10);
  if (!digits) return "";
  if (digits.length <= 3) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

function formatTaxId(val: string): string {
  const digits = val.replace(/\D/g, "").slice(0, 9);
  if (!digits) return "";
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}-${digits.slice(2)}`;
}

function formatZip(val: string): string {
  const clean = val.replace(/[^\d-]/g, "").slice(0, 10);
  const digits = clean.replace(/\D/g, "");
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5, 9)}`;
}

function formatNumberWithCommas(val: string): string {
  const clean = val.replace(/[^0-9]/g, "");
  if (!clean) return "";
  return Number(clean).toLocaleString("en-US");
}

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

type FormErrors = Partial<Record<keyof Form, string>>;

const EMPTY: Form = {
  name: "",
  legal_name: "",
  dba_name: "",
  entity_type: "",
  tax_id: "",
  address: "",
  address_line2: "",
  city: "",
  state: "",
  postal_code: "",
  phone: "",
  email: "",
  website: "",
  license_number: "",
  license_state: "",
  license_expires_on: "",
  bid_limit: "",
  year_founded: "",
  trade_focus: "",
};

export function CompanyProfilePane() {
  const qc = useQueryClient();
  const fetchProfile = useServerFn(getCompanyProfile);
  const mutateProfile = useServerFn(saveCompanyProfile);
  const mutateLogo = useServerFn(updateCompanyLogo);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["company"],
    queryFn: async () => {
      const res = await fetchProfile();
      return res;
    },
    staleTime: 60_000,
  });

  const company = data?.company;
  const userId = data?.userId;

  const [form, setForm] = useState<Form>(EMPTY);
  const [initialForm, setInitialForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<FormErrors>({});
  const [touched, setTouched] = useState<Partial<Record<keyof Form, boolean>>>({});
  const [saving, setSaving] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [isCustomTrade, setIsCustomTrade] = useState(false);

  const set = <K extends keyof Form>(k: K, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    // Clear error for field as user updates it
    if (errors[k]) {
      setErrors((e) => ({ ...e, [k]: undefined }));
    }
  };

  const markTouched = (k: keyof Form) => {
    setTouched((t) => ({ ...t, [k]: true }));
    validateSingle(k, form[k]);
  };

  useEffect(() => {
    if (!company) return;
    const loaded: Form = {
      name: company.name ?? "",
      legal_name: company.legal_name ?? "",
      dba_name: company.dba_name ?? "",
      entity_type: company.entity_type ?? "",
      tax_id: company.tax_id ? formatTaxId(company.tax_id) : "",
      address: company.address ?? "",
      address_line2: company.address_line2 ?? "",
      city: company.city ?? "",
      state: company.state ?? "",
      postal_code: company.postal_code ?? "",
      phone: company.phone ? formatPhoneNumber(company.phone) : "",
      email: company.email ?? "",
      website: company.website ?? "",
      license_number: company.license_number ?? "",
      license_state: company.license_state ?? "",
      license_expires_on: company.license_expires_on ?? "",
      bid_limit: company.bid_limit != null ? formatNumberWithCommas(String(company.bid_limit)) : "",
      year_founded: company.year_founded != null ? String(company.year_founded) : "",
      trade_focus: company.trade_focus ?? "",
    };
    setForm(loaded);
    setInitialForm(loaded);

    if (company.trade_focus && !TRADE_FOCUS_PRESETS.includes(company.trade_focus)) {
      setIsCustomTrade(true);
    }
  }, [company]);

  const isDirty = useMemo(() => {
    return Object.keys(form).some((k) => form[k as keyof Form] !== initialForm[k as keyof Form]);
  }, [form, initialForm]);

  // Validation functions
  const validateSingle = (k: keyof Form, val: string): string | undefined => {
    const v = val.trim();
    switch (k) {
      case "name":
        if (!v) return "Company name is required.";
        if (v.length < 2) return "Company name must be at least 2 characters.";
        return undefined;

      case "email":
        if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
          return "Please enter a valid email address (e.g. info@builder.com).";
        }
        return undefined;

      case "phone": {
        const digits = v.replace(/\D/g, "");
        if (v && digits.length < 10) {
          return "Phone number must be at least 10 digits.";
        }
        return undefined;
      }

      case "website":
        if (v) {
          const urlPattern = /^(https?:\/\/)?(www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{2,6}\b([-a-zA-Z0-9()@:%_+.~#?&//=]*)$/i;
          if (!urlPattern.test(v)) {
            return "Please enter a valid website URL (e.g. https://acmebuild.com).";
          }
        }
        return undefined;

      case "tax_id": {
        const digits = v.replace(/\D/g, "");
        if (v && digits.length !== 9) {
          return "Tax ID (EIN) must be 9 digits (format: 12-3456789).";
        }
        return undefined;
      }

      case "postal_code":
        if (v && !/^\d{5}(-\d{4})?$/.test(v)) {
          return "Enter a valid 5-digit US ZIP code (e.g. 32801).";
        }
        return undefined;

      case "year_founded":
        if (v) {
          const y = parseInt(v, 10);
          if (isNaN(y) || y < 1800 || y > CURRENT_YEAR) {
            return `Enter a year between 1800 and ${CURRENT_YEAR}.`;
          }
        }
        return undefined;

      case "license_number":
        if (v && v.length < 3) {
          return "License number must be at least 3 characters.";
        }
        return undefined;

      default:
        return undefined;
    }
  };

  const validateAll = (): boolean => {
    const nextErrors: FormErrors = {};
    let valid = true;

    for (const key of Object.keys(form) as (keyof Form)[]) {
      const err = validateSingle(key, form[key]);
      if (err) {
        nextErrors[key] = err;
        valid = false;
      }
    }

    setErrors(nextErrors);
    return valid;
  };

  const handleDiscard = () => {
    setForm(initialForm);
    setErrors({});
    toast.info("Changes discarded");
  };

  const handleLogoUpdate = async (column: "logo_url" | "documents_logo_url", path: string | null) => {
    if (!company?.id) return;
    await mutateLogo({
      data: {
        companyId: company.id,
        column,
        path,
      },
    });
    qc.invalidateQueries({ queryKey: ["company"] });
    qc.invalidateQueries({ queryKey: ["company-branding"] });
  };

  const save = async () => {
    if (!company?.id) return;

    if (!validateAll()) {
      toast.error("Please correct the errors before saving");
      return;
    }

    setSaving(true);
    try {
      const t = (v: string) => (v.trim() ? v.trim() : null);
      const n = (v: string) => {
        const parsed = Number(v.replace(/[^0-9.]/g, ""));
        return v.trim() && Number.isFinite(parsed) ? parsed : null;
      };

      await mutateProfile({
        data: {
          companyId: company.id,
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
        },
      });

      setInitialForm(form);
      setErrors({});
      qc.invalidateQueries({ queryKey: ["company"] });
      qc.invalidateQueries({ queryKey: ["company-branding"] });
      qc.invalidateQueries({ queryKey: ["profile"] });
      qc.invalidateQueries({ queryKey: ["access-permissions"] });
      qc.invalidateQueries({ queryKey: ["work-calendar"] });
      toast.success("Company profile saved successfully");
    } catch (e: unknown) {
      console.error("Save company profile error:", e);
      toast.error(e instanceof Error ? e.message : "Failed to save company profile");
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) {
    return <CompanyProfileSkeleton />;
  }

  if (isError) {
    return (
      <div className="bg-card border border-destructive/30 rounded-2xl p-8 text-center space-y-4">
        <p className="text-sm text-destructive font-medium">
          Failed to load company profile: {error instanceof Error ? error.message : "Unknown error"}
        </p>
        <button
          onClick={() => refetch()}
          className="px-4 py-2 bg-primary text-primary-foreground text-xs font-semibold rounded-lg shadow"
        >
          Try Again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PaneHeader
        icon={Building2}
        title="Company Profile"
        subtitle="Everything here is pulled automatically onto your estimates, bids, contracts, RFIs and reports — fill it in once and every document comes out branded and correct."
        actions={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowPreview((p) => !p)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border transition ${
                showPreview
                  ? "bg-primary/10 border-primary/40 text-primary"
                  : "bg-background border-border hover:bg-muted text-foreground"
              }`}
            >
              <Eye className="size-3.5" />
              {showPreview ? "Hide Header Preview" : "Preview Header"}
            </button>
            {isDirty && (
              <button
                type="button"
                onClick={handleDiscard}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-border bg-background hover:bg-muted text-muted-foreground transition"
              >
                <RotateCcw className="size-3.5" />
                Discard
              </button>
            )}
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 font-display font-bold text-xs uppercase tracking-wider px-4 py-2 rounded-lg shadow-sm disabled:opacity-60 transition"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
              {saving ? "Saving…" : "Save Changes"}
            </button>
          </div>
        }
      />

      {/* Interactive Document Header Live Preview */}
      {showPreview && (
        <div className="bg-card border-2 border-primary/20 rounded-2xl p-6 shadow-sm space-y-3 animate-in fade-in-50 duration-200">
          <div className="flex items-center justify-between pb-3 border-b border-border/60">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-primary font-bold">
              <Sparkles className="size-3.5" /> Live Document Header Preview
            </div>
            <span className="text-[11px] text-muted-foreground">Standard 8.5" × 11" PDF Header</span>
          </div>

          <div className="bg-background rounded-xl p-6 border border-border/80 shadow-inner flex items-start justify-between gap-6 flex-wrap">
            <div className="space-y-1">
              <h2 className="text-xl font-bold font-display tracking-tight text-foreground">
                {form.dba_name || form.name || "Company Name"}
              </h2>
              {form.legal_name && form.legal_name !== form.name && (
                <p className="text-xs text-muted-foreground italic font-medium">{form.legal_name}</p>
              )}
              <div className="text-xs text-muted-foreground space-y-0.5 pt-1">
                {form.address && (
                  <p>
                    {form.address}
                    {form.address_line2 ? `, ${form.address_line2}` : ""}
                  </p>
                )}
                {(form.city || form.state || form.postal_code) && (
                  <p>{[form.city, form.state, form.postal_code].filter(Boolean).join(", ")}</p>
                )}
                <p className="flex gap-3 pt-0.5 flex-wrap">
                  {form.phone && <span>Tel: {form.phone}</span>}
                  {form.email && <span>{form.email}</span>}
                  {form.website && <span>{form.website}</span>}
                </p>
                {form.license_number && (
                  <p className="text-[11px] font-mono text-primary pt-0.5">
                    License #{form.license_number}
                    {form.license_state ? ` (${form.license_state})` : ""}
                  </p>
                )}
              </div>
            </div>

            <div className="size-20 rounded-xl border border-border/60 bg-muted/30 grid place-items-center overflow-hidden shrink-0">
              <DocumentHeaderPreviewLogo path={company?.documents_logo_url || company?.logo_url} />
            </div>
          </div>
        </div>
      )}

      {/* 1. Logos */}
      <SectionCard
        icon={ImageIcon}
        title="Logos"
        description="Your company logo appears in the workspace. The documents header logo prints at the top of everything you generate."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <LogoSlot
            title="Company Logo"
            hint="Shown in the workspace sidebar and on client-facing screens."
            companyId={company?.id}
            userId={userId}
            column="logo_url"
            path={company?.logo_url ?? null}
            onUpdate={(p) => handleLogoUpdate("logo_url", p)}
          />
          <LogoSlot
            title="Documents Header Logo"
            hint="Printed on estimates, budgets, schedules, memos and reports."
            companyId={company?.id}
            userId={userId}
            column="documents_logo_url"
            path={company?.documents_logo_url ?? null}
            onUpdate={(p) => handleLogoUpdate("documents_logo_url", p)}
          />
        </div>
      </SectionCard>

      {/* 2. Legal Identity */}
      <SectionCard
        icon={Building2}
        title="Legal Identity"
        description="The names and tax details that appear on contracts, bids and agreements."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field
            label="Company Name *"
            hint="How your company is displayed across the platform."
            error={errors.name}
          >
            <Input
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              onBlur={() => markTouched("name")}
              placeholder="e.g. Apex Builders"
              hasError={!!errors.name}
            />
          </Field>

          <Field
            label="Legal Entity Name"
            hint="Used on legal agreements if different from operating name."
            error={errors.legal_name}
          >
            <Input
              value={form.legal_name}
              onChange={(e) => set("legal_name", e.target.value)}
              onBlur={() => markTouched("legal_name")}
              placeholder="e.g. Apex Construction Holdings LLC"
            />
          </Field>

          <Field
            label="Doing Business As (DBA)"
            hint="Alternative trading name if registered."
            error={errors.dba_name}
          >
            <Input
              value={form.dba_name}
              onChange={(e) => set("dba_name", e.target.value)}
              onBlur={() => markTouched("dba_name")}
              placeholder="e.g. Apex Homes"
            />
          </Field>

          <Field
            label="Entity Type"
            hint="Legal structure of your business."
            error={errors.entity_type}
          >
            <div className="relative">
              <select
                value={form.entity_type}
                onChange={(e) => set("entity_type", e.target.value)}
                className="w-full appearance-none bg-background border border-border rounded-lg px-3 py-2 pr-9 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10 transition"
              >
                <option value="">Select Entity Type…</option>
                {ENTITY_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="size-4 text-muted-foreground pointer-events-none absolute right-3 top-2.5" />
            </div>
          </Field>

          <Field
            label="Tax ID / EIN"
            hint="Federal Employer Identification Number."
            error={errors.tax_id}
          >
            <Input
              value={form.tax_id}
              onChange={(e) => set("tax_id", formatTaxId(e.target.value))}
              onBlur={() => markTouched("tax_id")}
              placeholder="12-3456789"
              maxLength={10}
              hasError={!!errors.tax_id}
            />
          </Field>

          <Field
            label="Year Founded"
            hint="Year your business was established."
            error={errors.year_founded}
          >
            <div className="relative">
              <select
                value={form.year_founded}
                onChange={(e) => set("year_founded", e.target.value)}
                onBlur={() => markTouched("year_founded")}
                className="w-full appearance-none bg-background border border-border rounded-lg px-3 py-2 pr-9 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10 transition"
              >
                <option value="">Select Year…</option>
                {FOUNDED_YEARS.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
              <ChevronDown className="size-4 text-muted-foreground pointer-events-none absolute right-3 top-2.5" />
            </div>
          </Field>
        </div>
      </SectionCard>

      {/* 3. Contact & Address */}
      <SectionCard
        icon={FileText}
        title="Contact & Address"
        description="Appears in the header and signature blocks of every document shared with clients and subs."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Primary Phone" error={errors.phone}>
            <Input
              type="tel"
              value={form.phone}
              onChange={(e) => set("phone", formatPhoneNumber(e.target.value))}
              onBlur={() => markTouched("phone")}
              placeholder="(555) 123-4567"
              maxLength={14}
              hasError={!!errors.phone}
            />
          </Field>

          <Field label="Primary Email" error={errors.email}>
            <Input
              type="email"
              value={form.email}
              onChange={(e) => set("email", e.target.value)}
              onBlur={() => markTouched("email")}
              placeholder="office@example.com"
              hasError={!!errors.email}
            />
          </Field>

          <Field label="Official Website" className="sm:col-span-2" error={errors.website}>
            <Input
              value={form.website}
              onChange={(e) => set("website", e.target.value)}
              onBlur={() => markTouched("website")}
              placeholder="https://apexbuilders.com"
              hasError={!!errors.website}
            />
          </Field>

          <Field label="Street Address" className="sm:col-span-2" error={errors.address}>
            <Input
              value={form.address}
              onChange={(e) => set("address", e.target.value)}
              onBlur={() => markTouched("address")}
              placeholder="300 S Orange Ave"
            />
          </Field>

          <Field label="Suite / Unit / Floor" className="sm:col-span-2">
            <Input
              value={form.address_line2}
              onChange={(e) => set("address_line2", e.target.value)}
              placeholder="Suite 1000"
            />
          </Field>

          <Field label="City" error={errors.city}>
            <Input
              value={form.city}
              onChange={(e) => set("city", e.target.value)}
              onBlur={() => markTouched("city")}
              placeholder="Orlando"
            />
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="State" error={errors.state}>
              <div className="relative">
                <select
                  value={form.state}
                  onChange={(e) => set("state", e.target.value)}
                  onBlur={() => markTouched("state")}
                  className="w-full appearance-none bg-background border border-border rounded-lg px-3 py-2 pr-8 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10 transition"
                >
                  <option value="">Select State…</option>
                  {US_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} - {s.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="size-4 text-muted-foreground pointer-events-none absolute right-2.5 top-2.5" />
              </div>
            </Field>

            <Field label="ZIP / Postal Code" error={errors.postal_code}>
              <Input
                value={form.postal_code}
                onChange={(e) => set("postal_code", formatZip(e.target.value))}
                onBlur={() => markTouched("postal_code")}
                placeholder="32801"
                maxLength={10}
                hasError={!!errors.postal_code}
              />
            </Field>
          </div>
        </div>
      </SectionCard>

      {/* 4. License & Capacity */}
      <SectionCard
        icon={IdCard}
        title="License & Capacity"
        description="Your license prints on permits, bids and contracts. Your bid limit is used when sizing projects."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Primary License Number" error={errors.license_number}>
            <Input
              value={form.license_number}
              onChange={(e) => set("license_number", e.target.value)}
              onBlur={() => markTouched("license_number")}
              placeholder="e.g. CGC1234567"
              hasError={!!errors.license_number}
            />
          </Field>

          <Field label="Issuing State" error={errors.license_state}>
            <div className="relative">
              <select
                value={form.license_state}
                onChange={(e) => set("license_state", e.target.value)}
                className="w-full appearance-none bg-background border border-border rounded-lg px-3 py-2 pr-9 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10 transition"
              >
                <option value="">Select State…</option>
                {US_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} - {s.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="size-4 text-muted-foreground pointer-events-none absolute right-3 top-2.5" />
            </div>
          </Field>

          <Field
            label="License Expiration Date"
            hint="Monitored alongside policies on the Licenses & Insurance screen."
          >
            <Input
              type="date"
              value={form.license_expires_on}
              onChange={(e) => set("license_expires_on", e.target.value)}
            />
          </Field>

          <Field
            label="Single Project Bid Limit ($)"
            hint="Largest single job your license or bonding capacity allows."
            error={errors.bid_limit}
          >
            <div className="space-y-2">
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-muted-foreground text-sm font-semibold">$</span>
                <Input
                  value={form.bid_limit}
                  onChange={(e) => set("bid_limit", formatNumberWithCommas(e.target.value))}
                  onBlur={() => markTouched("bid_limit")}
                  placeholder="2,500,000"
                  className="pl-7 font-mono"
                  hasError={!!errors.bid_limit}
                />
              </div>

              {/* Quick bid limit preset pills (Commented out per user request) */}
              {/*
              <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                <span className="text-[10px] font-mono text-muted-foreground uppercase mr-1">Quick:</span>
                {BID_LIMIT_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => {
                      set("bid_limit", preset.value);
                      if (errors.bid_limit) setErrors((e) => ({ ...e, bid_limit: undefined }));
                    }}
                    className={`px-2 py-0.5 text-[11px] font-mono rounded-md border transition ${
                      form.bid_limit === preset.value
                        ? "bg-primary text-primary-foreground border-primary font-bold shadow-xs"
                        : "bg-muted/40 hover:bg-muted border-border text-foreground"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              */}
            </div>
          </Field>

          <Field
            label="Primary Trade Focus"
            className="sm:col-span-2"
            hint="Primary construction domain your team executes."
          >
            <div className="space-y-2">
              <div className="relative">
                <select
                  value={isCustomTrade ? "CUSTOM" : form.trade_focus}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "CUSTOM") {
                      setIsCustomTrade(true);
                    } else {
                      setIsCustomTrade(false);
                      set("trade_focus", val);
                    }
                  }}
                  className="w-full appearance-none bg-background border border-border rounded-lg px-3 py-2 pr-9 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10 transition"
                >
                  <option value="">Select Trade Focus…</option>
                  {TRADE_FOCUS_PRESETS.map((preset) => (
                    <option key={preset} value={preset}>
                      {preset}
                    </option>
                  ))}
                  <option value="CUSTOM">Custom / Other Trade…</option>
                </select>
                <ChevronDown className="size-4 text-muted-foreground pointer-events-none absolute right-3 top-2.5" />
              </div>

              {isCustomTrade && (
                <div className="animate-in fade-in-50 duration-150">
                  <Input
                    value={form.trade_focus}
                    onChange={(e) => set("trade_focus", e.target.value)}
                    placeholder="Enter custom trade focus (e.g. Coastal Waterfront Luxury Custom)"
                  />
                </div>
              )}
            </div>
          </Field>
        </div>

        {/* Bottom Save & Action Bar */}
        <div className="pt-4 border-t border-border/60 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            {isDirty ? (
              <span className="text-accent-amber font-medium flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-accent-amber animate-pulse" />
                Unsaved changes
              </span>
            ) : (
              <span className="text-muted-foreground flex items-center gap-1.5">
                <Check className="size-3.5 text-emerald-500" />
                All changes saved
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {isDirty && (
              <button
                type="button"
                onClick={handleDiscard}
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground border border-border rounded-lg bg-background hover:bg-muted transition"
              >
                Discard Changes
              </button>
            )}
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="bg-primary text-primary-foreground hover:bg-primary/90 font-display font-bold text-xs uppercase tracking-wider px-6 py-2.5 rounded-lg shadow-sm disabled:opacity-60 transition flex items-center gap-2"
            >
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
              {saving ? "Saving…" : "Save Company Profile"}
            </button>
          </div>
        </div>
      </SectionCard>

      {/* Task X1: Multi-Tenant Platform Configuration — Construction Phases & Financial Terms */}
      {company?.id && (
        <CompanyTaxonomyAndTermsCard companyId={company.id} />
      )}
    </div>
  );
}

function CompanyTaxonomyAndTermsCard({ companyId }: { companyId: string }) {
  const { config } = useCompanyConfiguration(companyId);
  const updateConfig = useUpdateCompanyConfiguration();
  const [newPhaseInput, setNewPhaseInput] = useState("");
  const [phases, setPhases] = useState<string[]>([]);
  const [vendorTerms, setVendorTerms] = useState<number>(15);
  const [drawLag, setDrawLag] = useState<number>(7);
  const [coLimit, setCoLimit] = useState<number>(5000);

  useEffect(() => {
    if (config) {
      const configuredPhases: string[] = Array.isArray(config.phase_taxonomy)
        ? config.phase_taxonomy.filter((phase: unknown): phase is string => typeof phase === "string")
        : ["Predevelopment", "Horizontal", "Vertical", "Closeout"];
      setPhases([...new Set(configuredPhases.map(projectPhaseLabel))]);
      setVendorTerms(config.vendor_net_terms_days ?? 15);
      setDrawLag(config.draw_funding_lag_days ?? 7);
      setCoLimit(config.approval_thresholds?.co_limit ?? 5000);
    }
  }, [config]);

  const handleAddPhase = () => {
    const trimmed = newPhaseInput.trim();
    if (!trimmed) return;
    if (phases.includes(trimmed)) {
      toast.error(`Phase "${trimmed}" already exists.`);
      return;
    }
    const updated = [...phases, trimmed];
    setPhases(updated);
    setNewPhaseInput("");
    updateConfig.mutate({
      companyId,
      config: { phase_taxonomy: updated },
    });
    toast.success(`Added phase "${trimmed}"`);
  };

  const handleRemovePhase = (phaseName: string) => {
    if (phases.length <= 1) {
      toast.error("At least one project phase is required.");
      return;
    }
    const updated = phases.filter((p) => p !== phaseName);
    setPhases(updated);
    updateConfig.mutate({
      companyId,
      config: { phase_taxonomy: updated },
    });
    toast.success(`Removed phase "${phaseName}"`);
  };

  const handleMovePhase = (index: number, direction: "up" | "down") => {
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= phases.length) return;
    const copy = [...phases];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    setPhases(copy);
    updateConfig.mutate({
      companyId,
      config: { phase_taxonomy: copy },
    });
  };

  const handleResetPhases = () => {
    const standard = ["Predevelopment", "Permitting", "Horizontal", "Vertical", "Closeout"];
    setPhases(standard);
    updateConfig.mutate({
      companyId,
      config: { phase_taxonomy: standard },
    });
    toast.success("Reset phases to platform standard");
  };

  const handleSaveTerms = () => {
    updateConfig.mutate({
      companyId,
      config: {
        vendor_net_terms_days: vendorTerms,
        draw_funding_lag_days: drawLag,
        approval_thresholds: {
          co_limit: coLimit,
        },
      },
    });
    toast.success("Company financial terms & thresholds updated");
  };

  return (
    <>
      <SectionCard
        icon={Layers}
        title="Construction Phases & Taxonomy"
        description="Define the standard sequential phases your company uses to build and track projects."
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground font-mono">
              {phases.length} Active Phase{phases.length !== 1 ? "s" : ""}
            </span>
            <button
              type="button"
              onClick={handleResetPhases}
              className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 font-mono transition"
            >
              <RotateCcw className="size-3" /> Reset Standard
            </button>
          </div>

          <div className="space-y-2">
            {phases.map((p, idx) => (
              <div
                key={p}
                className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-border/80 bg-background hover:border-primary/40 transition"
              >
                <div className="flex items-center gap-2.5">
                  <span className="size-5 rounded-full bg-primary/10 text-primary font-mono text-[11px] font-bold flex items-center justify-center">
                    {idx + 1}
                  </span>
                  <span className="text-sm font-medium text-foreground">{p}</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMovePhase(idx, "up")}
                    className="p-1 rounded text-muted-foreground hover:text-foreground disabled:opacity-30 transition cursor-pointer"
                    title="Move up"
                  >
                    <ArrowUp className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === phases.length - 1}
                    onClick={() => handleMovePhase(idx, "down")}
                    className="p-1 rounded text-muted-foreground hover:text-foreground disabled:opacity-30 transition cursor-pointer"
                    title="Move down"
                  >
                    <ArrowDown className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemovePhase(p)}
                    className="p-1 rounded text-muted-foreground hover:text-destructive transition ml-1 cursor-pointer"
                    title="Remove phase"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Add new phase input */}
          <div className="flex items-center gap-2 pt-1">
            <Input
              value={newPhaseInput}
              onChange={(e) => setNewPhaseInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddPhase();
                }
              }}
              placeholder="Add custom phase (e.g. Interior Finishes & Drywall)"
              className="h-9 text-xs"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAddPhase}
              disabled={!newPhaseInput.trim()}
              className="gap-1.5 h-9 shrink-0 cursor-pointer"
            >
              <Plus className="size-3.5" /> Add Phase
            </Button>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        icon={DollarSign}
        title="Payment Terms & Approval Thresholds"
        description="Default vendor terms, draw funding cycles, and approval limits for this company."
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field label="Vendor Payment Terms" hint="Standard AP payment window">
            <div className="space-y-1.5">
              <select
                value={vendorTerms}
                onChange={(e) => setVendorTerms(Number(e.target.value))}
                className="w-full appearance-none bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary transition"
              >
                <option value={7}>Net 7 Days</option>
                <option value={10}>Net 10 Days</option>
                <option value={15}>Net 15 Days (Standard)</option>
                <option value={30}>Net 30 Days</option>
                <option value={45}>Net 45 Days</option>
                <option value={60}>Net 60 Days</option>
              </select>
            </div>
          </Field>

          <Field label="Draw Funding Lag" hint="Days between draw submittal and bank wire">
            <div className="relative">
              <Input
                type="number"
                value={drawLag}
                onChange={(e) => setDrawLag(Number(e.target.value))}
                className="pr-12 font-mono text-sm"
              />
              <span className="absolute right-3 top-2 text-xs font-mono text-muted-foreground pointer-events-none">days</span>
            </div>
          </Field>

          <Field label="CO Auto-Approve Limit ($)" hint="Changes above this need executive review">
            <div className="relative">
              <span className="absolute left-3 top-2 text-sm font-semibold text-muted-foreground pointer-events-none">$</span>
              <Input
                type="number"
                value={coLimit}
                onChange={(e) => setCoLimit(Number(e.target.value))}
                className="pl-7 font-mono text-sm"
              />
            </div>
          </Field>
        </div>

        <div className="pt-2 flex justify-end">
          <Button
            type="button"
            size="sm"
            onClick={handleSaveTerms}
            disabled={updateConfig.isPending}
            className="gap-1.5 font-display text-xs uppercase tracking-wider cursor-pointer"
          >
            {updateConfig.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
            Save Financial Terms
          </Button>
        </div>
      </SectionCard>
    </>
  );
}

function LogoSlot({
  title,
  hint,
  companyId,
  userId,
  column,
  path,
  onUpdate,
}: {
  title: string;
  hint: string;
  companyId?: string;
  userId?: string;
  column: "logo_url" | "documents_logo_url";
  path: string | null;
  onUpdate: (newPath: string | null) => Promise<void>;
}) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!path) {
        setSignedUrl(null);
        return;
      }
      try {
        const { data: publicData } = supabase.storage.from("company-assets").getPublicUrl(path);
        if (publicData?.publicUrl) {
          if (active) setSignedUrl(publicData.publicUrl);
          return;
        }
        const { data, error } = await supabase.storage.from("company-assets").createSignedUrl(path, 60 * 60);
        if (active) setSignedUrl(error ? null : data?.signedUrl ?? null);
      } catch {
        if (active) setSignedUrl(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [path]);

  const upload = async (file: File) => {
    if (!companyId || !userId) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Logo must be under 5MB");
      return;
    }

    setUploading(true);
    try {
      const ext = file.name.split(".").pop() || "png";
      const key = `${userId}/${companyId}/${column}-${Date.now()}.${ext}`;

      const { error: upErr } = await supabase.storage
        .from("company-assets")
        .upload(key, file, { upsert: true, contentType: file.type });

      if (upErr) throw upErr;

      // Delete old logo if one was replaced
      if (path && path !== key) {
        try {
          await supabase.storage.from("company-assets").remove([path]);
        } catch {
          // ignore
        }
      }

      await onUpdate(key);
      toast.success(`${title} uploaded successfully`);
    } catch (e: unknown) {
      console.error("Upload error:", e);
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const remove = async () => {
    if (!path || !companyId) return;
    setRemoving(true);
    try {
      await supabase.storage.from("company-assets").remove([path]);
      await onUpdate(null);
      toast.success(`${title} removed`);
    } catch (e: unknown) {
      console.error("Remove error:", e);
      toast.error(e instanceof Error ? e.message : "Failed to remove logo");
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="flex gap-4">
      <div className="size-24 rounded-2xl border border-border bg-muted/40 grid place-items-center overflow-hidden shrink-0 shadow-inner">
        {signedUrl ? (
          <img src={signedUrl} alt={title} className="w-full h-full object-contain p-1.5" />
        ) : (
          <Building2 className="size-8 text-muted-foreground/50" />
        )}
      </div>
      <div className="flex flex-col gap-2 min-w-0 flex-1 justify-center">
        <div>
          <p className="text-sm font-display font-bold text-foreground">{title}</p>
          <p className="text-[11px] text-muted-foreground leading-relaxed">{hint}</p>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/svg+xml,image/webp"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f);
            e.target.value = "";
          }}
        />

        <div className="flex items-center gap-2 flex-wrap pt-0.5">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading || removing}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm disabled:opacity-60 transition"
          >
            {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            {uploading ? "Uploading…" : "Upload Logo"}
          </button>
          {path && (
            <button
              type="button"
              onClick={remove}
              disabled={removing || uploading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg transition disabled:opacity-60"
            >
              {removing ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
              Remove
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function DocumentHeaderPreviewLogo({ path }: { path: string | null | undefined }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!path) {
      setUrl(null);
      return;
    }
    const { data } = supabase.storage.from("company-assets").getPublicUrl(path);
    setUrl(data?.publicUrl || null);
  }, [path]);

  if (!url) {
    return <Building2 className="size-8 text-muted-foreground/40" />;
  }

  return <img src={url} alt="Logo" className="w-full h-full object-contain p-1" />;
}

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

function Input({ hasError, className = "", ...props }: InputProps) {
  return (
    <input
      {...props}
      className={`w-full bg-background border rounded-lg px-3 py-2 text-sm focus:outline-none transition disabled:opacity-60 ${
        hasError
          ? "border-destructive focus:border-destructive focus:ring-2 focus:ring-destructive/15 text-foreground"
          : "border-border focus:border-primary/60 focus:ring-2 focus:ring-primary/10 text-foreground"
      } ${className}`}
    />
  );
}

function CompanyProfileSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="border-b border-border/60 pb-5 flex justify-between items-start">
        <div className="space-y-2">
          <div className="h-8 w-56 bg-muted/60 rounded-lg" />
          <div className="h-4 w-96 bg-muted/40 rounded-md" />
        </div>
        <div className="h-9 w-32 bg-muted/60 rounded-lg" />
      </div>

      {[1, 2, 3, 4].map((i) => (
        <div key={i} className="bg-card border border-border rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="size-5 bg-muted/60 rounded" />
            <div className="h-5 w-40 bg-muted/60 rounded" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="space-y-2">
              <div className="h-3 w-24 bg-muted/40 rounded" />
              <div className="h-9 w-full bg-muted/30 rounded-lg" />
            </div>
            <div className="space-y-2">
              <div className="h-3 w-28 bg-muted/40 rounded" />
              <div className="h-9 w-full bg-muted/30 rounded-lg" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
