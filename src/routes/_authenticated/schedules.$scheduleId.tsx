import { usePermissions } from "@/hooks/use-permissions";
import { assignScheduleVendor } from "@/lib/vendor-assignment-policy.functions";
import { confirm } from "@/components/confirm-dialog";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { TopBar } from "@/components/app-shell";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  List as ListIcon, GanttChart, CalendarDays, CalendarRange, FileDown,
  LayoutTemplate, Search, ChevronLeft, ChevronRight, Filter, X,
  FileSpreadsheet, Mail, UploadCloud, Pencil, Receipt,
} from "lucide-react";
import { ProjectBillsLedgerDialog } from "@/components/project-bills-ledger";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  exportScheduleToPdf,
  generateSchedulePdf,
  exportScheduleToExcel,
  generateScheduleExcel,
} from "@/lib/schedule-export";
import { EmailReportDialog, type ReportAttachment } from "@/components/finance/email-report-dialog";
import { DrawSchedule } from "@/components/draw-schedule";
import { TaskPanel } from "@/components/schedule/task-panel";
import { CategoryRail } from "@/components/schedule/category-rail";
import { TemplateDialog } from "@/components/schedule/template-dialog";
import { ScheduleUploadDialog } from "@/components/schedule/schedule-upload-dialog";
import { ListView, GanttView, CalendarView, type Grouped } from "@/components/schedule/views";
import {
  addDays, cascadeFrom, daysBetween, fmtDate, todayISO, parseISO, toISO, wouldCycle,
} from "@/lib/schedule-graph";
import {
  DEFAULT_FILTERS, isScheduleTaskComplete, TASK_TYPE_META, TASK_TYPES, CATEGORY_COLORS,
  type ScheduleTask, type TaskLink, type ScheduleCategory, type ScheduleFilters, type TaskType,
} from "@/lib/schedule-types";
import { type ProjectModelContext } from "@/lib/schedule-validation";
import { useProvidePageContext } from "@/lib/page-context";

type ViewMode = "list" | "gantt" | "month" | "week" | "draws";

export const Route = createFileRoute("/_authenticated/schedules/$scheduleId")({
  head: () => ({ meta: [{ title: "Builtraa — Schedule" }] }),
  component: SchedulePage,
});

