# Daily Logs, written with Foreman

A new **Daily Logs** area modeled on the JobTread screens you shared — a day-by-day feed of field notes tied to a job — but instead of a blank note box, Foreman interviews the person until the log is actually complete.

## What the user sees

**New "Daily Logs" page** (left nav, between Schedules and Estimates)
- Feed grouped by day: **Today**, **Yesterday**, then dated headers — same shape as the JobTread layout.
- Each entry shows author, the job it belongs to (project or deal, clickable), the date, the written note, and any attached files/photos.
- Search box, job filter, and date-range filter (All time / This week / This month).
- "+ Daily Log" button top right.

**Writing a log — Foreman chat**
1. Foreman asks which job the log is for (searchable list of projects and deals), and the date (defaults to today).
2. The person types their note however they want — one line or ten.
3. Foreman reads it and asks **only for what's missing**, one question at a time, e.g.:
   - Who was on site today (crew/sub)?
   - What work actually got completed vs. what's still in progress?
   - Any deliveries or material arrivals?
   - Any delays, weather impact, or issues?
   - Any inspections — passed, failed, scheduled?
   - Any safety incidents?
   - What's next / expected completion?
4. Anything already covered in the note is never asked again.
5. Foreman shows the composed, cleaned-up log for review; the person can edit the text before saving.

**Upload version**
- In the same chat the person can attach photos, PDFs, or a written field report instead of typing.
- Foreman reads uploaded images/PDFs, pulls the details out of them into the draft log, and still asks for whatever is missing.
- Attachments are saved with the log and shown as thumbnails/links in the feed.

**On the project page**
- A "Daily Logs" section on each project showing that project's recent logs with a shortcut to add one.

## Technical approach

**Database (one migration)**
- `daily_logs` — `owner_id`, `project_id` (nullable), `deal_id` (nullable), `log_date`, `author_name`, `notes` (final composed text), `structured` jsonb (crew, work completed, deliveries, delays, inspections, safety, next steps), `status` (`draft`/`posted`), timestamps + touch trigger.
- `daily_log_files` — `log_id`, `owner_id`, `storage_path`, `file_name`, `mime_type`, `size_bytes`.
- GRANTs for `authenticated` + `service_role`, RLS scoped to `owner_id = auth.uid()` (same pattern as `deal_checklist_items` / `deal_documents`).
- New private storage bucket `daily-log-files` with owner-scoped `storage.objects` policies.

**Server**
- `src/lib/daily-logs.functions.ts` — `draftDailyLog` server fn (auth middleware) calling Claude on the shared `MODEL` constant with an `emit_daily_log` tool. Input: the raw note, prior answers, job context (project/deal address, phase, current schedule tasks), and any uploaded file contents. Output: `{ structured, composed_note, missing_questions[], complete }`. The client loops until `complete`, so Foreman only asks real gaps.
- Job context is pulled server-side so the log can reference the actual schedule phase.

**Client**
- `src/components/daily-log-chat.tsx` — Foreman dialog reusing the `schedule-builder-chat` bubble/attachment pattern.
- `src/routes/_authenticated/daily-logs.index.tsx` — the feed, filters, and per-log cards with delete + edit.
- Daily Logs section added to `src/routes/_authenticated/projects.$projectId.tsx`.
- Nav item + Quick Create entry.

## Notes / assumptions

- A log can attach to a **project or a deal** — construction logs mostly land on projects, but a deal in feasibility can have site-visit notes.
- No weather API in this pass (JobTread pulls live weather). Foreman asks about weather impact in words instead; a real weather feed can come later.
- Logs are visible to the account that created them, consistent with how deals/estimates are scoped today.
- Foreman's daily briefing does **not** ingest these logs in this pass — that's a natural follow-up.
