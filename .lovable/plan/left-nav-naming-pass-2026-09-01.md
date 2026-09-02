# Left-nav naming pass

Rename the sidebar items so they match how the platform actually works. Flat list, same order, same routes — display text (and page headings/tab titles) only.

## New names

| Now | New | Why |
| --- | --- | --- |
| Dashboard | Dashboard | Correct already — the portfolio-wide reporting view. |
| Deals | **Portfolio** | Holds both pipeline deals and properties that moved on to construction. |
| Schedules | **Build Schedule** | Matches the "Build Roadmap" language already used on the deal card. |
| Daily Logs | Daily Logs | No change. |
| Estimates | **Estimates & Budgets** | The module now covers bid-stage estimates plus live construction budgets, actuals and cost-to-complete. |
| Vendors / Marketplace / Foreman / Settings | unchanged | Already right. |

Homeowner nav keeps its friendlier variants ("My Property", "Services", "Your Building Guide") — only pro-facing labels change.

## Where the text is updated

1. **Sidebar** (`src/components/app-shell.tsx`) — the three labels above. "Estimates & Budgets" is long for the rail, so it wraps to two lines or truncates cleanly at the collapsed/mobile width.
2. **Page headings** — the `<h1>`/header text on the Deals list, Schedules list and Estimates list pages so the page matches the nav item that opened it.
3. **Browser tab titles** — the route `head()` entries become "BuildOS — Portfolio", "BuildOS — Build Schedule", "BuildOS — Estimates & Budgets".
4. **Cross-links and empty states** that name these modules in passing (e.g. "go to Schedules", "no estimates yet") get the matching wording.

## Not changed

- Routes stay `/deals`, `/schedules`, `/estimates` — no URL changes, no broken links or bookmarks.
- No database fields, variables, components or query keys are renamed.
- The existing lifecycle sub-tabs inside Portfolio (Pipeline, Under Construction, On Hold, Passed, Deleted) stay as they are.
