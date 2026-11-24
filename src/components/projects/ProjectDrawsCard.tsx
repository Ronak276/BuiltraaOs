import { useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DollarSign, Calendar, ExternalLink, ArrowRight,
  Clock, CheckCircle2, AlertCircle, FileSpreadsheet, Landmark, Loader2
} from "lucide-react";
import { toast } from "sonner";
import { extractLenderBudget } from "@/lib/loan-docs.functions";
import { saveFundingSetup } from "@/lib/finance-funding.functions";
import { cn } from "@/lib/utils";
import type { ScheduleTask } from "@/lib/schedule-types";

type DrawItem = {
  id?: string;
  number: number;
  name: string;
  milestone: string;
  amount: number;
  fundedAmount: number;
  percent: number;
  date?: string | null;
  submittedDate?: string | null;
  status: "funded" | "requested" | "next" | "future" | "completed" | "open";
  scheduleTaskId?: string | null;
};

type TaskLike = {
  id: string;
  schedule_id?: string;
  name: string;
  phase?: string | null;
  task_type?: string | null;
  status?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  amount?: number | null;
};

interface ProjectDrawsCardProps {
  projectId: string;
  dealId: string | null;
  estimateId: string | null;
  scheduleId: string | null;
  estimate: any;
  tasks: TaskLike[];
}

