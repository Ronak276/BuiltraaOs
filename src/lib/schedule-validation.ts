import type { ScheduleTask, TaskLink } from "@/lib/schedule-types";
import { buildCalendar, DEFAULT_WORK_DAYS, isWorkday, type WorkCalendar } from "@/lib/workdays";

export type ValidationRuleId =
  | "predecessor_conflict"
  | "weekend_date"
  | "complete_without_proof"
  | "model_scope_mismatch"
  | "trade_sequence_conflict";

export type ValidationIssue = {
  ruleId: ValidationRuleId;
  title: string;
  description: string;
  severity: "warning";
};

export type ProjectModelContext = {
  modelName?: string | null;
  stories?: number | null;
  foundationType?: "slab" | "crawlspace" | "basement" | null;
  hasPool?: boolean;
  propertyType?: string | null;
};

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
  workCalendar?: WorkCalendar | null;
}): ValidationIssue[] {
  const { task, tasks, links, hasPhotosOrFiles = false, modelContext, workCalendar } = params;
  const calendar = workCalendar ?? buildCalendar(DEFAULT_WORK_DAYS, []);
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
  // Rule 2: Task dated on a non-working company-calendar day
  // --------------------------------------------------------------------------
  const nonWorkingDates: string[] = [];
  if (task.start_date && !isWorkday(calendar, task.start_date)) {
    nonWorkingDates.push(`${task.start_date} start`);
  }
  if (task.end_date && task.end_date !== task.start_date && !isWorkday(calendar, task.end_date)) {
    nonWorkingDates.push(`${task.end_date} finish`);
  }
  if (task.actual_start && task.actual_start !== task.start_date && !isWorkday(calendar, task.actual_start)) {
    nonWorkingDates.push(`${task.actual_start} actual start`);
  }
  if (task.actual_end && task.actual_end !== task.end_date && !isWorkday(calendar, task.actual_end)) {
    nonWorkingDates.push(`${task.actual_end} actual finish`);
  }

  if (nonWorkingDates.length > 0) {
    issues.push({
      ruleId: "weekend_date",
      title: "Non-working Day Scheduled",
      description: `Task is dated outside the company's work calendar: ${nonWorkingDates.join(", ")}. Update the company work calendar if work is approved that day.`,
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

  // --------------------------------------------------------------------------
  // Rule 5: Trade Order Sequence Rule (e.g. Drywall before Framing/Rough-in)
  // --------------------------------------------------------------------------
  if (effectiveStart) {
    const isDrywallOrFinishes = /\b(drywall|sheetrock|tape\s*&\s*texture|paint|flooring|interior\s*trim|cabinets)\b/i.test(text);
    if (isDrywallOrFinishes) {
      // Find prerequisite framing or structural tasks
      const prerequisiteTasks = tasks.filter((t) =>
        t.id !== task.id &&
        /\b(framing|wall\s*framing|truss|sheathing|rough[-\s]?in)\b/i.test(`${t.name} ${t.phase || ""}`)
      );
      for (const pre of prerequisiteTasks) {
        const preFinish = pre.actual_end || pre.end_date;
        if (preFinish && effectiveStart < preFinish) {
          issues.push({
            ruleId: "trade_sequence_conflict",
            title: "Trade Order Sequence Conflict",
            description: `Task "${task.name}" starts on ${effectiveStart}, which is before prerequisite trade "${pre.name}" finishes (${preFinish}).`,
            severity: "warning",
          });
          break;
        }
      }
    }
  }

  return issues;
}


