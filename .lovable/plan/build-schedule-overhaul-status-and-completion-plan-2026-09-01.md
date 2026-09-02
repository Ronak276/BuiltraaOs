# Build Schedule overhaul — status and completion plan

## Honest status: not complete

What actually shipped so far is the smaller half of the ask:

- Two views only: **List** and a read-only **Timeline** (Gantt-ish bar strip). No Month, no Week.
- Tasks store: name, phase, type, start/end, duration, status, one `depends_on`, assignee text, vendor link, amount.
- No task side panel, no baselines, no actual start/finish, no checklists, no task files, no task messaging, no user-defined categories, no templates, no filters, and Foreman has no schedule context.

Everything below is what's still missing.

## What gets built

### 1. Data model (one migration)
Add to `schedule_tasks`: `description`, `cost_code`, `category_id`, `baseline_start`, `baseline_end`, `actual_start`, `actual_end`, `start_confirmed`, `end_confirmed`, `repeat_rule`, `checklist` (jsonb), `assignee_kind` + `assignee_member_id`, `percent_complete`.

New tables (each with GRANTs + owner-scoped RLS):
- `schedule_categories` — user-created categories (name, color, position) per schedule/company.
- `schedule_task_links` — many-to-many predecessor/successor edges with lag, replacing the single `depends_on` (kept and backfilled, not dropped).
- `schedule_task_files` — uploads per task (storage bucket `deal-files`).
- `schedule_task_comments` — @mention messaging to company members on a task.
- `schedule_templates` + `schedule_template_tasks` — importable/saveable templates.

### 2. Task side panel
Clicking any task opens a right-hand sheet with: name, description, task type, cost code, category, start/end + "confirm actual" toggles, auto-calculated duration, repeat, baseline block, assignee combobox (company members **and** vendors from `company_vendors`), checklist, before/after dependencies, files, comments. Everything saves inline.

### 3. Dependency engine
`src/lib/schedule-graph.ts`: when a task's dates move, cascade to all downstream successors (respecting lag), detect cycles, and write the shifted rows in one transaction. Applies from the panel, drag on the Gantt, and list edits.

### 4. Baselines
Set baseline from today, from the schedule start, or a chosen date; store per task and roll up per schedule. Gantt renders a ghost baseline bar under each live bar; list and panel show variance in days with behind/ahead coloring.

### 5. Views
Toolbar with **List · Gantt · Month · Week** (plus existing timeline replaced by the real Gantt).
- Gantt: grouped by category, draggable/resizable bars, dependency arrows, baseline ghosts, today line.
- Month/Week: calendar grids with tasks laid out across their date spans.

### 6. Always-visible category/task rail
A sticky left rail listing categories with add-category / add-task-in-category actions, pinned while the schedule scrolls, in every view.

### 7. Templates, export, filters
Import a template into a schedule, save the current schedule as a template, export to PDF/CSV (reusing `schedule-export.ts` styling with the BuildOS footer), and a filter bar: incomplete, unassigned, behind baseline, by category, by assignee, by date range.

### 8. Foreman schedule context
When the chat is opened from a schedule or a deal's schedule, pass `scheduleId` + property address into the Foreman request so it answers about that property's schedule without asking which one, and add read tools for tasks/baseline variance.

## Technical notes

- All writes go through `src/lib/schedules.functions.ts` server functions with `requireSupabaseAuth`; no service-role usage.
- Realtime subscription on `schedule_tasks` so cascaded date shifts appear live.
- The migration must be applied in the SQL editor before publishing (types regenerate from the live DB).

## Suggested order

1. Migration + server functions
2. Task side panel + dependency cascade + baselines
3. Gantt, Month, Week views + category rail
4. Filters, templates, export
5. Foreman schedule context
