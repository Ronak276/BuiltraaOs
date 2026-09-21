import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import {
  extractFinancingDocument,
  removeFinancingDocument,
  FINANCING_DOC_LABELS,
  type FinancingActualsRecord,
} from "@/lib/financing-docs.functions";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Upload, Loader2, FileText, Trash2, Landmark } from "lucide-react";

/**
 * Upload the mortgage / loan agreement — plus any extension agreement, default
 * notice or lender statement that follows — and let Foreman read the real terms
 * into the financing side of the underwriting calculator.
 */
export function FinancingDocumentsPanel({
  dealId,
  record,
}: {
  dealId: string;
  record: FinancingActualsRecord | null;
}) {
  const qc = useQueryClient();
  const extractFn = useServerFn(extractFinancingDocument);
  const removeFn = useServerFn(removeFinancingDocument);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const docs = record?.documents ?? [];

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["deal", dealId] });
    qc.invalidateQueries({ queryKey: ["deals"] });
  };

  const uploadMultiple = async (files: FileList | File[]) => {
    const fileArray = Array.from(files).filter(
      (file) => file.type.includes("pdf") || file.name.toLowerCase().endsWith(".pdf"),
    );

    if (fileArray.length === 0) {
      toast.error("Upload loan documents as PDF files");
      return;
    }

    setBusy(true);
    let successCount = 0;

    try {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) throw new Error("Not signed in");

      for (let i = 0; i < fileArray.length; i++) {
        const file = fileArray[i];
        const progressPrefix = fileArray.length > 1 ? `[${i + 1}/${fileArray.length}] ` : "";
        toast.message(`${progressPrefix}Reading ${file.name}…`);

        const path = `${u.user.id}/${dealId}/financing/${Date.now()}-${file.name}`;
        const { error: upErr } = await supabase.storage
          .from("deal-files")
          .upload(path, file, { contentType: "application/pdf" });
        if (upErr) {
          toast.error(`Could not upload ${file.name}: ${upErr.message}`);
          continue;
        }

        try {
          await extractFn({ data: { dealId, storagePath: path, fileName: file.name } });
          successCount++;
        } catch (err) {
          toast.error(`Could not parse ${file.name}: ${err instanceof Error ? err.message : "Unknown error"}`);
        }
      }

      if (successCount > 0) {
        toast.success(
          successCount === 1
            ? "1 loan document read — financing updated"
            : `${successCount} loan documents read — financing updated`,
        );
        refresh();
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not read documents");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const remove = async (documentId: string) => {
    setBusy(true);
    try {
      await removeFn({ data: { dealId, documentId } });
      toast.success("Document removed — financing recalculated");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove that document");
    } finally {
      setBusy(false);
    }
  };

  const summary = [
    record?.lender_name,
    record?.rate_pct != null ? `${record.rate_pct}% note rate` : null,
    record?.term_months != null ? `${record.term_months}-mo term` : null,
    record?.default_rate_pct != null ? `${record.default_rate_pct}% default rate` : null,
    record?.funds_land ? "funds the land purchase" : null,
  ].filter(Boolean) as string[];

  return (
    <div className="mt-3 rounded-lg border border-border/70 bg-muted/20 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Loan documents</div>
          <p className="text-[11px] text-muted-foreground/90 leading-snug mt-1">
            Upload the mortgage or loan agreement and Foreman pulls the real rate, term, points, default rate and
            extension fees into the fields above. Add extension agreements, default notices and lender statements as
            they come in and the cost updates.
          </p>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void uploadMultiple(e.target.files);
            }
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


      {summary.length > 0 && (
        <div className="mt-2 flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <Landmark className="size-3.5 shrink-0 mt-px" />
          <span>{summary.join(" · ")}</span>
        </div>
      )}

      {docs.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-2 text-[11px]">
              <FileText className="size-3.5 text-muted-foreground shrink-0" />
              <span className="font-medium truncate">{d.file_name}</span>
              <span className="text-muted-foreground shrink-0">
                · {FINANCING_DOC_LABELS[d.document_type] ?? "Document"}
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
    </div>
  );
}
