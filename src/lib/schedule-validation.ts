import { useState, useEffect } from "react";
import type { ScheduleTask, TaskLink } from "@/lib/schedule-types";

export type ValidationRuleId =
  | "predecessor_conflict"
  | "weekend_date"
  | "complete_without_proof"
  | "model_scope_mismatch";

export type ValidationIssue = {
  ruleId: ValidationRuleId;
  title: string;
  description: string;
  severity: "warning";
};

export type ValidationOverride = {
  ruleId: ValidationRuleId;
  reason: string;
  overriddenBy: string;
  timestamp: string;
};

export type ProjectModelContext = {
  modelName?: string | null;
  stories?: number | null;
  foundationType?: "slab" | "crawlspace" | "basement" | null;
  hasPool?: boolean;
  propertyType?: string | null;
};

function isWeekend(dateStr?: string | null): boolean {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  // Parse in UTC noon to avoid time zone shift
  const d = new Date(`${dateStr}T12:00:00Z`);
  const day = d.getUTCDay();
  return day === 0 || day === 6; // 0 = Sunday, 6 = Saturday
}

function getDayName(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  return d.getUTCDay() === 6 ? "Saturday" : "Sunday";
}

/**
 * Validates a schedule task according to the 4 core S10 rules:
 * 1. Task starting before predecessor finishes
 * 2. Task dated on a weekend
 * 3. Task marked complete with no cost booked and no photo/doc attached
 * 4. Scope line that does not apply to the selected model
 */
export function validateScheduleTask(params: {
  task: ScheduleTask;
  tasks: ScheduleTask[];
  links: TaskLink[];
  hasPhotosOrFiles?: boolean;
  modelContext?: ProjectModelContext | null;
}): ValidationIssue[] {
  const { task, tasks, links, hasPhotosOrFiles = false, modelContext } = params;
  const issues: ValidationIssue[] = [];

  // --------------------------------------------------------------------------
  // Rule 1: Task starting before predecessor finishes OR marked complete before it started
  // --------------------------------------------------------------------------
  const effectiveStart = task.actual_start || task.start_date;
  const effectiveEnd = task.actual_end || task.end_date;

  const isCompleteEarlyCheck =
    task.status?.toLowerCase() === "complete" ||
    task.status?.toLowerCase() === "completed" ||
    task.percent_complete === 100 ||
    task.end_confirmed;

  // 1a. Task marked complete before it had started
  if (isCompleteEarlyCheck && effectiveStart && effectiveEnd && effectiveEnd < effectiveStart) {
    issues.push({
      ruleId: "predecessor_conflict",
      title: "Completed Before Start Date",
      description: `Task is marked complete on ${effectiveEnd}, which is before its scheduled start date (${effectiveStart}).`,
      severity: "warning",
    });
  }

  // 1b. Task starting before predecessor finishes
  if (effectiveStart) {
    const predecessorLinks = links.filter((l) => l.successor_id === task.id);
    for (const link of predecessorLinks) {
      const pred = tasks.find((t) => t.id === link.predecessor_id);
      if (!pred) continue;
      const predFinish = pred.actual_end || pred.end_date;
      if (predFinish && effectiveStart < predFinish) {
        issues.push({
          ruleId: "predecessor_conflict",
          title: "Predecessor Sequence Conflict",
          description: `Task starts on ${effectiveStart}, which is before predecessor "${pred.name}" finishes (${predFinish}).`,
          severity: "warning",
        });
        break; // One predecessor conflict is sufficient to warn
      }
    }
  }

  // --------------------------------------------------------------------------
  // Rule 2: Task dated on a weekend
  // --------------------------------------------------------------------------
  const weekendDates: string[] = [];
  if (isWeekend(task.start_date)) {
    weekendDates.push(`${task.start_date} (${getDayName(task.start_date)} start)`);
  }
  if (isWeekend(task.end_date) && task.end_date !== task.start_date) {
    weekendDates.push(`${task.end_date} (${getDayName(task.end_date)} finish)`);
  }
  if (task.actual_start && isWeekend(task.actual_start) && task.actual_start !== task.start_date) {
    weekendDates.push(`${task.actual_start} (actual start)`);
  }
  if (task.actual_end && isWeekend(task.actual_end) && task.actual_end !== task.end_date) {
    weekendDates.push(`${task.actual_end} (actual finish)`);
  }

  if (weekendDates.length > 0) {
    issues.push({
      ruleId: "weekend_date",
      title: "Weekend Work Scheduled",
      description: `Task is dated on a weekend: ${weekendDates.join(", ")}. Verify trade and inspection availability.`,
      severity: "warning",
    });
  }

  // --------------------------------------------------------------------------
  // Rule 3: Task marked complete with no cost booked and no photo attached
  // --------------------------------------------------------------------------
  const isComplete =
    task.status?.toLowerCase() === "complete" ||
    task.status?.toLowerCase() === "completed" ||
    task.percent_complete === 100 ||
    task.end_confirmed;

  const hasCostBooked = task.amount != null && task.amount > 0;

  if (isComplete && !hasCostBooked && !hasPhotosOrFiles) {
    issues.push({
      ruleId: "complete_without_proof",
      title: "Completed Without Cost or Photo",
      description:
        "Task is marked complete, but has no cost booked ($0) and no verification photo or document attached.",
      severity: "warning",
    });
  }

  // --------------------------------------------------------------------------
  // Rule 4: Scope line that does not apply to the selected model
  // --------------------------------------------------------------------------
  const text = `${task.name} ${task.description || ""} ${task.phase || ""}`.toLowerCase();

  // Check 4a: Single-story model with multi-story / upper level tasks
  const isSingleStory =
    modelContext?.stories === 1 ||
    (modelContext?.modelName && /single[-\s]?story|1[-\s]?story|ranch/i.test(modelContext.modelName));

  if (
    isSingleStory &&
    (/\b2nd\s*floor\b|\bsecond\s*floor\b|\bupper\s*level\b|\bstair\s*framing\b|\bsecond\s*story\b/i.test(
      text,
    ))
  ) {
    issues.push({
      ruleId: "model_scope_mismatch",
      title: "Scope Incompatible With Model",
      description: `Task involves multi-story scope ("${task.name}"), but the selected model is single-story.`,
      severity: "warning",
    });
  }

  // Check 4b: Slab foundation with basement scopes
  const isSlabFoundation =
    modelContext?.foundationType === "slab" ||
    (modelContext?.modelName && /slab/i.test(modelContext.modelName));

  if (
    isSlabFoundation &&
    (/\bbasement\b|\bcrawlspace\b|\bcrawl\s*space\b|\bfoundation\s*pit\b/i.test(text))
  ) {
    issues.push({
      ruleId: "model_scope_mismatch",
      title: "Scope Incompatible With Foundation Model",
      description: `Task mentions basement or crawlspace work ("${task.name}"), but the selected foundation is slab-on-grade.`,
      severity: "warning",
    });
  }

  // Check 4c: No pool project with pool trades
  if (
    modelContext?.hasPool === false &&
    (/\bpool\s*(gunite|plaster|coping|tile|equipment|decking)\b/i.test(text))
  ) {
    issues.push({
      ruleId: "model_scope_mismatch",
      title: "Scope Incompatible With Project Model",
      description: `Task specifies pool construction ("${task.name}"), but this model does not include a pool.`,
      severity: "warning",
    });
  }

  // Check 4d: Explicit scope exclusions (e.g. tagged [EXCLUDED] or [NOT IN MODEL])
  if (/\[(?:not in model|excluded|n\/a)\]/i.test(task.name)) {
    issues.push({
      ruleId: "model_scope_mismatch",
      title: "Excluded Scope Line",
      description: `Task "${task.name}" is tagged as not applicable to this build model.`,
      severity: "warning",
    });
  }

  return issues;
}

