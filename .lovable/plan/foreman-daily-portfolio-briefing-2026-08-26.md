# Foreman Daily Portfolio Briefing

A once-a-day review of the whole portfolio, written by Foreman and presented on the Dashboard as an email-style report. Each morning a new report replaces the previous one in the inbox view; older reports stay readable by date.

## What Foreman reviews

For each account (company/owner), Foreman walks the portfolio item by item:

- **Every deal** — stage, days in current stage, decision status, missing feasibility fields (zoning, setbacks, buildable SF, ARV), stalled activity, open checklist items and overdue owner-assigned tasks. Example flag: "Deal has been in Underwriting for 7 days with no update — go/no-go?"
- **Every schedule** — overdue tasks, tasks slipping repeatedly, inspection gates blocking downstream work, projects trending behind their target completion.
- **Every estimate** — priced total vs. deal ARV / contract value, benchmark-flagged line items, missing vendor assignments, drafts left unsent.
- **Cross-portfolio** — orders in progress, conversion stalls, concentration of risk.

Output per day: a short narrative opener ("Good morning — here's where the portfolio stands"), then **Alerts** (severity: critical / warning / info, each tied to a specific deal, schedule, or estimate) and **Suggested actions** (concrete next steps), plus a one-line portfolio summary.

## Report UI (Dashboard)

New section below the Portfolio Reporting layer, styled as an email from Foreman:

- Header block: Foreman avatar/name, "to: your team", the report date, time generated.
- Body: greeting paragraph, portfolio summary line, Alerts grouped by severity with colored badges, then Suggested Actions as a checklist.
- Every alert links straight to the deal / schedule / estimate it refers to.
- Date picker / "previous report" arrows to read earlier days; today's report is default.
- Empty state before the first run, plus a "Generate now" button so the team never waits for 5 AM.

## Technical approach

**Database** (migration, with GRANTs + RLS):
- `foreman_briefings` — `id`, `owner_id`, `company_id`, `briefing_date` (date), `status` (`pending`/`complete`/`failed`), `summary` text, `alerts` jsonb, `actions` jsonb, `stats` jsonb, `model`, `error`, `created_at`, `completed_at`. Unique on `(owner_id, briefing_date)` → idempotent re-runs.
- `foreman_briefing_runs` — single-flight lease row (`lock_key`, `locked_until`) plus `paused_reason` / `paused_at` for the circuit breaker.
- RLS: owners read their own briefings; service role full access.

**Generation** (`src/lib/foreman-briefing.server.ts`):
- Gathers a compact per-account snapshot from `deals`, `deal_checklist_items`, `schedules` + `schedule_tasks`, `estimates` + `estimate_items`, `orders` — all deterministic aggregation (days-in-stage, overdue counts, totals) computed in code, so the model reasons over facts rather than recomputing math.
- One Claude call per account using the shared `MODEL` from `src/lib/ai-model.ts`, with a strict `emit_briefing` tool schema (summary, alerts[], actions[]). No web tools needed.
- Writes the row idempotently; records `stats` for the deterministic numbers.

**Scheduling** (`src/routes/api/public/foreman-briefing.ts`):
- Public server route, authenticated via the generated cron helper before doing any work.
- Bounded batch (max accounts per run), single-flight lease, per-account idempotency via the unique key, and a circuit breaker: halt and persist a paused state on 402/403, back off on 429, with a paused-state guard at entry.
- pg_cron job at `0 9 * * *` UTC = 5 AM Eastern (daylight time; drifts to 4 AM during winter standard time — noted, can be pinned later if you want exact-ET year round).

**Manual trigger** (`src/lib/foreman-briefing.functions.ts`): authenticated `createServerFn` that generates today's briefing for the signed-in account on demand.

No changes to existing dashboard metrics, feasibility, or estimating logic.
