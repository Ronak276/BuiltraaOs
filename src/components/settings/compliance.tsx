import { getVendorAssignmentPolicy, saveVendorAssignmentPolicy } from "@/lib/vendor-assignment-policy.functions";
import { useMemo, useRef, useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  ShieldCheck, Plus, Upload, Trash2, FileText, Sparkles, Pencil, X,
  CalendarClock, Loader2, CheckCircle2, AlertTriangle, Building2, MapPin
} from "lucide-react";
import { PaneHeader, SectionCard, EmptyState, Field } from "./shared";
import { confirm } from "@/components/confirm-dialog";
import {
  reviewCompliancePremiums, getComplianceItems, saveComplianceItem, deleteComplianceItem
} from "@/lib/compliance.functions";
import { getCompanyProfile } from "@/lib/company-profile.functions";
import {
  COMPLIANCE_KINDS, kindLabel, statusOf, STATUS_LABEL, STATUS_CLASS, daysUntil,
  VERDICT_LABEL, VERDICT_CLASS, reviewIsStale, COMMON_CARRIERS, US_STATES,
  COVERAGE_PRESETS, type ComplianceItem,
} from "@/lib/compliance";

const money = (n: number | null) =>
  n == null ? "—" : `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

const shortDate = (d: string | null) =>
  d ? new Date(`${d}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";

