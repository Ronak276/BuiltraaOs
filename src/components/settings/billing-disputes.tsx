import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, FileWarning, Loader2, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { EmptyState, SectionCard } from "@/components/settings/shared";
import {
  DISPUTE_REASONS,
  type DisputeRow,
  disputeFileUrl,
  loadDisputes,
  raiseDispute,
  uploadDisputeFile,
} from "@/lib/billing-account";
import { longDate, usd } from "@/lib/subscription-model";
import { SUPPORT } from "@/lib/subscription-plans";

const input =
  "w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30";
const label = "text-[10px] font-mono uppercase tracking-widest text-muted-foreground";

export type DisputeTarget = {
  label: string;
  amount: number;
  chargedOn?: string | null;
  invoiceId?: string | null;
  orderId?: string | null;
};

export function DisputeList({ userId }: { userId: string }) {
  const disputes = useQuery({ queryKey: ["billing-disputes", userId], queryFn: () => loadDisputes(userId) });
  const rows = disputes.data ?? [];

  if (disputes.isLoading) {
    return (
      <SectionCard title="Disputes" icon={FileWarning}>
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
          <Loader2 className="size-4 animate-spin" /> Loading…
        </div>
      </SectionCard>
    );
  }

  return (
    <SectionCard
      title="Disputes"
      description={`Raise a problem with any charge and we come back to you within ${SUPPORT.disputeWindow}.`}
      icon={FileWarning}
    >
      {rows.length === 0 ? (
        <EmptyState
          icon={FileWarning}
          title="No disputes"
          body="If a service wasn't what you paid for, use the Dispute link next to that charge in your billing history."
          compact
        />
      ) : (
        <div className="space-y-3">
          {rows.map((d: DisputeRow) => (
            <div key={d.id} className="p-4 rounded-xl border border-border bg-muted/20">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm">{d.charge_label}</div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {usd(Number(d.amount))} · raised {longDate(d.created_at)} · {d.reason}
                  </p>
                </div>
                <span
                  className={`text-[10px] font-mono uppercase tracking-widest px-2 py-0.5 rounded-full border ${
                    d.status === "resolved"
                      ? "text-emerald-700 bg-emerald-500/10 border-emerald-500/20"
                      : "text-accent-amber bg-accent-amber/10 border-accent-amber/30"
                  }`}
                >
                  {d.status === "resolved" ? "Resolved" : "Under review"}
                </span>
              </div>
              <p className="text-sm mt-2 whitespace-pre-line">{d.details}</p>
              {d.attachments.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-3">
                  {d.attachments.map((a) => (
                    <button
                      key={a.path}
                      onClick={async () => {
                        try {
                          window.open(await disputeFileUrl(a.path), "_blank");
                        } catch {
                          toast.error("We couldn't open that file.");
                        }
                      }}
                      className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
                    >
                      <Paperclip className="size-3.5" /> {a.name}
                    </button>
                  ))}
                </div>
              )}
              {d.status === "resolved" && d.resolution ? (
                <p className="text-xs mt-3 p-2 rounded-lg bg-background border border-border">{d.resolution}</p>
              ) : (
                <p className="text-xs text-muted-foreground mt-3 inline-flex items-center gap-1.5">
                  <Clock className="size-3.5" /> Answer due by {longDate(d.response_due_at)}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

export function DisputeDialog({
  userId,
  target,
  onClose,
}: {
  userId: string;
  target: DisputeTarget;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [reason, setReason] = useState<string>(DISPUTE_REASONS[0]);
  const [details, setDetails] = useState("");
  const [outcome, setOutcome] = useState("");
  const [files, setFiles] = useState<{ name: string; path: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  async function pick(list: FileList | null) {
    if (!list?.length) return;
    setUploading(true);
    try {
      const added = await Promise.all(Array.from(list).map((f) => uploadDisputeFile(userId, f)));
      setFiles((prev) => [...prev, ...added]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That file didn't upload.");
    } finally {
      setUploading(false);
    }
  }

  async function submit() {
    setSaving(true);
    try {
      await raiseDispute(userId, {
        charge_label: target.label,
        amount: target.amount,
        charged_on: target.chargedOn ?? null,
        reason,
        details,
        desired_outcome: outcome,
        invoice_id: target.invoiceId ?? null,
        order_id: target.orderId ?? null,
        attachments: files,
      });
      await qc.invalidateQueries({ queryKey: ["billing-disputes", userId] });
      toast.success(`Dispute received — we'll reply within ${SUPPORT.disputeWindow}.`);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "We couldn't file that dispute.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-foreground/40 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-background border border-border rounded-2xl shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div className="min-w-0">
            <h3 className="font-display font-bold">Dispute a charge</h3>
            <p className="text-xs text-muted-foreground truncate">
              {target.label} · {usd(target.amount)}
              {target.chargedOn ? ` · ${longDate(target.chargedOn)}` : ""}
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-muted-foreground hover:text-foreground">
            <X className="size-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <div className={label}>What went wrong?</div>
            <select className={`${input} mt-1`} value={reason} onChange={(e) => setReason(e.target.value)}>
              {DISPUTE_REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <div className={label}>Tell us what happened</div>
              <span className={`text-[10px] font-mono ${details.trim().length >= 15 ? "text-emerald-500" : details.trim().length > 0 ? "text-amber-500" : "text-muted-foreground"}`}>
                {details.trim().length}/15 min chars
              </span>
            </div>
            <textarea
              className={`${input} mt-1 min-h-[120px]`}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Dates, who you dealt with, what was promised and what you received."
            />
            {details.trim().length > 0 && details.trim().length < 15 && (
              <p className="text-[11px] text-amber-500 dark:text-amber-400 mt-1">
                Please enter at least 15 characters ({details.trim().length}/15)
              </p>
            )}
          </div>

          <div>
            <div className={label}>What would put it right? (optional)</div>
            <input
              className={`${input} mt-1`}
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              placeholder="Full refund, redo the work, partial credit…"
            />
          </div>

          <div>
            <div className={label}>Attach anything that helps (optional)</div>
            <label className="mt-1 flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-border text-sm text-muted-foreground cursor-pointer hover:border-primary/40 transition-colors">
              <Paperclip className="size-4" />
              {uploading ? "Uploading…" : "Photos, emails, documents"}
              <input type="file" multiple className="hidden" disabled={uploading} onChange={(e) => pick(e.target.files)} />
            </label>
            {files.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {files.map((f, idx) => (
                  <li key={f.path} className="text-xs text-muted-foreground flex items-center justify-between gap-1.5 p-2 rounded-lg bg-muted/40 border border-border">
                    <span className="flex items-center gap-1.5 truncate">
                      <Paperclip className="size-3.5 shrink-0 text-primary" />
                      <span className="truncate">{f.name}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-muted-foreground hover:text-destructive shrink-0 p-1 rounded hover:bg-destructive/10 transition-colors"
                      title="Remove attachment"
                    >
                      <X className="size-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="text-xs text-muted-foreground p-3 rounded-xl bg-muted/30 border border-border">
            A person on our client success team reviews every dispute and replies within{" "}
            {SUPPORT.disputeWindow} at {SUPPORT.email}.
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-border">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-border text-xs font-display font-bold uppercase tracking-wider hover:bg-muted/50 transition-colors"
          >
            Cancel
          </button>
          <button
            disabled={details.trim().length < 15 || saving || uploading}
            onClick={submit}
            className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-display font-bold uppercase tracking-wider disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-opacity"
          >
            {saving ? "Sending…" : "Submit dispute"}
          </button>
        </div>
      </div>
    </div>
  );
}
