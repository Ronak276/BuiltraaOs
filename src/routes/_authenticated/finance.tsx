import { DealCustomer } from "@/components/deal-customer";
import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate, useSearch } from "@tanstack/react-router";
import { FileText, Play, Receipt, Settings2, Trash2, Landmark, Edit, Calendar, Plus, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import {
  useAllDealFinance,
  useCompanyBranding,
  useDealFinance,
  useDeleteReport,
  useFinanceDeals,
  useSavedReports,
  useSaveReport,
} from "@/hooks/use-finance";
import { usePermissions } from "@/hooks/use-permissions";
import { SCOPE_LABEL, usd, type FinanceReport, type FinanceScope } from "@/lib/finance/types";
import { buildCashFlowReport, buildPortfolioCashFlowReport, CADENCE_LABEL, type Cadence } from "@/lib/finance/cash-flow";
import { buildCostStatement, buildRolledStatement } from "@/lib/finance/cost-statement";
import { buildCustomReport, type ReportParams } from "@/lib/finance/custom-report";
import { ReportView } from "@/components/finance/report-view";
import { FundingSetup } from "@/components/finance/funding-setup";
import { ForemanPanel } from "@/components/finance/foreman-panel";

type Search = { project?: string; view?: string };

export const Route = createFileRoute("/_authenticated/finance")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    project: typeof s.project === "string" ? s.project : undefined,
    view: typeof s.view === "string" ? s.view : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Builtraa — Finance" },
      { name: "description", content: "Pull Builtraa financial reports for a project, your portfolio or the whole company." },
      { property: "og:title", content: "Builtraa — Finance" },
      { property: "og:description", content: "Cash flow and cost statements built from the numbers already on your deals." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: FinancePage,
});