function SchedulePage() {
  const { scheduleId } = Route.useParams();
  const { can } = usePermissions();
  const qc = useQueryClient();
  const [view, setView] = useState<ViewMode>("list");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [filters, setFilters] = useState<ScheduleFilters>(DEFAULT_FILTERS);
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [anchor, setAnchor] = useState<string>(todayISO());
  const [showFilters, setShowFilters] = useState(false);
  const [scheduleEmailOpen, setScheduleEmailOpen] = useState(false);
  const [billsLedgerOpen, setBillsLedgerOpen] = useState(false);

  const { data: schedule } = useQuery({
    queryKey: ["schedule", scheduleId],
    queryFn: async () => {
      const { data, error } = await supabase.from("schedules").select("*").eq("id", scheduleId).single();
      if (error) throw error;
      return data;
    },
  });

  const { data: tasks = [] } = useQuery({
    queryKey: ["schedule_tasks", scheduleId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedule_tasks").select("*").eq("schedule_id", scheduleId).order("sort_order");
      if (error) throw error;
      return (data ?? []).map((t) => ({
        ...t,
        vendor_id: t.assignee_kind === "vendor" ? t.assignee_member_id : null,
        assignee: t.assignee_kind === "member" ? t.assignee_member_id : null,
        assignee_kind: t.assignee_kind ?? (t.assignee_member_id ? "vendor" : "unassigned"),
      })) as ScheduleTask[];
    },
  });

  const { data: links = [] } = useQuery({
    queryKey: ["schedule_task_links", scheduleId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedule_task_links").select("*").eq("schedule_id", scheduleId);
      if (error) throw error;
      return (data ?? []) as TaskLink[];
    },
  });

  const { data: categories = [] } = useQuery({
    queryKey: ["schedule_categories", scheduleId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedule_categories").select("*")
        .or(`schedule_id.eq.${scheduleId},schedule_id.is.null`)
        .order("position");
      if (error) throw error;
      return (data ?? []) as ScheduleCategory[];
    },
  });

  // Property/deal context so Foreman knows which schedule is on screen.
  const { data: contextLabel } = useQuery({
    queryKey: ["schedule_context", scheduleId, schedule?.deal_id, schedule?.project_id, schedule?.estimate_id],
    enabled: !!schedule,
    queryFn: async () => {
      let dealId = schedule?.deal_id;
      let projectId = schedule?.project_id;
      if (!dealId && !projectId && schedule?.estimate_id) {
        const { data: est } = await supabase
          .from("estimates")
          .select("deal_id, project_id, name")
          .eq("id", schedule.estimate_id)
          .maybeSingle();
        if (est) {
          dealId = est.deal_id;
          projectId = est.project_id;
          if (!dealId && !projectId && est.name) return est.name;
        }
      }
      if (dealId) {
        const { data } = await supabase
          .from("deals").select("address, city, state").eq("id", dealId).maybeSingle();
        if (data) return [data.address, data.city, data.state].filter(Boolean).join(", ");
      }
      if (projectId) {
        const { data } = await supabase.from("projects").select("name").eq("id", projectId).maybeSingle();
        if (data?.name) return data.name;
      }
      return "";
    },
  });

  // ---------- Editable schedule title ----------
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const titleInputRef = useRef<HTMLInputElement>(null);

  const displayTitle = useMemo(() => {
    const raw = schedule?.title?.trim();
    if (raw && raw !== "Construction Schedule" && raw !== "Schedule") {
      return raw;
    }
    return contextLabel || raw || "Construction Schedule";
  }, [schedule?.title, contextLabel]);

  const startEditingTitle = () => {
    setTitleDraft(displayTitle);
    setEditingTitle(true);
    setTimeout(() => {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }, 50);
  };

  const commitTitle = async () => {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== schedule?.title) {
      const { error } = await supabase
        .from("schedules")
        .update({ title: trimmed })
        .eq("id", scheduleId);
      if (!error) {
        toast.success("Schedule renamed");
        qc.invalidateQueries({ queryKey: ["schedule", scheduleId] });
        qc.invalidateQueries({ queryKey: ["schedules-index"] });
        qc.invalidateQueries({ queryKey: ["schedule_by_estimate"] });
        qc.invalidateQueries({ queryKey: ["attached-schedules"] });
      } else {
        toast.error("Failed to rename schedule");
      }
    }
    setEditingTitle(false);
  };

  // Model context for Rule 4 (Model scope mismatch)
  const { data: modelContext } = useQuery<ProjectModelContext | null>({
    queryKey: ["schedule_model_context", schedule?.deal_id, schedule?.project_id, schedule?.title],
    enabled: !!schedule,
    queryFn: async () => {
      let ctx: ProjectModelContext = {
        modelName: schedule?.title || null,
        stories: null,
        foundationType: null,
        hasPool: undefined,
      };

      if (schedule?.deal_id) {
        const { data: deal } = await supabase
          .from("deals")
          .select("*")
          .eq("id", schedule.deal_id)
          .maybeSingle();

        if (deal) {
          const dealAny = deal as any;
          ctx = {
            modelName: dealAny.project_name || dealAny.property_type || schedule?.title,
            stories: dealAny.stories ?? (dealAny.underwrite_data?.stories || null),
            foundationType: dealAny.foundation_type ?? (dealAny.underwrite_data?.foundation_type || null),
            hasPool: dealAny.has_pool ?? (dealAny.underwrite_data?.has_pool || undefined),
            propertyType: dealAny.property_type || null,
          };
        }
      }

      if (schedule?.project_id && (!ctx.stories || !ctx.foundationType)) {
        const { data: project } = await supabase
          .from("projects")
          .select("*")
          .eq("id", schedule.project_id)
          .maybeSingle();

        if (project) {
          const projAny = project as any;
          ctx.modelName = projAny.model_name || projAny.name || ctx.modelName;
          if (projAny.stories) ctx.stories = projAny.stories;
          if (projAny.foundation_type) ctx.foundationType = projAny.foundation_type;
        }
      }

      // Default inference if schedule mentions single-story / ranch / slab
      const titleLower = (schedule?.title || "").toLowerCase();
      if (!ctx.stories && /single[-\s]?story|1[-\s]?story|ranch/i.test(titleLower)) {
        ctx.stories = 1;
      }
      if (!ctx.foundationType && /slab/i.test(titleLower)) {
        ctx.foundationType = "slab";
      }

      return ctx;
    },
  });

  // Query file attachment existence for Rule 3 (Complete without cost or photo)
  const { data: hasPhotosMap = {} } = useQuery<Record<string, boolean>>({
    queryKey: ["schedule_task_files_map", scheduleId, tasks.map((t) => t.id).join(",")],
    enabled: tasks.length > 0,
    queryFn: async () => {
      const taskIds = tasks.map((t) => t.id);
      if (taskIds.length === 0) return {};
      const { data, error } = await supabase
        .from("schedule_task_files")
        .select("task_id")
        .in("task_id", taskIds);
      if (error || !data) return {};
      const map: Record<string, boolean> = {};
      for (const row of data) {
        if (row.task_id) map[row.task_id] = true;
      }
      return map;
    },
  });

  useProvidePageContext(
    schedule
      ? `The user is viewing the build schedule "${displayTitle}"${
          contextLabel && contextLabel !== displayTitle ? ` for the property ${contextLabel}` : ""
        } (schedule_id=${scheduleId}${schedule.deal_id ? `, deal_id=${schedule.deal_id}` : ""}). ` +
        `It has ${tasks.length} tasks. Assume any schedule or task question refers to this schedule — do not ask which property.`
      : null,
  );

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["schedule_tasks", scheduleId] });
    qc.invalidateQueries({ queryKey: ["schedule_task_links", scheduleId] });
    qc.invalidateQueries({ queryKey: ["schedule_task_files_map", scheduleId] });
    qc.invalidateQueries({ queryKey: ["schedule_categories", scheduleId] });
    qc.invalidateQueries({ queryKey: ["vendor-assignments"] });
  };

  /* ---------------- mutations ---------------- */

  const patchTask = async (id: string, patch: Partial<ScheduleTask>) => {
    if (patch.vendor_id) {
      const data = { scheduleId, taskId: id, vendorId: patch.vendor_id };
      try {
        let result = await assignScheduleVendor({ data });
        if (result.outcome === "warning") {
          const proceed = await confirm({
            title: "Vendor compliance warning",
            description: result.issues.join(" · "),
            confirmLabel: "Assign anyway",
          });
          if (!proceed) return;
          result = await assignScheduleVendor({ data: { ...data, acknowledgeWarning: true } });
        }
        if (result.outcome === "blocked") {
          toast.error("Vendor assignment blocked", { description: result.issues.join(" · ") });
          return;
        }
        invalidate();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Vendor assignment could not be saved.");
      }
      return;
    }
    const dbPatch: any = { ...patch };

    // Preserve done state when editing another field, such as assigning a vendor.
    const currentTask = tasks.find((task) => task.id === id);
    if (!("status" in patch) && isScheduleTaskComplete(currentTask)) {
      dbPatch.status = "Completed";
      dbPatch.percent_complete = 100;
    }

    // Map vendor_id / assignee to native database columns assignee_member_id & assignee_kind
    if ("vendor_id" in patch) {
      dbPatch.assignee_member_id = patch.vendor_id || null;
      dbPatch.assignee_kind = patch.vendor_id ? "vendor" : null;
      delete dbPatch.vendor_id;
    }
    if ("assignee" in patch) {
      if (patch.assignee && !("assignee_member_id" in dbPatch)) {
        dbPatch.assignee_member_id = patch.assignee;
        dbPatch.assignee_kind = "member";
      }
      delete dbPatch.assignee;
    }

    try {
      const { error } = await supabase.from("schedule_tasks").update(dbPatch as never).eq("id", id);
      if (error) {
        console.warn("Supabase schedule_tasks update warning:", error);
      }
    } catch (e) {
      console.warn("Supabase schedule_tasks update error:", e);
    }
    invalidate();
  };

  /** Moves a task and cascades every linked downstream task. */
  const changeDates = async (
    id: string,
    patch: { start_date?: string; duration_days?: number; end_date?: string },
  ) => {
    const t = tasks.find((x) => x.id === id);
    if (!t) return;
    const start = patch.start_date ?? t.start_date;
    const dur = patch.end_date
      ? Math.max(1, daysBetween(start, patch.end_date) + 1)
      : Math.max(1, Math.round(patch.duration_days ?? t.duration_days));
    const end = addDays(start, dur - 1);

    const { error } = await supabase
      .from("schedule_tasks")
      .update({ start_date: start, end_date: end, duration_days: dur } as never)
      .eq("id", id);
    if (error) { toast.error(error.message); return; }

    const next = tasks.map((x) =>
      x.id === id ? { ...x, start_date: start, end_date: end, duration_days: dur } : x,
    );
    const shifts = cascadeFrom(id, next, links);
    if (shifts.length) {
      await Promise.all(
        shifts.map((s) =>
          supabase.from("schedule_tasks")
            .update({ start_date: s.start_date, end_date: s.end_date } as never).eq("id", s.id),
        ),
      );
      toast.success(`${shifts.length} linked task${shifts.length === 1 ? "" : "s"} rescheduled`);
    }
    invalidate();
  };

  const linkTasksFromGantt = async (predecessorId: string, successorId: string) => {
    if (!schedule || predecessorId === successorId) return;
    if (links.some((l) => l.predecessor_id === predecessorId && l.successor_id === successorId)) {
      toast.info("Dependency already exists");
      return;
    }
    if (wouldCycle(links, predecessorId, successorId)) {
      toast.error("That would create a circular dependency");
      return;
    }
    const { data, error } = await supabase
      .from("schedule_task_links")
      .insert({
        owner_id: schedule.owner_id,
        schedule_id: scheduleId,
        predecessor_id: predecessorId,
        successor_id: successorId,
      } as never)
      .select("*")
      .single();
    if (error) {
      toast.error(error.message);
      return;
    }
    const insertedLink = (data ?? {
      id: `temp-${Date.now()}`,
      owner_id: schedule.owner_id,
      schedule_id: scheduleId,
      predecessor_id: predecessorId,
      successor_id: successorId,
      lag_days: 0,
    }) as TaskLink;
    const nextLinks = [...links, insertedLink];
    const shifts = cascadeFrom(predecessorId, tasks, nextLinks);
    if (shifts.length) {
      await Promise.all(
        shifts.map((s) =>
          supabase
            .from("schedule_tasks")
            .update({ start_date: s.start_date, end_date: s.end_date } as never)
            .eq("id", s.id),
        ),
      );
      toast.success(
        `Dependency linked — ${shifts.length} dependent task${shifts.length === 1 ? "" : "s"} shifted`,
      );
    } else {
      toast.success("Dependency linked");
    }
    invalidate();
  };

  const addTask = async (categoryId: string | null) => {
    if (!schedule) return;
    const cat = categories.find((c) => c.id === categoryId);
    const siblings = tasks.filter((t) => (t.category_id ?? null) === categoryId);
    const last = siblings[siblings.length - 1];
    const start = last ? addDays(last.end_date, 1) : schedule.start_date;
    const { data, error } = await supabase.from("schedule_tasks").insert({
      schedule_id: scheduleId,
      owner_id: schedule.owner_id,
      category_id: categoryId,
      phase: cat?.name ?? "General",
      name: "New task",
      task_type: "build",
      start_date: start,
      end_date: start,
      duration_days: 1,
      sort_order: tasks.length,
      status: "Open",
    } as never).select("id").single();
    if (error) { toast.error(error.message); return; }
    invalidate();
    setOpenTaskId(data.id);
  };

  const deleteTask = async (id: string) => {
    const { error } = await supabase.from("schedule_tasks").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    setOpenTaskId(null);
    invalidate();
    toast.success("Task deleted");
  };


  /* ---------------- filtering + grouping ---------------- */

  const filtered = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    const searchWords = q ? q.split(/\s+/).filter(Boolean) : [];
    return tasks.filter((t) => {
      if (searchWords.length > 0) {
        const catName = categories.find((c) => c.id === t.category_id)?.name ?? "";
        const fullTaskText = `${t.name} ${t.cost_code ?? ""} ${t.assignee ?? ""} ${t.phase ?? ""} ${t.task_type ?? ""} ${t.description ?? ""} ${catName}`.toLowerCase();
        if (!searchWords.every((w) => fullTaskText.includes(w))) return false;
      }
      if (filters.status === "incomplete" && isScheduleTaskComplete(t)) return false;
      if (filters.status === "complete" && !isScheduleTaskComplete(t)) return false;
      if (filters.assignment === "unassigned" && (t.assignee || t.vendor_id || t.assignee_member_id)) return false;
      if (filters.type !== "all" && t.task_type !== filters.type) return false;
      if (filters.categoryId !== "all" && (t.category_id ?? "__none") !== filters.categoryId) return false;
      if (filters.behind) {
        const v = t.baseline_end ? daysBetween(t.baseline_end, t.actual_end || t.end_date) : 0;
        if (v <= 0) return false;
      }
      return true;
    });
  }, [tasks, filters, categories]);

  const groups: Grouped[] = useMemo(() => {
    const map = new Map<string, ScheduleTask[]>();
    for (const c of categories) map.set(c.id, []);
    for (const t of filtered) {
      const key = t.category_id && map.has(t.category_id) ? t.category_id : `phase:${t.phase || "General"}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(t);
    }
    return [...map.entries()]
      .filter(([, items]) => items.length > 0)
      .map(([key, items]) => ({
        key,
        label: key.startsWith("phase:")
          ? key.slice(6)
          : categories.find((c) => c.id === key)?.name ?? "Category",
        items,
      }));
  }, [filtered, categories]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const t of tasks) if (t.category_id) c[t.category_id] = (c[t.category_id] ?? 0) + 1;
    return c;
  }, [tasks]);

  const openTask = tasks.find((t) => t.id === openTaskId) ?? null;

  /* ---------------- reordering (tasks & categories) ---------------- */

  const moveTaskStep = async (taskId: string, direction: "up" | "down") => {
    const group = groups.find((g) => g.items.some((t) => t.id === taskId));
    if (!group) return;
    const items = [...group.items];
    const idx = items.findIndex((t) => t.id === taskId);
    if (idx === -1) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= items.length) return;

    const currentTask = items[idx];
    const targetTask = items[targetIdx];

    items[idx] = targetTask;
    items[targetIdx] = currentTask;

    const updatedTaskMap = new Map<string, number>();
    const currentOrder = currentTask.sort_order ?? idx;
    const targetOrder = targetTask.sort_order ?? targetIdx;

    if (currentOrder !== targetOrder) {
      updatedTaskMap.set(currentTask.id, targetOrder);
      updatedTaskMap.set(targetTask.id, currentOrder);
    } else {
      items.forEach((item, i) => {
        updatedTaskMap.set(item.id, i * 10);
      });
    }

    // Optimistic cache update
    qc.setQueryData<ScheduleTask[]>(["schedule_tasks", scheduleId], (old) => {
      if (!old) return old;
      return old
        .map((t) => {
          if (updatedTaskMap.has(t.id)) {
            return { ...t, sort_order: updatedTaskMap.get(t.id)! };
          }
          return t;
        })
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    });

    const updates: PromiseLike<unknown>[] = [];
    for (const [id, order] of updatedTaskMap.entries()) {
      updates.push(
        supabase.from("schedule_tasks").update({ sort_order: order } as never).eq("id", id)
      );
    }
    await Promise.all(updates);
    invalidate();
  };

  const reorderTasks = async (sourceTaskId: string, targetTaskId: string, targetGroupKey: string) => {
    const sourceTask = tasks.find((t) => t.id === sourceTaskId);
    if (!sourceTask) return;

    const targetGroup = groups.find((g) => g.key === targetGroupKey);
    const targetItems = targetGroup ? [...targetGroup.items] : [];

    const filteredTargetItems = targetItems.filter((t) => t.id !== sourceTaskId);

    let insertIdx = filteredTargetItems.length;
    if (targetTaskId && targetTaskId !== sourceTaskId) {
      const foundIdx = filteredTargetItems.findIndex((t) => t.id === targetTaskId);
      if (foundIdx !== -1) insertIdx = foundIdx;
    }

    filteredTargetItems.splice(insertIdx, 0, sourceTask);

    let newCategoryId = sourceTask.category_id;
    let newPhase = sourceTask.phase;

    if (targetGroupKey.startsWith("phase:")) {
      newCategoryId = null;
      newPhase = targetGroupKey.slice(6);
    } else if (categories.some((c) => c.id === targetGroupKey)) {
      newCategoryId = targetGroupKey;
      const cat = categories.find((c) => c.id === targetGroupKey);
      if (cat) newPhase = cat.name;
    }

    const updates: { id: string; sort_order: number; category_id?: string | null; phase?: string }[] = [];
    filteredTargetItems.forEach((item, i) => {
      const isSource = item.id === sourceTaskId;
      updates.push({
        id: item.id,
        sort_order: (i + 1) * 10,
        ...(isSource ? { category_id: newCategoryId, phase: newPhase } : {}),
      });
    });

    qc.setQueryData<ScheduleTask[]>(["schedule_tasks", scheduleId], (old) => {
      if (!old) return old;
      const updateMap = new Map(updates.map((u) => [u.id, u]));
      return old
        .map((t) => {
          const u = updateMap.get(t.id);
          if (u) {
            return {
              ...t,
              sort_order: u.sort_order,
              ...(u.category_id !== undefined ? { category_id: u.category_id } : {}),
              ...(u.phase !== undefined ? { phase: u.phase } : {}),
            };
          }
          return t;
        })
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    });

    await Promise.all(
      updates.map((u) => supabase.from("schedule_tasks").update(u as never).eq("id", u.id))
    );
    invalidate();
    toast.success("Task order updated");
  };

  const reorderCategories = async (sourceGroupKey: string, targetGroupKey: string) => {
    if (sourceGroupKey === targetGroupKey) return;
    const sourceIdx = groups.findIndex((g) => g.key === sourceGroupKey);
    const targetIdx = groups.findIndex((g) => g.key === targetGroupKey);
    if (sourceIdx === -1 || targetIdx === -1) return;

    const newGroups = [...groups];
    const [removed] = newGroups.splice(sourceIdx, 1);
    newGroups.splice(targetIdx, 0, removed);

    const catUpdates: PromiseLike<unknown>[] = [];
    const taskUpdates: PromiseLike<unknown>[] = [];
    let globalTaskIndex = 0;

    for (let i = 0; i < newGroups.length; i++) {
      const grp = newGroups[i];
      const cat = categories.find((c) => c.id === grp.key);
      const newPosition = (i + 1) * 10;

      if (cat) {
        catUpdates.push(
          supabase.from("schedule_categories").update({ position: newPosition } as never).eq("id", cat.id)
        );
      } else if (schedule?.owner_id) {
        const { data: createdCat } = await supabase.from("schedule_categories").insert({
          schedule_id: scheduleId,
          owner_id: schedule.owner_id,
          name: grp.label,
          position: newPosition,
          color: CATEGORY_COLORS[i % CATEGORY_COLORS.length],
        } as never).select("id").single();

        if (createdCat) {
          const taskIds = grp.items.map((t) => t.id);
          if (taskIds.length > 0) {
            taskUpdates.push(
              supabase.from("schedule_tasks").update({ category_id: (createdCat as { id: string }).id } as never).in("id", taskIds)
            );
          }
        }
      }

      for (const item of grp.items) {
        globalTaskIndex++;
        taskUpdates.push(
          supabase.from("schedule_tasks").update({ sort_order: globalTaskIndex * 10 } as never).eq("id", item.id)
        );
      }
    }

    qc.setQueryData<ScheduleCategory[]>(["schedule_categories", scheduleId], (old) => {
      if (!old) return old;
      const catMap = new Map(newGroups.map((g, i) => [g.key, (i + 1) * 10]));
      return old
        .map((c) => ({
          ...c,
          position: catMap.get(c.id) ?? c.position,
        }))
        .sort((a, b) => a.position - b.position);
    });

    await Promise.all([...catUpdates, ...taskUpdates]);
    invalidate();
    toast.success("Category order updated");
  };

  const moveCategoryStep = async (groupKey: string, direction: "up" | "down") => {
    const currentIdx = groups.findIndex((g) => g.key === groupKey);
    if (currentIdx === -1) return;
    const targetIdx = direction === "up" ? currentIdx - 1 : currentIdx + 1;
    if (targetIdx < 0 || targetIdx >= groups.length) return;

    const targetGroupKey = groups[targetIdx].key;
    await reorderCategories(groupKey, targetGroupKey);
  };

  const activeFilterCount =
    (filters.status !== "all" ? 1 : 0) +
    (filters.assignment !== "all" ? 1 : 0) +
    (filters.type !== "all" ? 1 : 0) +
    (filters.behind ? 1 : 0) +
    (filters.categoryId !== "all" ? 1 : 0);

  if (!schedule) {
    return <><TopBar title="Schedule" /><div className="p-8 text-sm text-muted-foreground">Loading…</div></>;
  }

  if (!can.edit) {
    return (
      <>
        <TopBar title={schedule.title || "Schedule"} />
        <main className="space-y-3 p-6">
          <h1 className="text-xl font-semibold">{schedule.title || "Schedule"}</h1>
          <ul className="divide-y rounded-lg border border-border bg-card">
            {tasks.map((task) => <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"><span>{task.name}</span><span className="text-muted-foreground">{fmtDate(task.start_date)} – {fmtDate(task.end_date)}</span></li>)}
          </ul>
        </main>
      </>
    );
  }

  const shiftAnchor = (dir: 1 | -1) => {
    const d = parseISO(anchor);
    if (view === "week") d.setUTCDate(d.getUTCDate() + dir * 7);
    else d.setUTCMonth(d.getUTCMonth() + dir);
    setAnchor(toISO(d));
  };

  const VIEWS: { key: ViewMode; label: string; Icon: typeof ListIcon }[] = [
    { key: "list", label: "List", Icon: ListIcon },
    { key: "gantt", label: "Gantt", Icon: GanttChart },
    { key: "month", label: "Month", Icon: CalendarDays },
    { key: "week", label: "Week", Icon: CalendarRange },
  ];

  return (
    <>
      <TopBar
        title={
          editingTitle ? (
            <input
              ref={titleInputRef}
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => void commitTitle()}
              onKeyDown={(e) => {
                if (e.key === "Enter") void commitTitle();
                if (e.key === "Escape") setEditingTitle(false);
              }}
              className="bg-transparent border-b border-primary text-foreground font-display font-bold text-base sm:text-lg focus:outline-none w-full max-w-lg"
            />
          ) : (
            <span
              className="inline-flex items-center gap-2 group cursor-pointer"
              onClick={startEditingTitle}
              title="Click to rename schedule"
            >
              <span>{displayTitle}</span>
              <Pencil className="size-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
            </span>
          )
        }
      />
      <div className="p-4 sm:p-8 max-w-[1700px] space-y-5">
        {/* header row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-mono uppercase text-muted-foreground">
            Start {fmtDate(schedule.start_date)} · {tasks.length} tasks
            {contextLabel && contextLabel !== displayTitle ? ` · ${contextLabel}` : ""}
            {can.deal_financials && schedule.estimate_id && (
              <>
                {" · "}
                <Link
                  to="/estimates/$estimateId"
                  params={{ estimateId: schedule.estimate_id }}
                  className="text-accent-yellow hover:underline"
                >
                  Back to estimate
                </Link>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex border border-border rounded overflow-hidden">
              {VIEWS.map((v) => (
                <button
                  key={v.key}
                  onClick={() => setView(v.key)}
                  className={cn(
                    "px-3 py-1.5 text-xs font-mono uppercase flex items-center gap-1.5 border-l border-border first:border-l-0",
                    view === v.key
                      ? "bg-accent-yellow/15 text-accent-yellow"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <v.Icon className="size-3.5" /> <span className="hidden sm:inline">{v.label}</span>
                </button>
              ))}
            </div>

            <button
              onClick={() => setTemplatesOpen(true)}
              className="inline-flex items-center gap-1.5 border border-border rounded px-3 py-1.5 text-xs font-mono uppercase hover:bg-muted/20"
              title="Apply Standard Construction Templates or Clone Previous Schedules"
            >
              <LayoutTemplate className="size-3.5" /> <span className="hidden sm:inline">Templates</span>
            </button>

            <button
              onClick={() => setUploadOpen(true)}
              className="inline-flex items-center gap-1.5 border border-primary/30 bg-primary/5 text-primary rounded px-3 py-1.5 text-xs font-mono uppercase hover:bg-primary/10 transition"
              title="Upload & Recreate Past Schedule Document with Foreman AI"
            >
              <UploadCloud className="size-3.5" /> <span className="hidden sm:inline">Upload Schedule</span>
            </button>

            <button
              type="button"
              onClick={async (e) => {
                e.preventDefault();
                await exportScheduleToPdf({
                  schedule: { ...schedule, title: displayTitle },
                  tasks: filtered,
                  address: contextLabel || displayTitle,
                });
                toast.success("Schedule PDF exported");
              }}
              className="inline-flex items-center gap-1.5 border border-border rounded px-3 py-1.5 text-xs font-mono uppercase hover:bg-muted/20"
              title="Download Branded PDF Schedule"
            >
              <FileDown className="size-3.5" /> <span className="hidden sm:inline">PDF</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                exportScheduleToExcel({
                  schedule: { ...schedule, title: displayTitle },
                  tasks: filtered,
                  address: contextLabel || displayTitle,
                });
                toast.success("Schedule Excel exported");
              }}
              className="inline-flex items-center gap-1.5 border border-border rounded px-3 py-1.5 text-xs font-mono uppercase hover:bg-muted/20"
              title="Download Tabular Excel Schedule"
            >
              <FileSpreadsheet className="size-3.5" /> <span className="hidden sm:inline">Excel</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                setScheduleEmailOpen(true);
              }}
              className="inline-flex items-center gap-1.5 border border-border rounded px-3 py-1.5 text-xs font-mono uppercase hover:bg-muted/20"
              title="Email Schedule Directly"
            >
              <Mail className="size-3.5" /> <span className="hidden sm:inline">Email</span>
            </button>

            {can.deal_financials && schedule.estimate_id && (
              <button
                type="button"
                onClick={() => setBillsLedgerOpen(true)}
                className="inline-flex items-center gap-1.5 border border-primary/40 bg-primary/10 text-primary rounded px-3 py-1.5 text-xs font-mono uppercase hover:bg-primary/20 transition font-semibold shadow-2xs"
                title="View all bills & invoices linked to this project and export to Excel"
              >
                <Receipt className="size-3.5" /> <span className="hidden sm:inline">Bills & Invoices</span>
              </button>
            )}
          </div>
        </div>

        {/* filter bar */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
            <Input
              value={filters.search}
              onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
              placeholder="Search tasks, cost codes, assignees..."
              className="h-9 pl-8 pr-7 text-sm"
            />
            {filters.search && (
              <button
                type="button"
                onClick={() => setFilters((f) => ({ ...f, search: "" }))}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                title="Clear search"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          {(filters.search || activeFilterCount > 0) && (
            <span className="text-xs font-mono text-muted-foreground bg-muted/60 px-2.5 py-1.5 rounded border border-border/60 shrink-0">
              {filtered.length} of {tasks.length} {tasks.length === 1 ? "task" : "tasks"}
            </span>
          )}

          <button
            onClick={() => setShowFilters((s) => !s)}
            className={cn(
              "inline-flex items-center gap-1.5 border rounded px-3 h-9 text-xs font-mono uppercase",
              activeFilterCount ? "border-accent-yellow text-accent-yellow" : "border-border text-muted-foreground",
            )}
          >
            <Filter className="size-3.5" /> Filters{activeFilterCount ? ` (${activeFilterCount})` : ""}
          </button>

          {(view === "month" || view === "week") && (
            <div className="inline-flex items-center gap-1 ml-auto">
              <button onClick={() => shiftAnchor(-1)} className="border border-border rounded p-1.5 hover:bg-muted/20">
                <ChevronLeft className="size-3.5" />
              </button>
              <span className="text-xs font-mono uppercase w-[130px] text-center">
                {parseISO(anchor).toLocaleDateString("en-US", { month: "long", year: "numeric" })}
              </span>
              <button onClick={() => shiftAnchor(1)} className="border border-border rounded p-1.5 hover:bg-muted/20">
                <ChevronRight className="size-3.5" />
              </button>
              <button
                onClick={() => setAnchor(todayISO())}
                className="border border-border rounded px-2 py-1.5 text-[10px] font-mono uppercase hover:bg-muted/20"
              >
                Today
              </button>
            </div>
          )}
        </div>

        {showFilters && (
          <div className="flex flex-wrap items-center gap-2 border border-border rounded-lg p-3 bg-card">
            <Select
              value={filters.status}
              onValueChange={(v) => setFilters((f) => ({ ...f, status: v as ScheduleFilters["status"] }))}
            >
              <SelectTrigger className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="incomplete">Incomplete</SelectItem>
                <SelectItem value="complete">Complete</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={filters.assignment}
              onValueChange={(v) => setFilters((f) => ({ ...f, assignment: v as ScheduleFilters["assignment"] }))}
            >
              <SelectTrigger className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Anyone</SelectItem>
                <SelectItem value="unassigned">Unassigned</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={filters.type}
              onValueChange={(v) => setFilters((f) => ({ ...f, type: v as TaskType | "all" }))}
            >
              <SelectTrigger className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All task types</SelectItem>
                {TASK_TYPES.map((k) => (
                  <SelectItem key={k} value={k}>{TASK_TYPE_META[k].label}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <button
              onClick={() => setFilters((f) => ({ ...f, behind: !f.behind }))}
              className={cn(
                "h-8 px-3 rounded border text-xs font-mono uppercase",
                filters.behind ? "border-red-500 text-red-500" : "border-border text-muted-foreground",
              )}
            >
              Behind baseline
            </button>

            {activeFilterCount > 0 && (
              <button
                onClick={() => setFilters((f) => ({ ...DEFAULT_FILTERS, search: f.search }))}
                className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
              >
                <X className="size-3" /> Clear
              </button>
            )}
          </div>
        )}

        {/* legend */}
        <div className="flex flex-wrap gap-2">
          {TASK_TYPES.map((k) => {
            const m = TASK_TYPE_META[k];
            return (
              <span
                key={k}
                className={cn(
                  "text-[10px] font-mono uppercase border rounded px-2 py-1 inline-flex items-center gap-1.5",
                  m.chipClass,
                )}
              >
                <m.Icon className="size-3" /> {m.label}
              </span>
            );
          })}
        </div>

        {/* body */}
        <div className="flex flex-col lg:flex-row gap-5 items-start">
          <CategoryRail
            categories={categories}
            counts={counts}
            scheduleId={scheduleId}
            ownerId={schedule.owner_id}
            activeId={filters.categoryId}
            onSelect={(id) => setFilters((f) => ({ ...f, categoryId: id }))}
            onAddTask={addTask}
            totalTasks={tasks.length}
          />

          <div className="flex-1 min-w-0 w-full space-y-5">
            {filtered.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-card/60 p-10 text-center text-sm space-y-4">
                <div className="size-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto">
                  <LayoutTemplate className="size-6 opacity-80" />
                </div>
                <div>
                  <p className="font-display font-bold text-foreground text-base">
                    {tasks.length === 0
                      ? "No tasks yet — build or import your construction schedule."
                      : filters.search
                      ? `No tasks found matching "${filters.search}"`
                      : "No tasks match these filters."}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
                    {tasks.length === 0
                      ? "Upload a past schedule document for Foreman AI to recreate, apply an industry template, or add tasks manually."
                      : "Try adjusting your search terms or filter criteria."}
                  </p>
                </div>

                {tasks.length === 0 && (
                  <div className="flex items-center justify-center gap-3 pt-1 flex-wrap">
                    <Button
                      onClick={() => setUploadOpen(true)}
                      className="brand-gradient text-white text-xs gap-1.5 font-display font-bold"
                    >
                      <UploadCloud className="size-3.5" />
                      Upload Past Schedule (Foreman AI)
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setTemplatesOpen(true)}
                      className="text-xs gap-1.5 font-display font-semibold"
                    >
                      <LayoutTemplate className="size-3.5" />
                      Browse Templates
                    </Button>
                  </div>
                )}

                {filters.search ? (
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, search: "" }))}
                    className="text-xs text-primary hover:underline font-semibold font-mono"
                  >
                    Clear search filter
                  </button>
                ) : (
                  activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setFilters((f) => ({ ...DEFAULT_FILTERS, search: f.search }))}
                      className="text-xs text-primary hover:underline font-semibold font-mono"
                    >
                      Reset all filters
                    </button>
                  )
                )}
              </div>
            ) : view === "list" ? (
              <ListView
                groups={groups}
                tasks={tasks}
                links={links}
                modelContext={modelContext}
                hasPhotosMap={hasPhotosMap}
                collapsed={collapsed}
                toggleGroup={(key) => setCollapsed((c) => ({ ...c, [key]: !c[key] }))}
                onOpen={(t) => setOpenTaskId(t.id)}
                onToggleDone={(t, done) =>
                  patchTask(t.id, {
                    status: done ? "Completed" : "Open",
                    percent_complete: done ? 100 : 0,
                    actual_end: done ? (t.actual_end ?? todayISO()) : null,
                  })
                }
                onAddTask={(groupKey) =>
                  addTask(groupKey.startsWith("phase:") ? null : groupKey)
                }
                onMoveTaskStep={moveTaskStep}
                onReorderTasks={reorderTasks}
                onMoveCategoryStep={moveCategoryStep}
                onReorderCategories={reorderCategories}
              />
            ) : view === "gantt" ? (
              <GanttView
                groups={groups}
                tasks={filtered}
                links={links}
                modelContext={modelContext}
                hasPhotosMap={hasPhotosMap}
                onOpen={(t) => setOpenTaskId(t.id)}
                onMove={(t, newStart, dur) =>
                  changeDates(t.id, { start_date: newStart, duration_days: dur })
                }
                onLinkTasks={linkTasksFromGantt}
              />
            ) : (
              <CalendarView
                tasks={filtered}
                links={links}
                modelContext={modelContext}
                hasPhotosMap={hasPhotosMap}
                mode={view === "month" ? "month" : "week"}
                anchor={anchor}
                onOpen={(t) => setOpenTaskId(t.id)}
              />
            )}

            {can.deal_financials && <DrawSchedule
              scheduleId={scheduleId}
              estimateId={schedule.estimate_id}
              scheduleStart={schedule.start_date}
              ownerId={schedule.owner_id}
            />}
          </div>
        </div>
      </div>

      <TaskPanel
        task={openTask}
        tasks={tasks}
        links={links}
        categories={categories}
        scheduleId={scheduleId}
        ownerId={schedule.owner_id}
        modelContext={modelContext}
        hasPhotosOrFiles={openTask ? !!hasPhotosMap[openTask.id] : false}
        onClose={() => setOpenTaskId(null)}
        onPatch={patchTask}
        onDatesChanged={changeDates}
        onDelete={deleteTask}
      />

      <TemplateDialog
        open={templatesOpen}
        onOpenChange={setTemplatesOpen}
        scheduleId={scheduleId}
        ownerId={schedule.owner_id}
        scheduleStart={schedule.start_date}
        tasks={tasks}
        categories={categories}
        onImported={invalidate}
      />

      <ScheduleUploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        scheduleId={scheduleId}
        scheduleStart={schedule.start_date}
        ownerId={schedule.owner_id}
        categories={categories}
        existingTaskCount={tasks.length}
        onImported={invalidate}
      />

      <EmailReportDialog
        open={scheduleEmailOpen}
        onOpenChange={setScheduleEmailOpen}
        reportTitle={`Master Schedule — ${displayTitle || "Project"}`}
        companyName="Builtraa"
        onGenerateAttachments={async (formats) => {
          const atts: ReportAttachment[] = [];
          const opts = {
            schedule: { ...schedule, title: displayTitle },
            tasks: filtered,
            address: contextLabel || displayTitle,
          };
          if (formats.includes("pdf")) {
            const { base64, filename } = await generateSchedulePdf(opts);
            atts.push({ filename, content: base64, format: "pdf" });
          }
          if (formats.includes("xlsx")) {
            const { base64, filename } = generateScheduleExcel(opts);
            atts.push({ filename, content: base64, format: "xlsx" });
          }
          return atts;
        }}
      />

      {can.deal_financials && schedule.estimate_id && (
        <ProjectBillsLedgerDialog
          open={billsLedgerOpen}
          onOpenChange={setBillsLedgerOpen}
          estimateId={schedule.estimate_id}
          dealId={schedule.deal_id ?? null}
          projectName={displayTitle || schedule.title || "Project Schedule"}
        />
      )}
    </>
  );
}
