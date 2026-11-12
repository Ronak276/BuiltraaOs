# Launch & Verify completion report

**Prepared:** 12 Nov 2026  
**Code baseline:** current local checkout (`buildbuddy_new`)  
**Source audit:** [`LAUNCH_VERIFY_CODE_AUDIT.md`](./LAUNCH_VERIFY_CODE_AUDIT.md)  
**Original work plan:** [`LAUNCH_VERIFY_COMPLETION_PLAN.md`](./LAUNCH_VERIFY_COMPLETION_PLAN.md)

## Executive summary

Implemented the remaining source-level corrections that could be made from the repository evidence. The changes address false-success agreement signing, missing Exhibit A project details, unknown daily-log fields, feasibility verification labels, schedule warning overrides/calendar behavior, schedule-to-deal reporting links, date-only timezone shifts, and construction-estimate category handling. Existing same-day briefing refresh behavior was confirmed in source and did not need another implementation.

This is a **source completion report, not a production acceptance report**. The local production build succeeded, but no test suite, interactive browser check, production migration, payment, or deployment was run. Changed flows still need manual acceptance on the target deployment before they can be marked verified for launch.

## Code changes completed

| Area | Change made | Status |
|---|---|---|
| Daily logs | Missing values now remain `Unknown`; fallback text no longer invents completed work or says “None specified”. Explicit weather answers are retained. | Source changed; runtime and saved-record behavior need verification. |
| Owner's Rep signing | Removed the in-memory success fallback. Agreement is first persisted as `pending_pdf`; storage errors surface; only a successfully stored PDF allows the server to mark it `signed`. | Source changed; requires storage/RLS/deployment verification. |
| Owner's Rep Exhibit A | When a deal list is unavailable but an address is known, the PDF now uses that address and quote amount instead of a blank placeholder. Backup agreement storage uses the same path pattern as the agreement listing. | Source changed; verify PDF output and retrieval. Detailed scope still depends on the project audit/source data. |
| Feasibility | “Verified” now requires verified zoning and complete verified lot/setback/height/coverage values. Incomplete reports are labelled for review or preliminary, and the summary avoids conflicting free-form research prose. | Source changed; jurisdiction accuracy and repeatability need real-property runs. |
| Schedule validation | Removed browser-local override controls. The four warnings remain; non-working dates use the company work calendar (weekdays by default) and explain how to resolve the warning. | Source changed; confirm calendar settings and every warning scenario. There is no per-vendor workday model established by this change. |
| Underwriting schedule link | Schedule duration lookup now follows deal, linked project, and estimate relationships, and distinguishes “schedule linked but dates incomplete” from “no schedule linked”. | Source changed; verify against the reported live estimate and all finance summary surfaces. |
| Schedule dates | Date-only values are formatted in UTC and “today” is built from local calendar components to avoid shifting a day through UTC conversion. | Source changed; timezone-specific browser checks remain. |
| Construction estimate categories | Construction estimate surfaces use PRE/CON/DIS/REV. Existing ACQ/FIN/HOLD lines remain visible, but new import rows in those deal-level categories are skipped with a count; shared deal taxonomy is preserved. | Source changed; import and legacy estimate behavior need acceptance checks. |
| Foreman daily briefing | Reviewed the current implementation: it selects today's Eastern-date briefing, refreshes the date as the day changes, polls while preparing, and keeps manual previous-day navigation. No additional code change was needed. | Source evidence only; scheduler execution and published behavior remain unverified. |

## Production and evidence items still open

These require deployment, account, test-data, or client evidence that is not available in this checkout. They are **not reported as fixed or passed**.

1. **Production schema/migrations (3.1):** the connected Supabase project lookup identified a healthy project, but migration/table inspection timed out twice. Project identity and production migration state remain unconfirmed; no database change was made.
2. **Finance parity (3.2):** define the accounting basis and reconcile three sparse/partial/complete deals through underwriting, finance, estimate, and project actuals.
3. **Extraction QA (3.9/3.29):** assemble and run the real 34-document acceptance pack; report field and cost-code accuracy separately.
4. **Launch freeze and stack decision (3.10/3.11):** obtain product sign-off for visible flags/navigation; post the existing stack decision in the sprint thread with a revisit date.
5. **PDF branding (3.13):** inspect every published PDF/export; source-level shared template presence is not proof of visual correctness for each export.
6. **Domain and published build (3.14/3.16):** verify canonical URL, DNS/redirects, deployed commit, sign-in, schedule generation, and calendar dates on the published site.
7. **Claude provider (3.17):** confirm provider/model from safe server telemetry and published environment settings.
8. **Payments (3.18):** source paths currently use Stripe sandbox configuration. Live card/ACH settlement was not changed or tested; requires approved production configuration and controlled reconciliation.
9. **Internal dashboard (3.19):** the source audit did not find a distinct internal-team dashboard route. Intended users, permissions, and scope need definition before implementation.
10. **Document workflows (3.20/3.21):** reproduce each upload entry point, approval reassignment, named-folder storage, retrieval after reload, and reconciliation on the published build.
11. **Schedule/vendor acceptance (3.22):** test all four rules and the company calendar after reload. Vendor-specific availability is still not modeled.
12. **Owner's Rep acceptance (3.3/3.23):** sign on desktop/mobile, confirm the row and PDF persist across a new session, inspect address/scope/tier/fee, and retrieve the PDF. If neither project data nor an address is available, Exhibit A still cannot infer one.
13. **Daily log acceptance (3.24/3.27):** exercise guided/direct flows, free-text replies, unknowns, task creation, schedule changes, and persisted values.
14. **Briefing acceptance (3.26):** verify today's scheduled job, failure/retry state, project-first content, and same-day refresh in the deployment timezone.
15. **Estimate/report acceptance (3.15/3.31):** compare amounts and duration against the reported deal, test category import, and confirm local cost-per-SF source/formula with product requirements.
16. **Existing handover artifacts:** deliver/review `docs/BACKEND_INVENTORY.md` and confirm the sprint-thread posting for `docs/STACK_DECISION.md`; repository files alone do not prove those actions occurred.

## Verification performed

- Reviewed the changed source and existing repository artifacts.
- Confirmed the four schedule warning rule families remain in the validator.
- Confirmed the briefing UI already includes current-day selection/refresh and previous-day navigation in source.
- Queried the connected Supabase project listing. Migration/table inspection timed out; stopped without changes.
- **Build:** `npm run build` passed after the remote merge. Vite emitted deprecation and bundle-size warnings, but no build errors.
- **Not run:** tests, typecheck, local browser/interactive verification, published-site checks, migrations, or live financial transactions.

## Files changed in this implementation

- `src/lib/daily-logs.functions.ts`, `src/components/daily-log-chat.tsx`
- `src/lib/owners-rep.functions.ts`, `src/lib/owners-rep-storage.ts`, `src/components/owners-rep-agreement-dialog.tsx`
- `src/lib/foreman-feasibility.ts`
- `src/lib/schedule-validation.ts`, `src/components/schedule/views.tsx`, `src/components/schedule/task-panel.tsx`
- `src/lib/use-deal-underwriting.ts`, `src/hooks/use-deal-derived-metrics.ts`, `src/components/deal-financial-report.tsx`, `src/components/deal-finance-module.tsx`
- `src/lib/schedule-graph.ts`, `src/components/attached-schedule.tsx`, `src/components/schedule-trigger.tsx`, `src/components/schedule-builder-chat.tsx`, `src/routes/_authenticated/schedules.index.tsx`
- `src/routes/_authenticated/estimates.$estimateId.tsx`

The pre-existing untracked `sites/` directory was not changed as part of this work.
