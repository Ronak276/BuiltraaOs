import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Download, FileSpreadsheet, Mail, Save } from "lucide-react";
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
import { toast } from "sonner";
import { usd, type FinanceReport, type ReportRow, type ReportSection } from "@/lib/finance/types";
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
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "pending":
    case "requested":
      return "bg-amber-50 text-amber-700 border-amber-200";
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
}: {
  report: FinanceReport;
  branding: CompanyBranding | null;
  onBack: () => void;
  onSave?: (name: string) => void;
}) {
  const [category, setCategory] = useState("all");
  const [vendor, setVendor] = useState("all");
  const [status, setStatus] = useState("all");
  const [saveName, setSaveName] = useState("");
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);

  const companyName = branding?.name || "your company";

  const { categories, vendors } = useMemo(() => {
    const c = new Set<string>();
    const v = new Set<string>();
    for (const s of report.sections)
      for (const r of s.rows) {
        if (r.tags?.category) c.add(r.tags.category);
        if (r.tags?.vendor) v.add(r.tags.vendor);
      }
    return { categories: [...c].sort(), vendors: [...v].sort() };
  }, [report]);

  const visible = (s: ReportSection) =>
    s.rows.filter((r) => {
      if (r.kind === "subtotal" || r.kind === "total") return true;
      if (category !== "all" && r.tags?.category !== category) return false;
      if (vendor !== "all" && r.tags?.vendor !== vendor) return false;
      if (status !== "all" && String(r.status ?? "") !== status) return false;
      return true;
    });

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
                await exportReportPdf(report, [companyName, ...(branding?.contactLines ?? [])]);
              } catch {
                toast.error("Could not build the PDF");
              }
            }}
          >
            <Download className="mr-1.5 h-4 w-4" /> PDF
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => exportReportExcel(report, companyName)}>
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

      {(categories.length > 0 || vendors.length > 0) && (
        <div className="flex flex-wrap gap-2">
          {categories.length > 0 && (
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="h-9 w-48"><SelectValue placeholder="Category" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {vendors.length > 0 && (
            <Select value={vendor} onValueChange={setVendor}>
              <SelectTrigger className="h-9 w-48"><SelectValue placeholder="Vendor" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All vendors</SelectItem>
                {vendors.map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-9 w-40"><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="verified">Verified</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="unsupported">Unsupported</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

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
                              c.money ? "text-right" : "text-left"
                            }`}
                          >
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr
                          key={i}
                          className={`border-b last:border-0 ${
                            r.kind === "subtotal" ? "bg-muted/30 font-medium" : r.kind === "total" ? "font-semibold" : ""
                          } ${r.kind === "finding" ? "bg-amber-50/60" : ""}`}
                        >
                          {section.columns.map((c, ci) => (
                            <td key={c.key} className={`px-3 py-2 ${c.money ? "text-right tabular-nums" : ""}`}>
                              {ci === 0 && r.href && r.kind !== "subtotal" && r.kind !== "total" ? (
                                <Link to={r.href} className="hover:underline">
                                  <Cell section={section} row={r} colKey={c.key} />
                                </Link>
                              ) : c.key === "status" && r.status ? (
                                <Badge variant="outline" className={`font-mono text-[10px] uppercase ${statusTone(r.status)}`}>
                                  {String(r.cells[c.key] ?? r.status)}
                                </Badge>
                              ) : (
                                <Cell section={section} row={r} colKey={c.key} />
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed bg-card p-6 text-sm text-muted-foreground">
                  {report.emptyMessage ?? "Nothing to show in this section yet."}
                </div>
              ))}
            {(section.paragraphs ?? []).map((p, i) => (
              <p key={i} className="rounded-lg bg-muted/40 p-3 text-sm leading-relaxed">
                {p}
              </p>
            ))}
          </section>
        );
      })}

      <p className="pt-2 text-xs text-muted-foreground">Underwritten on BuildOS.</p>

      <EmailReportDialog
        open={emailDialogOpen}
        onOpenChange={setEmailDialogOpen}
        reportTitle={report.title}
        companyName={companyName}
        onGenerateAttachments={async (formats) => {
          const atts: ReportAttachment[] = [];
          if (formats.includes("pdf")) {
            const { base64, filename } = await generateReportPdf(report, [
              companyName,
              ...(branding?.contactLines ?? []),
            ]);
            atts.push({ filename, content: base64, format: "pdf" });
          }
          if (formats.includes("xlsx")) {
            const { base64, filename } = generateReportExcel(report, companyName);
            atts.push({ filename, content: base64, format: "xlsx" });
          }
          return atts;
        }}
      />
    </div>
  );
}
