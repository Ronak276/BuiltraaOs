import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Download, FileSpreadsheet, Mail, Save, Calendar, FolderKanban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { USDateInput } from "@/components/ui/us-date-input";
import { toast } from "sonner";
import { usd, toISO, addDays, type FinanceReport, type ReportRow, type ReportSection } from "@/lib/finance/types";
import {
  exportReportExcel,
  exportReportPdf,
  generateReportExcel,
  generateReportPdf,
} from "@/lib/finance/report-export";
import { EmailReportDialog, type ReportAttachment } from "./email-report-dialog";
import type { CompanyBranding } from "@/lib/company-branding";

const statusTone = (s?: string | null) => {
  switch (s) {
    case "verified":
    case "funded":
      return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800";
    case "pending":
    case "requested":
      return "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800";
    case "next":
      return "bg-primary/10 text-primary border-primary/20";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
};

function Cell({ section, row, colKey }: { section: ReportSection; row: ReportRow; colKey: string }) {
  const col = section.columns.find((c) => c.key === colKey);
  const v = row.cells[colKey];
  if (v === "" || v == null) return <span className="text-muted-foreground">—</span>;
  if (col?.money && typeof v === "number")
    return <span className={v < 0 ? "text-destructive" : undefined}>{usd(v)}</span>;
  return <span>{String(v)}</span>;
}

export function ReportView({
  report,
  branding,
  onBack,
  onSave,
  onDateRangeChange,
}: {
  report: FinanceReport;
  branding: CompanyBranding | null;
  onBack: () => void;
  onSave?: (name: string) => void;
  onDateRangeChange?: (range: { start: string; end: string }) => void;
}) {
  const [project, setProject] = useState("all");
  const [category, setCategory] = useState("all");
  const [vendor, setVendor] = useState("all");
  const [status, setStatus] = useState("all");
  const [dateRangePreset, setDateRangePreset] = useState<string>("all");
  const [customStart, setCustomStart] = useState<string>(report.dateRange?.start ?? "");
  const [customEnd, setCustomEnd] = useState<string>(report.dateRange?.end ?? "");
  const [saveName, setSaveName] = useState("");
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);

  const companyName = branding?.name || "your company";

  const { categories, vendors, projects } = useMemo(() => {
    const c = new Set<string>();
    const v = new Set<string>();
    const p = new Set<string>();
    for (const s of report.sections) {
      for (const r of s.rows) {
        if (r.tags?.category) c.add(r.tags.category);
        if (r.tags?.vendor) v.add(r.tags.vendor);
        if (r.tags?.project && r.tags.project !== "Total") p.add(r.tags.project);
      }
    }
    return {
      categories: [...c].sort(),
      vendors: [...v].sort(),
      projects: [...p].sort(),
    };
  }, [report]);

  const visible = (s: ReportSection) =>
    s.rows.filter((r) => {
      if (r.kind === "subtotal" || r.kind === "total") {
        if (project !== "all" && r.tags?.project && r.tags.project !== project && r.tags.project !== "Total") {
          return false;
        }
        return true;
      }
      if (project !== "all" && r.tags?.project && r.tags.project !== project) return false;
      if (category !== "all" && r.tags?.category !== category) return false;
      if (vendor !== "all" && r.tags?.vendor !== vendor) return false;
      if (status !== "all" && String(r.status ?? "") !== status) return false;
      if (dateRangePreset !== "all" && r.tags?.date) {
        const d = r.tags.date;
        const now = toISO(new Date());
        if (dateRangePreset === "30d" && (d < now || d > addDays(now, 30))) return false;
        if (dateRangePreset === "60d" && (d < now || d > addDays(now, 60))) return false;
        if (dateRangePreset === "90d" && (d < now || d > addDays(now, 90))) return false;
        if (dateRangePreset === "180d" && (d < now || d > addDays(now, 180))) return false;
        if (dateRangePreset === "custom") {
          if (customStart && d < customStart) return false;
          if (customEnd && d > customEnd) return false;
        }
      }
      return true;
    });

  const handlePresetChange = (preset: string) => {
    setDateRangePreset(preset);
    const now = toISO(new Date());
    let start = addDays(now, -14);
    let end = addDays(now, 14);
    if (preset === "30d") {
      start = addDays(now, -14);
      end = addDays(now, 30);
    } else if (preset === "60d") {
      start = addDays(now, -30);
      end = addDays(now, 60);
    } else if (preset === "90d") {
      start = addDays(now, -30);
      end = addDays(now, 90);
    } else if (preset === "180d") {
      start = addDays(now, -30);
      end = addDays(now, 180);
    }
    setCustomStart(start);
    setCustomEnd(end);
    if (onDateRangeChange && preset !== "all" && preset !== "custom") {
      onDateRangeChange({ start, end });
    }
  };

  const applyCustomRange = () => {
    if (!customStart || !customEnd) return toast.error("Choose both start and end date");
    if (customStart > customEnd) return toast.error("Start date must be before end date");
    setDateRangePreset("custom");
    if (onDateRangeChange) {
      onDateRangeChange({ start: customStart, end: customEnd });
    }
  };

  const activeReport: FinanceReport = useMemo(() => {
    return {
      ...report,
      sections: report.sections.map((s) => ({
        ...s,
        rows: visible(s),
      })),
    };
  }, [report, project, category, vendor, status, dateRangePreset, customStart, customEnd]);

  const heroCount = report.heroCount ?? 3;
  const heroes = report.cards.slice(0, heroCount);
  const stats = report.cards.slice(heroCount);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> All reports
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={async () => {
              try {
                await exportReportPdf(activeReport, [companyName, ...(branding?.contactLines ?? [])]);
              } catch {
                toast.error("Could not build the PDF");
              }
            }}
          >
            <Download className="mr-1.5 h-4 w-4" /> PDF
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => exportReportExcel(activeReport, companyName)}>
            <FileSpreadsheet className="mr-1.5 h-4 w-4" /> Excel
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setEmailDialogOpen(true)}>
            <Mail className="mr-1.5 h-4 w-4" /> Email
          </Button>
          {onSave && (
            <div className="flex items-center gap-1.5">
              <Input
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                placeholder="Report name"
                className="h-9 w-40"
              />
              <Button
                size="sm"
                onClick={() => {
                  if (!saveName.trim()) return toast.error("Give the report a name first");
                  onSave(saveName.trim());
                  setSaveName("");
                }}
              >
                <Save className="mr-1.5 h-4 w-4" /> Save
              </Button>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-xl border bg-card p-5">
        <h2 className="text-xl font-semibold tracking-tight">{report.title}</h2>
        {report.subtitle && <p className="text-sm text-muted-foreground">{report.subtitle}</p>}
        <dl className="mt-4 grid gap-x-8 gap-y-1.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {report.meta.map((m) => (
            <div key={m.label} className="flex justify-between gap-3 border-b border-dashed py-1">
              <dt className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">{m.label}</dt>
              <dd className="text-right text-sm">{m.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      {!!heroes.length && (
        <div className="grid gap-4 sm:grid-cols-3">
          {heroes.map((c) => (
            <div key={c.label} className="rounded-xl border bg-card p-5">
              <div className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">{c.label}</div>
              <div
                className={`mt-1 text-2xl font-semibold tabular-nums ${
                  c.tone === "negative" ? "text-destructive" : c.tone === "positive" ? "text-emerald-600" : ""
                }`}
              >
                {c.value}
              </div>
              {c.helper && <div className="mt-1 text-xs text-muted-foreground">{c.helper}</div>}
            </div>
          ))}
        </div>
      )}

      {!!stats.length && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {stats.map((c, i) => (
            <div key={`${c.label}-${i}`} className="rounded-lg border bg-card p-4">
              <div className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">{c.label}</div>
              <div
                className={`mt-1 text-lg font-semibold tabular-nums ${
                  c.tone === "negative" ? "text-destructive" : c.tone === "positive" ? "text-emerald-600" : ""
                }`}
              >
                {c.value}
              </div>
              {c.helper && <div className="text-xs text-muted-foreground">{c.helper}</div>}
            </div>
          ))}
        </div>
      )}

      {/* Interactive Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5 p-3 rounded-xl border bg-card/60 backdrop-blur-sm">
        {/* Project Filter */}
        {projects.length > 0 && (
          <div className="flex items-center gap-1.5">
            <FolderKanban className="size-4 text-muted-foreground ml-1" />
            <Select value={project} onValueChange={setProject}>
              <SelectTrigger className="h-9 w-52 bg-background">
                <SelectValue placeholder="All projects" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Projects ({projects.length})</SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Date Range Presets */}
        <div className="flex items-center gap-1.5">
          <Calendar className="size-4 text-muted-foreground ml-1" />
          <Select value={dateRangePreset} onValueChange={handlePresetChange}>
            <SelectTrigger className="h-9 w-44 bg-background">
              <SelectValue placeholder="Date window" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Full Date Window</SelectItem>
              <SelectItem value="30d">Next 30 Days</SelectItem>
              <SelectItem value="60d">Next 60 Days</SelectItem>
              <SelectItem value="90d">Next 90 Days</SelectItem>
              <SelectItem value="180d">Next 180 Days</SelectItem>
              <SelectItem value="custom">Custom Date Range...</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Custom Start & End Date Pickers */}
        {dateRangePreset === "custom" && (
          <div className="flex flex-wrap items-center gap-2 bg-muted/40 p-1 rounded-lg border">
            <span className="text-xs font-mono uppercase text-muted-foreground pl-1">From</span>
            <USDateInput
              value={customStart}
              onChange={(val) => setCustomStart(val)}
              className="w-36"
              placeholder="MM/DD/YYYY"
            />
            <span className="text-xs font-mono uppercase text-muted-foreground">To</span>
            <USDateInput
              value={customEnd}
              onChange={(val) => setCustomEnd(val)}
              className="w-36"
              placeholder="MM/DD/YYYY"
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-9 px-3 text-xs font-medium"
              onClick={applyCustomRange}
            >
              Apply
            </Button>
          </div>
        )}

        {/* Category Filter */}
        {categories.length > 0 && (
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="h-9 w-44 bg-background"><SelectValue placeholder="Category" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        )}

        {/* Vendor Filter */}
        {vendors.length > 0 && (
          <Select value={vendor} onValueChange={setVendor}>
            <SelectTrigger className="h-9 w-44 bg-background"><SelectValue placeholder="Vendor" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Vendors</SelectItem>
              {vendors.map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}
            </SelectContent>
          </Select>
        )}

        {/* Status Filter */}
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-9 w-36 bg-background"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="verified">Verified / Funded</SelectItem>
            <SelectItem value="pending">Pending / Requested</SelectItem>
            <SelectItem value="next">Next</SelectItem>
            <SelectItem value="future">Future</SelectItem>
          </SelectContent>
        </Select>

        {/* Reset Filter Button */}
        {(project !== "all" || category !== "all" || vendor !== "all" || status !== "all" || dateRangePreset !== "all") && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setProject("all");
              setCategory("all");
              setVendor("all");
              setStatus("all");
              setDateRangePreset("all");
            }}
            className="h-8 text-xs font-mono text-muted-foreground hover:text-foreground"
          >
            Reset Filters
          </Button>
        )}
      </div>

      {report.sections.map((section) => {
        const rows = visible(section);
        return (
          <section key={section.title} className="space-y-2">
            <div>
              <h3 className="text-sm font-semibold">{section.title}</h3>
              {section.helper && <p className="text-xs text-muted-foreground">{section.helper}</p>}
            </div>
            {section.columns.length > 0 &&
              (rows.length ? (
                <div className="overflow-x-auto rounded-xl border bg-card">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/40">
                        {section.columns.map((c) => (
                          <th
                            key={c.key}
                            className={`px-3 py-2 font-mono text-[10px] uppercase tracking-wide text-muted-foreground ${
                              c.align === "right" || c.money ? "text-right" : "text-left"
                            }`}
                          >
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {rows.map((r, i) => {
                        const isSubtotal = r.kind === "subtotal";
                        const isTotal = r.kind === "total";
                        const rowClass = isTotal
                          ? "bg-muted/40 font-semibold"
                          : isSubtotal
                            ? "bg-muted/20 font-medium"
                            : "hover:bg-muted/10";
                        return (
                          <tr key={i} className={rowClass}>
                            {section.columns.map((c) => {
                              const isMoney = c.money;
                              const align = c.align === "right" || isMoney ? "text-right" : "text-left";
                              const isFirst = c === section.columns[0];
                              const isStatus = c.key === "status" || c.key === "compliance" || c.key === "payment";

                              if (isStatus && r.status) {
                                return (
                                  <td key={c.key} className={`px-3 py-2 ${align}`}>
                                    <Badge variant="outline" className={`font-mono text-[10px] uppercase ${statusTone(r.status)}`}>
                                      {String(r.cells[c.key] ?? "")}
                                    </Badge>
                                  </td>
                                );
                              }

                              return (
                                <td key={c.key} className={`px-3 py-2 ${align} ${isMoney ? "tabular-nums" : ""}`}>
                                  {isFirst && r.href ? (
                                    <Link to={r.href} className="text-primary hover:underline">
                                      <Cell section={section} row={r} colKey={c.key} />
                                    </Link>
                                  ) : (
                                    <Cell section={section} row={r} colKey={c.key} />
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed bg-card/50 p-6 text-center text-xs text-muted-foreground">
                  No line items match the current filters.
                </div>
              ))}

            {!!section.paragraphs?.length && (
              <div className="rounded-xl border bg-card p-4 space-y-2 text-sm text-muted-foreground">
                {section.paragraphs.map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
              </div>
            )}
          </section>
        );
      })}

      <p className="pt-2 text-xs text-muted-foreground">Underwritten on Builtraa.</p>

      <EmailReportDialog
        open={emailDialogOpen}
        onOpenChange={setEmailDialogOpen}
        reportTitle={report.title}
        companyName={companyName}
        onGenerateAttachments={async (formats) => {
          const atts: ReportAttachment[] = [];
          if (formats.includes("pdf")) {
            const { base64, filename } = await generateReportPdf(activeReport, [
              companyName,
              ...(branding?.contactLines ?? []),
            ]);
            atts.push({ filename, content: base64, format: "pdf" });
          }
          if (formats.includes("xlsx")) {
            const { base64, filename } = generateReportExcel(activeReport, companyName);
            atts.push({ filename, content: base64, format: "xlsx" });
          }
          return atts;
        }}
      />
    </div>
  );
}