function formatCurrencyString(val: string): string {
  const clean = val.replace(/[^0-9.]/g, "");
  if (!clean) return "";
  const num = parseFloat(clean);
  if (Number.isNaN(num)) return val;
  return `$${num.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

function parseCurrencyNumber(val: string): number | null {
  const clean = val.replace(/[^0-9.]/g, "");
  if (!clean) return null;
  const num = parseFloat(clean);
  return Number.isFinite(num) ? num : null;
}

type Draft = {
  id?: string;
  kind: string;
  title: string;
  issuer: string;
  identifier: string;
  state: string;
  coverage_amount: string;
  annual_premium: string;
  effective_date: string;
  expires_on: string;
  notes: string;
};

const EMPTY_DRAFT: Draft = {
  kind: "general_liability",
  title: "General Liability",
  issuer: "",
  identifier: "",
  state: "",
  coverage_amount: "",
  annual_premium: "",
  effective_date: "",
  expires_on: "",
  notes: "",
};

export function CompliancePane() {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reviewing, setReviewing] = useState(false);

  const fetchProfileFn = useServerFn(getCompanyProfile);
  const fetchItemsFn = useServerFn(getComplianceItems);
  const saveItemFn = useServerFn(saveComplianceItem);
  const deleteItemFn = useServerFn(deleteComplianceItem);
  const runReviewFn = useServerFn(reviewCompliancePremiums);

  // 1. Fetch active company
  const { data: profileData, isLoading: profileLoading } = useQuery({
    queryKey: ["company-profile"],
    queryFn: async () => {
      try {
        return await fetchProfileFn();
      } catch {
        // Fallback to client query
        const { data: { user } } = await supabase.auth.getUser();
        if (!user?.id) return { company: null, userId: "" };
        const { data } = await supabase.from("companies").select("*").eq("owner_id", user.id).limit(1).maybeSingle();
        return { company: data ?? null, userId: user.id };
      }
    },
  });

  const company = profileData?.company ?? null;
  const companyId = company?.id ?? null;
  const companyState = company?.state ?? "";
  const [savingAssignmentPolicy, setSavingAssignmentPolicy] = useState(false);
  const policyKey = ["vendor-assignment-policy", companyId];
  const assignmentPolicy = useQuery({
    queryKey: policyKey,
    retry: false,
    enabled: !!companyId,
    queryFn: () => getVendorAssignmentPolicy({ data: { companyId: companyId! } }),
  });

  async function changeAssignmentPolicy(mode: "warning_only" | "hard_stop") {
    if (!companyId) return;
    setSavingAssignmentPolicy(true);
    try {
      const result = await saveVendorAssignmentPolicy({ data: { companyId, mode } });
      qc.setQueryData(policyKey, result);
      toast.success("Vendor assignment policy saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Vendor assignment policy could not be saved.");
    } finally {
      setSavingAssignmentPolicy(false);
    }
  }

  // 2. Fetch compliance items
  const { data: complianceData, isLoading: itemsLoading } = useQuery({
    queryKey: ["compliance-items", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      try {
        const res = await fetchItemsFn({ data: { companyId: companyId! } });
        return res.items;
      } catch (err) {
        console.warn("[CompliancePane] Server fetch failed, using fallback:", err);
        const { data, error } = await supabase
          .from("company_compliance_items")
          .select("*")
          .eq("company_id", companyId!)
          .order("expires_on", { ascending: true, nullsFirst: false });
        if (error) throw error;
        return (data ?? []) as unknown as ComplianceItem[];
      }
    },
  });

  const items = complianceData ?? [];
  const isLoading = profileLoading || (itemsLoading && !!companyId);

  const counts = useMemo(() => {
    const c = { active: 0, expiring: 0, expired: 0, unknown: 0 };
    for (const i of items) c[statusOf(i)] += 1;
    return c;
  }, [items]);

  const totalPremium = items.reduce((s, i) => s + (Number(i.annual_premium) || 0), 0);
  const lastReviewed = items.map((i) => i.reviewed_at).filter(Boolean).sort().pop() ?? null;

  const invalidate = () => qc.invalidateQueries({ queryKey: ["compliance-items"] });

  const handleOpenAdd = () => {
    setDraft({
      ...EMPTY_DRAFT,
      state: companyState || "FL",
    });
  };

  const handleSaveDraft = async (savedItem: ComplianceItem) => {
    setDraft(null);
    invalidate();
  };

  const remove = async (id: string) => {
    const ok = await confirm({
      title: "Remove this policy?",
      description: "The record and its uploaded certificate will be permanently deleted. This cannot be undone.",
      confirmLabel: "Remove policy",
      destructive: true,
    });
    if (!ok) return;

    try {
      await deleteItemFn({ data: { id, companyId: companyId || undefined } });
      invalidate();
      toast.success("Policy removed");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not delete policy");
    }
  };

  const review = async () => {
    if (!companyId) return;
    setReviewing(true);
    try {
      const res = await runReviewFn({ data: { companyId } });
      invalidate();
      toast.success(`Foreman reviewed ${res.reviewed} ${res.reviewed === 1 ? "policy" : "policies"}`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "The review couldn't run");
    } finally {
      setReviewing(false);
    }
  };

  return (
    <div className="space-y-6">
      <PaneHeader
        icon={ShieldCheck}
        title="Licenses & Insurance"
        subtitle="Track every contractor license and insurance policy in one place. We'll monitor upcoming expiry dates and Foreman can check whether your premium is competitive."
        actions={
          <button
            onClick={handleOpenAdd}
            disabled={!companyId}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm disabled:opacity-50 transition-colors"
          >
            <Plus className="size-3.5" /> Add Policy
          </button>
        }
      />

      {companyId && (
        <section className="space-y-2 rounded-lg border border-border p-4">
          <label htmlFor="vendor-assignment-policy" className="block text-sm font-semibold">Schedule vendor compliance</label>
          <p id="vendor-assignment-policy-help" className="text-sm text-muted-foreground">
            Choose how your company handles schedule assignments when a vendor is missing a required document or has an expired credential.
          </p>
          <select
            id="vendor-assignment-policy"
            aria-describedby="vendor-assignment-policy-help"
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            value={assignmentPolicy.data?.mode ?? ""}
            disabled={savingAssignmentPolicy || !assignmentPolicy.data?.canEdit}
            onChange={(event) => void changeAssignmentPolicy(event.target.value === "hard_stop" ? "hard_stop" : "warning_only")}
          >
            {!assignmentPolicy.data && <option value="">{assignmentPolicy.isError ? "Policy unavailable" : "Loading policy…"}</option>}
            <option value="warning_only">Warning Only</option>
            <option value="hard_stop">Hard Stop</option>
          </select>
          {assignmentPolicy.isError && (
            <p role="alert" className="text-sm text-destructive">{assignmentPolicy.error.message}</p>
          )}
        </section>
      )}

      {/* Summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Active" value={String(counts.active)} />
        <Stat
          label="Expiring soon"
          value={String(counts.expiring + counts.expired)}
          tone={counts.expiring + counts.expired > 0 ? "warn" : undefined}
        />
        <Stat label="Annual premium" value={money(totalPremium || null)} />
        <Stat
          label="Last premium review"
          value={lastReviewed ? new Date(lastReviewed).toLocaleDateString("en-US") : "Never"}
        />
      </div>

      <SectionCard
        icon={Sparkles}
        title="Foreman premium check"
        description="Foreman compares each premium and coverage limit against typical market rates for your state and trade, and flags where you may be overpaying or under-covered."
        actions={
          <button
            onClick={review}
            disabled={reviewing || items.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-border hover:bg-accent/60 text-xs font-display font-bold uppercase tracking-wider disabled:opacity-50 transition-colors"
          >
            {reviewing ? (
              <>
                <Loader2 className="size-3.5 animate-spin text-primary" /> Reviewing…
              </>
            ) : (
              <>
                <Sparkles className="size-3.5 text-primary" /> Review my premiums
              </>
            )}
          </button>
        }
      >
        <p className="text-xs text-muted-foreground">
          {items.length === 0
            ? "Add a policy with its annual premium first."
            : reviewIsStale(lastReviewed)
              ? "It's been a year or more since the last check — worth running again."
              : "Your policies were reviewed within the last year."}
        </p>
      </SectionCard>

      {isLoading ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-muted/40 animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="No policies tracked yet"
          body="Add your general liability, workers' comp, builder's risk, or license so we can watch renewal dates and verify coverage."
          action={
            <button
              onClick={handleOpenAdd}
              disabled={!companyId}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider disabled:opacity-50"
            >
              <Plus className="size-3.5" /> Add Policy
            </button>
          }
        />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <PolicyCard
              key={item.id}
              item={item}
              onEdit={() =>
                setDraft({
                  id: item.id,
                  kind: item.kind,
                  title: item.title || item.label || "",
                  issuer: item.issuer || item.carrier || "",
                  identifier: item.identifier || item.policy_number || "",
                  state: item.state || companyState || "",
                  coverage_amount: item.coverage_amount || (item.coverage_limit ? `$${item.coverage_limit.toLocaleString()}` : ""),
                  annual_premium: item.annual_premium != null ? String(item.annual_premium) : "",
                  effective_date: item.effective_date || item.effective_on || "",
                  expires_on: item.expires_on || "",
                  notes: item.notes || "",
                })
              }
              onDelete={() => remove(item.id)}
              onChanged={invalidate}
              companyId={companyId || undefined}
            />
          ))}
        </div>
      )}

      {draft && (
        <PolicyDialog
          draft={draft}
          setDraft={setDraft}
          companyId={companyId}
          onSaved={handleSaveDraft}
          onClose={() => setDraft(null)}
        />
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warn" }) {
  return (
    <div className="bg-card border border-border rounded-xl px-4 py-3">
      <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{label}</p>
      <p className={`font-display font-bold text-lg mt-1 ${tone === "warn" ? "text-amber-600" : "text-foreground"}`}>
        {value}
      </p>
    </div>
  );
}

function PolicyCard({
  item,
  onEdit,
  onDelete,
  onChanged,
  companyId,
}: {
  item: ComplianceItem;
  onEdit: () => void;
  onDelete: () => void;
  onChanged: () => void;
  companyId?: string;
}) {
  const status = statusOf(item);
  const days = daysUntil(item.expires_on);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const upload = async (file: File) => {
    if (!companyId) return;
    if (file.size > 50 * 1024 * 1024) return toast.error("File must be under 50MB");
    setBusy(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const ext = file.name.split(".").pop() || "pdf";
      const key = `${user.id}/${companyId}/compliance/${item.id}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from("company-assets")
        .upload(key, file, { contentType: file.type });
      if (error) throw error;
      if (item.storage_path) {
        await supabase.storage.from("company-assets").remove([item.storage_path]);
      }
      const { error: dbErr } = await supabase
        .from("company_compliance_items")
        .update({ storage_path: key, file_name: file.name, file_size: file.size })
        .eq("id", item.id);
      if (dbErr) throw dbErr;
      onChanged();
      toast.success("Certificate uploaded");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  };

  const openFile = async () => {
    if (!item.storage_path) return;
    const { data, error } = await supabase.storage
      .from("company-assets")
      .createSignedUrl(item.storage_path, 300);
    if (error || !data?.signedUrl) return toast.error("Could not open that file");
    window.open(data.signedUrl, "_blank", "noopener");
  };

  const carrierName = item.issuer || item.carrier;
  const policyNum = item.identifier || item.policy_number;
  const monthlyEst = item.annual_premium ? Math.round(item.annual_premium / 12) : null;

  return (
    <div className="bg-card border border-border rounded-2xl shadow-sm p-4 sm:p-5 space-y-4 hover:border-border/80 transition-colors">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="font-display font-bold text-base text-foreground">
              {item.title || item.label || kindLabel(item.kind)}
            </h4>
            <span
              className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full border ${STATUS_CLASS[status]}`}
            >
              {STATUS_LABEL[status]}
            </span>
            {item.state && (
              <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border flex items-center gap-1">
                <MapPin className="size-2.5" />
                {item.state}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {kindLabel(item.kind)}
            {carrierName ? ` · ${carrierName}` : ""}
            {policyNum ? ` · #${policyNum}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={onEdit}
            className="size-9 grid place-items-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent/60 transition-colors"
            aria-label="Edit policy"
          >
            <Pencil className="size-4" />
          </button>
          <button
            onClick={onDelete}
            className="size-9 grid place-items-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-accent/60 transition-colors"
            aria-label="Remove policy"
          >
            <Trash2 className="size-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
        <Cell
          label="Coverage limit"
          value={item.coverage_amount || money(item.coverage_limit)}
        />
        <Cell
          label="Annual premium"
          value={money(item.annual_premium)}
          sub={monthlyEst ? `≈ $${monthlyEst.toLocaleString()}/mo` : undefined}
        />
        <Cell
          label="Effective"
          value={shortDate(item.effective_date || item.effective_on)}
        />
        <Cell
          label="Expires"
          value={shortDate(item.expires_on)}
          tone={status === "expired" ? "danger" : status === "expiring" ? "warn" : undefined}
        />
      </div>

      {status === "expiring" && days != null && (
        <p className="flex items-center gap-2 text-xs text-amber-600 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
          <CalendarClock className="size-3.5 shrink-0" />
          Renews in {days} {days === 1 ? "day" : "days"} — line up renewal to avoid coverage lapse.
        </p>
      )}
      {status === "expired" && (
        <p className="flex items-center gap-2 text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2">
          <AlertTriangle className="size-3.5 shrink-0" />
          This policy expired {days != null ? `${Math.abs(days)} days ago` : "recently"}. Upload the renewed certificate to stay compliant.
        </p>
      )}

      {item.review && (
        <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Sparkles className="size-3.5 text-primary" />
            <span className="text-xs font-display font-bold text-foreground">Foreman's take</span>
            <span
              className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full border ${VERDICT_CLASS[item.review.verdict]}`}
            >
              {VERDICT_LABEL[item.review.verdict]}
            </span>
            {item.reviewed_at && (
              <span className="text-[10px] text-muted-foreground">
                {new Date(item.reviewed_at).toLocaleDateString("en-US")}
              </span>
            )}
          </div>
          <p className="text-sm text-foreground">{item.review.headline}</p>
          <p className="text-xs text-muted-foreground leading-relaxed">{item.review.detail}</p>
          {item.review.market_range && (
            <p className="text-xs text-muted-foreground font-medium">Typical range: {item.review.market_range}</p>
          )}
          {item.review.ask_your_broker && item.review.ask_your_broker.length > 0 && (
            <ul className="text-xs text-muted-foreground list-disc pl-4 space-y-0.5">
              {item.review.ask_your_broker.map((q, i) => (
                <li key={i}>{q}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {item.notes && (
        <p className="text-xs text-muted-foreground bg-muted/30 rounded-lg px-3 py-2 italic border border-border/50">
          "{item.notes}"
        </p>
      )}

      <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-border/60">
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f);
            e.target.value = "";
          }}
        />
        {item.storage_path ? (
          <button
            onClick={openFile}
            className="inline-flex items-center gap-1.5 mt-2 px-3 py-1.5 rounded-lg border border-border hover:bg-accent/60 text-xs font-medium transition-colors"
          >
            <FileText className="size-3.5 text-primary" /> {item.file_name || "View certificate"}
          </button>
        ) : (
          <span className="text-xs text-muted-foreground mt-2">No certificate on file</span>
        )}
        <button
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 mt-2 px-3 py-1.5 rounded-lg text-xs text-muted-foreground hover:text-foreground hover:bg-accent/60 disabled:opacity-60 transition-colors"
        >
          <Upload className="size-3.5" />
          {busy ? "Uploading…" : item.storage_path ? "Replace certificate" : "Upload certificate"}
        </button>
      </div>
    </div>
  );
}

function Cell({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "warn" | "danger";
}) {
  const toneClass =
    tone === "danger"
      ? "text-destructive"
      : tone === "warn"
        ? "text-amber-600"
        : "text-foreground";

  return (
    <div>
      <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{label}</p>
      <p className={`font-display font-bold text-sm mt-0.5 ${toneClass}`}>{value}</p>
      {sub && <p className="text-[11px] text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  );
}

type FormErrors = {
  title?: string;
  annual_premium?: string;
  effective_date?: string;
  expires_on?: string;
};

function PolicyDialog({
  draft,
  setDraft,
  companyId,
  onSaved,
  onClose,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  companyId: string | null;
  onSaved: (item: ComplianceItem) => void;
  onClose: () => void;
}) {
  const [errors, setErrors] = useState<FormErrors>({});
  const [saving, setSaving] = useState(false);
  const saveItemFn = useServerFn(saveComplianceItem);

  const set = <K extends keyof Draft>(k: K, v: string) => {
    setDraft({ ...draft, [k]: v });
    if (errors[k as keyof FormErrors]) {
      setErrors((prev) => ({ ...prev, [k]: undefined }));
    }
  };

  // Group kinds
  const insuranceKinds = COMPLIANCE_KINDS.filter((k) => k.group === "Insurance");
  const licenseKinds = COMPLIANCE_KINDS.filter((k) => k.group === "Licenses & Bonds");
  const otherKinds = COMPLIANCE_KINDS.filter((k) => k.group === "Other");

  // Handle kind change
  const handleKindChange = (newKind: string) => {
    const prevDefaultTitle = kindLabel(draft.kind);
    const newDefaultTitle = kindLabel(newKind);
    const shouldUpdateTitle = !draft.title || draft.title.trim() === prevDefaultTitle;
    setDraft({
      ...draft,
      kind: newKind,
      title: shouldUpdateTitle ? newDefaultTitle : draft.title,
    });
  };

  // Quick preset shortcuts
  const handleSetCoverage = (amount: number) => {
    set("coverage_amount", `$${amount.toLocaleString("en-US")}`);
  };

  const handleSetOneYear = () => {
    const baseDate = draft.effective_date ? new Date(`${draft.effective_date}T00:00:00`) : new Date();
    baseDate.setFullYear(baseDate.getFullYear() + 1);
    const yyyy = baseDate.getFullYear();
    const mm = String(baseDate.getMonth() + 1).padStart(2, "0");
    const dd = String(baseDate.getDate()).padStart(2, "0");
    set("expires_on", `${yyyy}-${mm}-${dd}`);
  };

  const handleSetEffectiveToday = () => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, "0");
    const dd = String(today.getDate()).padStart(2, "0");
    set("effective_date", `${yyyy}-${mm}-${dd}`);
  };

  // Live monthly calculation
  const premiumNum = parseCurrencyNumber(draft.annual_premium);
  const monthlyCalc = premiumNum ? Math.round(premiumNum / 12) : null;

  // Validation
  const validate = (): boolean => {
    const errs: FormErrors = {};

    if (draft.title && draft.title.length > 120) {
      errs.title = "Name must be 120 characters or fewer";
    }

    if (draft.annual_premium) {
      const parsed = parseCurrencyNumber(draft.annual_premium);
      if (parsed == null || parsed < 0) {
        errs.annual_premium = "Enter a valid positive dollar amount";
      }
    }

    if (draft.effective_date && draft.expires_on) {
      if (new Date(draft.expires_on) < new Date(draft.effective_date)) {
        errs.expires_on = "Expiry date cannot be earlier than effective date";
      }
    }

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) {
      toast.error("Please resolve the form errors before saving");
      return;
    }

    setSaving(true);
    try {
      const titleToSave = draft.title.trim() || kindLabel(draft.kind);
      const premiumToSave = parseCurrencyNumber(draft.annual_premium);

      const res = await saveItemFn({
        data: {
          id: draft.id,
          companyId: companyId || undefined,
          kind: draft.kind,
          title: titleToSave,
          issuer: draft.issuer.trim() || null,
          identifier: draft.identifier.trim() || null,
          state: draft.state.trim() || null,
          coverage_amount: draft.coverage_amount.trim() || null,
          annual_premium: premiumToSave,
          effective_date: draft.effective_date || null,
          expires_on: draft.expires_on || null,
          notes: draft.notes.trim() || null,
        },
      });

      toast.success(draft.id ? "Policy updated successfully" : "Policy added successfully");
      onSaved(res.item);
    } catch (err: unknown) {
      console.error("[PolicyDialog] Save error:", err);
      toast.error(err instanceof Error ? err.message : "Could not save policy");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div
        className="absolute inset-0 bg-foreground/40 backdrop-blur-sm animate-in fade-in-50"
        onClick={onClose}
        aria-hidden
      />
      <div className="relative w-full max-w-xl max-h-[90vh] overflow-y-auto bg-card border border-border rounded-2xl shadow-2xl animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border/60 sticky top-0 bg-card z-10">
          <div className="flex items-center gap-2">
            <div className="size-8 rounded-lg bg-primary/10 text-primary grid place-items-center">
              <ShieldCheck className="size-4" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base text-foreground">
                {draft.id ? "Edit Policy" : "Add Policy or License"}
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Enter policy details, limits, and renewal dates
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="size-8 grid place-items-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent/60 transition-colors"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave}>
          <div className="p-5 space-y-4">
            {/* Datalist for common carriers */}
            <datalist id="common-carriers-list">
              {COMMON_CARRIERS.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Type Dropdown */}
              <Field label="Type">
                <select
                  value={draft.kind}
                  onChange={(e) => handleKindChange(e.target.value)}
                  className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10 font-medium cursor-pointer"
                >
                  <optgroup label="Insurance">
                    {insuranceKinds.map((k) => (
                      <option key={k.value} value={k.value}>
                        {k.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Licenses & Bonds">
                    {licenseKinds.map((k) => (
                      <option key={k.value} value={k.value}>
                        {k.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Other">
                    {otherKinds.map((k) => (
                      <option key={k.value} value={k.value}>
                        {k.label}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </Field>

              {/* Name / Title */}
              <Field
                label="Policy / License Name"
                hint="Defaults to the type name if empty"
                error={errors.title}
              >
                <In
                  value={draft.title}
                  onChange={(e) => set("title", e.target.value)}
                  placeholder={kindLabel(draft.kind)}
                />
              </Field>

              {/* Issuing State / Jurisdiction Dropdown */}
              <Field label="State / Jurisdiction" hint="Where this policy or license is registered">
                <select
                  value={draft.state}
                  onChange={(e) => set("state", e.target.value)}
                  className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10 cursor-pointer"
                >
                  <option value="">Select State / Jurisdiction...</option>
                  {US_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </Field>

              {/* Carrier / Issuer with Autocomplete Datalist */}
              <Field label="Carrier / Issuer" hint="Select or type insurer / agency">
                <In
                  list="common-carriers-list"
                  value={draft.issuer}
                  onChange={(e) => set("issuer", e.target.value)}
                  placeholder="e.g. Travelers, CNA, State Board"
                />
              </Field>

              {/* Policy Number */}
              <Field label="Policy / License Number">
                <In
                  value={draft.identifier}
                  onChange={(e) => set("identifier", e.target.value)}
                  placeholder="e.g. POL-984210 or CGC-152000"
                />
              </Field>

              {/* Annual Premium */}
              <Field
                label="Annual Premium ($)"
                hint={monthlyCalc ? `≈ $${monthlyCalc.toLocaleString()} / month` : "Total yearly cost"}
                error={errors.annual_premium}
              >
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-muted-foreground text-sm font-medium">
                    $
                  </span>
                  <In
                    type="text"
                    inputMode="numeric"
                    value={draft.annual_premium}
                    onChange={(e) => set("annual_premium", e.target.value)}
                    onBlur={(e) => {
                      const num = parseCurrencyNumber(e.target.value);
                      if (num != null) set("annual_premium", String(num));
                    }}
                    placeholder="6,500"
                    className="pl-7"
                  />
                </div>
              </Field>

              {/* Coverage Limit with Quick Presets */}
              <div className="sm:col-span-2 space-y-1.5">
                <Field
                  label="Coverage Limit"
                  hint="Per-occurrence or aggregate limit"
                >
                  <In
                    value={draft.coverage_amount}
                    onChange={(e) => set("coverage_amount", e.target.value)}
                    onBlur={(e) => {
                      if (e.target.value.trim()) {
                        set("coverage_amount", formatCurrencyString(e.target.value));
                      }
                    }}
                    placeholder="e.g. $1,000,000"
                  />
                </Field>
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  <span className="text-[10px] font-mono text-muted-foreground uppercase">
                    Quick Limits:
                  </span>
                  {COVERAGE_PRESETS.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => handleSetCoverage(p.value)}
                      className="text-[11px] font-medium px-2 py-0.5 rounded-md border border-border bg-muted/40 hover:bg-primary/10 hover:border-primary/40 hover:text-primary transition-colors"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Effective Date with Today shortcut */}
              <div>
                <Field label="Effective Date" error={errors.effective_date}>
                  <In
                    type="date"
                    value={draft.effective_date}
                    onChange={(e) => set("effective_date", e.target.value)}
                  />
                </Field>
                <button
                  type="button"
                  onClick={handleSetEffectiveToday}
                  className="text-[11px] text-primary hover:underline font-medium mt-1 inline-flex items-center gap-1"
                >
                  Set to Today
                </button>
              </div>

              {/* Expiry Date with +1 Year shortcut */}
              <div>
                <Field
                  label="Expiry Date"
                  hint="We'll notify you 60 days out"
                  error={errors.expires_on}
                >
                  <In
                    type="date"
                    value={draft.expires_on}
                    onChange={(e) => set("expires_on", e.target.value)}
                  />
                </Field>
                <button
                  type="button"
                  onClick={handleSetOneYear}
                  className="text-[11px] text-primary hover:underline font-medium mt-1 inline-flex items-center gap-1"
                >
                  +1 Year Renewal
                </button>
              </div>

              {/* Notes */}
              <Field
                label="Notes & Coverage Details"
                className="sm:col-span-2"
                hint="Deductibles, umbrella endorsements, agent contact info"
              >
                <textarea
                  value={draft.notes}
                  onChange={(e) => set("notes", e.target.value)}
                  rows={2}
                  placeholder="e.g. $5,000 deductible, includes completed operations endorsement. Agent: Mark (555-0199)"
                  className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10 resize-none"
                />
              </Field>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-border/60 sticky bottom-0 bg-card z-10">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider text-muted-foreground hover:bg-accent/60 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm disabled:opacity-50 transition-colors"
            >
              {saving ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  {draft.id ? "Saving changes…" : "Adding policy…"}
                </>
              ) : draft.id ? (
                "Save Changes"
              ) : (
                "Add Policy"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function In({
  className = "",
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10 transition-all ${className}`}
    />
  );
}
