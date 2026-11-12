# Launch & Verify: completion plan

> **Execution update (12 Nov 2026):** The source-level fixes that could be completed from this checkout have been implemented. See [`LAUNCH_VERIFY_COMPLETION_REPORT.md`](./LAUNCH_VERIFY_COMPLETION_REPORT.md) for changes, verification limits, and items still requiring production/client evidence. The original phases below remain a handoff checklist for those external acceptance steps; Phase 0 is not a prerequisite to reviewing the completed local changes.

**Prepared:** 12 Nov 2026  
**Source audit:** [`LAUNCH_VERIFY_CODE_AUDIT.md`](./LAUNCH_VERIFY_CODE_AUDIT.md)  
**Goal:** Close the 30 open Sprint 3 checklist items without rebuilding flows that already exist in the repository.

## Operating rules

1. Treat the current `buildbuddy_new` source as the candidate code baseline. Verify production behavior separately; source presence is not acceptance.
2. Before implementing an item, check the “already present” column in the audit and reproduce the reported failure on the published build. Patch only the demonstrated gap.
3. Keep all evidence against the published custom-stack URL, with build/commit ID, test account/deal, steps, expected and actual result, screenshots, and timestamps.
4. Do not run live payment charges or apply production migrations as part of a routine UI test. Validate configuration and production state with the responsible operator first.
5. Keep construction-estimate categories separate from deal-wide acquisition/financing/holding categories; do not remove shared taxonomy entries globally.

## Phase 0 — Assign evidence-only items and establish baseline

**No code change until this phase is done.**

- Capture branch, commit, deployed build ID, environment, and current production error logs.
- Check the migration history and run the six required verification queries for 3.1. Compare expected migration IDs with production; verify `deal_documents`, `deal_activities`, and `team_activity_reports`. Save query output. If missing, prepare a reviewed migration plan, then apply through the deployment owner and re-run the queries.
- Deliver/review existing `docs/BACKEND_INVENTORY.md` for 3.7. Correct stale facts only; attach Angie review evidence.
- Post existing `docs/STACK_DECISION.md` to the sprint thread with the requested revisit date for 3.11.
- Obtain the approved launch surface list for 3.10 and record the expected flags/navigation. Reconcile `REVIEW_QUEUE: true` with that list.
- Confirm hosting provider, canonical portal domain, required public marketing domains, internal-team test account, and target test deals.
- Assemble the real 34-case extraction pack, second-state feasibility property, three parity deals, and safe test documents.

**Gate:** Evidence owners and missing inputs are named; production schema and deployed commit are known; no existing code is rebuilt based only on the Nov 10 screenshot.

## Phase 1 — Correctness blockers

### 1A. Underwriting / Deal Financials parity (3.2)

- Define the authoritative metrics and accounting basis for financing, construction budget, actuals, and projected final cost.
- Trace the same deal through Underwriting, Deal Financials, estimate health, and project actuals. Fix calculation/source divergence rather than merely aligning labels.
- Add a parity check/report for three deals: sparse, partially populated, and complete.

**Acceptance:** equivalent values agree across views on all three deals, with basis and source fields visible in evidence.

### 1B. Feasibility confidence, repeatability, truthful status (3.8, 3.28)

- Change the summary status so “Verified” requires verified support for the fields the status claims. Do not mark the whole report verified solely because a zoning code exists.
- Make summary prose derive from normalized fields and field confidence; remove contradictions between narrative and structured setbacks/lot dimensions.
- Record provider response, jurisdiction/source URLs, missing fields, and run ID. A failed official-code lookup must remain clearly unverified.
- Define repeat behavior: one initial run, explicit user-requested rerun, and stage-change behavior only if product specifies it.

**Acceptance:** five clean runs on the same deal, one second-state property, repeatable values/status, no contradictions, and incomplete data labelled preliminary/unverified.

### 1C. Owner's Rep agreement durability and exhibits (3.3, 3.23)

- Fix agreement signing so “success” is not returned when the agreement row or executed PDF was not durably stored. Surface and log storage failures; remove success-shaped in-memory fallback from the production success path.
- Verify deal/client/address and scope fields reach Exhibit A. Define the real scope source and a clear, nonblank fallback when no scope exists. Verify Exhibit B tier/fee against the selected quote.
- Exercise scroll-to-end, every section's initials, signature, downloadable executed PDF, and retrieval from the agreement/deal document folder.

