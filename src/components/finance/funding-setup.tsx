import { DealCustomer } from "@/components/deal-customer";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Trash2, Upload, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { extractLoanTerms, extractLenderBudget } from "@/lib/loan-docs.functions";
import { saveFundingSetup } from "@/lib/finance-funding.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { USDateInput } from "@/components/ui/us-date-input";
import type { DealFinance, DrawRow, LoanRow } from "@/lib/finance/deal-facts";
import { DRAW_STATUS_LABEL, shortDate, usd } from "@/lib/finance/types";

const num = (v: string) => Number(String(v).replace(/[^0-9.-]/g, "")) || 0;

/** One PDF picker styled as a button — used for the loan documents. */
function DocButton({
  label,
  busy,
  disabled,
  accept = "application/pdf,.pdf",
  onFile,
}: {
  label: string;
  busy: boolean;
  disabled: boolean;
  accept?: string;
  onFile: (file: File) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = "";
        }}
      />
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => ref.current?.click()}>
        {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />}
        {busy ? "Foreman is reading…" : label}
      </Button>
    </>
  );
}


/**
 * Funding Setup — how a project is paid for. Cash-flow reporting reads these
 * records and keeps the estimate and build schedule draw plan aligned.
 */
export function FundingSetup({ f, onDone }: { f: DealFinance; onDone: () => void }) {
  const qc = useQueryClient();
  const initialMode = f.funding?.mode === "lender" ? "loan" : f.funding?.mode === "client" ? "contract" : f.funding?.mode ?? "loan";
  const [mode, setMode] = useState<"loan" | "contract" | "self_funded">(initialMode as "loan" | "contract" | "self_funded");
  const [daysToFund, setDaysToFund] = useState(String(f.funding?.days_to_fund ?? 10));
  const [notes, setNotes] = useState(f.funding?.notes ?? "");
  const [loans, setLoans] = useState<Partial<LoanRow>[]>(f.loans);
  const [draws, setDraws] = useState<Partial<DrawRow>[]>(f.draws);
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const loanFn = useServerFn(extractLoanTerms);
  const budgetFn = useServerFn(extractLenderBudget);
  const saveFunding = useServerFn(saveFundingSetup);

  /**
   * Upload a mortgage / promissory note or the lender-approved budget and let
   * Foreman read it into this loan's fields. Nothing is saved until the user
   * saves the funding setup, so every extracted figure stays editable.
   */
  const readDoc = async (file: File, kind: "loan" | "budget", index: number) => {
    const isPdf = file.type.includes("pdf") || file.name.toLowerCase().endsWith(".pdf");
    const isExcel =
      file.name.toLowerCase().endsWith(".xlsx") ||
      file.name.toLowerCase().endsWith(".xls") ||
      file.name.toLowerCase().endsWith(".csv") ||
      file.type.includes("spreadsheet") ||
      file.type.includes("excel") ||
      file.type.includes("csv");

    if (!isPdf && !isExcel) {
      toast.error("Upload the document as a PDF or Excel spreadsheet (.xlsx, .xls, .csv)");
      return;
    }
    setReading(`${kind}-${index}`);
    try {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) throw new Error("Not signed in");
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${u.user.id}/${f.deal.id}/funding/${Date.now()}-${safeName}`;

      let contentType = file.type || "application/octet-stream";
      if (isPdf) contentType = "application/pdf";
      else if (file.name.toLowerCase().endsWith(".xlsx")) contentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      else if (file.name.toLowerCase().endsWith(".xls")) contentType = "application/vnd.ms-excel";
      else if (file.name.toLowerCase().endsWith(".csv")) contentType = "text/csv";

      const { error: upErr } = await supabase.storage
        .from("deal-files")
        .upload(path, file, { contentType, upsert: true });
      if (upErr) throw upErr;
      toast.message("Uploaded — Foreman is reading it…");

      if (kind === "loan") {
        const { extracted: x } = await loanFn({ data: { storagePath: path, fileName: file.name } });
        setLoans((prev) =>
          prev.map((l, j) =>
            j === index
              ? {
                  ...l,
                  lender_name: x.lender_name ?? l.lender_name ?? null,
                  label: x.loan_label || l.label || "Loan",
                  budget_total: x.loan_amount ?? l.budget_total ?? 0,
                  holdback_amount: x.holdback_amount ?? l.holdback_amount ?? 0,
                  draw_cadence: x.draw_cadence ?? l.draw_cadence ?? null,
                  reimbursement_pct: x.reimbursement_pct ?? l.reimbursement_pct ?? 100,
                  days_to_fund: x.days_to_fund ?? l.days_to_fund ?? num(daysToFund),
                }
              : l,
          ),
        );
        (x.warnings ?? []).forEach((w) => toast.warning(w));
        toast.success("Loan terms read — check them before saving");
      } else {
        const { extracted: x } = await budgetFn({ data: { storagePath: path, fileName: file.name } });
        setLoans((prev) =>
          prev.map((l, j) =>
            j === index
              ? {
                  ...l,
                  lender_name: l.lender_name ?? x.lender_name ?? null,
                  budget_total: x.budget_total ?? l.budget_total ?? 0,
                  holdback_amount: x.holdback_amount ?? l.holdback_amount ?? 0,
                  budget_lines: x.lines,
                }
              : l,
          ),
        );
        (x.warnings ?? []).forEach((w) => toast.warning(w));
        toast.success(`${x.lines.length} approved budget lines read`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not read that document");
    } finally {
      setReading(null);
    }
  };


  // Seed from the deal's existing draw schedule the first time, so the numbers
  // already calculated on the schedule are the starting point.
  useEffect(() => {
    if (f.draws.length || !f.tasks.length) return;
    const drawTasks = f.tasks.filter((t) => t.task_type === "draw_request" && (t.amount ?? 0) > 0);
    if (!drawTasks.length) return;
    setDraws(
      drawTasks.map((t, i) => ({
        draw_number: i + 1,
        schedule_task_id: t.id,
        description: t.name,
        amount_requested: Number(t.amount) || 0,
        date_expected: t.start_date,
        status: "future",
      })),
    );
  }, [f]);

  const save = async () => {
    setSaving(true);
    try {
      await saveFunding({
        data: {
          dealId: f.deal.id,
          estimateId: f.estimate?.id ?? null,
          scheduleId: f.schedule?.id ?? null,
          mode,
          daysToFund: num(daysToFund),
          notes: notes || null,
          loans: loans.map((loan) => ({
            id: loan.id,
            lenderName: loan.lender_name ?? null,
            label: loan.label || "Loan",
            budgetTotal: Number(loan.budget_total) || 0,
            budgetLines: loan.budget_lines ?? [],
            holdbackAmount: Number(loan.holdback_amount) || 0,
            drawCadence: loan.draw_cadence ?? null,
            reimbursementPct: Number(loan.reimbursement_pct) || 100,
            daysToFund: Number(loan.days_to_fund) || num(daysToFund),
            status: loan.status || "active",
          })),
          draws: draws.map((draw, index) => ({
            id: draw.id,
            scheduleTaskId: draw.schedule_task_id ?? null,
            loanId: draw.loan_id ?? null,
            drawNumber: Number(draw.draw_number) || index + 1,
            description: draw.description ?? null,
            triggerLabel: draw.trigger_label ?? null,
            amountRequested: Number(draw.amount_requested) || 0,
            amountApproved: draw.amount_approved == null ? null : Number(draw.amount_approved),
            amountFunded: draw.amount_funded == null ? null : Number(draw.amount_funded),
            dateExpected: draw.date_expected || null,
            dateRequested: draw.date_requested || null,
            dateFunded: draw.date_funded || null,
            dateSubmitted: draw.date_submitted || null,
            fundingNoticeReference: draw.funding_notice_reference?.trim() || null,
            status: (draw.status as keyof typeof DRAW_STATUS_LABEL) || "future",
            note: draw.note ?? null,
          })),
        },
      });

      await Promise.all([
        qc.invalidateQueries({ queryKey: ["finance-deal", f.deal.id] }),
        qc.invalidateQueries({ queryKey: ["project"] }),
        qc.invalidateQueries({ queryKey: ["estimates"] }),
        qc.invalidateQueries({ queryKey: ["schedule_tasks"] }),
        f.deal.projectId ? qc.invalidateQueries({ queryKey: ["project", f.deal.projectId, "funding_draws_card"] }) : Promise.resolve(),
      ]);
      toast.success("Funding saved");
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save funding");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <DealCustomer dealId={f.deal.id} />
      <div className="rounded-xl border bg-card p-5 space-y-4">
        <h3 className="text-sm font-semibold">How is this project funded?</h3>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label>Funding mode</Label>
            <Select value={mode} onValueChange={(value) => setMode(value as "loan" | "contract" | "self_funded")}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="loan">Lender draws</SelectItem>
                <SelectItem value="contract">Client pays</SelectItem>
                <SelectItem value="self_funded">Self-funded</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Typical days from request to funding</Label>
            <Input value={daysToFund} onChange={(e) => setDaysToFund(e.target.value)} inputMode="numeric" />
          </div>
          <div className="space-y-1.5 sm:col-span-1">
            <Label>Notes</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>
        </div>
      </div>

      {mode === "loan" && (
        <div className="rounded-xl border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Loans</h3>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setLoans([...loans, { label: `Loan ${String.fromCharCode(65 + loans.length)}`, status: "active", reimbursement_pct: 100 }])}
            >
              <Plus className="mr-1.5 h-4 w-4" /> Add loan
            </Button>
          </div>
          {loans.length === 0 && <p className="text-sm text-muted-foreground">No loans added yet.</p>}
          {loans.map((l, i) => (
            <div key={i} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Lender</Label>
                <Input value={l.lender_name ?? ""} onChange={(e) => setLoans(loans.map((x, j) => (j === i ? { ...x, lender_name: e.target.value } : x)))} />
              </div>
              <div className="space-y-1.5">
                <Label>Loan label</Label>
                <Input value={l.label ?? ""} onChange={(e) => setLoans(loans.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              </div>
              <div className="space-y-1.5">
                <Label>Budget submitted to lender</Label>
                <Input value={l.budget_total ?? ""} onChange={(e) => setLoans(loans.map((x, j) => (j === i ? { ...x, budget_total: num(e.target.value) } : x)))} inputMode="numeric" />
              </div>
              <div className="space-y-1.5">
                <Label>Holdback</Label>
                <Input value={l.holdback_amount ?? ""} onChange={(e) => setLoans(loans.map((x, j) => (j === i ? { ...x, holdback_amount: num(e.target.value) } : x)))} inputMode="numeric" />
              </div>
              <div className="space-y-1.5">
                <Label>Reimbursement %</Label>
                <Input value={l.reimbursement_pct ?? 100} onChange={(e) => setLoans(loans.map((x, j) => (j === i ? { ...x, reimbursement_pct: num(e.target.value) } : x)))} inputMode="numeric" />
              </div>
              <div className="space-y-1.5">
                <Label>Draw cadence / trigger</Label>
                <Input value={l.draw_cadence ?? ""} onChange={(e) => setLoans(loans.map((x, j) => (j === i ? { ...x, draw_cadence: e.target.value } : x)))} placeholder="Monthly, or by milestone" />
              </div>
              <div className="sm:col-span-3 space-y-3 rounded-lg border border-dashed bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">
                  Upload the mortgage or promissory note and Foreman fills the terms above. Upload the lender-approved
                  budget (PDF or Excel spreadsheet) and draw requests are matched against those approved lines.
                </p>
                <div className="flex flex-wrap gap-2">
                  <DocButton
                    label="Mortgage / promissory note"
                    accept=".pdf,application/pdf,.xlsx,.xls,.csv"
                    busy={reading === `loan-${i}`}
                    disabled={!!reading}
                    onFile={(file) => readDoc(file, "loan", i)}
                  />
                  <DocButton
                    label="Lender-approved budget (PDF / Excel)"
                    accept=".pdf,.xlsx,.xls,.csv,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                    busy={reading === `budget-${i}`}
                    disabled={!!reading}
                    onFile={(file) => readDoc(file, "budget", i)}
                  />
                </div>
                {!!(l.budget_lines ?? []).length && (
                  <div className="rounded-md border bg-background">
                    <div className="flex items-center justify-between border-b px-3 py-2">
                      <span className="font-mono text-[11px] uppercase tracking-wide text-muted-foreground">
                        Approved budget lines ({l.budget_lines!.length})
                      </span>
                      <span className="text-xs font-medium">
                        {usd(l.budget_lines!.reduce((s, b) => s + (Number(b.amount) || 0), 0))}
                      </span>
                    </div>
                    <div className="max-h-56 overflow-auto">
                      {l.budget_lines!.map((b, k) => (
                        <div key={k} className="flex items-center justify-between border-b px-3 py-1.5 text-xs last:border-0">
                          <span className="truncate pr-3">{b.label}</span>
                          <span className="tabular-nums">{usd(Number(b.amount) || 0)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setLoans(loans.filter((_, j) => j !== i))}>
                  <Trash2 className="mr-1.5 h-4 w-4" /> Remove loan
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-xl border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">{mode === "loan" ? "Lender draws" : mode === "contract" ? "Client payment schedule" : "Self-funded transfers"}</h3>
          <Button size="sm" variant="outline" onClick={() => setDraws([...draws, { draw_number: draws.length + 1, status: "future" }])}>
            <Plus className="mr-1.5 h-4 w-4" /> Add draw
          </Button>
        </div>
        {draws.length === 0 && <p className="text-sm text-muted-foreground">No draws recorded yet.</p>}
        {!!f.schedule && <p className="text-xs text-muted-foreground">Future draw changes here also update the linked estimate and Build Schedule. Funded history is preserved.</p>}
        {draws.map((d, i) => (
          <div key={i} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label>Draw #</Label>
              <Input value={d.draw_number ?? i + 1} onChange={(e) => setDraws(draws.map((x, j) => (j === i ? { ...x, draw_number: num(e.target.value) } : x)))} inputMode="numeric" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>What it covers</Label>
              <Input value={d.description ?? ""} onChange={(e) => setDraws(draws.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} />
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={Number(d.amount_funded) > 0 ? (Number(d.amount_funded) < Number(d.amount_requested) ? "partially_funded" : "funded") : d.status ?? "future"} disabled={Number(d.amount_funded) > 0} onValueChange={(v) => setDraws(draws.map((x, j) => (j === i ? { ...x, status: v } : x)))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(DRAW_STATUS_LABEL).map(([k, label]) => (
                    <SelectItem key={k} value={k} disabled={k === "funded" || k === "partially_funded"}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {mode === "loan" && loans.length > 1 && (
              <div className="space-y-1.5">
                <Label>Loan</Label>
                <Select value={d.loan_id ?? loans[0]?.id ?? "first"} onValueChange={(value) => setDraws(draws.map((x, j) => (j === i ? { ...x, loan_id: value === "first" ? null : value } : x)))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {!loans[0]?.id && <SelectItem value="first">First loan</SelectItem>}
                    {loans.filter((loan) => !!loan.id).map((loan) => <SelectItem key={loan.id} value={loan.id as string}>{loan.label || "Loan"}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Amount requested</Label>
              <Input value={d.amount_requested ?? ""} onChange={(e) => setDraws(draws.map((x, j) => (j === i ? { ...x, amount_requested: num(e.target.value) } : x)))} inputMode="numeric" />
            </div>
            <div className="space-y-1.5">
              <Label>Amount funded</Label>
              <Input value={d.amount_funded ?? ""} onChange={(e) => setDraws(draws.map((x, j) => (j === i ? { ...x, amount_funded: num(e.target.value) } : x)))} inputMode="numeric" />
            </div>
            <div className="space-y-1.5">
              <Label>Date expected</Label>
              <USDateInput
                value={d.date_expected}
                onChange={(val) => setDraws(draws.map((x, j) => (j === i ? { ...x, date_expected: val } : x)))}
                placeholder="MM/DD/YYYY"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Submitted date</Label>
              <USDateInput
                value={d.date_submitted}
                onChange={(val) => setDraws(draws.map((x, j) => (j === i ? { ...x, date_submitted: val } : x)))}
                placeholder="MM/DD/YYYY"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Date funded</Label>
              <USDateInput
                value={d.date_funded}
                onChange={(val) => setDraws(draws.map((x, j) => (j === i ? { ...x, date_funded: val } : x)))}
                placeholder="MM/DD/YYYY"
              />
            </div>
            {mode === "loan" && (
              <div className="space-y-1.5 sm:col-span-4">
                <Label>Funding notice reference</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input className="w-auto grow" value={d.funding_notice_reference ?? ""} maxLength={200}
                    onChange={(e) => setDraws(draws.map((x, j) => (j === i ? { ...x, funding_notice_reference: e.target.value } : x)))} />
                  <Button variant="outline" onClick={save}
                    disabled={saving || !d.funding_notice_reference?.trim() || !d.date_funded || !(Number(d.amount_funded) > 0)}>
                    Save funding notice
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">Enter the notice reference, funded date, and total funded to date. Saving updates the draw and its received payment.</p>
              </div>
            )}
            <div className="sm:col-span-4 flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                {usd(Number(d.amount_funded ?? d.amount_requested ?? 0))} · expected {shortDate(d.date_expected ?? null)}
              </span>
              <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDraws(draws.filter((_, j) => j !== i))}>
                <Trash2 className="mr-1.5 h-4 w-4" /> Remove
              </Button>
            </div>
          </div>
        ))}
      </div>

      <div className="flex gap-2">
        <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save funding"}</Button>
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </div>
  );
}
