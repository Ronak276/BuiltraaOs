import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  ShieldCheck, Plus, Upload, Trash2, FileText, Sparkles, Pencil, X, CalendarClock,
} from "lucide-react";
import { PaneHeader, SectionCard, EmptyState, Field } from "./shared";
import { confirm } from "@/components/confirm-dialog";
import { reviewCompliancePremiums } from "@/lib/compliance.functions";
import {
  COMPLIANCE_KINDS, kindLabel, statusOf, STATUS_LABEL, STATUS_CLASS, daysUntil,
  VERDICT_LABEL, VERDICT_CLASS, reviewIsStale, type ComplianceItem,
} from "@/lib/compliance";

const money = (n: number | null) =>
  n == null ? "—" : `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const shortDate = (d: string | null) =>
  d ? new Date(`${d}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";

type Draft = {
  id?: string;
  kind: string;
  label: string;
  carrier: string;
  policy_number: string;
  coverage_limit: string;
  annual_premium: string;
  effective_on: string;
  expires_on: string;
  notes: string;
};

const EMPTY_DRAFT: Draft = {
  kind: "general_liability", label: "", carrier: "", policy_number: "",
  coverage_limit: "", annual_premium: "", effective_on: "", expires_on: "", notes: "",
};

export function CompliancePane() {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const runReview = useServerFn(reviewCompliancePremiums);

  const { data: company } = useQuery({
    queryKey: ["company"],
    queryFn: async () => {
      const { data } = await supabase.from("companies").select("*").limit(1).maybeSingle();
      return data ?? null;
    },
  });

  const { data: items = [], isLoading } = useQuery({
    queryKey: ["compliance-items", company?.id],
    enabled: !!company?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_compliance_items")
        .select("*")
        .eq("company_id", company!.id)
        .order("expires_on", { ascending: true, nullsFirst: false });
      if (error) throw error;
      return (data ?? []) as unknown as ComplianceItem[];
    },
  });

  const counts = useMemo(() => {
    const c = { active: 0, expiring: 0, expired: 0, unknown: 0 };
    for (const i of items) c[statusOf(i)] += 1;
    return c;
  }, [items]);

  const totalPremium = items.reduce((s, i) => s + (Number(i.annual_premium) || 0), 0);
  const lastReviewed = items.map((i) => i.reviewed_at).filter(Boolean).sort().pop() ?? null;

  const invalidate = () => qc.invalidateQueries({ queryKey: ["compliance-items"] });

  const saveDraft = async () => {
    if (!company?.id || !draft) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const t = (v: string) => (v.trim() ? v.trim() : null);
    const n = (v: string) => {
      const parsed = Number(v.replace(/[^0-9.]/g, ""));
      return v.trim() && Number.isFinite(parsed) ? parsed : null;
    };
    const row = {
      company_id: company.id,
      owner_id: user.id,
      kind: draft.kind,
      label: t(draft.label),
      carrier: t(draft.carrier),
      policy_number: t(draft.policy_number),
      coverage_limit: n(draft.coverage_limit),
      annual_premium: n(draft.annual_premium),
      effective_on: t(draft.effective_on),
      expires_on: t(draft.expires_on),
      notes: t(draft.notes),
    };
    try {
      if (draft.id) {
        const { error } = await supabase.from("company_compliance_items").update(row as never).eq("id", draft.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("company_compliance_items").insert(row as never);
        if (error) throw error;
      }
      setDraft(null);
      invalidate();
      toast.success(draft.id ? "Policy updated" : "Policy added");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not save that policy");
    }
  };

  const remove = async (id: string) => {
    const ok = await confirm({
      title: "Remove this policy?",
      description: "The record and its uploaded certificate will be deleted. This can't be undone.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!ok) return;
    const item = items.find((i) => i.id === id);
    if (item?.storage_path) await supabase.storage.from("company-assets").remove([item.storage_path]);
    const { error } = await supabase.from("company_compliance_items").delete().eq("id", id);
    if (error) return toast.error(error.message);
    invalidate();
    toast.success("Policy removed");
  };

  const review = async () => {
    if (!company?.id) return;
    setReviewing(true);
    try {
      const res = await runReview({ data: { companyId: company.id } });
      invalidate();
      toast.success(`Foreman reviewed ${res.reviewed} ${res.reviewed === 1 ? "policy" : "policies"}`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "The review couldn't run");
    } finally { setReviewing(false); }
  };

  return (
    <div className="space-y-6">
      <PaneHeader
        icon={ShieldCheck}
        title="Licenses & Insurance"
        subtitle="Track every policy and license in one place. We'll flag anything close to expiring, and Foreman can check once a year whether you're paying a fair price."
        actions={
          <button
            onClick={() => setDraft({ ...EMPTY_DRAFT })}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm"
          >
            <Plus className="size-3.5" /> Add Policy
          </button>
        }
      />

      {/* Summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Active" value={String(counts.active)} />
        <Stat label="Expiring soon" value={String(counts.expiring + counts.expired)} tone={counts.expiring + counts.expired > 0 ? "warn" : undefined} />
        <Stat label="Annual premium" value={money(totalPremium || null)} />
        <Stat label="Last premium review" value={lastReviewed ? new Date(lastReviewed).toLocaleDateString("en-US") : "Never"} />
      </div>

      <SectionCard
        icon={Sparkles}
        title="Foreman premium check"
        description="Foreman compares each premium and coverage limit against typical market rates for your state and trade, and tells you where you may be overpaying or under-covered."
        actions={
          <button
            onClick={review}
            disabled={reviewing || items.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-border hover:bg-accent/60 text-xs font-display font-bold uppercase tracking-wider disabled:opacity-50"
          >
            <Sparkles className="size-3.5" /> {reviewing ? "Reviewing…" : "Review my premiums"}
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
          {[0, 1].map((i) => <div key={i} className="h-32 rounded-2xl bg-muted/40 animate-pulse" />)}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="No policies tracked yet"
          body="Add your general liability, workers' comp, builder's risk and license so we can watch the expiry dates for you."
          action={
            <button
              onClick={() => setDraft({ ...EMPTY_DRAFT })}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-primary text-primary-foreground text-xs font-display font-bold uppercase tracking-wider"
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
              onEdit={() => setDraft({
                id: item.id,
                kind: item.kind,
                label: item.label ?? "",
                carrier: item.carrier ?? "",
                policy_number: item.policy_number ?? "",
                coverage_limit: item.coverage_limit != null ? String(item.coverage_limit) : "",
                annual_premium: item.annual_premium != null ? String(item.annual_premium) : "",
                effective_on: item.effective_on ?? "",
                expires_on: item.expires_on ?? "",
                notes: item.notes ?? "",
              })}
              onDelete={() => remove(item.id)}
              onChanged={invalidate}
              companyId={company?.id}
            />
          ))}
        </div>
      )}

      {draft && (
        <PolicyDialog
          draft={draft}
          setDraft={setDraft}
          onSave={saveDraft}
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
      <p className={`font-display font-bold text-lg mt-1 ${tone === "warn" ? "text-amber-600" : "text-foreground"}`}>{value}</p>
    </div>
  );
}

function PolicyCard({
  item, onEdit, onDelete, onChanged, companyId,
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
    if (file.size > 15 * 1024 * 1024) return toast.error("File must be under 15MB");
    setBusy(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const ext = file.name.split(".").pop() || "pdf";
      const key = `${user.id}/${companyId}/compliance/${item.id}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from("company-assets").upload(key, file, { contentType: file.type });
      if (error) throw error;
      if (item.storage_path) await supabase.storage.from("company-assets").remove([item.storage_path]);
      const { error: dbErr } = await supabase
        .from("company_compliance_items")
        .update({ storage_path: key, file_name: file.name })
        .eq("id", item.id);
      if (dbErr) throw dbErr;
      onChanged();
      toast.success("Certificate uploaded");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally { setBusy(false); }
  };

  const openFile = async () => {
    if (!item.storage_path) return;
    const { data, error } = await supabase.storage
      .from("company-assets").createSignedUrl(item.storage_path, 300);
    if (error || !data?.signedUrl) return toast.error("Could not open that file");
    window.open(data.signedUrl, "_blank", "noopener");
  };

  return (
    <div className="bg-card border border-border rounded-2xl shadow-sm p-4 sm:p-5 space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="font-display font-bold text-base text-foreground">
              {item.label || kindLabel(item.kind)}
            </h4>
            <span className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full border ${STATUS_CLASS[status]}`}>
              {STATUS_LABEL[status]}
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {kindLabel(item.kind)}
            {item.carrier ? ` · ${item.carrier}` : ""}
            {item.policy_number ? ` · #${item.policy_number}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button onClick={onEdit} className="size-9 grid place-items-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent/60" aria-label="Edit policy">
            <Pencil className="size-4" />
          </button>
          <button onClick={onDelete} className="size-9 grid place-items-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-accent/60" aria-label="Remove policy">
            <Trash2 className="size-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
        <Cell label="Coverage limit" value={money(item.coverage_limit)} />
        <Cell label="Annual premium" value={money(item.annual_premium)} />
        <Cell label="Effective" value={shortDate(item.effective_on)} />
        <Cell label="Expires" value={shortDate(item.expires_on)} />
      </div>

      {status === "expiring" && days != null && (
        <p className="flex items-center gap-2 text-xs text-amber-600 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
          <CalendarClock className="size-3.5 shrink-0" />
          Renews in {days} {days === 1 ? "day" : "days"} — line up the renewal now so coverage never lapses.
        </p>
      )}
      {status === "expired" && (
        <p className="flex items-center gap-2 text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2">
          <CalendarClock className="size-3.5 shrink-0" />
          This has expired. Upload the renewed certificate to stay compliant.
        </p>
      )}

      {item.review && (
        <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Sparkles className="size-3.5 text-primary" />
            <span className="text-xs font-display font-bold text-foreground">Foreman's take</span>
            <span className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full border ${VERDICT_CLASS[item.review.verdict]}`}>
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
            <p className="text-xs text-muted-foreground">Typical range: {item.review.market_range}</p>
          )}
          {item.review.ask_your_broker?.length > 0 && (
            <ul className="text-xs text-muted-foreground list-disc pl-4 space-y-0.5">
              {item.review.ask_your_broker.map((q, i) => <li key={i}>{q}</li>)}
            </ul>
          )}
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-border/60">
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,image/*"
          hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }}
        />
        {item.storage_path ? (
          <button onClick={openFile} className="inline-flex items-center gap-1.5 mt-3 px-3 py-1.5 rounded-lg border border-border hover:bg-accent/60 text-xs">
            <FileText className="size-3.5" /> {item.file_name || "View certificate"}
          </button>
        ) : (
          <span className="text-xs text-muted-foreground mt-3">No certificate on file</span>
        )}
        <button
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 mt-3 px-3 py-1.5 rounded-lg text-xs text-muted-foreground hover:text-foreground hover:bg-accent/60 disabled:opacity-60"
        >
          <Upload className="size-3.5" /> {busy ? "Uploading…" : item.storage_path ? "Replace" : "Upload certificate"}
        </button>
      </div>
    </div>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{label}</p>
      <p className="font-display font-bold text-sm text-foreground mt-0.5">{value}</p>
    </div>
  );
}

function PolicyDialog({
  draft, setDraft, onSave, onClose,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  onSave: () => void;
  onClose: () => void;
}) {
  const set = <K extends keyof Draft>(k: K, v: string) => setDraft({ ...draft, [k]: v });
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div className="absolute inset-0 bg-foreground/40 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="relative w-full max-w-lg max-h-[85vh] overflow-y-auto bg-card border border-border rounded-2xl shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border/60 sticky top-0 bg-card">
          <h3 className="font-display font-bold text-base">{draft.id ? "Edit policy" : "Add policy"}</h3>
          <button onClick={onClose} className="size-9 grid place-items-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent/60" aria-label="Close">
            <X className="size-4" />
          </button>
        </div>
        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Type">
            <select
              value={draft.kind}
              onChange={(e) => set("kind", e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60"
            >
              {COMPLIANCE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </select>
          </Field>
          <Field label="Name" hint="Optional — defaults to the type.">
            <In value={draft.label} onChange={(e) => set("label", e.target.value)} />
          </Field>
          <Field label="Carrier / Issuer">
            <In value={draft.carrier} onChange={(e) => set("carrier", e.target.value)} />
          </Field>
          <Field label="Policy / License Number">
            <In value={draft.policy_number} onChange={(e) => set("policy_number", e.target.value)} />
          </Field>
          <Field label="Coverage Limit">
            <In value={draft.coverage_limit} onChange={(e) => set("coverage_limit", e.target.value)} placeholder="1,000,000" inputMode="numeric" />
          </Field>
          <Field label="Annual Premium">
            <In value={draft.annual_premium} onChange={(e) => set("annual_premium", e.target.value)} placeholder="6,500" inputMode="numeric" />
          </Field>
          <Field label="Effective Date">
            <In type="date" value={draft.effective_on} onChange={(e) => set("effective_on", e.target.value)} />
          </Field>
          <Field label="Expiry Date" hint="We'll warn you 60 days out.">
            <In type="date" value={draft.expires_on} onChange={(e) => set("expires_on", e.target.value)} />
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <textarea
              value={draft.notes}
              onChange={(e) => set("notes", e.target.value)}
              rows={2}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 resize-none"
            />
          </Field>
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-border/60 sticky bottom-0 bg-card">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider text-muted-foreground hover:bg-accent/60">
            Cancel
          </button>
          <button onClick={onSave} className="px-5 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider">
            {draft.id ? "Save changes" : "Add policy"}
          </button>
        </div>
      </div>
    </div>
  );
}

function In(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10"
    />
  );
}