**Acceptance:** desktop and mobile sign once; agreement and PDF survive refresh and a fresh session; fields are complete and pricing is consistent.

### 1D. Document upload, classification and reconciliation (3.20, 3.21, 3.9, 3.29)

- Reproduce the reported `keywords` crash on the published build. Current source does not show that undefined identifier, so first confirm whether the deployed build is stale or the failure is elsewhere.
- Exercise upload from deal vault, chat, dashboard, and project. Fix common upload/storage/metadata logic once if the failure is shared; do not fork four upload implementations.
- Complete approval-screen project reassignment, named-folder filing, source-document retrieval, and reconciliation of unmatched documents.
- Run all 34 real cases. Report field-level accuracy and classification accuracy separately; record document type, expected/actual values, cost code, reproduction steps, and build ID. Add regressions for ARV-report misclassification and the former test-deal crash.

**Acceptance:** every entry path stores/retrieves after reload; unmatched documents can be reconciled; all 34 cases have results and every failure has a reproduction record.

### 1E. Estimate category and reporting correctness (3.15, 3.31)

- Reproduce the R9 “schedule linked / no schedule yet” discrepancy. Check estimate-to-schedule association, stale query cache, and data timing.
- Separate the construction estimate category selector/report from the global deal financial taxonomy. Hide ACQ/FIN/HOLD from construction-only estimates only if the accepted product rule confirms that scope.
- Trace address, location cost/SF inputs, and deal-card values used by Foreman. Make every reported amount update from the saved source data.

**Acceptance:** R9 top section matches detailed line totals; schedule-derived duration appears when linked; construction-only estimate excludes nonconstruction categories without breaking deal-level reporting; changed data refreshes the summary.

**Gate:** no count/forecast/categorization release until the same data reconciles through estimate, actuals, and finance views.

## Phase 2 — Workflow and scheduling reliability

### 2A. Bills and estimate links (3.5)

- Verify the Nov 10 bill date shift with date-only inputs and identify whether parsing, timezone conversion, or display formatting changes the calendar date.
- Test estimate upload → assign line → save → source PDF; Foreman upload → assign line → save; click through from each line.

**Acceptance:** vendor, invoice number, amount, date, line association, and source PDF remain correct after refresh in both paths.

### 2B. Daily logs and actions (3.6, 3.24, 3.27)

- Retest guided and direct modes with a free-text property/address and free-text answers. Ensure free text does not restart the session.
- Ensure every unanswered/unknown field is represented honestly; do not infer “none”, “no incidents”, or “no delays” from silence. Review `work_in_progress`, `next_steps`, and any dynamic fields in addition to crew/delivery/delay/inspection/safety/weather.
- Validate max six exchanges including the initial user entry, final structured preview, save, and reload.
- Exercise suggested-task creation and any schedule update from the saved log; document what actually mutates and require confirmation for schedule changes if appropriate.

**Acceptance:** a short log terminates, stores the property and structured values, preserves unknowns, and any requested follow-up task/schedule action is visible after reload.

### 2C. Schedule generation, validation and work calendars (3.12, 3.16, 3.22)

- Verify all four existing rule types: predecessor conflict, weekend, completion without proof, and model/scope mismatch.
- Decide whether override should remain. If retained, store reason, actor, timestamp, and status in the backend so it survives reload/browser/device changes. If removed per product direction, remove UI and stale override behavior consistently.
- Add company/vendor workday exceptions to weekend validation so vendors can be scheduled on their approved weekend dates without suppressing unrelated warnings.
- Fix schedule date-only handling and reproduce Nov 9/Nov 10 mismatch across local timezone and server. Verify generated task dates, header date, and saved start date.
- Verify schedule generation navigates to the new schedule and that estimate, deal card, and schedule list all link to the same schedule. Check task scope against the estimate.

**Acceptance:** all warnings trigger on controlled invalid data, exceptions/overrides behave per decision and persist, schedule dates agree, and generated schedule is reachable through every promised surface.

### 2D. Foreman Daily Brief freshness and coverage (3.26)

- Verify timezone date, scheduled job execution, run-lock state, errors, and saved briefing row for today.
- Ensure dashboard selects today's completed run, shows a real error/retry state when generation fails, and preserves manual previous-day report access.
- Test project-first, acquisition-second ordering and coverage for delayed draws and compliance items.

