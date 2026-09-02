# Deals lifecycle views + delete for estimates & schedules

## 1. Deals page: switch between pipeline, construction, and closed deals

Add a view switcher at the top of the Deals page (above the search/filter row) with these tabs:

- **Pipeline** — the current board/list of live deals (default view, unchanged behavior)
- **Under Construction** — deals that were converted to a project, shown as project cards linking straight into the construction/development flow
- **On Hold** — deals marked Hold
- **Passed** — deals marked Pass
- **Deleted** — the archive of removed deals (address, when, who, and the reason given), read-only

Counts show on each tab so it's obvious at a glance how many are sitting in each state.

## 2. "Go" deals flow into Active Projects

- A deal marked **Go** that hasn't been converted yet gets a clear **Move to Construction** action right on its card in the Pipeline view (today this only exists deep inside the deal page).
- Converting uses the existing conversion process — no new logic, no data changes. Once converted, the deal moves out of Pipeline into **Under Construction**, and its card links to the project.
- Deals already under construction are filtered out of the pipeline board so the board only shows what's still being evaluated.

## 3. Delete estimates

- Each row in the Estimates table gets a delete action with a confirmation dialog naming the estimate.
- Deleting removes the estimate and its line items, files, and signature requests. If a schedule or project is attached, the dialog warns first and those keep working (they just lose the estimate link).

## 4. Delete schedules

- Each schedule card gets a delete action with the same confirmation pattern.
- Deleting removes the schedule and all its tasks.

## 5. Schedules are always tied to a project

- The Foreman schedule builder gets a required project step: pick an existing project, or let it create/attach one automatically from the linked deal/estimate (the platform already has this auto-create-or-attach step — we reuse it) before the schedule is written.
- The Schedules list shows the project each schedule belongs to, with a link.
- Existing schedules with no project show an "Attach to project" prompt on their card rather than being broken.

## Technical notes

- No database schema changes are needed: `deals.decision`, `deals.converted_to_project` / `project_id`, `deal_deletions`, and `schedules.project_id` already exist.
- Deletes go through the browser client so existing row-level access rules apply — a user can only delete their own records.
- Deal state tabs are pure client-side filters over the deals already loaded, plus one extra query for the deleted archive and one for projects.
