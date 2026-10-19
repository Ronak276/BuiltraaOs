import { Hammer, Truck, ClipboardCheck, Star, DollarSign } from "lucide-react";
import type { Tables } from "@/integrations/supabase/types";

export type TaskType = "build" | "material_order" | "inspection" | "milestone" | "draw_request";

export const TASK_TYPES: TaskType[] = [
  "build",
  "material_order",
  "inspection",
  "milestone",
  "draw_request",
];

export type ScheduleTask = Tables<"schedule_tasks">;
export type TaskLink = Tables<"schedule_task_links">;
export type ScheduleCategory = Tables<"schedule_categories">;
export type ScheduleTemplate = Tables<"schedule_templates">;

export function isScheduleTaskComplete(
  task: { status?: string | null; percent_complete?: number | null } | null | undefined,
): boolean {
  if (!task) return false;
  const status = (task.status ?? "").trim().toLowerCase();
  return ["complete", "completed", "done"].includes(status) || Number(task.percent_complete) >= 100;
}

export const TASK_TYPE_META: Record<
  TaskType,
  {
    label: string;
    prefix: string;
    Icon: typeof Hammer;
    barClass: string;
    baselineClass: string;
    chipClass: string;
    dotClass: string;
  }
> = {
  build: {
    label: "Build",
    prefix: "",
    Icon: Hammer,
    barClass: "bg-sky-500/80 border-sky-400",
    baselineClass: "bg-sky-500/20 border-sky-500/40",
    chipClass: "bg-sky-500/15 text-sky-500 border-sky-500/30",
    dotClass: "bg-sky-400",
  },
  material_order: {
    label: "Order",
    prefix: "ORDER: ",
    Icon: Truck,
    barClass: "bg-amber-500/80 border-amber-400",
    baselineClass: "bg-amber-500/20 border-amber-500/40",
    chipClass: "bg-amber-500/15 text-amber-500 border-amber-500/30",
    dotClass: "bg-amber-400",
  },
  inspection: {
    label: "Inspection",
    prefix: "INSPECTION: ",
    Icon: ClipboardCheck,
    barClass: "bg-rose-500/80 border-rose-400",
    baselineClass: "bg-rose-500/20 border-rose-500/40",
    chipClass: "bg-rose-500/15 text-rose-500 border-rose-500/30",
    dotClass: "bg-rose-400",
  },
  milestone: {
    label: "Milestone",
    prefix: "",
    Icon: Star,
    barClass: "bg-violet-500/80 border-violet-400",
    baselineClass: "bg-violet-500/20 border-violet-500/40",
    chipClass: "bg-violet-500/15 text-violet-500 border-violet-500/30",
    dotClass: "bg-violet-400",
  },
  draw_request: {
    label: "Draw",
    prefix: "DRAW: ",
    Icon: DollarSign,
    barClass: "bg-emerald-500/80 border-emerald-400",
    baselineClass: "bg-emerald-500/20 border-emerald-500/40",
    chipClass: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30",
    dotClass: "bg-emerald-400",
  },
};

export const CATEGORY_COLORS = ["sky", "amber", "rose", "violet", "emerald", "slate"] as const;

/** Tailwind classes per category color, kept static so the compiler keeps them. */
export const CATEGORY_COLOR_CLASS: Record<string, string> = {
  sky: "bg-sky-500",
  amber: "bg-amber-500",
  rose: "bg-rose-500",
  violet: "bg-violet-500",
  emerald: "bg-emerald-500",
  slate: "bg-slate-500",
};

export type ScheduleFilters = {
  search: string;
  status: "all" | "incomplete" | "complete";
  assignment: "all" | "unassigned" | "mine";
  behind: boolean;
  categoryId: string | "all";
  type: TaskType | "all";
};

export const DEFAULT_FILTERS: ScheduleFilters = {
  search: "",
  status: "all",
  assignment: "all",
  behind: false,
  categoryId: "all",
  type: "all",
};