function FinancePage() {
  const search = useSearch({ from: "/_authenticated/finance" });
  const navigate = useNavigate();
  const { can } = usePermissions();

  const [scope, setScope] = useState<FinanceScope>(search.project ? "project" : "portfolio");
  const [dealId, setDealId] = useState<string | null>(search.project ?? null);
  const [showFunding, setShowFunding] = useState(search.view === "funding");
  const [report, setReport] = useState<FinanceReport | null>(null);
  const [lastTemplate, setLastTemplate] = useState<{ template: string; params: Record<string, unknown> }>({
    template: "cost-statement",
    params: {},
  });

  useEffect(() => {
    if (search.project) {
      setDealId(search.project);
      setScope("project");
    }
    if (search.view === "funding") {
      setShowFunding(true);
    }
  }, [search.project, search.view]);

  const deals = useFinanceDeals();
  const branding = useCompanyBranding();
  const dealFinance = useDealFinance(scope === "project" ? dealId : null);
  const allFinance = useAllDealFinance(scope !== "project");
  const saved = useSavedReports();
  const saveReport = useSaveReport();
  const deleteReport = useDeleteReport();

  const companyName = branding.data?.name || "your company";
  const f = dealFinance.data ?? null;
  const hasFunding = !!f?.funding;

  const setProject = (id: string) => {
    setDealId(id);
    setReport(null);
    void navigate({ to: "/finance", search: { project: id }, replace: true });
  };

  const run = (r: FinanceReport, template: string, params: Record<string, unknown> = {}) => {
    setReport(r);
    setLastTemplate({ template, params });
  };

  const runCashFlow = (cadence: Cadence = "monthly", dateRange?: { start?: string; end?: string }) => {
    if (scope === "project") {
      if (!f) return toast.error("Pick a project to run cash flow");
      run(
        buildCashFlowReport(f, {
          cadence,
          startDate: dateRange?.start,
          endDate: dateRange?.end,
          companyName,
        }),
        "cash-flow",
        { cadence, ...dateRange },
      );
      return;
    }
    const list = allFinance.data ?? [];
    if (!list.length) return toast.error("No project data to report on yet");
    run(
      buildPortfolioCashFlowReport(list, {
        cadence,
        startDate: dateRange?.start,
        endDate: dateRange?.end,
        companyName,
      }),
      "cash-flow",
      { cadence, ...dateRange },
    );
  };

  const runCostStatement = () => {
    if (scope === "project") {
      if (!f) return;
      run(buildCostStatement(f, { companyName }), "cost-statement");
      return;
    }
    const list = allFinance.data ?? [];
    if (!list.length) return toast.error("No projects with cost data yet");
    run(
      buildRolledStatement(list, {
        companyName,
        rollIntoOne: scope === "company",
        title: scope === "company" ? "Company Cost Statement" : "Portfolio Cost Statement",
      }),
      "cost-statement",
    );
  };

  const runCustom = (params: ReportParams) => {
    const list = scope === "project" ? (f ? [f] : []) : allFinance.data ?? [];
    if (!list.length) return toast.error("No project data to report on yet");
    run(buildCustomReport(list, params, { companyName }), "custom", params as unknown as Record<string, unknown>);
  };

  const rerun = (r: { template: string; deal_id: string | null; scope: string; params: Record<string, unknown> }) => {
    if (r.template === "custom") return runCustom({ ...(r.params as unknown as ReportParams) });
    if (r.template === "cash-flow") {
      if (r.deal_id && r.deal_id !== dealId) {
        setScope("project");
        setProject(r.deal_id);
        return toast.message("Loading that project — tap Run again once it's ready.");
      }
      const range = r.params.start && r.params.end ? { start: String(r.params.start), end: String(r.params.end) } : undefined;
      return runCashFlow(((r.params.cadence as Cadence) ?? "biweekly") as Cadence, range);
    }
    return runCostStatement();
  };

  const loading = scope === "project" ? dealFinance.isLoading : allFinance.isLoading;

  const templates = useMemo(
    () => [
      {
        key: "cash-flow-biweekly",
        name: scope === "project" ? "Cash Flow Report — Bi-weekly" : "Portfolio Cash Flow — Bi-weekly",
        desc: "Previous two weeks of spend against the next two weeks of committed work.",
        cadence: "Bi-weekly" as const,
        projectOnly: false,
        needsFunding: false,
        run: () => runCashFlow("biweekly"),
      },
      {
        key: "cash-flow-monthly",
        name: scope === "project" ? "Cash Flow Report — Monthly" : "Portfolio Cash Flow — Monthly",
        desc: "Previous four weeks of spend against the next four weeks of committed work.",
        cadence: "Monthly" as const,
        projectOnly: false,
        needsFunding: false,
        run: () => runCashFlow("monthly"),
      },
      {
        key: "cash-flow-quarterly",
        name: scope === "project" ? "Cash Flow Report — 90-Day Outlook" : "Portfolio Cash Flow — 90-Day Outlook",
        desc: "90-day forward projection of loan draws and scheduled vendor commitments.",
        cadence: "90-Day Outlook" as const,
        projectOnly: false,
        needsFunding: false,
        run: () => runCashFlow("quarterly"),
      },
      {
        key: "cost-statement",
        name: scope === "project" ? "Project Cost Statement" : scope === "company" ? "Company Cost Statement" : "Portfolio Cost Statement",
        desc: "Baseline budget against cost to date, cost to complete and projected final, by category.",
        cadence: "Monthly" as const,
        projectOnly: false,
        needsFunding: false,
        run: runCostStatement,
      },
    ],
    [f, allFinance.data, scope, companyName],
  );

  if (!can.deal_financials) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <div className="rounded-xl border border-dashed bg-card p-10 text-center">
          <Receipt className="mx-auto h-8 w-8 text-muted-foreground" />
          <h1 className="mt-3 text-lg font-semibold">Finance is restricted</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Your role doesn't include project financials. Ask an account admin if you need access.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Finance</h1>
          <p className="text-sm text-muted-foreground">
            Reports built from the numbers already on your deals, estimates and schedules.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border bg-card p-0.5">
            {(["project", "portfolio", "company"] as FinanceScope[]).map((s) => (
              <button
                key={s}
                onClick={() => {
                  setScope(s);
                  setReport(null);
                }}
                className={`rounded-md px-3 py-1.5 text-sm ${scope === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
              >
                {SCOPE_LABEL[s]}
              </button>
            ))}
          </div>
          {scope === "project" && (
            <Select value={dealId ?? ""} onValueChange={setProject}>
              <SelectTrigger className="h-9 w-64"><SelectValue placeholder="Pick a deal" /></SelectTrigger>
              <SelectContent>
                {(deals.data ?? []).map((d) => (
                  <SelectItem key={d.id} value={d.id}>{d.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {showFunding && f ? (
        <FundingSetup f={f} onDone={() => setShowFunding(false)} />
      ) : report ? (
        <ReportView
          report={report}
          branding={branding.data ?? null}
          onBack={() => setReport(null)}
          onDateRangeChange={(range) => {
            if (lastTemplate.template === "cash-flow") {
              const cadence = (lastTemplate.params.cadence as Cadence) ?? "monthly";
              runCashFlow(cadence, range);
            }
          }}
          onSave={(name) =>
            saveReport.mutate(
              {
                name,
                scope,
                template: lastTemplate.template,
                dealId: scope === "project" ? dealId : null,
                params: lastTemplate.params,
              },
              {
                onSuccess: () => toast.success("Saved to My Reports"),
                onError: () => toast.error("Could not save the report"),
              },
            )
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="space-y-6">
            {scope === "project" && !dealId && (
              <div className="rounded-xl border border-dashed bg-card p-10 text-center">
                <p className="text-sm text-muted-foreground">Pick a deal to run project reports.</p>
              </div>
            )}

            {scope === "project" && dealId && (
              <div className="space-y-4">
                <div className="rounded-xl border bg-card p-4">
                  {loading ? (
                    <Skeleton className="h-10 w-full" />
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">Funding setup</div>
                        <div className="text-sm font-medium">
                          {hasFunding
                            ? ["loan", "lender"].includes(f?.funding?.mode ?? "")
                              ? `Loan · ${f.loans.length} loan${f.loans.length === 1 ? "" : "s"} · ${f.draws.length} draw${f.draws.length === 1 ? "" : "s"}`
                              : ["contract", "client"].includes(f?.funding?.mode ?? "")
                                ? `Contract · ${f?.draws.length ?? 0} scheduled payment${(f?.draws.length ?? 0) === 1 ? "" : "s"}`
                                : `Self-funded · ${f?.draws.length ?? 0} planned transfer${(f?.draws.length ?? 0) === 1 ? "" : "s"}`
                            : "Not set up yet"}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" onClick={() => setShowFunding(true)}>
                          <Settings2 className="mr-1.5 h-4 w-4" /> Manage Funding
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Draw line items section: displays and allows editing draws */}
                <div className="rounded-xl border bg-card p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                        <Landmark className="h-4 w-4" />
                      </div>
                      <div>
                        <h2 className="text-sm font-semibold tracking-tight">Draw Line Items & Payment Schedule</h2>
                        <DealCustomer dealId={dealId} />
                        <p className="text-xs text-muted-foreground">
                          Lender and project milestone draws synced across Finance and Project Overview.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {f?.deal?.projectId && (
                        <Link to="/projects/$projectId" params={{ projectId: f.deal.projectId }}>
                          <Button variant="ghost" size="sm" className="h-8 text-xs font-mono text-muted-foreground gap-1">
                            Project Page <ExternalLink className="h-3 w-3" />
                          </Button>
                        </Link>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setShowFunding(true)}
                        className="h-8 text-xs font-mono font-semibold gap-1.5 text-primary border-primary/30 hover:bg-primary/10 shadow-2xs"
                      >
                        <Edit className="h-3.5 w-3.5" /> Edit Draws
                      </Button>
                    </div>
                  </div>

                  {loading ? (
                    <Skeleton className="h-24 w-full" />
                  ) : !f?.draws?.length ? (
                    <div className="p-6 text-center border border-dashed rounded-lg bg-muted/5 space-y-2">
                      <p className="text-xs text-muted-foreground">No draw line items recorded for this project yet.</p>
                      <Button size="sm" variant="outline" className="text-xs font-mono" onClick={() => setShowFunding(true)}>
                        <Plus className="mr-1.5 h-3.5 w-3.5" /> Add First Draw
                      </Button>
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-muted/40 font-mono text-[10px] uppercase text-muted-foreground">
                          <tr>
                            <th className="py-2.5 px-3 w-16 text-center">Draw #</th>
                            <th className="py-2.5 px-3">Description / Trigger</th>
                            <th className="py-2.5 px-3 text-right">Requested</th>
                            <th className="py-2.5 px-3 text-right">Funded</th>
                            <th className="py-2.5 px-3">Expected Date</th>
                            <th className="py-2.5 px-3 text-center">Status</th>
                            <th className="py-2.5 px-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y font-sans">
                          {f.draws.map((d, idx) => {
                            const isFunded = d.status === "funded";
                            const isRequested = d.status === "requested" || d.status === "next";
                            return (
                              <tr key={d.id || idx} className="hover:bg-muted/20 transition">
                                <td className="py-2.5 px-3 text-center font-mono font-semibold">
                                  <span className="px-1.5 py-0.5 rounded bg-muted text-[11px]">
                                    #{d.draw_number ?? idx + 1}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="font-medium text-foreground">
                                    {d.description || d.trigger_label || `Draw #${d.draw_number ?? idx + 1}`}
                                  </div>
                                  {d.trigger_label && d.trigger_label !== d.description && (
                                    <div className="text-[11px] text-muted-foreground font-mono">
                                      Trigger: {d.trigger_label}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-semibold text-foreground">
                                  {usd(d.amount_requested)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono text-emerald-500">
                                  {d.amount_funded ? usd(d.amount_funded) : "—"}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-muted-foreground whitespace-nowrap">
                                  {d.date_expected || "—"}
                                </td>
                                <td className="py-2.5 px-3 text-center">
                                  <Badge
                                    variant="outline"
                                    className={`text-[10px] uppercase font-mono ${
                                      isFunded
                                        ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/30"
                                        : isRequested
                                        ? "bg-amber-500/10 text-amber-500 border-amber-500/30"
                                        : "bg-muted text-muted-foreground"
                                    }`}
                                  >
                                    {d.status || "future"}
                                  </Badge>
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 px-2 text-xs font-mono"
                                    onClick={() => setShowFunding(true)}
                                  >
                                    Edit
                                  </Button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Template Reports</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {templates.map((t) => {
                  const wrongScope = t.projectOnly && scope !== "project";
                  const noDeal = t.projectOnly && !dealId;
                  const missingFunding = t.needsFunding && scope === "project" && !!dealId && !loading && !hasFunding;
                  const disabled = wrongScope || noDeal || missingFunding || loading;
                  return (
                    <div key={t.key} className="flex flex-col rounded-xl border bg-card p-5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold">{t.name}</h3>
                        <Badge variant="outline" className="font-mono text-[10px] uppercase">{t.cadence}</Badge>
                      </div>
                      <p className="mt-1 flex-1 text-sm text-muted-foreground">{t.desc}</p>
                      {missingFunding && (
                        <p className="mt-2 text-xs text-amber-600">Set up funding to run cash flow reports.</p>
                      )}
                      {wrongScope && <p className="mt-2 text-xs text-muted-foreground">Project scope only.</p>}
                      <Button className="mt-4 w-fit" size="sm" disabled={disabled} onClick={t.run}>
                        <Play className="mr-1.5 h-4 w-4" /> Generate
                      </Button>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="text-sm font-semibold">My Reports</h2>
              {saved.isLoading ? (
                <Skeleton className="h-20 w-full" />
              ) : (saved.data ?? []).length === 0 ? (
                <div className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
                  Reports you save from a template or from Foreman appear here.
                </div>
              ) : (
                <div className="divide-y rounded-xl border bg-card">
                  {(saved.data ?? []).map((r) => (
                    <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div>
                        <div className="text-sm font-medium">{r.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {SCOPE_LABEL[(r.scope as FinanceScope) ?? "portfolio"]} · saved{" "}
                          {new Date(r.created_at).toLocaleDateString("en-US")}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button size="sm" variant="outline" onClick={() => rerun(r)}>
                          <Play className="mr-1.5 h-4 w-4" /> Run again
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => deleteReport.mutate(r.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className="lg:sticky lg:top-6 lg:self-start">
            <ForemanPanel scope={scope} dealId={dealId} onParams={runCustom} />
            {scope === "project" && dealId && (
              <Link
                to="/deals/$dealId"
                params={{ dealId }}
                className="mt-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <FileText className="h-3.5 w-3.5" /> Open the deal card
              </Link>
            )}
            {scope !== "project" && (allFinance.data?.length ?? 0) > 0 && (
              <p className="mt-3 text-xs text-muted-foreground">
                {allFinance.data?.length} projects loaded ·{" "}
                {usd((allFinance.data ?? []).reduce((s, d) => s + d.roll.actual, 0))} posted to date.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
