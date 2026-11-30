import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Compass,
  FileBadge,
  MapPin,
  Mountain,
  Plus,
  ShieldCheck,
  Sprout,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/marketplace/onboard")({
  head: () => ({
    meta: [
      { title: "List your business — Vendor onboarding" },
      {
        name: "description",
        content:
          "Set up your vendor listing on the Builtraa marketplace: business info, service category, coverage area, and credentials.",
      },
    ],
  }),
  component: VendorOnboardPage,
});

type Category = "survey" | "geotech" | "environmental";

const CATEGORIES: {
  key: Category;
  label: string;
  blurb: string;
  Icon: typeof Compass;
  tone: string;
}[] = [
  {
    key: "survey",
    label: "Survey",
    blurb: "Boundary, topographic, ALTA, and construction staking.",
    Icon: Compass,
    tone: "bg-sky-500/10 text-sky-700 dark:text-sky-300 ring-sky-500/30",
  },
  {
    key: "geotech",
    label: "Geotechnical",
    blurb: "Soil borings, percolation, and foundation recommendations.",
    Icon: Mountain,
    tone: "bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-amber-500/30",
  },
  {
    key: "environmental",
    label: "Environmental",
    blurb: "Phase I / II ESAs, wetlands, and stormwater review.",
    Icon: Sprout,
    tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-emerald-500/30",
  },
];

type Credential = {
  id: string;
  type: string;
  number: string;
  state: string;
  expires: string;
};

type Draft = {
  // Business info
  businessName: string;
  legalName: string;
  website: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  headline: string;
  about: string;

  // Category & offering
  category: Category | "";
  services: string[];
  priceModel: "flat" | "hourly" | "per_sf" | "";
  basePrice: string;
  turnaroundDays: string;

  // Service area
  hqCity: string;
  hqState: string;
  serviceRadiusMi: string;
  statesCovered: string[];
  travelsNationwide: boolean;

  // Credentials
  yearsInBusiness: string;
  insured: boolean;
  bonded: boolean;
  credentials: Credential[];
  agreeTerms: boolean;
};

const EMPTY_DRAFT: Draft = {
  businessName: "",
  legalName: "",
  website: "",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
  headline: "",
  about: "",
  category: "",
  services: [],
  priceModel: "",
  basePrice: "",
  turnaroundDays: "",
  hqCity: "",
  hqState: "",
  serviceRadiusMi: "",
  statesCovered: [],
  travelsNationwide: false,
  yearsInBusiness: "",
  insured: false,
  bonded: false,
  credentials: [],
  agreeTerms: false,
};

const SERVICE_SUGGESTIONS: Record<Category, string[]> = {
  survey: ["Boundary survey", "Topographic survey", "ALTA/NSPS", "Construction staking", "As-built"],
  geotech: ["Soil borings", "Percolation test", "Foundation report", "Slope stability"],
  environmental: ["Phase I ESA", "Phase II ESA", "Wetlands delineation", "Stormwater plan"],
};

const STATES = [
  "AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD",
  "MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC",
  "SD","TN","TX","UT","VT","VA","WA","WV","WI","WY",
];

const STEPS = [
  { key: "business", label: "Business", Icon: Building2 },
  { key: "category", label: "Category", Icon: Compass },
  { key: "area", label: "Service area", Icon: MapPin },
  { key: "credentials", label: "Credentials", Icon: ShieldCheck },
  { key: "review", label: "Review", Icon: CheckCircle2 },
] as const;

type StepKey = (typeof STEPS)[number]["key"];

