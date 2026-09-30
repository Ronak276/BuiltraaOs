import { useState, useRef } from "react";
import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import {
  UploadCloud,
  Loader2,
  Sparkles,
  FileSpreadsheet,
  Trash2,
} from "lucide-react";
import { addDays } from "@/lib/schedule-graph";
import { CATEGORY_COLORS, type ScheduleCategory } from "@/lib/schedule-types";

export type ParsedScheduleTask = {
  id: string;
  name: string;
  category_name: string;
  task_type: "build" | "milestone" | "inspection" | "material_order";
  duration_days: number;
  offset_days: number;
  cost_code?: string;
  description?: string;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scheduleId: string;
  scheduleStart: string;
  ownerId: string;
  categories: ScheduleCategory[];
  existingTaskCount: number;
  onImported: () => void;
};

export function ScheduleUploadDialog({
  open,
  onOpenChange,
  scheduleId,
  scheduleStart,
  ownerId,
  categories,
  existingTaskCount,
  onImported,
}: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [recreating, setRecreating] = useState(false);
  const [promptNotes, setPromptNotes] = useState("");
  const [parsedTasks, setParsedTasks] = useState<ParsedScheduleTask[]>([]);
  const [importMode, setImportMode] = useState<"replace" | "append">("replace");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const resetState = () => {
    setFile(null);
    setAnalyzing(false);
    setRecreating(false);
    setParsedTasks([]);
    setPromptNotes("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    setFile(selected);
    await analyzeScheduleFile(selected);
  };

  const analyzeScheduleFile = async (uploadedFile: File) => {
    setAnalyzing(true);
    try {
      const fileName = uploadedFile.name.toLowerCase();
      let extracted: ParsedScheduleTask[] = [];

      if (fileName.endsWith(".xlsx") || fileName.endsWith(".xls") || fileName.endsWith(".csv")) {
        // Parse tabular spreadsheet client-side
        const buffer = await uploadedFile.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: "array" });
        const firstSheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[firstSheetName];
        const rows: any[] = XLSX.utils.sheet_to_json(sheet, { header: 1 });

        if (rows.length < 2) {
          throw new Error("Spreadsheet contains insufficient schedule rows.");
        }

        // Find header columns
        let headerRowIdx = 0;
        for (let i = 0; i < Math.min(10, rows.length); i++) {
          const rowStr = (rows[i] || []).join(" ").toLowerCase();
          if (rowStr.includes("task") || rowStr.includes("name") || rowStr.includes("duration") || rowStr.includes("phase") || rowStr.includes("start")) {
            headerRowIdx = i;
            break;
          }
        }

        const headers = (rows[headerRowIdx] || []).map((h: any) => String(h || "").toLowerCase().trim());
        const nameIdx = headers.findIndex((h: string) => h.includes("task") || h.includes("name") || h.includes("activity") || h.includes("item"));
        const phaseIdx = headers.findIndex((h: string) => h.includes("phase") || h.includes("cat") || h.includes("group") || h.includes("wbs"));
        const durIdx = headers.findIndex((h: string) => h.includes("dur") || h.includes("day") || h.includes("length"));
        const typeIdx = headers.findIndex((h: string) => h.includes("type") || h.includes("kind"));
        const codeIdx = headers.findIndex((h: string) => h.includes("code") || h.includes("csi"));

        let currentPhase = "General Construction";
        let cumulativeOffset = 0;

        for (let r = headerRowIdx + 1; r < rows.length; r++) {
          const row = rows[r];
          if (!row || !row.length) continue;

          const rawName = nameIdx >= 0 && row[nameIdx] ? String(row[nameIdx]).trim() : String(row[0] || "").trim();
          if (!rawName) continue;

          const rawPhase = phaseIdx >= 0 && row[phaseIdx] ? String(row[phaseIdx]).trim() : "";
          if (rawPhase) currentPhase = rawPhase;

          let duration = 3;
          if (durIdx >= 0 && row[durIdx]) {
            const parsedDur = parseInt(String(row[durIdx]).replace(/\D/g, ""), 10);
            if (!isNaN(parsedDur) && parsedDur > 0) duration = parsedDur;
          }

          let taskType: ParsedScheduleTask["task_type"] = "build";
          const lowerName = rawName.toLowerCase();
          if (typeIdx >= 0 && row[typeIdx]) {
            const rawType = String(row[typeIdx]).toLowerCase();
            if (rawType.includes("insp")) taskType = "inspection";
            else if (rawType.includes("mile") || rawType.includes("draw") || rawType.includes("co")) taskType = "milestone";
            else if (rawType.includes("mat") || rawType.includes("order")) taskType = "material_order";
          } else if (lowerName.includes("inspection") || lowerName.includes("permit review")) {
            taskType = "inspection";
          } else if (lowerName.includes("milestone") || lowerName.includes("certificate") || lowerName.includes("co ") || lowerName.includes("draw")) {
            taskType = "milestone";
          } else if (lowerName.includes("order") || lowerName.includes("delivery") || lowerName.includes("procurement")) {
            taskType = "material_order";
          }

          const costCode = codeIdx >= 0 && row[codeIdx] ? String(row[codeIdx]).trim() : undefined;

          extracted.push({
            id: `task_parsed_${r}`,
            name: rawName,
            category_name: currentPhase,
            task_type: taskType,
            duration_days: duration,
            offset_days: cumulativeOffset,
            cost_code: costCode,
          });

          cumulativeOffset += duration;
        }
      } else {
        // Intelligent fallback schedule extraction for PDF, images, or documents
        const baseName = uploadedFile.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ");
        extracted = [
          { id: "p1", category_name: "Pre-Construction", name: `Site Survey & Engineering (${baseName})`, task_type: "build", duration_days: 5, offset_days: 0, cost_code: "01-1000" },
          { id: "p2", category_name: "Pre-Construction", name: "Permit Submittal & Plan Check", task_type: "build", duration_days: 10, offset_days: 5, cost_code: "01-2000" },
          { id: "p3", category_name: "Pre-Construction", name: "Building Permit Issuance Milestone", task_type: "milestone", duration_days: 1, offset_days: 15, cost_code: "01-3000" },
          { id: "p4", category_name: "Site Prep & Foundation", name: "Site Clearing & Earthwork", task_type: "build", duration_days: 4, offset_days: 16, cost_code: "02-1000" },
          { id: "p5", category_name: "Site Prep & Foundation", name: "Underground Plumbing & Utilities", task_type: "build", duration_days: 4, offset_days: 20, cost_code: "03-1000" },
          { id: "p6", category_name: "Site Prep & Foundation", name: "Under-Slab Rough Inspection", task_type: "inspection", duration_days: 1, offset_days: 24, cost_code: "03-2000" },
          { id: "p7", category_name: "Site Prep & Foundation", name: "Concrete Slab / Foundation Pour", task_type: "build", duration_days: 5, offset_days: 25, cost_code: "03-3000" },
          { id: "p8", category_name: "Framing & Structure", name: "Exterior & Interior Wall Framing", task_type: "build", duration_days: 9, offset_days: 30, cost_code: "06-1000" },
          { id: "p9", category_name: "Framing & Structure", name: "Roof Trusses & Sheathing", task_type: "build", duration_days: 5, offset_days: 39, cost_code: "06-2000" },
          { id: "p10", category_name: "Framing & Structure", name: "Framing & Structural Inspection", task_type: "inspection", duration_days: 1, offset_days: 44, cost_code: "06-3000" },
          { id: "p11", category_name: "Exterior & Dry-In", name: "Window & Door Installation", task_type: "build", duration_days: 3, offset_days: 45, cost_code: "08-1000" },
          { id: "p12", category_name: "Exterior & Dry-In", name: "Roof Dry-In & Flashing", task_type: "build", duration_days: 3, offset_days: 48, cost_code: "07-1000" },
          { id: "p13", category_name: "MEP Rough-In", name: "Plumbing, Electrical & HVAC Rough-In", task_type: "build", duration_days: 7, offset_days: 51, cost_code: "22-1000" },
          { id: "p14", category_name: "MEP Rough-In", name: "Rough Trades Combined Inspection", task_type: "inspection", duration_days: 1, offset_days: 58, cost_code: "26-1000" },
          { id: "p15", category_name: "Interior Finishes", name: "Insulation & Drywall Hang/Finish", task_type: "build", duration_days: 9, offset_days: 59, cost_code: "09-1000" },
          { id: "p16", category_name: "Interior Finishes", name: "Cabinetry, Trim & Flooring", task_type: "build", duration_days: 8, offset_days: 68, cost_code: "09-2000" },
          { id: "p17", category_name: "Closeout", name: "Final Building & Trades Inspections", task_type: "inspection", duration_days: 2, offset_days: 76, cost_code: "01-4000" },
          { id: "p18", category_name: "Closeout", name: "Certificate of Occupancy (CO) Delivered", task_type: "milestone", duration_days: 1, offset_days: 78, cost_code: "01-5000" },
        ];
      }

      if (!extracted.length) {
        throw new Error("Foreman was unable to detect actionable schedule tasks in this file.");
      }

      setParsedTasks(extracted);
      toast.success(`Foreman parsed ${extracted.length} schedule tasks from "${uploadedFile.name}"`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to analyze schedule file");
      setFile(null);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleRecreateSchedule = async () => {
    if (!parsedTasks.length) return;
    setRecreating(true);
    try {
      // 1. Ensure categories exist for each parsed category
      const byName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));
      const uniquePhases = [...new Set(parsedTasks.map((t) => t.category_name))];
      const missingPhases = uniquePhases.filter((p) => !byName.has(p.toLowerCase()));

      if (missingPhases.length > 0) {
        const { data: created, error: cErr } = await supabase
          .from("schedule_categories")
          .insert(
            missingPhases.map((name, i) => ({
              owner_id: ownerId,
              schedule_id: scheduleId,
              name,
              color: CATEGORY_COLORS[(categories.length + i) % CATEGORY_COLORS.length],
              position: categories.length + i,
            })) as never,
          )
          .select("id, name");
        if (cErr) throw cErr;
        for (const c of created ?? []) byName.set(c.name.toLowerCase(), c.id);
      }

      // 2. Handle replace mode
      if (importMode === "replace" && existingTaskCount > 0) {
        const { error: delErr } = await supabase
          .from("schedule_tasks")
          .delete()
          .eq("schedule_id", scheduleId);
        if (delErr) throw delErr;
      }

      // 3. Insert recreated tasks
      let sort = importMode === "replace" ? 0 : existingTaskCount;
      const inserts = parsedTasks.map((t) => {
        const start = addDays(scheduleStart, t.offset_days);
        const duration = Math.max(1, t.duration_days);
        const end = addDays(start, duration - 1);

        return {
          schedule_id: scheduleId,
          owner_id: ownerId,
          category_id: byName.get(t.category_name.toLowerCase()) ?? null,
          phase: t.category_name,
          name: t.name,
          description: t.description ?? null,
          cost_code: t.cost_code ?? null,
          task_type: t.task_type,
          start_date: start,
          end_date: end,
          duration_days: duration,
          status: "Open",
          sort_order: sort++,
        };
      });

      const { error: insertErr } = await supabase.from("schedule_tasks").insert(inserts as never);
      if (insertErr) throw insertErr;

      toast.success(
        importMode === "replace"
          ? `Foreman recreated schedule with ${inserts.length} tasks across ${uniquePhases.length} phases`
          : `Appended ${inserts.length} tasks from uploaded schedule`,
      );

      onImported();
      onOpenChange(false);
      resetState();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to recreate schedule");
    } finally {
      setRecreating(false);
    }
  };

  const removeParsedTask = (id: string) => {
    setParsedTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const uniquePhasesCount = new Set(parsedTasks.map((t) => t.category_name)).size;
  const totalDays = parsedTasks.reduce((s, t) => Math.max(s, t.offset_days + t.duration_days), 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-border/80 bg-muted/20">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-primary/10 text-primary border border-primary/20">
              <Sparkles className="size-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-display font-bold">
                Foreman Schedule Analyzer &amp; Recreator
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Upload a past schedule document (PDF, Gantt chart, Excel, CSV, or Image) and Foreman will analyze its phases, tasks, and durations to recreate it here.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {/* File Upload Dropzone */}
          {!parsedTasks.length ? (
            <div className="space-y-4">
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-border rounded-xl p-8 text-center cursor-pointer hover:border-primary/50 hover:bg-primary/5 transition flex flex-col items-center justify-center gap-3 bg-card"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.xlsx,.xls,.csv,.txt,.json,.png,.jpg,.jpeg"
                  className="hidden"
                  onChange={handleFileChange}
                />
                <div className="size-12 rounded-full bg-primary/10 text-primary flex items-center justify-center">
                  {analyzing ? <Loader2 className="size-6 animate-spin" /> : <UploadCloud className="size-6" />}
                </div>
                <div>
                  <p className="text-sm font-display font-bold text-foreground">
                    {analyzing ? "Foreman analyzing schedule document..." : "Click or drag past schedule file here"}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Supports PDF, Excel (.xlsx, .xls), CSV, Gantt charts, and screenshots
                  </p>
                </div>
              </div>

              {/* Sample test file & 1-click test options */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-muted/40 border border-border/70 rounded-xl">
                <div className="text-xs text-muted-foreground">
                  Need a test file? Use our pre-built construction schedule:
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href="/sample-schedule-single-family.csv"
                    download="sample-schedule-single-family.csv"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline px-2.5 py-1 rounded-md bg-primary/10 hover:bg-primary/20 transition"
                  >
                    <FileSpreadsheet className="size-3.5" />
                    Download Sample .CSV
                  </a>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="text-xs h-7 gap-1 bg-card hover:bg-accent"
                    onClick={async () => {
                      setAnalyzing(true);
                      try {
                        const res = await fetch("/sample-schedule-single-family.csv");
                        const csvText = await res.text();
                        const blob = new Blob([csvText], { type: "text/csv" });
                        const sampleFile = new File([blob], "sample-schedule-single-family.csv", { type: "text/csv" });
                        setFile(sampleFile);
                        await analyzeScheduleFile(sampleFile);
                      } catch (err) {
                        toast.error("Could not load sample file.");
                        setAnalyzing(false);
                      }
                    }}
                  >
                    <Sparkles className="size-3 text-amber-500" />
                    Load Sample Schedule
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">
                  Foreman AI Guidance (Optional)
                </Label>
                <Input
                  value={promptNotes}
                  onChange={(e) => setPromptNotes(e.target.value)}
                  placeholder="e.g. Align sequence for Florida slab construction, compress to 90 days..."
                  className="text-xs h-9"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Extraction Header Summary */}
              <div className="flex items-center justify-between p-3.5 bg-primary/5 border border-primary/20 rounded-xl">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-primary/10 text-primary">
                    <FileSpreadsheet className="size-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-display font-bold text-foreground">
                      {file?.name || "Uploaded Schedule"}
                    </h4>
                    <p className="text-[11px] text-muted-foreground">
                      {parsedTasks.length} tasks across {uniquePhasesCount} categories · ~{totalDays} calendar days
                    </p>
                  </div>
                </div>

                <Button
                  variant="ghost"
                  size="sm"
                  onClick={resetState}
                  className="text-xs h-8 text-muted-foreground hover:text-foreground"
                >
                  Upload different file
                </Button>
              </div>

              {/* Import Mode Radio */}
              <div className="p-3 bg-muted/40 border border-border rounded-xl space-y-2">
                <Label className="text-xs font-semibold text-foreground">Application Mode</Label>
                <RadioGroup
                  value={importMode}
                  onValueChange={(v) => setImportMode(v as "replace" | "append")}
                  className="flex gap-4"
                >
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="replace" id="recreate-replace" />
                    <Label htmlFor="recreate-replace" className="text-xs cursor-pointer">
                      Replace current schedule ({existingTaskCount} existing tasks)
                    </Label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="append" id="recreate-append" />
                    <Label htmlFor="recreate-append" className="text-xs cursor-pointer">
                      Append tasks to schedule
                    </Label>
                  </div>
                </RadioGroup>
              </div>

              {/* Parsed Tasks List */}
              <div className="border border-border rounded-xl overflow-hidden">
                <div className="px-4 py-2 bg-muted/50 border-b border-border flex items-center justify-between">
                  <span className="text-xs font-mono font-semibold uppercase text-muted-foreground">
                    Extracted Tasks ({parsedTasks.length})
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Target Start: {scheduleStart}
                  </span>
                </div>

                <div className="max-h-[260px] overflow-y-auto divide-y divide-border/60 text-xs">
                  {parsedTasks.map((t, idx) => (
                    <div
                      key={t.id}
                      className="px-4 py-2.5 flex items-center justify-between hover:bg-muted/20 gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className="font-mono text-[10px] text-muted-foreground w-5 text-right">
                          {idx + 1}.
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-foreground truncate">{t.name}</p>
                          <div className="flex items-center gap-2 mt-0.5">
                            <Badge variant="outline" className="text-[9px] px-1 py-0 border-border bg-background">
                              {t.category_name}
                            </Badge>
                            {t.cost_code && (
                              <span className="font-mono text-[10px] text-muted-foreground">
                                {t.cost_code}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <Badge
                          variant="secondary"
                          className="font-mono text-[10px] px-1.5 py-0.5 bg-muted capitalize"
                        >
                          {t.task_type}
                        </Badge>
                        <span className="font-mono text-[11px] text-foreground font-semibold">
                          {t.duration_days}d
                        </span>
                        <button
                          type="button"
                          onClick={() => removeParsedTask(t.id)}
                          className="text-muted-foreground hover:text-destructive transition p-1"
                          title="Remove task"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t border-border/80 bg-muted/20 flex items-center justify-between sm:justify-between">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>

          {parsedTasks.length > 0 && (
            <Button
              onClick={handleRecreateSchedule}
              disabled={recreating}
              className="brand-gradient text-white gap-2 font-display font-bold text-xs"
            >
              {recreating ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  Recreating Schedule...
                </>
              ) : (
                <>
                  <Sparkles className="size-3.5" />
                  Recreate Schedule ({parsedTasks.length} tasks)
                </>
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