export function ProjectDrawsCard({
  projectId,
  dealId,
  estimateId,
  scheduleId,
  estimate,
  tasks,
}: ProjectDrawsCardProps) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const budgetFn = useServerFn(extractLenderBudget);
  const saveFundingFn = useServerFn(saveFundingSetup);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!dealId) {
      toast.error("No linked deal/project found to attach funding.");
      return;
    }

    const isPdf = file.type.includes("pdf") || file.name.toLowerCase().endsWith(".pdf");
    const isExcel =
      file.name.toLowerCase().endsWith(".xlsx") ||
      file.name.toLowerCase().endsWith(".xls") ||
      file.name.toLowerCase().endsWith(".csv") ||
      file.type.includes("spreadsheet") ||
      file.type.includes("excel") ||
      file.type.includes("csv");

    if (!isPdf && !isExcel) {
      toast.error("Please upload an Excel spreadsheet (.xlsx, .xls, .csv) or PDF budget file");
      return;
    }

    setUploading(true);
    const toastId = toast.loading("Uploading and extracting lender budget lines with Foreman…");
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData.user) throw new Error("Please sign in to upload budget files");

      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${authData.user.id}/${dealId}/funding/${Date.now()}-${safeName}`;

      let contentType = file.type || "application/octet-stream";
      if (isPdf) contentType = "application/pdf";
      else if (file.name.toLowerCase().endsWith(".xlsx")) {
        contentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      } else if (file.name.toLowerCase().endsWith(".xls")) {
        contentType = "application/vnd.ms-excel";
      } else if (file.name.toLowerCase().endsWith(".csv")) {
        contentType = "text/csv";
      }

      const { error: upErr } = await supabase.storage
        .from("deal-files")
        .upload(path, file, { contentType, upsert: true });
      if (upErr) throw upErr;

      // Extract lender budget lines via server function
      const { extracted } = await budgetFn({ data: { storagePath: path, fileName: file.name } });

      const lines = extracted.lines ?? [];
      const budgetTotal = extracted.budget_total ?? lines.reduce((acc, l) => acc + (Number(l.amount) || 0), 0);
      const holdbackAmount = extracted.holdback_amount ?? 0;

      // Convert extracted lines into draws if needed, or save loan with budget lines
      const existingLoans = funding?.funding_loans ?? [];
      const primaryLoan = existingLoans[0];

      const loansPayload = [
        {
          id: primaryLoan?.id,
          lenderName: extracted.lender_name || primaryLoan?.lender_name || "Lender",
          label: primaryLoan?.label || "Construction Loan",
          budgetTotal: budgetTotal || primaryLoan?.budget_total || 0,
          budgetLines: lines,
          holdbackAmount: holdbackAmount || primaryLoan?.holdback_amount || 0,
          drawCadence: primaryLoan?.draw_cadence || "Milestone",
          reimbursementPct: primaryLoan?.reimbursement_pct ?? 100,
          daysToFund: primaryLoan?.days_to_fund ?? 10,
          status: primaryLoan?.status || "active",
        },
      ];

      // Build planned draws from existing draws or extracted lines
      const existingDraws = funding?.funding_draws ?? [];
      let drawsPayload: any[] = [];

      if (existingDraws.length > 0) {
        drawsPayload = existingDraws.map((d: any, idx: number) => ({
          id: d.id,
          scheduleTaskId: d.schedule_task_id ?? null,
          loanId: d.loan_id ?? null,
          drawNumber: Number(d.draw_number) || idx + 1,
          description: d.description ?? null,
          triggerLabel: d.trigger_label ?? null,
          amountRequested: Number(d.amount_requested) || 0,
          amountApproved: d.amount_approved != null ? Number(d.amount_approved) : null,
          amountFunded: d.amount_funded != null ? Number(d.amount_funded) : null,
          dateExpected: d.date_expected || null,
          dateRequested: d.date_requested || null,
          dateFunded: d.date_funded || null,
          status: (d.status as any) || "future",
          note: d.note ?? null,
        }));
      } else if (lines.length > 0) {
        // Group or convert budget lines to milestone draws
        drawsPayload = lines.slice(0, 10).map((l, idx) => ({
          drawNumber: idx + 1,
          description: l.label,
          triggerLabel: l.label,
          amountRequested: Number(l.amount) || 0,
          amountApproved: Number(l.amount) || 0,
          amountFunded: null,
          dateExpected: null,
          dateRequested: null,
          dateFunded: null,
          status: idx === 0 ? "next" : "future",
          note: `Extracted from ${file.name}`,
        }));
      }

      await saveFundingFn({
        data: {
          dealId,
          estimateId: estimateId || null,
          scheduleId: scheduleId || null,
          mode: "loan",
          daysToFund: 10,
          notes: `Uploaded lender budget file: ${file.name}`,
          loans: loansPayload,
          draws: drawsPayload,
        },
      });

      // Invalidate queries so card refreshes immediately
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["project", projectId, "funding_draws_card", dealId] }),
        queryClient.invalidateQueries({ queryKey: ["finance-deal", dealId] }),
        queryClient.invalidateQueries({ queryKey: ["project", projectId] }),
      ]);

      toast.success(
        `Lender budget uploaded! ${lines.length} approved lines extracted ($${Math.round(budgetTotal).toLocaleString()})`,
        { id: toastId },
      );
      (extracted.warnings ?? []).forEach((w) => toast.warning(w));
    } catch (err) {
      console.error("[ProjectDrawsCard] Upload error:", err);
      toast.error(err instanceof Error ? err.message : "Failed to extract lender budget file", { id: toastId });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Query project_funding and funding_draws for this deal/project
  const { data: funding } = useQuery({
    queryKey: ["project", projectId, "funding_draws_card", dealId],
    enabled: !!dealId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("project_funding" as any)
        .select("id, mode, funding_draws(*), funding_loans(*)")
        .eq("deal_id", dealId!)
        .maybeSingle();
      if (error && error.code !== "PGRST116") {
        console.warn("[ProjectDrawsCard] funding query error:", error.message);
      }
      return (data as any) ?? null;
    },
  });

  // Combine and normalize draws from estimate.draw_schedule, funding_draws, and schedule_tasks
  const draws = useMemo<DrawItem[]>(() => {
    const list: DrawItem[] = [];
    const seenNumbers = new Set<number>();

    // 1. Funding draws (from finance section)
    const fDraws = funding?.funding_draws ?? [];
    for (const fd of fDraws) {
      const num = Number(fd.draw_number) || list.length + 1;
      seenNumbers.add(num);
      list.push({
        id: fd.id,
        number: num,
        name: fd.description || fd.trigger_label || `Draw #${num}`,
        milestone: fd.trigger_label || fd.description || "Milestone",
        amount: Number(fd.amount_requested) || Number(fd.amount_funded) || 0,
        fundedAmount: Number(fd.amount_funded) || 0,
        percent: 0,
        date: fd.date_expected || fd.date_funded || fd.date_requested,
        submittedDate: fd.date_submitted || fd.date_requested,
        status: (fd.status as any) || "future",
        scheduleTaskId: fd.schedule_task_id,
      });
    }

    // 2. Estimate draw_schedule (from estimate extras or finance sync)
    const estDraws = Array.isArray(estimate?.draw_schedule?.draws)
      ? estimate.draw_schedule.draws
      : [];

    for (const ed of estDraws) {
      const num = Number(ed.number) || list.length + 1;
      if (!seenNumbers.has(num)) {
        seenNumbers.add(num);
        list.push({
          number: num,
          name: ed.name || ed.description || `Draw #${num}`,
          milestone: ed.milestone || ed.name || "Scheduled draw",
          amount: Number(ed.amount) || 0,
          fundedAmount: Number(ed.amount_funded) || 0,
          percent: Number(ed.percent) || 0,
          date: ed.due_date || ed.date,
          status: "future",
        });
      } else {
        // If already in list from funding_draws, backfill percent or missing name
        const existing = list.find((d) => d.number === num);
        if (existing) {
          if (!existing.percent && ed.percent) existing.percent = Number(ed.percent);
          if (!existing.name && ed.name) existing.name = ed.name;
        }
      }
    }

    // 3. Schedule Tasks of type 'draw_request'
    const drawTasks = tasks.filter((t) => t.task_type === "draw_request");
    for (const dt of drawTasks) {
      const isComplete = (dt.status ?? "").toLowerCase() === "complete" || (dt.status ?? "").toLowerCase() === "done";
      const existing = list.find(
        (d) => d.scheduleTaskId === dt.id || d.name.toLowerCase() === dt.name.toLowerCase()
      );
      if (existing) {
        if (!existing.date) existing.date = dt.start_date;
        if (isComplete && existing.status !== "funded") existing.status = "completed";
      } else {
        const num = list.length + 1;
        list.push({
          number: num,
          name: dt.name,
          milestone: dt.phase || dt.name,
          amount: Number(dt.amount) || 0,
          fundedAmount: 0,
          percent: 0,
          date: dt.start_date,
          status: isComplete ? "completed" : "open",
          scheduleTaskId: dt.id,
        });
      }
    }

    // Sort by draw number ascending
    list.sort((a, b) => a.number - b.number);

    // Calculate percent if not populated
    const totalAmount = list.reduce((sum, d) => sum + d.amount, 0);
    if (totalAmount > 0) {
      for (const d of list) {
        if (!d.percent && d.amount > 0) {
          d.percent = Number(((d.amount / totalAmount) * 100).toFixed(1));
        }
      }
    }

    return list;
  }, [funding, estimate, tasks]);

  const totalDrawsValue = useMemo(() => {
    return draws.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);
  }, [draws]);

  const totalFundedValue = useMemo(() => {
    return draws.reduce((sum, d) => {
      // Funded disbursements must equal the sum of draws that have a funded amount and date (or verified funded status)
      const amt = Number(d.fundedAmount) || 0;
      if (amt <= 0) return sum;
      const isFundedStatus = d.status === "funded" || d.status === "completed";
      const hasFundedDate = Boolean(d.date);
      if (hasFundedDate || isFundedStatus) {
        return sum + amt;
      }
      return sum;
    }, 0);
  }, [draws]);

  const remainingValue = Math.max(0, totalDrawsValue - totalFundedValue);

  const fmtCurrency = (n: number) => {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    }).format(n);
  };

  const fmtDate = (d?: string | null) => {
    if (!d) return "—";
    const date = new Date(d.includes("T") ? d : `${d}T00:00:00Z`);
    if (isNaN(date.getTime())) return d;
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  };

  const getStatusBadge = (status: DrawItem["status"], fundedAmount?: number, totalAmount?: number) => {
    if (fundedAmount && fundedAmount > 0 && totalAmount && fundedAmount < totalAmount) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
          <CheckCircle2 className="size-2.5" /> Partially Funded
        </span>
      );
    }
    switch (status) {
      case "funded":
      case "completed":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            <CheckCircle2 className="size-2.5" /> Funded
          </span>
        );
      case "requested":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-sky-500/15 text-sky-400 border border-sky-500/30">
            <Clock className="size-2.5" /> Requested
          </span>
        );
      case "next":
      case "open":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/30">
            <AlertCircle className="size-2.5" /> Next Draw
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-muted text-muted-foreground border border-border">
            Scheduled
          </span>
        );
    }
  };

  return (
    <section className="bg-card border border-border p-6 rounded-2xl space-y-4 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-border/70">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <Landmark className="size-4" />
            </div>
            <h3 className="font-display font-bold text-base text-foreground tracking-wide">
              Lender Draws & Payment Milestones
            </h3>
            <Badge variant="outline" className="text-[10px] font-mono uppercase bg-primary/5 text-primary border-primary/20">
              {draws.length} {draws.length === 1 ? "Draw" : "Draws"} Configured
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Lender-approved construction draw schedule, milestone triggers, and disbursement tracking.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,application/pdf"
            className="hidden"
            onChange={handleFileUpload}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            title="Upload lender budget spreadsheet (.xlsx, .xls, .csv, .pdf)"
            className="h-8 text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10 gap-1.5 shadow-2xs"
          >
            {uploading ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Reading Lender Budget…
              </>
            ) : (
              <>
                <FileSpreadsheet className="size-3.5 text-emerald-500" />
                Upload Lender Budget
              </>
            )}
          </Button>
          {dealId && (
            <Link to="/finance" search={{ project: dealId, view: "funding" }}>
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs font-mono font-semibold text-primary border-primary/30 hover:bg-primary/10 gap-1.5 shadow-2xs"
              >
                <DollarSign className="size-3.5" /> Manage in Finance →
              </Button>
            </Link>
          )}
          {scheduleId && (
            <Link to="/schedules/$scheduleId" params={{ scheduleId }}>
              <Button variant="ghost" size="sm" className="h-8 text-xs font-mono text-muted-foreground hover:text-foreground gap-1">
                Schedule <ExternalLink className="size-3" />
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* Top 3 Metric Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="border border-border/80 bg-background/50 rounded-xl p-3.5">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Total Scheduled Draws
          </div>
          <div className="text-xl font-bold font-mono text-foreground mt-1">
            {fmtCurrency(totalDrawsValue)}
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            {draws.length} milestone draw requests
          </div>
        </div>

        <div className="border border-border/80 bg-background/50 rounded-xl p-3.5">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Funded Disbursements
          </div>
          <div className="text-xl font-bold font-mono text-emerald-400 mt-1">
            {fmtCurrency(totalFundedValue)}
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            {totalDrawsValue > 0
              ? `${Math.round((totalFundedValue / totalDrawsValue) * 100)}% of total released`
              : "No releases logged"}
          </div>
        </div>

        <div className="border border-border/80 bg-background/50 rounded-xl p-3.5">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Remaining to Draw
          </div>
          <div className="text-xl font-bold font-mono text-sky-400 mt-1">
            {fmtCurrency(remainingValue)}
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            Awaiting inspection & sign-offs
          </div>
        </div>
      </div>

      {/* Draws Table */}
      {draws.length === 0 ? (
        <div className="p-8 text-center border border-dashed border-border/80 rounded-xl space-y-3 bg-muted/5">
          <p className="text-xs text-muted-foreground">
            No draw schedule line items configured for this project yet.
          </p>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant="outline"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="text-xs gap-1.5 font-mono text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10"
            >
              <FileSpreadsheet className="size-3.5 text-emerald-500" />
              Upload Lender Budget (.xlsx, .csv)
            </Button>
            {dealId && (
              <Link to="/finance" search={{ project: dealId, view: "funding" }}>
                <Button size="sm" variant="outline" className="text-xs gap-1.5 font-mono">
                  <DollarSign className="size-3.5" /> Setup Project Funding & Draws →
                </Button>
              </Link>
            )}
          </div>
        </div>
      ) : (
        <div className="border border-border/70 rounded-xl overflow-hidden bg-card/60">
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/30 border-b border-border/60 text-[10px] font-mono text-muted-foreground uppercase">
                <tr>
                  <th className="py-2.5 px-3 w-16 text-center">Draw #</th>
                  <th className="py-2.5 px-3">Milestone / Description</th>
                  <th className="py-2.5 px-3">Target Date</th>
                  <th className="py-2.5 px-3 text-right">Amount ($)</th>
                  <th className="py-2.5 px-3 text-right">Funded ($)</th>
                  <th className="py-2.5 px-3 text-right">Share (%)</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-3 text-right">Links</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 font-sans">
                {draws.map((d) => (
                  <tr key={`${d.number}-${d.name}`} className="hover:bg-muted/20 transition">
                    <td className="py-3 px-3 text-center font-mono font-semibold text-foreground">
                      <span className="px-2 py-0.5 rounded bg-muted text-[11px] font-mono">
                        #{d.number}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-foreground text-sm flex items-center gap-1.5">
                        {d.name}
                      </div>
                      {d.milestone && d.milestone !== d.name && (
                        <div className="text-[11px] text-muted-foreground font-mono mt-0.5">
                          Milestone: {d.milestone}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-muted-foreground whitespace-nowrap">
                      {fmtDate(d.date)}
                      {d.submittedDate && <div>Submitted {fmtDate(d.submittedDate)}</div>}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-foreground">
                      {fmtCurrency(d.amount)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold">
                      {d.fundedAmount > 0 ? (
                        <span className="text-emerald-500 font-bold">{fmtCurrency(d.fundedAmount)}</span>
                      ) : (
                        <span className="text-muted-foreground/60">$0</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-muted-foreground">
                      {d.percent ? `${d.percent}%` : "—"}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      {getStatusBadge(d.status, d.fundedAmount, d.amount)}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        {scheduleId && (
                          <Link
                            to="/schedules/$scheduleId"
                            params={{ scheduleId }}
                            className="p-1 text-muted-foreground hover:text-foreground text-[10px] font-mono hover:underline inline-flex items-center gap-0.5"
                            title="View task on schedule"
                          >
                            Schedule <ExternalLink className="size-2.5" />
                          </Link>
                        )}
                        {dealId && (
                          <Link
                            to="/finance"
                            search={{ project: dealId, view: "funding" }}
                            className="p-1 text-primary hover:underline text-[10px] font-mono font-semibold inline-flex items-center gap-0.5"
                            title="Edit in Finance Funding"
                          >
                            Finance →
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