// ----------------------------------------------------------------------------
// Local Storage Persistence for Overrides
// ----------------------------------------------------------------------------

function getStorageKey(scheduleId: string): string {
  return `buildbuddy:schedule-task-overrides:${scheduleId}`;
}

export function getAllTaskOverrides(scheduleId: string): Record<string, ValidationOverride[]> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(getStorageKey(scheduleId));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getTaskOverrides(scheduleId: string, taskId: string): ValidationOverride[] {
  const map = getAllTaskOverrides(scheduleId);
  return map[taskId] || [];
}

export function saveTaskOverride(
  scheduleId: string,
  taskId: string,
  override: ValidationOverride,
): void {
  if (typeof window === "undefined") return;
  try {
    const map = getAllTaskOverrides(scheduleId);
    const list = map[taskId] || [];
    const filtered = list.filter((o) => o.ruleId !== override.ruleId);
    filtered.push(override);
    map[taskId] = filtered;
    localStorage.setItem(getStorageKey(scheduleId), JSON.stringify(map));
    window.dispatchEvent(
      new CustomEvent("buildbuddy:schedule-override-change", {
        detail: { scheduleId, taskId, override },
      }),
    );
  } catch (err) {
    console.warn("[schedule-validation] Failed to save override:", err);
  }
}

export function removeTaskOverride(
  scheduleId: string,
  taskId: string,
  ruleId: ValidationRuleId,
): void {
  if (typeof window === "undefined") return;
  try {
    const map = getAllTaskOverrides(scheduleId);
    if (!map[taskId]) return;
    map[taskId] = map[taskId].filter((o) => o.ruleId !== ruleId);
    if (map[taskId].length === 0) delete map[taskId];
    localStorage.setItem(getStorageKey(scheduleId), JSON.stringify(map));
    window.dispatchEvent(
      new CustomEvent("buildbuddy:schedule-override-change", {
        detail: { scheduleId, taskId, ruleId },
      }),
    );
  } catch (err) {
    console.warn("[schedule-validation] Failed to remove override:", err);
  }
}

/**
 * React hook that returns all overrides for a schedule and reactively updates
 * whenever an override is added or removed.
 */
export function useScheduleOverrides(scheduleId?: string | null): Record<string, ValidationOverride[]> {
  const [overrides, setOverrides] = useState<Record<string, ValidationOverride[]>>(() => {
    return scheduleId ? getAllTaskOverrides(scheduleId) : {};
  });

  useEffect(() => {
    if (!scheduleId) return;
    setOverrides(getAllTaskOverrides(scheduleId));

    const handler = (e: Event) => {
      const customEvent = e as CustomEvent<{ scheduleId?: string }>;
      if (!customEvent.detail || customEvent.detail.scheduleId === scheduleId) {
        setOverrides(getAllTaskOverrides(scheduleId));
      }
    };

    window.addEventListener("buildbuddy:schedule-override-change", handler);
    window.addEventListener("storage", handler);
    return () => {
      window.removeEventListener("buildbuddy:schedule-override-change", handler);
      window.removeEventListener("storage", handler);
    };
  }, [scheduleId]);

  return overrides;
}

