import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { VendorPicker } from "@/components/vendor-picker";
import { useAssignableTeam } from "@/hooks/use-assignable-team";
import { useCompanyVendors } from "@/hooks/use-company-vendors";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  addDays, daysBetween, fmtDate, todayISO, wouldCycle,
} from "@/lib/schedule-graph";
import {
  Plus, Trash2, Paperclip, MessageSquare, Flag, ArrowRight, ArrowLeft,
  Loader2, Send, Download, CheckCircle2, AlertTriangle, ShieldAlert, Undo2,
} from "lucide-react";
import { getScheduleTaskComments, postScheduleTaskComment } from "@/lib/schedules.functions";
import type { ScheduleTask, TaskLink, ScheduleCategory } from "@/lib/schedule-types";
import { TASK_TYPE_META, TASK_TYPES } from "@/lib/schedule-types";
import {
  validateScheduleTask,
  getTaskOverrides,
  saveTaskOverride,
  removeTaskOverride,
  type ValidationIssue,
  type ValidationOverride,
  type ValidationRuleId,
  type ProjectModelContext,
} from "@/lib/schedule-validation";

type ChecklistItem = { id: string; text: string; done: boolean };

export function TaskPanel({
  task,
  tasks,
  links,
  categories,
  scheduleId,
  ownerId,
  modelContext,
  hasPhotosOrFiles: hasPhotosOrFilesProp,
  onClose,
  onPatch,
  onDatesChanged,
  onDelete,
}: {
  task: ScheduleTask | null;
  tasks: ScheduleTask[];
  links: TaskLink[];
  categories: ScheduleCategory[];
  scheduleId: string;
  ownerId: string;
  modelContext?: ProjectModelContext | null;
  hasPhotosOrFiles?: boolean;
  onClose: () => void;
  onPatch: (id: string, patch: Partial<ScheduleTask>) => Promise<void>;
  onDatesChanged: (id: string, patch: { start_date?: string; duration_days?: number; end_date?: string }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const qc = useQueryClient();
  const team = useAssignableTeam();
  const { data: vendors = [] } = useCompanyVendors();

  const t = task;
  const checklist: ChecklistItem[] = useMemo(
    () => (Array.isArray(t?.checklist) ? (t!.checklist as unknown as ChecklistItem[]) : []),
    [t],
  );

  const predecessors = useMemo(
    () => links.filter((l) => l.successor_id === t?.id),
    [links, t],
  );
  const successors = useMemo(
    () => links.filter((l) => l.predecessor_id === t?.id),
    [links, t],
  );
  const taskName = (id: string) => tasks.find((x) => x.id === id)?.name ?? "—";

  const variance =
    t?.baseline_end ? daysBetween(t.baseline_end, t.actual_end || t.end_date) : null;

  // Query files to verify attachments (for S10 completion rule)
  const { data: taskFiles = [] } = useQuery({
    queryKey: ["schedule_task_files", t?.id],
    queryFn: async () => {
      if (!t?.id) return [];
      const { data, error } = await supabase
        .from("schedule_task_files")
        .select("*")
        .eq("task_id", t.id);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!t?.id,
  });

  const hasPhotosOrFiles = useMemo(() => {
    if (hasPhotosOrFilesProp) return true;
    return taskFiles.some(
      (f) =>
        f.mime_type?.startsWith("image/") ||
        /\.(jpe?g|png|webp|heic|pdf)$/i.test(f.file_name),
    );
  }, [taskFiles, hasPhotosOrFilesProp]);

  const [overridesTick, setOverridesTick] = useState(0);
  const [currentUserEmail, setCurrentUserEmail] = useState<string>("Authorized User");
  const [overrideInputRule, setOverrideInputRule] = useState<ValidationRuleId | null>(null);
  const [overrideReason, setOverrideReason] = useState<string>("");

  const [pendingAssigneeKind, setPendingAssigneeKind] = useState<string | null>(null);

  // Reset local kind when task changes
  useEffect(() => {
    setPendingAssigneeKind(null);
  }, [t?.id]);

  const overrides = useMemo(() => {
    if (!t?.id) return [];
    return getTaskOverrides(scheduleId, t.id);
  }, [scheduleId, t?.id, overridesTick]);

  const validationIssues = useMemo(() => {
    if (!t) return [];
    return validateScheduleTask({
      task: t,
      tasks,
      links,
      hasPhotosOrFiles,
      modelContext,
    });
  }, [t, tasks, links, hasPhotosOrFiles, modelContext]);

  const activeIssues = useMemo(() => {
    return validationIssues.filter((i) => !overrides.some((o) => o.ruleId === i.ruleId));
  }, [validationIssues, overrides]);

  // Toast notification whenever active schedule validation issues exist for the current task
  const lastToastedRuleKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!t?.id || activeIssues.length === 0) {
      lastToastedRuleKeyRef.current = null;
      return;
    }
    const currentRuleKey = `${t.id}:${activeIssues.map((i) => i.ruleId).sort().join(",")}`;
    if (lastToastedRuleKeyRef.current !== currentRuleKey) {
      lastToastedRuleKeyRef.current = currentRuleKey;
      const primaryIssue = activeIssues[0];
      const count = activeIssues.length;
      toast.warning(primaryIssue.title, {
        description:
          count > 1
            ? `${primaryIssue.description} (+${count - 1} more issue${count > 2 ? "s" : ""})`
            : primaryIssue.description,
        duration: 6000,
      });
    }
  }, [t?.id, activeIssues]);

  const handleApplyOverride = (ruleId: ValidationRuleId) => {
    if (!t || !overrideReason.trim()) {
      toast.error("Please provide a reason for the override.");
      return;
    }
    saveTaskOverride(scheduleId, t.id, {
      ruleId,
      reason: overrideReason.trim(),
      overriddenBy: currentUserEmail,
      timestamp: new Date().toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
    });
    setOverrideInputRule(null);
    setOverrideReason("");
    setOverridesTick((c) => c + 1);
    toast.success("Schedule validation rule overridden");
  };

  const handleRemoveOverride = (ruleId: ValidationRuleId) => {
    if (!t) return;
    removeTaskOverride(scheduleId, t.id, ruleId);
    setOverridesTick((c) => c + 1);
    toast.info("Override revoked — rule flag restored");
  };

  // ---- dependency mutations ----
  const addLink = async (dir: "before" | "after", otherId: string) => {
    if (!t) return;
    const predecessor_id = dir === "before" ? otherId : t.id;
    const successor_id = dir === "before" ? t.id : otherId;
    if (wouldCycle(links, predecessor_id, successor_id)) {
      toast.error("That would create a circular dependency");
      return;
    }
    const { error } = await supabase.from("schedule_task_links").insert({
      owner_id: ownerId, schedule_id: scheduleId, predecessor_id, successor_id,
    } as never);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["schedule_task_links", scheduleId] });
    // Re-flow the chain from the predecessor.
    await onDatesChanged(predecessor_id, {});
  };

  const removeLink = async (id: string) => {
    const { error } = await supabase.from("schedule_task_links").delete().eq("id", id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["schedule_task_links", scheduleId] });
  };

  if (!t) return null;

  const setChecklist = (next: ChecklistItem[]) =>
    onPatch(t.id, { checklist: next as never });

  return (
    <Sheet open={!!t} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-xl p-0 overflow-y-auto">
        <SheetTitle className="sr-only">{t?.name ?? "Task details"}</SheetTitle>
        <SheetDescription className="sr-only">Task details, assignments, and checklist</SheetDescription>
        {/* Header */}
        <div className="px-5 pt-5 pb-4 border-b border-border sticky top-0 bg-background z-10">
          <div className="flex items-center gap-2 mb-2">
            <span
              className={cn(
                "text-[10px] font-mono uppercase border rounded px-2 py-0.5 inline-flex items-center leading-none font-semibold",
                TASK_TYPE_META[t.task_type]?.chipClass,
              )}
            >
              {TASK_TYPE_META[t.task_type]?.label}
            </span>
            {variance != null && (
              <span
                className={cn(
                  "text-[10px] font-mono uppercase border rounded px-2 py-0.5 inline-flex items-center leading-none font-semibold",
                  variance > 0
                    ? "border-red-500/40 bg-red-500/10 text-red-500"
                    : variance < 0
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600"
                    : "border-border text-muted-foreground",
                )}
              >
                {variance > 0 ? `${variance}d behind baseline` : variance < 0 ? `${-variance}d ahead` : "On baseline"}
              </span>
            )}
            {activeIssues.length > 0 && (
              <span className="text-[10px] font-mono uppercase border rounded px-2 py-0.5 border-amber-500/40 bg-amber-500/10 text-amber-500 inline-flex items-center gap-1 leading-none font-semibold">
                <AlertTriangle className="size-3" />
                {activeIssues.length} rule {activeIssues.length === 1 ? "flag" : "flags"}
              </span>
            )}
            <button
              onClick={() => { onDelete(t.id); onClose(); }}
              className="ml-auto text-muted-foreground hover:text-destructive transition-colors p-1"
              aria-label="Delete task"
            >
              <Trash2 className="size-4" />
            </button>
          </div>
          <input
            key={`name-${t.id}`}
            defaultValue={t.name}
            onBlur={(e) => e.currentTarget.value !== t.name && onPatch(t.id, { name: e.currentTarget.value })}
            className="w-full text-base font-display font-bold text-foreground bg-transparent border-b border-transparent hover:border-border focus:border-primary focus:outline-none py-1.5 transition-colors"
          />
        </div>

        <div className="p-5 space-y-6">
          {/* S10 Schedule Validation Alerts */}
          {validationIssues.length > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-500 uppercase tracking-wider font-mono">
                  <AlertTriangle className="size-4" /> Schedule Validation Alerts (S10)
                </div>
                <span className="text-[10px] font-mono text-muted-foreground">
                  Warns rather than blocks · Overridable
                </span>
              </div>

              <div className="space-y-2">
                {validationIssues.map((issue) => {
                  const existingOverride = overrides.find((o) => o.ruleId === issue.ruleId);
                  const isEditingThisOverride = overrideInputRule === issue.ruleId;

                  if (existingOverride) {
                    return (
                      <div
                        key={issue.ruleId}
                        className="flex items-start justify-between gap-3 p-2.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5 font-semibold text-emerald-600">
                            <CheckCircle2 className="size-3.5" />
                            <span>{issue.title} (Overridden)</span>
                          </div>
                          <p className="text-muted-foreground text-[11px]">
                            <strong>Reason:</strong> &ldquo;{existingOverride.reason}&rdquo;
                          </p>
                          <p className="text-[10px] text-muted-foreground/70 font-mono">
                            Overridden by {existingOverride.overriddenBy} · {existingOverride.timestamp}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-[11px] text-muted-foreground hover:text-destructive"
                          onClick={() => handleRemoveOverride(issue.ruleId)}
                        >
                          <Undo2 className="size-3 mr-1" /> Restore Flag
                        </Button>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={issue.ruleId}
                      className="p-3 rounded bg-amber-500/10 border border-amber-500/30 text-xs space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-amber-600 flex items-center gap-1.5">
                            <AlertTriangle className="size-3.5 shrink-0" />
                            {issue.title}
                          </div>
                          <p className="text-muted-foreground text-xs mt-0.5">{issue.description}</p>
                        </div>
                        {!isEditingThisOverride && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-xs border-amber-500/40 text-amber-600 hover:bg-amber-500/10 shrink-0"
                            onClick={() => {
                              setOverrideInputRule(issue.ruleId);
                              setOverrideReason("");
                            }}
                          >
                            Override…
                          </Button>
                        )}
                      </div>

                      {isEditingThisOverride && (
                        <div className="mt-2 pt-2 border-t border-amber-500/20 space-y-2">
                          <label className="text-[11px] font-medium text-foreground block">
                            Override reason (required — records author &amp; timestamp):
                          </label>
                          <Input
                            value={overrideReason}
                            onChange={(e) => setOverrideReason(e.target.value)}
                            placeholder="e.g. Saturday work authorized by PM; site access approved"
                            className="h-8 text-xs bg-background"
                            autoFocus
                          />
                          <div className="flex items-center gap-2 justify-end">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 text-xs"
                              onClick={() => setOverrideInputRule(null)}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white"
                              onClick={() => handleApplyOverride(issue.ruleId)}
                            >
                              Save Override
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <Field label="Description">
            <Textarea
              key={`desc-${t.id}`}
              defaultValue={t.description ?? ""}
              placeholder="What happens in this task?"
              rows={3}
              onBlur={(e) =>
                e.currentTarget.value !== (t.description ?? "") &&
                onPatch(t.id, { description: e.currentTarget.value })
              }
            />
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Task type">
              <Select value={t.task_type} onValueChange={(v) => onPatch(t.id, { task_type: v as ScheduleTask["task_type"] })}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TASK_TYPES.map((k) => (
                    <SelectItem key={k} value={k}>{TASK_TYPE_META[k].label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Cost code">
              <Input
                key={`cc-${t.id}`}
                defaultValue={t.cost_code ?? ""}
                placeholder="e.g. 03-300 Concrete"
                onBlur={(e) =>
                  e.currentTarget.value !== (t.cost_code ?? "") && onPatch(t.id, { cost_code: e.currentTarget.value })
                }
                className="h-9 text-xs"
              />
            </Field>
          </div>

          <Field label="Category">
            <Select
              value={t.category_id ?? "__none"}
              onValueChange={(v) => onPatch(t.id, { category_id: v === "__none" ? null : v })}
            >
              <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Uncategorized" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">Uncategorized ({t.phase})</SelectItem>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          {/* ---------------- Dates ---------------- */}
          <Group title="Dates">
            <div className="grid grid-cols-2 gap-4">
              <Field label="Start">
                <Input
                  type="date"
                  value={t.start_date}
                  onChange={(e) => onDatesChanged(t.id, { start_date: e.target.value })}
                  className="h-9 text-xs"
                />
              </Field>
              <Field label="Finish">
                <Input
                  type="date"
                  value={t.end_date}
                  onChange={(e) => onDatesChanged(t.id, { end_date: e.target.value })}
                  className="h-9 text-xs"
                />
              </Field>
            </div>
            <div className="flex items-center justify-between rounded border border-border px-3 py-2">
              <span className="text-xs text-muted-foreground">Duration (auto-calculated)</span>
              <span className="font-mono text-sm tabular-nums">
                {Math.max(1, daysBetween(t.start_date, t.end_date) + 1)} days
              </span>
            </div>

            <ConfirmRow
              label="Confirm it actually started"
              checked={t.start_confirmed}
              date={t.actual_start}
              fallback={t.start_date}
              onToggle={(on) =>
                onPatch(t.id, { start_confirmed: on, actual_start: on ? t.actual_start || t.start_date : null })
              }
              onDate={(d) => onPatch(t.id, { actual_start: d })}
            />
            <ConfirmRow
              label="Confirm it actually finished"
              checked={t.end_confirmed}
              date={t.actual_end}
              fallback={t.end_date}
              onToggle={(on) =>
                onPatch(t.id, {
                  end_confirmed: on,
                  actual_end: on ? t.actual_end || t.end_date : null,
                  status: on ? "Completed" : t.status,
                })
              }
              onDate={(d) => onPatch(t.id, { actual_end: d })}
            />

            <Field label="Repeats">
              <Select value={t.repeat_rule || "none"} onValueChange={(v) => onPatch(t.id, { repeat_rule: v })}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Does not repeat</SelectItem>
                  <SelectItem value="daily">Daily</SelectItem>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="biweekly">Every two weeks</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </Group>

          {/* ---------------- Baseline ---------------- */}
          <Group title="Baseline">
            <div className="rounded border border-border p-3 space-y-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Flag className="size-3.5" />
                {t.baseline_start && t.baseline_end ? (
                  <span>
                    Baseline: {fmtDate(t.baseline_start)} – {fmtDate(t.baseline_end)}
                  </span>
                ) : (
                  <span>No baseline set for this task.</span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  type="date"
                  value={t.baseline_start ?? ""}
                  onChange={(e) => onPatch(t.id, { baseline_start: e.target.value || null })}
                  className="h-9 text-xs"
                />
                <Input
                  type="date"
                  value={t.baseline_end ?? ""}
                  onChange={(e) => onPatch(t.id, { baseline_end: e.target.value || null })}
                  className="h-9 text-xs"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onPatch(t.id, { baseline_start: t.start_date, baseline_end: t.end_date })}
                >
                  Set from current dates
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const dur = Math.max(1, daysBetween(t.start_date, t.end_date));
                    onPatch(t.id, { baseline_start: todayISO(), baseline_end: addDays(todayISO(), dur) });
                  }}
                >
                  Set from today
                </Button>
                {(t.baseline_start || t.baseline_end) && (
                  <Button size="sm" variant="ghost" onClick={() => onPatch(t.id, { baseline_start: null, baseline_end: null })}>
                    Clear
                  </Button>
                )}
              </div>
            </div>
          </Group>

          {/* ---------------- Assignee ---------------- */}
          {(() => {
            const kind = pendingAssigneeKind ?? (t.assignee_kind || (t.vendor_id ? "vendor" : (t.assignee ? "member" : "unassigned")));
            return (
              <Group title="Assigned to">
                <Select
                  value={kind}
                  onValueChange={(v) => {
                    setPendingAssigneeKind(v);
                    onPatch(t.id, {
                      assignee_kind: v,
                      ...(v === "vendor" ? { assignee: null } : { vendor_id: null }),
                    });
                  }}
                >
                  <SelectTrigger className="h-9 text-xs w-[220px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unassigned">Unassigned</SelectItem>
                    <SelectItem value="member">Company team member</SelectItem>
                    <SelectItem value="vendor">Vendor / subcontractor</SelectItem>
                  </SelectContent>
                </Select>

                {kind === "vendor" ? (
                  <div className="space-y-2 pt-1">
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-muted-foreground">Select Vendor / Subcontractor</div>
                      <VendorPicker
                        value={t.vendor_id ?? null}
                        placeholder="Search & choose vendor…"
                        onChange={(id) => onPatch(t.id, { vendor_id: id, assignee_kind: "vendor" })}
                      />
                    </div>
                    <div className="space-y-1 pt-1">
                      <div className="text-[11px] font-medium text-muted-foreground">Contract / Task Amount ($)</div>
                      <Input
                        type="number"
                        placeholder="e.g. 10000"
                        value={t.amount ?? ""}
                        onChange={(e) => onPatch(t.id, { amount: e.target.value ? Number(e.target.value) : null })}
                        className="h-8 text-xs font-mono"
                      />
                      <p className="text-[10px] text-muted-foreground">
                        Vendor payment terms will forecast deposit and balance cash-flow in Finance reports.
                      </p>
                    </div>
                  </div>
                ) : kind === "member" ? (
                  <div className="space-y-1 pt-1">
                    <div className="text-[11px] font-medium text-muted-foreground">Select Team Member</div>
                    <Select value={t.assignee ?? ""} onValueChange={(v) => onPatch(t.id, { assignee: v, assignee_kind: "member" })}>
                      <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Pick a team member" /></SelectTrigger>
                      <SelectContent>
                        {team.length === 0 && <SelectItem value="__none" disabled>No team members yet</SelectItem>}
                        {team.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}

                {kind === "vendor" && t.vendor_id && (
                  <p className="text-[11px] text-muted-foreground">
                    {vendors.find((v) => v.id === t.vendor_id)?.category ?? "Vendor"} · from your vendor directory
                  </p>
                )}
              </Group>
            );
          })()}

          {/* ---------------- Checklist ---------------- */}
          <Group title={`Checklist${checklist.length ? ` (${checklist.filter((c) => c.done).length}/${checklist.length})` : ""}`}>
            <div className="space-y-1.5">
              {checklist.map((c, i) => (
                <div key={c.id} className="flex items-center gap-2">
                  <Checkbox
                    checked={c.done}
                    onCheckedChange={(v) => {
                      const next = [...checklist];
                      next[i] = { ...c, done: !!v };
                      setChecklist(next);
                    }}
                  />
                  <Input
                    defaultValue={c.text}
                    onBlur={(e) => {
                      if (e.currentTarget.value === c.text) return;
                      const next = [...checklist];
                      next[i] = { ...c, text: e.currentTarget.value };
                      setChecklist(next);
                    }}
                    className={cn("h-8 text-xs", c.done && "line-through text-muted-foreground")}
                  />
                  <button
                    onClick={() => setChecklist(checklist.filter((x) => x.id !== c.id))}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setChecklist([...checklist, { id: crypto.randomUUID(), text: "", done: false }])
              }
            >
              <Plus className="size-3.5 mr-1.5" /> Add checklist item
            </Button>
          </Group>

          {/* ---------------- Dependencies ---------------- */}
          <Group title="Dependencies">
            <DependencyList
              icon={<ArrowLeft className="size-3" />}
              title="Before this task"
              rows={predecessors.map((l) => ({ id: l.id, label: taskName(l.predecessor_id) }))}
              options={tasks.filter(
                (x) => x.id !== t.id && !predecessors.some((l) => l.predecessor_id === x.id),
              )}
              onAdd={(id) => addLink("before", id)}
              onRemove={removeLink}
            />
            <DependencyList
              icon={<ArrowRight className="size-3" />}
              title="After this task"
              rows={successors.map((l) => ({ id: l.id, label: taskName(l.successor_id) }))}
              options={tasks.filter(
                (x) => x.id !== t.id && !successors.some((l) => l.successor_id === x.id),
              )}
              onAdd={(id) => addLink("after", id)}
              onRemove={removeLink}
            />
            <p className="text-[11px] text-muted-foreground">
              Moving this task's finish date automatically pushes everything linked after it, and the whole schedule
              re-flows.
            </p>
          </Group>

          <TaskFiles taskId={t.id} ownerId={ownerId} />
          <TaskComments taskId={t.id} ownerId={ownerId} />
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ---------------------------------------------------------------- helpers

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="text-[10px] font-mono uppercase tracking-widest text-accent-yellow border-b border-border pb-1.5">
        {title}
      </div>
      {children}
    </div>
  );
}

function ConfirmRow({
  label, checked, date, fallback, onToggle, onDate,
}: {
  label: string;
  checked: boolean;
  date: string | null | undefined;
  fallback: string;
  onToggle: (on: boolean) => void;
  onDate: (d: string) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded border border-border px-3 py-2">
      <div className="flex items-center gap-2 min-w-0">
        <Switch checked={checked} onCheckedChange={onToggle} />
        <span className="text-xs text-muted-foreground truncate">{label}</span>
      </div>
      {checked && (
        <Input
          type="date"
          value={date ?? fallback}
          onChange={(e) => onDate(e.target.value)}
          className="h-8 w-[140px] text-xs"
        />
      )}
    </div>
  );
}

function DependencyList({
  icon, title, rows, options, onAdd, onRemove,
}: {
  icon: React.ReactNode;
  title: string;
  rows: { id: string; label: string }[];
  options: ScheduleTask[];
  onAdd: (taskId: string) => void;
  onRemove: (linkId: string) => void;
}) {
  return (
    <div className="rounded border border-border p-3 space-y-2">
      <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
        {icon} {title}
      </div>
      {rows.length === 0 && <div className="text-xs text-muted-foreground">None</div>}
      {rows.map((r) => (
        <div key={r.id} className="flex items-center justify-between gap-2 text-xs">
          <span className="truncate">{r.label}</span>
          <button onClick={() => onRemove(r.id)} className="text-muted-foreground hover:text-destructive shrink-0">
            <Trash2 className="size-3" />
          </button>
        </div>
      ))}
      <Select value="" onValueChange={onAdd}>
        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Link a task…" /></SelectTrigger>
        <SelectContent>
          {options.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

function TaskFiles({ taskId, ownerId }: { taskId: string; ownerId: string }) {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const { data: files = [] } = useQuery({
    queryKey: ["schedule_task_files", taskId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedule_task_files").select("*").eq("task_id", taskId).order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const path = `${ownerId}/schedule-tasks/${taskId}/${Date.now()}-${file.name}`;
      const { error } = await supabase.storage.from("deal-files").upload(path, file);
      if (error) throw error;
      const { error: insErr } = await supabase.from("schedule_task_files").insert({
        owner_id: ownerId, task_id: taskId, storage_path: path,
        file_name: file.name, mime_type: file.type, size_bytes: file.size,
      } as never);
      if (insErr) throw insErr;
      qc.invalidateQueries({ queryKey: ["schedule_task_files", taskId] });
      toast.success("File attached");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const open = async (path: string) => {
    const { data } = await supabase.storage.from("deal-files").createSignedUrl(path, 60);
    if (data?.signedUrl) window.open(data.signedUrl, "_blank");
  };

  return (
    <Group title="Files">
      <div className="space-y-1.5">
        {files.map((f) => (
          <div key={f.id} className="flex items-center justify-between gap-2 rounded border border-border px-3 py-1.5 text-xs">
            <span className="truncate flex items-center gap-2">
              <Paperclip className="size-3 text-muted-foreground shrink-0" /> {f.file_name}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button onClick={() => open(f.storage_path)} className="text-primary hover:underline">
                <Download className="size-3" />
              </button>
              <button
                onClick={async () => {
                  await supabase.from("schedule_task_files").delete().eq("id", f.id);
                  qc.invalidateQueries({ queryKey: ["schedule_task_files", taskId] });
                }}
                className="text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3" />
              </button>
            </div>
          </div>
        ))}
        {files.length === 0 && <div className="text-xs text-muted-foreground">No files attached.</div>}
      </div>
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }}
      />
      <Button size="sm" variant="outline" disabled={busy} onClick={() => inputRef.current?.click()}>
        {busy ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <Paperclip className="size-3.5 mr-1.5" />}
        Attach file
      </Button>
    </Group>
  );
}

function TaskComments({ taskId, ownerId }: { taskId: string; ownerId: string }) {
  const qc = useQueryClient();
  const team = useAssignableTeam();
  const [body, setBody] = useState("");
  const [mention, setMention] = useState<string>("");
  const [sending, setSending] = useState(false);
  const [me, setMe] = useState<{ id: string; email: string | null; name?: string | null } | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) =>
      setMe(
        data.user
          ? {
              id: data.user.id,
              email: data.user.email ?? null,
              name: data.user.user_metadata?.full_name || data.user.email?.split("@")[0] || null,
            }
          : null,
      ),
    );
  }, []);

  const { data: comments = [] } = useQuery({
    queryKey: ["schedule_task_comments", taskId],
    queryFn: async () => {
      try {
        const res = await getScheduleTaskComments({ data: { taskId } });
        return res ?? [];
      } catch (err) {
        console.warn("[TaskComments] Server fn failed, trying client query:", err);
        const { data, error } = await supabase
          .from("schedule_task_comments")
          .select("*")
          .eq("task_id", taskId)
          .order("created_at");
        if (error) throw error;
        return data ?? [];
      }
    },
  });

  const send = async () => {
    if (!body.trim() || sending) return;
    setSending(true);
    try {
      let currentUser = me;
      if (!currentUser) {
        const { data: authData } = await supabase.auth.getUser();
        if (authData?.user) {
          currentUser = {
            id: authData.user.id,
            email: authData.user.email ?? null,
            name: authData.user.user_metadata?.full_name || authData.user.email?.split("@")[0] || null,
          };
          setMe(currentUser);
        }
      }

      const authorName = currentUser?.name || currentUser?.email || "Team Member";
      const authorId = currentUser?.id || ownerId;
      const mentionVal = mention === "all" ? "All Teams" : (mention || null);

      try {
        await postScheduleTaskComment({
          data: {
            taskId,
            ownerId: ownerId || null,
            authorId,
            authorName,
            body: body.trim(),
            mentionedEmail: mentionVal,
          },
        });
      } catch (err: any) {
        console.warn("[TaskComments] Server fn failed, trying client insert:", err);
        const { error: clientErr } = await supabase.from("schedule_task_comments").insert({
          owner_id: ownerId || authorId,
          task_id: taskId,
          author_id: authorId,
          author_name: authorName,
          body: body.trim(),
          mentioned_email: mentionVal,
        } as never);
        if (clientErr) throw new Error(clientErr.message || err?.message || "Failed to post message");
      }

      setBody("");
      setMention("");
      toast.success("Message posted");
      qc.invalidateQueries({ queryKey: ["schedule_task_comments", taskId] });
    } catch (e: any) {
      toast.error(e?.message || "Failed to post message");
    } finally {
      setSending(false);
    }
  };

  return (
    <Group title="Messages">
      <div className="space-y-2">
        {comments.map((c: any) => (
          <div key={c.id} className="rounded border border-border bg-muted/10 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase text-muted-foreground">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <MessageSquare className="size-3 text-primary" />
                <span>{c.author_name ?? "Team Member"}</span>
              </div>
              <span>
                {c.created_at
                  ? new Date(c.created_at).toLocaleString("en-US", {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })
                  : "Just now"}
              </span>
            </div>
            {c.mentioned_email && (
              <div className="flex items-center gap-1 text-[11px] font-semibold text-accent-yellow">
                <span>@{c.mentioned_email}</span>
                {c.mentioned_email === "All Teams" && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-accent-yellow/20 uppercase font-mono font-bold tracking-wider">
                    Broadcast
                  </span>
                )}
              </div>
            )}
            <div className="text-xs whitespace-pre-wrap text-foreground/90">{c.body}</div>
          </div>
        ))}
        {comments.length === 0 && (
          <div className="text-xs text-muted-foreground py-1">
            No messages yet. Ask a teammate about this task — for example, when materials are getting ordered.
          </div>
        )}
      </div>

      <div className="space-y-2 pt-2 border-t border-border/40">
        <Select value={mention} onValueChange={setMention}>
          <SelectTrigger className="h-8 text-xs w-[260px]">
            <SelectValue placeholder="Message someone (optional)" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">📢 @All Teams (Broadcast)</SelectItem>
            {team.map((m) => (
              <SelectItem key={m} value={m}>
                @{m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={2}
          placeholder="Write a message about this task…"
          className="text-xs"
        />
        <Button size="sm" onClick={send} disabled={!body.trim() || sending}>
          {sending ? (
            <Loader2 className="size-3.5 mr-1.5 animate-spin" />
          ) : (
            <Send className="size-3.5 mr-1.5" />
          )}
          {sending ? "Posting..." : "Post message"}
        </Button>
      </div>
    </Group>
  );
}

export { CheckCircle2 };