function VendorOnboardPage() {
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [stepIdx, setStepIdx] = useState(0);
  const [documents, setDocuments] = useState<Partial<Record<"w9" | "coi" | "license", File>>>({});
  const [uploaded, setUploaded] = useState<Array<"w9" | "coi" | "license">>([]);
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [draftKey, setDraftKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => {
      if (!data.user) return;
      const key = `marketplace-listing-draft:${data.user.id}`;
      setDraftKey(key);
      try {
        const saved = JSON.parse(localStorage.getItem(key) || "null");
        if (saved) {
          setDraft({ ...EMPTY_DRAFT, ...saved.draft });
          setVendorId(saved.vendorId ?? null);
          setUploaded(saved.uploaded ?? []);
        }
      } catch { /* A damaged local draft can be re-entered. */ }
    });
  }, []);

  function saveDraft(id = vendorId, done = uploaded) {
    if (draftKey) localStorage.setItem(draftKey, JSON.stringify({ draft, vendorId: id, uploaded: done }));
  }

  async function submitListing() {
    if (!draft.businessName.trim() || !draft.contactEmail.trim() || !draft.category || !draft.agreeTerms) {
      toast.error("Complete the business name, email, category and agreement first.");
      return;
    }
    if (["w9", "coi"].some((type) => !documents[type as "w9" | "coi"] && !uploaded.includes(type as "w9" | "coi"))) {
      toast.error("Attach your W-9 and current COI in Credentials.");
      return;
    }
    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sign in to submit your listing.");
      const authorization = { Authorization: `Bearer ${session.access_token}` };
      const save = async (body: object) => {
        const response = await fetch("/api/vendor-save", { method: "POST", headers: { ...authorization, "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Listing could not be saved.");
        return result;
      };
      const patch = {
        name: draft.businessName.trim(), legal_name: draft.legalName.trim(), category: draft.category,
        contact_name: draft.contactName.trim(), email: draft.contactEmail.trim(), phone: draft.contactPhone.trim(),
        city: draft.hqCity, state: draft.hqState, website: draft.website.trim(),
        service_area: draft.travelsNationwide ? "Nationwide" : draft.statesCovered.join(", ") || (draft.serviceRadiusMi ? `${draft.serviceRadiusMi} mi from ${draft.hqCity}` : ""),
        notes: draft.about, marketplace_application: draft,
      };
      let id = vendorId;
      const done = [...uploaded];
      if (!id) {
        const created = await save({ action: "create", patch });
        id = created.vendor?.id;
        if (!id) throw new Error("Vendor record could not be created.");
        setVendorId(id);
        saveDraft(id, done);
      } else {
        await save({ action: "update", id, patch });
      }
      for (const type of ["w9", "coi", "license"] as const) {
        const file = documents[type];
        if (!file) continue;
        const form = new FormData();
        form.set("file", file);
        form.set("vendorId", id!);
        form.set("docType", type);
        const response = await fetch("/api/vendor-upload", { method: "POST", headers: authorization, body: form });
        const result = await response.json();
        if (!response.ok || result.documentStatus !== "valid") {
          throw new Error(result.rejectionReason || result.error || `The ${type.toUpperCase()} could not be verified. Upload a current document.`);
        }
        if (!done.includes(type)) done.push(type);
        setUploaded([...done]);
        setDocuments((previous) => ({ ...previous, [type]: undefined }));
        saveDraft(id, done);
      }
      await save({ action: "marketplace_submit", id });
      if (draftKey) localStorage.removeItem(draftKey);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["marketplace", "vendors"] }),
        qc.invalidateQueries({ queryKey: ["company-vendors"] }),
      ]);
      toast.success("Your business is listed in Marketplace.");
      await navigate({ to: "/marketplace" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Listing could not be submitted.");
    } finally { setSaving(false); }
  }

  const step = STEPS[stepIdx].key;

  const update = <K extends keyof Draft>(k: K, v: Draft[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  const completion = useMemo(() => stepCompletion(draft), [draft]);
  const overallPct = Math.round(
    (Object.values(completion).filter(Boolean).length / STEPS.length) * 100,
  );

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 md:py-12">
      {/* Header */}
      <div className="mb-8 flex items-start justify-between gap-4">
        <div>
          <Link
            to="/marketplace"
            className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to marketplace
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
            List your business on Builtraa
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
            Show up in front of developers actively scoping projects. It takes about 5 minutes —
            you can save and finish later.
          </p>
        </div>
        <Badge variant="outline" className="hidden shrink-0 md:inline-flex">
          Draft · {overallPct}%
        </Badge>
      </div>

      {/* Stepper */}
      <div className="mb-8 rounded-xl border bg-card p-3 md:p-4">
        <ol className="flex items-center gap-2 overflow-x-auto">
          {STEPS.map((s, i) => {
            const done = completion[s.key];
            const active = i === stepIdx;
            return (
              <li key={s.key} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStepIdx(i)}
                  className={cn(
                    "flex shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors",
                    active
                      ? "border-primary bg-primary/5 text-foreground"
                      : done
                        ? "border-emerald-500/30 bg-emerald-500/5 text-foreground"
                        : "border-border/60 bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium",
                      active
                        ? "bg-primary text-primary-foreground"
                        : done
                          ? "bg-emerald-500 text-white"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    {done && !active ? <Check className="h-3.5 w-3.5" /> : i + 1}
                  </span>
                  <span className="whitespace-nowrap">{s.label}</span>
                </button>
                {i < STEPS.length - 1 && (
                  <span className="hidden h-px w-6 shrink-0 bg-border md:block" />
                )}
              </li>
            );
          })}
        </ol>
      </div>

      {/* Step body */}
      <div className="rounded-2xl border bg-card p-5 md:p-8">
        {step === "business" && (
          <BusinessStep draft={draft} update={update} />
        )}
        {step === "category" && (
          <CategoryStep draft={draft} update={update} />
        )}
        {step === "area" && <AreaStep draft={draft} update={update} />}
        {step === "credentials" && (
          <>
            <CredentialsStep draft={draft} update={update} />
            <div className="mt-4 space-y-3 rounded-lg border border-border p-4">
              <h3 className="font-semibold">Upload verification documents</h3>
              {([["w9", "W-9 form"], ["coi", "Current certificate of insurance"], ["license", "Contractor license (if required)"]] as const).map(([type, label]) => (
                <label key={type} className="block space-y-1 text-sm">
                  {label}{uploaded.includes(type) && " · Verified"}
                  <Input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" disabled={saving}
                    onChange={(event) => setDocuments((previous) => ({ ...previous, [type]: event.target.files?.[0] }))} />
                  {documents[type] && <span className="block text-muted-foreground">{documents[type]?.name}</span>}
                </label>
              ))}
            </div>
          </>
        )}
        {step === "review" && (
          <ReviewStep draft={draft} completion={completion} update={update} />
        )}

        {/* Nav */}
        <div className="mt-8 flex items-center justify-between border-t pt-5">
          <Button
            variant="ghost"
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            disabled={stepIdx === 0}
          >
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Back
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="outline" type="button" disabled={!draftKey || saving} onClick={() => { saveDraft(); toast.success("Draft saved on this device."); }}>
              Save draft
            </Button>
            {stepIdx < STEPS.length - 1 ? (
              <Button onClick={() => setStepIdx((i) => Math.min(STEPS.length - 1, i + 1))}>
                Continue
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            ) : (
              <Button disabled={!draft.agreeTerms || saving} onClick={() => void submitListing()}>
                {saving ? "Verifying documents…" : "Submit listing"}
                <CheckCircle2 className="ml-1.5 h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------- Steps ---------------------------------- */

function SectionHeader({ title, blurb }: { title: string; blurb: string }) {
  return (
    <div className="mb-6">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{blurb}</p>
    </div>
  );
}

function BusinessStep({
  draft,
  update,
}: {
  draft: Draft;
  update: <K extends keyof Draft>(k: K, v: Draft[K]) => void;
}) {
  return (
    <div>
      <SectionHeader
        title="Tell us about your business"
        blurb="This is how developers will see you in search results and on your profile."
      />
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Business name" required>
          <Input
            value={draft.businessName}
            onChange={(e) => update("businessName", e.target.value)}
            placeholder="e.g. Cardinal Land Surveying"
          />
        </Field>
        <Field label="Legal entity name">
          <Input
            value={draft.legalName}
            onChange={(e) => update("legalName", e.target.value)}
            placeholder="Cardinal Land Surveying, LLC"
          />
        </Field>
        <Field label="Website">
          <Input
            value={draft.website}
            onChange={(e) => update("website", e.target.value)}
            placeholder="https://"
          />
        </Field>
        <Field label="Primary contact">
          <Input
            value={draft.contactName}
            onChange={(e) => update("contactName", e.target.value)}
            placeholder="Full name"
          />
        </Field>
        <Field label="Contact email" required>
          <Input
            type="email"
            value={draft.contactEmail}
            onChange={(e) => update("contactEmail", e.target.value)}
            placeholder="you@company.com"
          />
        </Field>
        <Field label="Contact phone">
          <Input
            value={draft.contactPhone}
            onChange={(e) => update("contactPhone", e.target.value)}
            placeholder="(555) 555-0100"
          />
        </Field>
        <Field label="Headline" hint="One line — shown on your card" className="md:col-span-2">
          <Input
            value={draft.headline}
            onChange={(e) => update("headline", e.target.value)}
            placeholder="Fast boundary + topo surveys for small residential builders."
            maxLength={120}
          />
        </Field>
        <Field label="About" hint="A short intro for your profile page" className="md:col-span-2">
          <Textarea
            value={draft.about}
            onChange={(e) => update("about", e.target.value)}
            rows={4}
            placeholder="Who you are, who you serve, and what makes you a good fit."
            maxLength={1000}
          />
        </Field>

        <Field label="Logo" className="md:col-span-2">
          <button
            type="button"
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border/70 bg-muted/30 px-4 py-8 text-sm text-muted-foreground hover:bg-muted/50"
          >
            <Upload className="h-4 w-4" />
            Drop a PNG or SVG, or click to upload
          </button>
        </Field>
      </div>
    </div>
  );
}

function CategoryStep({
  draft,
  update,
}: {
  draft: Draft;
  update: <K extends keyof Draft>(k: K, v: Draft[K]) => void;
}) {
  const suggestions = draft.category ? SERVICE_SUGGESTIONS[draft.category] : [];
  const [newService, setNewService] = useState("");

  const toggleService = (name: string) => {
    if (draft.services.includes(name)) {
      update(
        "services",
        draft.services.filter((s) => s !== name),
      );
    } else {
      update("services", [...draft.services, name]);
    }
  };

  return (
    <div>
      <SectionHeader
        title="What kind of work do you do?"
        blurb="Pick a primary category and list the specific services you offer."
      />

      <div className="grid gap-3 sm:grid-cols-3">
        {CATEGORIES.map((c) => {
          const selected = draft.category === c.key;
          return (
            <button
              type="button"
              key={c.key}
              onClick={() => update("category", c.key)}
              className={cn(
                "flex flex-col items-start rounded-xl border p-4 text-left transition-colors",
                selected
                  ? "border-primary bg-primary/5 ring-1 ring-primary"
                  : "border-border/60 hover:border-border",
              )}
            >
              <span
                className={cn(
                  "mb-3 flex h-10 w-10 items-center justify-center rounded-lg ring-1",
                  c.tone,
                )}
              >
                <c.Icon className="h-5 w-5" />
              </span>
              <span className="font-medium">{c.label}</span>
              <span className="mt-1 text-xs text-muted-foreground">{c.blurb}</span>
            </button>
          );
        })}
      </div>

      {draft.category && (
        <>
          <div className="mt-8">
            <Label className="mb-2 block text-sm">Services offered</Label>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => {
                const active = draft.services.includes(s);
                return (
                  <button
                    type="button"
                    key={s}
                    onClick={() => toggleService(s)}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-xs transition-colors",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border/60 bg-background hover:border-border",
                    )}
                  >
                    {active && <Check className="mr-1 inline h-3 w-3" />}
                    {s}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex gap-2">
              <Input
                value={newService}
                onChange={(e) => setNewService(e.target.value)}
                placeholder="Add a custom service"
                className="max-w-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const v = newService.trim();
                  if (v && !draft.services.includes(v)) {
                    update("services", [...draft.services, v]);
                    setNewService("");
                  }
                }}
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Add
              </Button>
            </div>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-3">
            <Field label="Pricing model">
              <Select
                value={draft.priceModel || undefined}
                onValueChange={(v) => update("priceModel", v as Draft["priceModel"])}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select model" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="flat">Flat fee</SelectItem>
                  <SelectItem value="hourly">Hourly</SelectItem>
                  <SelectItem value="per_sf">Per square foot</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Starting price (USD)">
              <Input
                inputMode="numeric"
                value={draft.basePrice}
                onChange={(e) => update("basePrice", e.target.value.replace(/[^\d.]/g, ""))}
                placeholder="1500"
              />
            </Field>
            <Field label="Typical turnaround (days)">
              <Input
                inputMode="numeric"
                value={draft.turnaroundDays}
                onChange={(e) => update("turnaroundDays", e.target.value.replace(/\D/g, ""))}
                placeholder="10"
              />
            </Field>
          </div>
        </>
      )}
    </div>
  );
}

function AreaStep({
  draft,
  update,
}: {
  draft: Draft;
  update: <K extends keyof Draft>(k: K, v: Draft[K]) => void;
}) {
  const toggleState = (s: string) => {
    if (draft.statesCovered.includes(s)) {
      update("statesCovered", draft.statesCovered.filter((x) => x !== s));
    } else {
      update("statesCovered", [...draft.statesCovered, s]);
    }
  };

  return (
    <div>
      <SectionHeader
        title="Where do you work?"
        blurb="Set your home base and the areas you'll travel to."
      />

      <div className="grid gap-5 md:grid-cols-3">
        <Field label="Headquarters city" className="md:col-span-2">
          <Input
            value={draft.hqCity}
            onChange={(e) => update("hqCity", e.target.value)}
            placeholder="Nashville"
          />
        </Field>
        <Field label="State">
          <Select value={draft.hqState || undefined} onValueChange={(v) => update("hqState", v)}>
            <SelectTrigger>
              <SelectValue placeholder="State" />
            </SelectTrigger>
            <SelectContent>
              {STATES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field label="Service radius (miles)" hint="From your HQ">
          <Input
            inputMode="numeric"
            value={draft.serviceRadiusMi}
            onChange={(e) => update("serviceRadiusMi", e.target.value.replace(/\D/g, ""))}
            placeholder="60"
            disabled={draft.travelsNationwide}
          />
        </Field>

        <div className="flex items-center gap-2 md:col-span-2 md:pt-6">
          <Checkbox
            id="nationwide"
            checked={draft.travelsNationwide}
            onCheckedChange={(v) => update("travelsNationwide", Boolean(v))}
          />
          <Label htmlFor="nationwide" className="text-sm font-normal">
            We travel nationwide for the right project
          </Label>
        </div>
      </div>

      <div className="mt-8">
        <Label className="mb-2 block text-sm">
          States covered
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            ({draft.statesCovered.length} selected)
          </span>
        </Label>
        <div className="grid grid-cols-6 gap-1.5 rounded-lg border p-3 sm:grid-cols-10">
          {STATES.map((s) => {
            const active = draft.statesCovered.includes(s);
            return (
              <button
                type="button"
                key={s}
                onClick={() => toggleState(s)}
                className={cn(
                  "rounded-md border py-1.5 text-xs transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-transparent bg-muted/40 text-muted-foreground hover:bg-muted",
                )}
              >
                {s}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function CredentialsStep({
  draft,
  update,
}: {
  draft: Draft;
  update: <K extends keyof Draft>(k: K, v: Draft[K]) => void;
}) {
  const addCredential = () => {
    update("credentials", [
      ...draft.credentials,
      { id: crypto.randomUUID(), type: "", number: "", state: "", expires: "" },
    ]);
  };
  const updateCred = (id: string, patch: Partial<Credential>) => {
    update(
      "credentials",
      draft.credentials.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    );
  };
  const removeCred = (id: string) => {
    update("credentials", draft.credentials.filter((c) => c.id !== id));
  };

  return (
    <div>
      <SectionHeader
        title="Credentials & coverage"
        blurb="Verified licenses build trust and unlock priority placement."
      />

      <div className="grid gap-5 md:grid-cols-3">
        <Field label="Years in business">
          <Input
            inputMode="numeric"
            value={draft.yearsInBusiness}
            onChange={(e) => update("yearsInBusiness", e.target.value.replace(/\D/g, ""))}
            placeholder="8"
          />
        </Field>
        <div className="flex items-center gap-2 md:pt-6">
          <Checkbox
            id="insured"
            checked={draft.insured}
            onCheckedChange={(v) => update("insured", Boolean(v))}
          />
          <Label htmlFor="insured" className="text-sm font-normal">
            General liability insured
          </Label>
        </div>
        <div className="flex items-center gap-2 md:pt-6">
          <Checkbox
            id="bonded"
            checked={draft.bonded}
            onCheckedChange={(v) => update("bonded", Boolean(v))}
          />
          <Label htmlFor="bonded" className="text-sm font-normal">
            Bonded
          </Label>
        </div>
      </div>

      <div className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <Label className="text-sm">Licenses & certifications</Label>
          <Button type="button" variant="outline" size="sm" onClick={addCredential}>
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add credential
          </Button>
        </div>

        {draft.credentials.length === 0 ? (
          <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
            <FileBadge className="mx-auto mb-2 h-6 w-6 opacity-60" />
            No credentials added yet.
          </div>
        ) : (
          <div className="space-y-3">
            {draft.credentials.map((c) => (
              <div key={c.id} className="grid gap-3 rounded-lg border p-3 md:grid-cols-[1fr_1fr_100px_140px_auto]">
                <Input
                  value={c.type}
                  onChange={(e) => updateCred(c.id, { type: e.target.value })}
                  placeholder="License type (e.g. PLS, PE)"
                />
                <Input
                  value={c.number}
                  onChange={(e) => updateCred(c.id, { number: e.target.value })}
                  placeholder="License #"
                />
                <Select
                  value={c.state || undefined}
                  onValueChange={(v) => updateCred(c.id, { state: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="State" />
                  </SelectTrigger>
                  <SelectContent>
                    {STATES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  type="date"
                  value={c.expires}
                  onChange={(e) => updateCred(c.id, { expires: e.target.value })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => removeCred(c.id)}
                  aria-label="Remove credential"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border/70 bg-muted/30 px-4 py-6 text-sm text-muted-foreground hover:bg-muted/50"
        >
          <Upload className="h-4 w-4" />
          Upload insurance certificate (PDF)
        </button>
      </div>
    </div>
  );
}

function ReviewStep({
  draft,
  completion,
  update,
}: {
  draft: Draft;
  completion: Record<StepKey, boolean>;
  update: <K extends keyof Draft>(k: K, v: Draft[K]) => void;
}) {
  return (
    <div>
      <SectionHeader
        title="Review and submit"
        blurb="Double-check your listing. Our team reviews new vendors within 1–2 business days."
      />

      <div className="grid gap-4 md:grid-cols-2">
        <ReviewCard title="Business" ok={completion.business}>
          <ReviewRow label="Name" value={draft.businessName || "—"} />
          <ReviewRow label="Contact" value={draft.contactEmail || "—"} />
          <ReviewRow label="Headline" value={draft.headline || "—"} />
        </ReviewCard>
        <ReviewCard title="Category" ok={completion.category}>
          <ReviewRow
            label="Category"
            value={
              draft.category
                ? CATEGORIES.find((c) => c.key === draft.category)?.label ?? "—"
                : "—"
            }
          />
          <ReviewRow
            label="Services"
            value={draft.services.length ? draft.services.join(", ") : "—"}
          />
          <ReviewRow
            label="Pricing"
            value={
              draft.priceModel && draft.basePrice
                ? `${draft.priceModel} · $${draft.basePrice}`
                : "—"
            }
          />
        </ReviewCard>
        <ReviewCard title="Service area" ok={completion.area}>
          <ReviewRow
            label="HQ"
            value={[draft.hqCity, draft.hqState].filter(Boolean).join(", ") || "—"}
          />
          <ReviewRow
            label="Coverage"
            value={
              draft.travelsNationwide
                ? "Nationwide"
                : draft.statesCovered.length
                  ? `${draft.statesCovered.length} states`
                  : draft.serviceRadiusMi
                    ? `${draft.serviceRadiusMi} mi radius`
                    : "—"
            }
          />
        </ReviewCard>
        <ReviewCard title="Credentials" ok={completion.credentials}>
          <ReviewRow label="Years" value={draft.yearsInBusiness || "—"} />
          <ReviewRow
            label="Coverage"
            value={
              [draft.insured && "Insured", draft.bonded && "Bonded"]
                .filter(Boolean)
                .join(" · ") || "—"
            }
          />
          <ReviewRow
            label="Licenses"
            value={draft.credentials.length ? `${draft.credentials.length} on file` : "—"}
          />
        </ReviewCard>
      </div>

      <div className="mt-6 rounded-lg border bg-muted/30 p-4">
        <div className="flex items-start gap-2">
          <Checkbox
            id="terms"
            checked={draft.agreeTerms}
            onCheckedChange={(v) => update("agreeTerms", Boolean(v))}
          />
          <Label htmlFor="terms" className="text-sm font-normal leading-relaxed">
            I agree to the Builtraa Vendor Terms and confirm the information above is accurate.
          </Label>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------- Bits ---------------------------------- */

function Field({
  label,
  hint,
  required,
  className,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <Label className="mb-1.5 flex items-center gap-1 text-sm">
        {label}
        {required && <span className="text-destructive">*</span>}
      </Label>
      {children}
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function ReviewCard({
  title,
  ok,
  children,
}: {
  title: string;
  ok: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border bg-background p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="text-sm font-medium">{title}</div>
        {ok ? (
          <Badge variant="outline" className="border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
            <Check className="mr-1 h-3 w-3" /> Ready
          </Badge>
        ) : (
          <Badge variant="outline" className="border-amber-500/30 text-amber-700 dark:text-amber-300">
            Incomplete
          </Badge>
        )}
      </div>
      <div className="space-y-1.5 text-sm">{children}</div>
    </div>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}

/* ---------------------------- Completion -------------------------------- */

function stepCompletion(d: Draft): Record<StepKey, boolean> {
  return {
    business: Boolean(d.businessName && d.contactEmail),
    category: Boolean(d.category && d.services.length > 0),
    area: Boolean(
      d.hqCity && d.hqState && (d.travelsNationwide || d.statesCovered.length > 0 || d.serviceRadiusMi),
    ),
    credentials: Boolean(d.yearsInBusiness),
    review: Boolean(d.agreeTerms),
  };
}