**Acceptance:** one current report is generated/selected for each date without manual refresh; historical manual reports remain available; report ordering and coverage match the approved rules.

## Phase 3 — External configuration and launch gates

### 3A. Branding and PDF inventory (3.4, 3.13)

- Inventory every downloadable PDF in the launch surface and compare fonts, logo, colours, footer, and page breaks.
- Reuse existing brand font/template helpers; patch only exporters that fail the comparison.

**Acceptance:** signed agreement, estimate/report, Foreman briefing, feasibility, and other agreed exports pass a documented visual checklist; font embedding is verified in the files.

### 3B. Claude provider verification (3.17)

- Verify production secret/config and provider/model telemetry for Foreman. Do not rely on a successful-looking response as provider evidence.
- Run one safe production diagnostic and store the provider/model/build identifiers without exposing secrets.

**Acceptance:** published Foreman request is confirmed to use the intended Claude model; fallback behavior is explicit and traceable.

### 3C. Stripe readiness (3.18)

- Keep regular acceptance in sandbox. Verify saved card, ACH setup, webhook signature verification, order/payment-intent state transitions, and idempotency with test credentials.
- Before live transactions, have the authorized payment owner confirm live credentials, connected payout account, webhook endpoint, and approval for a controlled charge/refund. Reconcile Stripe event and bank settlement records.

**Acceptance:** sandbox test completes end to end. Live settlement is accepted only with external Stripe evidence; do not claim deposits from UI code alone.

### 3D. Domain, launch surface, internal dashboard (3.10, 3.14, 3.19, 3.30)

- Compare the agreed launch surface with routes/flags and published navigation. Record build ID and screenshots.
- In the hosting/DNS account, verify canonical portal, redirects, TLS, and marketing-site links. Smoke-test account creation/sign-in and representative Sprint 1–3 paths on the canonical public URL.
- Clarify internal dashboard users/actions. If absent, implement a role-protected internal surface and test with a separate internal account; otherwise produce access evidence.

**Acceptance:** approved URLs resolve to the intended deployment, marketing entry points link to the portal, launch flags match the approved list, and internal actions are isolated from customer permissions.

## Phase 4 — Final regression, evidence, and closeout

- Run the full 34-case extraction suite and the targeted tests added/updated for parity, daily logs, schedule rules, agreement storage, and document uploads.
- Run a build and lint/type checks after code changes; attach output to the release record.
- Execute the manual acceptance matrix across three parity deals, both agreement devices, both daily-log modes, all document entry points, all schedule rules, and all named exports.
- Publish one evidence bundle with commit/build IDs, test data, pass/fail, screenshots, extraction metrics, migration query output, domain evidence, and approved payment evidence.
- Update the client checklist row-by-row. Mark `PASS` only with acceptance evidence; use `BLOCKED — external evidence` for DNS, production migrations, provider credentials, and non-test payment settlement.

## Dependency order and ownership

| Order | Workstream | Depends on | Suggested owner |
|---|---|---|---|
| 0 | Production baseline, migrations, deployment and test data | Access to Supabase/hosting and approved fixtures | Release/DB owner + QA |
| 1 | Financial parity, estimate rollups, category scope | Agreed accounting basis and construction/deal taxonomy | Product + finance engineering |
| 2 | Feasibility and document pipeline | Real property/document fixtures and provider access | AI/backend + QA |
| 3 | Agreement persistence/exhibits and upload reliability | Storage/schema health from order 0 | Backend + product/legal reviewer |
| 4 | Daily logs and schedules | Existing project/deal fixtures and acceptance rules | Workflow engineering + QA |
| 5 | Briefing, branding, provider, Stripe, domains/internal access | Production secrets and external account owners | Platform/release owner |
| 6 | Published regression and checklist closeout | All prior blockers resolved | QA + product |

## Change-avoidance checklist

Before opening implementation for an item, confirm it is not already covered by the audit's existing list. In particular, do not rebuild the backend inventory, stack ADR, category taxonomy, schedule warning functions, daily-log modes, estimate rollup, agreement PDF builder, brand-font helper, payment-method UI, document-vault shell, or briefing generator. Focus follow-up edits on the demonstrated gaps: parity/truthfulness, durable persistence, error handling, real acceptance data, timezone correctness, calendar-aware rules, and external deployment evidence.
