import { useRef, useState, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { extractSettlementStatement } from "@/lib/acquisition.functions";
import type { SettlementExtraction, SettlementBucket } from "@/lib/acquisition.functions";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  Upload,
  Loader2,
  FileText,
  Download,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
  AlertTriangle,
} from "lucide-react";

const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(Number(n))
    ? "—"
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(
        Number(n),
      );

export const BUCKET_LABELS: Record<SettlementBucket, string> = {
  land_purchase: "Land purchase price",
  acquisition_fee: "Acquisition / closing costs",
  taxes: "Taxes & prorations",
  lender_fees: "Lender fees",
  insurance: "Insurance",
  commissions: "Broker commissions",
  credits: "Credits to buyer",
  other: "Other",
};

const BUCKET_ORDER: SettlementBucket[] = [
  "land_purchase",
  "acquisition_fee",
  "taxes",
  "lender_fees",
  "insurance",
  "commissions",
  "other",
  "credits",
];

export type SettlementAllocationSummary = Partial<Record<SettlementBucket, number>> & {
  total_buyer_cost?: number;
  cash_to_close?: number | null;
  closing_date?: string | null;
  document_type?: string;
};

export function SettlementStatementPanel({
  dealId,
  required,
  storagePath,
  fileName,
  docType,
  extractedAt,
  extraction,
  allocations,
}: {
  dealId: string;
  /** True once the deal has closed — the final ALTA/HUD is mandatory from that point. */
  required: boolean;
  storagePath: string | null;
  fileName: string | null;
  docType: string | null;
  extractedAt: string | null;
  extraction: SettlementExtraction | null;
  allocations: SettlementAllocationSummary | null;
}) {
  const qc = useQueryClient();
  const extractFn = useServerFn(extractSettlementStatement);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const have = !!storagePath && !!extractedAt;

  const upload = async (file: File) => {
    if (!file.type.includes("pdf") && !file.name.toLowerCase().endsWith(".pdf")) {
      toast.error("Upload the final closing statement as a PDF");
      return;
    }
    setBusy(true);
    try {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) throw new Error("Not signed in");
      const path = `${u.user.id}/${dealId}/closing/${Date.now()}-${file.name}`;
      const { error: upErr } = await supabase.storage
        .from("deal-files")
        .upload(path, file, { contentType: "application/pdf" });
      if (upErr) throw upErr;
      toast.message("Closing statement uploaded — Foreman is reading it…");
      await extractFn({ data: { dealId, storagePath: path, fileName: file.name } });
      toast.success("Closing costs extracted and allocated");
      qc.invalidateQueries({ queryKey: ["deal_acquisition", dealId] });
      qc.invalidateQueries({ queryKey: ["deal", dealId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not read that closing statement");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const download = async () => {
    if (!storagePath) return;
    const { data, error } = await supabase.storage.from("deal-files").createSignedUrl(storagePath, 60);
    if (error || !data) {
      toast.error(error?.message || "Could not get a download link");
      return;
    }
    window.open(data.signedUrl, "_blank");
  };

  const lines = useMemo(() => {
    const raw = extraction?.lines;
    if (Array.isArray(raw)) return raw;
    if (typeof raw === "string") {
      try {
        const p = JSON.parse(raw);
        return Array.isArray(p) ? p : [];
      } catch {
        return [];
      }
    }
    return [];
  }, [extraction?.lines]);

  const warnings = useMemo(() => {
    const raw = extraction?.warnings;
    if (Array.isArray(raw)) return raw;
    if (typeof raw === "string") {
      try {
        const p = JSON.parse(raw);
        return Array.isArray(p) ? p : [raw];
      } catch {
        return [raw];
      }
    }
    return [];
  }, [extraction?.warnings]);

  return (
    <div
      className={`rounded-lg border overflow-hidden ${
        have
          ? "border-emerald-500/40 bg-emerald-500/5"
          : required
          ? "border-red-500/40 bg-red-500/5"
          : "border-border bg-card"
      }`}
    >
      <div className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap border-b border-border/60">
        <div className="flex items-center gap-2">
          {have ? (
            <ShieldCheck className="size-4 text-emerald-600" />
          ) : required ? (
            <ShieldAlert className="size-4 text-red-600" />
          ) : (
            <FileText className="size-4 text-muted-foreground" />
          )}
          <div>
            <div className="font-display font-bold text-sm">Final Closing Statement (ALTA / HUD-1)</div>
            <div className="text-[11px] text-muted-foreground">
              {have
                ? `Verified from ${fileName}${docType ? ` · ${docType.toUpperCase()}` : ""}`
                : required
                ? "Required — this deal is marked closed. Upload the final ALTA or HUD to verify the budget."
                : "Upload it at closing and Foreman will allocate every cost for you."}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {have && (
            <button onClick={download} className="text-xs text-primary hover:underline inline-flex items-center gap-1">
              <Download className="size-3" /> Download
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload(f);
            }}
          />
          <Button
            size="sm"
            variant={have ? "outline" : required ? "default" : "outline"}
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            {busy ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <Upload className="size-3.5 mr-1.5" />}
            {busy ? "Reading…" : have ? "Replace statement" : "Upload ALTA / HUD"}
          </Button>
        </div>
      </div>

      {!have && required && (
        <div className="px-4 py-3 text-xs text-red-700 flex items-start gap-2">
          <AlertTriangle className="size-3.5 mt-0.5 shrink-0" />
          <span>
            Until the final statement is on file, the development budget for this property runs on assumptions and is
            shown as unverified.
          </span>
        </div>
      )}

      {have && allocations && (
        <div className="p-4 space-y-4">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
              Cost Allocation
            </div>
            <div className="rounded-lg border border-border bg-card divide-y divide-border/60">
              {BUCKET_ORDER.filter((b) => Number(allocations[b] ?? 0) !== 0).map((b) => (
                <div key={b} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span className="text-muted-foreground">{BUCKET_LABELS[b]}</span>
                  <span className="font-mono tabular-nums">{money(allocations[b] ?? 0)}</span>
                </div>
              ))}
              <div className="flex items-center justify-between px-3 py-2 text-sm font-bold">
                <span>Total buyer cost at closing</span>
                <span className="font-mono tabular-nums">{money(allocations.total_buyer_cost ?? 0)}</span>
              </div>
              {allocations.cash_to_close != null && (
                <div className="flex items-center justify-between px-3 py-2 text-xs text-muted-foreground">
                  <span>Cash to close</span>
                  <span className="font-mono tabular-nums">{money(allocations.cash_to_close)}</span>
                </div>
              )}
            </div>
          </div>

          {lines.length > 0 && (
            <details className="rounded-lg border border-border bg-card">
              <summary className="cursor-pointer px-3 py-2 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                All {lines.length} line items
              </summary>
              <div className="divide-y divide-border/60 max-h-80 overflow-auto">
                {lines.map((l, i) => (
                  <div key={i} className="px-3 py-2 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="truncate">{l.label}</div>
                      <div className="text-[10px] text-muted-foreground">
                        {(BUCKET_LABELS as Record<string, string>)[l.bucket] ?? l.bucket}
                        {l.paid_by && l.paid_by !== "buyer" ? ` · paid by ${l.paid_by}` : ""}
                        {l.note ? ` · ${l.note}` : ""}
                      </div>
                    </div>
                    <span className="font-mono tabular-nums shrink-0">{money(l.amount)}</span>
                  </div>
                ))}
              </div>
            </details>
          )}

          {warnings.length > 0 && (
            <div className="rounded-lg border border-accent-amber/30 bg-accent-amber/5 p-3">
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-accent-amber mb-2">
                <Sparkles className="size-3" /> Please verify
              </div>
              <ul className="list-disc pl-5 space-y-1 text-xs text-foreground/80">
                {warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
