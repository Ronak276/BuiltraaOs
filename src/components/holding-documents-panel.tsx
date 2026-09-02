import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import {
  extractHoldingDocument,
  removeHoldingDocument,
  type HoldingActualsRecord,
  type HoldingDocType,
} from "@/lib/holding-costs.functions";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Upload, Loader2, FileText, Trash2, Sparkles } from "lucide-react";

const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(Number(n))
    ? "—"
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(
        Number(n),
      );

const DOC_LABELS: Record<HoldingDocType, string> = {
  utility_invoice: "Utility invoice",
  property_tax_bill: "Property tax bill",
  property_insurance: "Property insurance",
  builders_risk: "Builder's risk",
  other: "Other",
};

/**
 * Upload real carrying-cost paperwork — utility invoices, tax bills, insurance
 * policies — and let Foreman read them into the underwriting calculator so the
 * holding line stops being an assumption.
 */
export function HoldingDocumentsPanel({
  dealId,
  record,
}: {
  dealId: string;
  record: HoldingActualsRecord | null;
}) {
  const qc = useQueryClient();
  const extractFn = useServerFn(extractHoldingDocument);
  const removeFn = useServerFn(removeHoldingDocument);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const docs = record?.documents ?? [];

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["deal", dealId] });
    qc.invalidateQueries({ queryKey: ["deals"] });
  };

  const upload = async (file: File) => {
    if (!file.type.includes("pdf") && !file.name.toLowerCase().endsWith(".pdf")) {
      toast.error("Upload the invoice or policy as a PDF");
      return;
    }
    setBusy(true);
    try {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) throw new Error("Not signed in");
      const path = `${u.user.id}/${dealId}/holding/${Date.now()}-${file.name}`;
      const { error: upErr } = await supabase.storage
        .from("deal-files")
        .upload(path, file, { contentType: "application/pdf" });
      if (upErr) throw upErr;
      toast.message("Uploaded — Foreman is reading it…");
      const res = await extractFn({ data: { dealId, storagePath: path, fileName: file.name } });
      toast.success(`${DOC_LABELS[res.extracted.document_type] ?? "Document"} read — holding costs updated`);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not read that document");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const remove = async (documentId: string) => {
    setBusy(true);
    try {
      await removeFn({ data: { dealId, documentId } });
      toast.success("Document removed — holding costs recalculated");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove that document");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 rounded-lg border border-border/70 bg-muted/20 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Actual carrying costs
          </div>
          <p className="text-[11px] text-muted-foreground/90 leading-snug mt-1">
            Upload utility invoices, the property tax or appraiser bill, and insurance policies. Foreman reads each one
            and replaces the matching assumption above with the real number.
          </p>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
          }}
        />
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-xs shrink-0"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
        >
          {busy ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <Upload className="size-3.5 mr-1.5" />}
          Upload
        </Button>
      </div>

      {docs.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-2 text-[11px]">
              <FileText className="size-3.5 text-muted-foreground shrink-0" />
              <span className="font-medium truncate">{d.file_name}</span>
              <span className="text-muted-foreground shrink-0">· {DOC_LABELS[d.document_type] ?? "Document"}</span>
              <span className="font-mono tabular-nums text-muted-foreground shrink-0">
                {d.monthly_amount != null
                  ? `${money(d.monthly_amount)}/mo`
                  : d.annual_amount != null
                  ? `${money(d.annual_amount)}/yr`
                  : money(d.amount)}
              </span>
              <button
                onClick={() => void remove(d.id)}
                disabled={busy}
                className="ml-auto text-muted-foreground/60 hover:text-destructive shrink-0"
                aria-label={`Remove ${d.file_name}`}
              >
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {docs.length > 0 && (
        <div className="mt-2 flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <Sparkles className="size-3" />
          Live from {docs.length} document{docs.length === 1 ? "" : "s"} — re-runs whenever you add or remove one.
        </div>
      )}
    </div>
  );
}
