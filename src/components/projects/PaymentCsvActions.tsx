import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { paymentCsv, readPaymentCsv, type PaymentImportRow } from "@/lib/payment-csv";

type Payment = Tables<"project_payments">;
type Props = {
  projectId: string;
  payments: Payment[];
  bills: Tables<"project_bills">[];
  receivables: Tables<"project_receivables">[];
  defaultSource: NonNullable<Payment["receipt_source"]>;
  canEdit: boolean;
  refresh: () => Promise<void>;
};

function downloadCsv(csv: string, name: string) {
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function PaymentCsvActions({
  projectId,
  payments,
  bills,
  receivables,
  defaultSource,
  canEdit,
  refresh,
}: Props) {
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const posted = payments.filter(
    (payment) => !payment.void_reason && payment.approval_status === "posted",
  );
  const exportAccounting = async () => {
    setExporting(true);
    try {
      const rows = [];
      for (let index = 0; index < posted.length; index += 500) {
        const { data, error } = await supabase.rpc("export_project_payments", {
          project_key: projectId,
          payment_keys: posted.slice(index, index + 500).map((payment) => payment.id),
        });
        if (error) throw new Error(error.message);
        rows.push(...data);
      }
      if (rows.length) {
        const cell = (value: string | number | null) => {
          const raw = String(value ?? "");
          const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(raw) ? "'" + raw : raw;
          return '"' + safe.replaceAll('"', '""') + '"';
        };
        const lines = rows.map((row) =>
          [
            row.payment_date,
            row.direction,
            row.received,
            row.paid_out,
            row.account,
            row.class_project,
            row.cost_code,
            row.reference,
          ]
            .map(cell)
            .join(","),
        );
        downloadCsv(
          [
            "Date,Direction,Received,Paid Out,Account,Class / Project,Cost Code,Reference",
            ...lines,
          ].join("\r\n"),
          "quickbooks-payments.csv",
        );
      }
      await refresh();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not export accounting payments.");
    } finally {
      setExporting(false);
    }
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<PaymentImportRow[]>([]);

  const load = async (file?: File) => {
    setRows([]);
    setError("");
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 1024 * 1024) throw new Error("Choose a CSV file up to 1 MB.");
      setRows(
        readPaymentCsv(
          await file.text(),
          projectId,
          new Set(bills.map((item) => item.id)),
          new Set(receivables.map((item) => item.id)),
          defaultSource,
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read the CSV.");
    } finally {
      setBusy(false);
    }
  };

  const importRows = async () => {
    setBusy(true);
    let saved = 0;
    let failed = 0;
    const results = [...rows];
    for (const [index, row] of rows.entries()) {
      if (!row.payment || row.saved) continue;
      const payment = row.payment;
      try {
        const { error: insertError } = await supabase.from("project_payments").insert(payment);
        if (insertError) {
          if (insertError.code !== "23505") throw new Error(insertError.message);
          const { data } = await supabase
            .from("project_payments")
            .select("id")
            .eq("project_id", projectId)
            .eq("id", payment.id)
            .maybeSingle();
          if (!data) throw new Error(insertError.message);
        }
        results[index] = { ...row, saved: true, error: undefined };
        saved++;
      } catch (cause) {
        results[index] = {
          ...row,
          error: cause instanceof Error ? cause.message : "Could not save payment.",
        };
        failed++;
      }
    }
    setRows(results);
    await refresh();
    setBusy(false);
    toast.info(`${saved} imported · ${failed} failed`);
  };

  const queued = rows.filter((row) => row.payment && !row.saved).length;
  return (
    <>
      <Button
        variant="outline"
        className="select-none cursor-pointer"
        onClick={() => downloadCsv(paymentCsv(payments), "project-payments.csv")}
      >
        Export CSV
      </Button>
      {canEdit && (
        <span title={!posted.length ? "No posted payments available to export" : undefined}>
          <Button
            variant="outline"
            className="select-none cursor-pointer disabled:cursor-not-allowed"
            onClick={exportAccounting}
            disabled={exporting || !posted.length}
          >
            Export QuickBooks CSV
          </Button>
        </span>
      )}
      {canEdit && (
        <Button
          variant="outline"
          className="select-none cursor-pointer"
          onClick={() => {
            setRows([]);
            setError("");
            setOpen(true);
          }}
        >
          Import CSV
        </Button>
      )}
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Import payments</DialogTitle>
            <DialogDescription>
              Preview a CSV before importing. Rows with errors are flagged with their line number.
            </DialogDescription>
          </DialogHeader>
          <Button
            variant="outline"
            onClick={() => downloadCsv(paymentCsv([]), "payment-import-template.csv")}
          >
            Download CSV template
          </Button>
          <p className="text-sm text-muted-foreground">
            Use bill IDs for payouts and receivable IDs to apply receipts. Both IDs are available in
            the project registers.
          </p>
          <Input
            aria-label="Payments CSV"
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={(e) => load(e.target.files?.[0])}
          />
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {rows.length > 0 && (
            <div className="max-h-60 overflow-y-auto" aria-live="polite">
              <ul className="divide-y text-sm">
                {rows.map((row) => (
                  <li className="py-2" key={row.line}>
                    Line {row.line} ·{" "}
                    {row.saved
                      ? "Imported"
                      : (row.error ??
                        `Ready · ${row.payment?.direction} · ${row.payment?.amount.toFixed(2)}`)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <DialogFooter>
            <Button onClick={importRows} disabled={busy || queued === 0}>
              {busy ? "Working…" : `Import ${queued} rows`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
