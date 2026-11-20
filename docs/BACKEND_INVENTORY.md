# BuildOS Backend Inventory
**Deliverable L7 — Engineering Handover & Architectural Audit**  
*Audited: September 2026 | Reviewed with: Angie, Ganesh, UXT*

---

## 1. Executive Summary
BuildOS ("Modern Development") is an enterprise real-estate development SaaS running on **Supabase** (Postgres 17.6 + Auth + Storage), **TanStack Start Server Functions / Cloudflare Workers** (`/api/*`), and **Anthropic/Gemini AI APIs**. This inventory establishes the ground truth across all backend assets to prevent rebuilding existing functionality in Sprint 4.

---

## 2. Database Tables (PostgreSQL 17.6 + Supabase RLS)

| Table Name | Core Purpose | RLS & Isolation | Status | Notes |
|---|---|---|:---:|---|
| `companies` | Multi-tenant company/team accounts | Company-scoped | **Works** | Tenant root for organization accounts |
| `profiles` | User profiles with role & company linkage | `auth.uid() = id` | **Works** | Role-based permissions (developer, contractor, etc.) |
| `company_members` | Company membership and invites | Company-scoped | **Works** | Multi-seat company membership |
| `deals` | Pipeline deals, addresses, zoning, feasibility | `owner_id` | **Works** | Central entity for underwriting & feasibility |
| `deal_acquisition` | Acquisition & purchase terms (ALTA, escrow) | `owner_id` | **Works** | Migrated 1 Sep (L1/L2 shared hook) |
| `deal_holding` | Holding costs, taxes, insurance, utilities | `owner_id` | **Works** | Migrated 1 Sep (L1/L2 shared hook) |
| `deal_financing` | Loan terms, debt sizing, lender points | `owner_id` | **Works** | Migrated 1 Sep (L1/L2 shared hook) |
| `owners_rep_agreements` | Executed Owner's Rep contracts & terms | `owner_id` | **Works** | Migrated 1 Sep (L3/L4 branded PDF export) |
| `plan_models` / `plan_extractions` | Plan set sheet models & extraction payloads | `owner_id` | **Works** | Migrated 1 Sep (Gemini / AI plan takeoff) |
| `projects` | Active construction projects | `owner_id` | **Works** | Converted from deals; owns Build Sheet actuals |
| `project_cost_items` | The Build Sheet v1 actuals with live doc links | `owner_id` | **Works** | Supports 6-category spine (`ACQ`..`DIS`) & review queue |
| `estimates` | Estimate master headers & totals | `owner_id` | **Works** | Tax %, margin %, grand total calculations |
| `estimate_items` | Itemized cost lines & trade taxonomy | `owner_id` | **Works** | 6-spine category support, benchmark indicators |
| `estimate_item_bills` | Line-level recorded bills & receipt attachments | `owner_id` | **Works** | Dual-write Supabase + localStorage persistence |
| `estimate_files` | Blueprints, takeoffs, and uploaded estimate docs | `owner_id` | **Works** | Storage-backed takeoff repository |
| `estimate_signatures` | Client sign-off and proposal approval | `owner_id` | **Works** | Signature capture for customer bids |
| `schedules` | Master project construction schedules | `owner_id` | **Works** | Real-time Gantt schedule engine |
| `schedule_tasks` | Individual Gantt tasks, baselines, and trades | `owner_id` | **Works** | Enriched 1 Sep (links, categories, dates) |
| `schedule_categories` | Trade and phase schedule grouping rail | `owner_id` | **Works** | Migrated 1 Sep |
| `schedule_task_links` | Predecessor/successor dependency graph | `owner_id` | **Works** | Finish-to-start, lag days, critical path |
| `schedule_task_files` | Documents & site photos attached to tasks | `owner_id` | **Works** | Migrated 1 Sep |
| `schedule_task_comments`| Threaded discussions on tasks with mentions | `owner_id` | **Works** | Migrated 1 Sep |
| `schedule_templates` | Reusable master schedule templates | Builtin / `owner_id` | **Works** | Custom & system-provided phase templates |
| `schedule_template_tasks`| Tasks belonging to schedule templates | Builtin / `owner_id` | **Works** | Offset days, durations, cost codes |
| `tasks` | General project action items and reminders | `owner_id` | **Works** | Linked to projects & daily logs |
| `daily_logs` | Structured daily site logs & weather | `owner_id` | **Works** | JSONB structured schema, auto-saves unknowns |
| `daily_log_files` | Photos and site attachments for daily logs | `owner_id` | **Works** | Storage-linked site media |
| `chat_threads` | Foreman AI chat conversations | `owner_id` | **Works** | Realtime streamable chat sessions |
| `chat_messages` | Individual conversation turns with tool calls | `owner_id` | **Works** | Preserves Foreman reasoning history |
| `deal_checklist_items` | Due diligence checklist items | `owner_id` | **Works** | Stage-gated deal milestones |
| `deal_activities` | System event log & audit trail | `owner_id` | **Works** | Automatic document & bill activity logging |
| `deal_documents` | Virtual metadata for deal vault files | `owner_id` | **Works** | Deprecated in favor of `deals.documents` JSONB |
| `deal_pipeline_stages` | Custom kanban stage definitions | Global / Tenant | **Works** | Stage configuration for deal pipeline |
| `deal_deletions` | Soft-delete / tombstone audit table | `owner_id` | **Works** | Data recovery & retention compliance |
| `vendors` / `company_vendors` | Subcontractor & supplier directory | Multi-tenant | **Works** | Trade categorization & rate cards |
| `services` | Marketplace catalog offerings | Public read | **Works** | Owner's rep, feasibility, PM services |
| `orders` | Marketplace orders and checkout state | `owner_id` | **Works** | Stripe session tracking & order fulfillment |
| `foreman_briefings` | AI generated deal summaries & exports | `owner_id` | **Works** | Executive briefing generator |
| `foreman_briefing_runs` | Background execution logs for briefings | `owner_id` | **Works** | Telemetry and token usage |
| `platform_defaults` | Default underwriting & markup assumptions | System-wide | **Works** | Fallback benchmarks for new deals |
| `app_settings` | System configuration & tenant flags | Admin-scoped | **Works** | Created 7 Sep |

---

## 3. Edge Functions (Deno / Supabase)

| Function | Endpoint / Trigger | Purpose | Status | Technical Details |
|---|---|---|:---:|---|
| `permit-ai` | `POST /functions/v1/permit-ai` | Plan-check revision risk assessment | **Works** | Calls Claude Messages API with forced tool call (`permit_assessment`) |
| `fulfill-order` | `POST /functions/v1/fulfill-order` | Order payment verification & CRM sync | **Partially Works** | Verifies Stripe Checkout; Pipedrive sync depends on token presence |
| `deliver-order` | `POST /functions/v1/deliver-order` | Marks order Delivered & attaches deliverable | **Partially Works** | Attaches placeholder document to deal vault; requires live file hook |
| `create-order` | *(Removed from Deno)* | Legacy Stripe Checkout creation | **Dead** | **Replaced** by TanStack Server Function (`src/lib/payments.functions.ts`) |

---

## 4. Server API Routes (TanStack Start / Cloudflare Nitro Bundle)

| Route / Function | Invocation | Purpose | Status | Technical Details |
|---|---|---|:---:|---|
| `/api/foreman.ts` | Streaming POST | Foreman core agent & tool loop | **Works** | Tool-calling loop over Supabase via `claude-sonnet-4-6` |
| `/api/feasibility.stream.ts` | SSE Stream | Live zoning feasibility extraction | **Works** | County parcel lookup + web search via `claude-sonnet-4-5` |
| `/api/extract-document.ts` | POST | Multi-page invoice/ALTA line extraction | **Works** | FlateDecode zlib stream decompression + Gemini OCR fallback |
| `/api/chat.ts` | Streaming POST | General knowledge assistant | **Works** | Streaming chat with live web citations |
| `/api/geocode.ts` | GET | Address geocoding & normalization | **Works** | Nominatim / Mapbox reverse geocoding |
| `src/lib/*.functions.ts` (18 modules) | RPC via `createServerFn` | Deal underwriting, schedules, orders, logs | **Works** | Type-safe server actions running with Supabase Auth context |

---

## 5. Third-Party Integrations

| Integration | Provider / Version | Use Case | Status | Notes |
|---|---|---|:---:|---|
| **Anthropic Claude API** | Messages API (`2023-06-01`) | Foreman, Underwriting, Daily Logs, Feasibility | **Works** | Primary AI engine. Uses `MODEL = claude-sonnet-4-6` for core features |
| **Google Gemini API** | `gemini-2.5-flash` | Document OCR & Visual Statement Extraction | **Works** | High-throughput parsing for ALTA, invoices, and blueprints |
| **Stripe** | Stripe API (`v1/checkout/sessions`) | Marketplace checkout & service orders | **Partially Works** | Checkout session creation works; automatic webhook listener needs prod secret |
| **Pipedrive** | REST API v1 | CRM lead & order deal synchronization | **Partially Works** | Implementation complete in `pipedrive-sync.functions.ts`; requires active token |
| **Geocoding APIs** | Nominatim / Mapbox | Address validation & parcel boundaries | **Works** | Free-form address parsing via `address-validation.ts` |
| **Lovable AI Gateway** | OpenAI-compatible proxy | Secondary AI fallback | **Deprecated** | Deprecated per D7 (Custom Stack ADR); all AI routes direct to Anthropic & Gemini |
| **Resend / Email** | SMTP / API | User email notifications | **Dead** | No active provider configured; notifications rendered in-app |

---

## 6. Authentication & Security Posture

| Component | Implementation | Security / RLS Level | Status | Notes |
|---|---|---|:---:|---|
| **Supabase Auth** | GoTrue JWT + Session cookies | Session validated via `_authenticated.tsx` | **Works** | Handles sign-up, sign-in, password reset |
| **Row Level Security (RLS)**| Postgres RLS on all 40 tables | Enforced on every user query | **Works** | `owner_id = auth.uid()` or company tenant scoping |
| **Service Role Boundary** | `client.server.ts` | Restricted to trusted server functions | **Works** | Never exposed to browser bundle; strictly protected |
| **Realtime Publication** | Postgres `supabase_realtime` | Live change push to client UI | **Works** | Realtime updates on `deals`, `projects`, `estimates` |

---

## 7. Storage Buckets (Supabase Storage)

4 active production buckets configured with Row Level Security (RLS) and signed URL enforcement:

| Bucket Name | Access Policy | Contents | Status |
|---|---|---|:---:|
| `deal-vault` (`deal-files`) | Authenticated read/write; signed URL access | Contracts, ALTA statements, invoices, signed PDFs, plan sets | **Works** |
| `estimate-files` | Authenticated read/write; signed URL access | Blueprints, architectural PDFs, trade breakdown attachments | **Works** |
| `daily-logs` (`daily-log-attachments`) | Authenticated read/write; signed URL access | Field photos, site inspection documents, daily log receipts | **Works** |
| `task-files` (`company-assets`) | Authenticated read/write; signed URL access | Task attachments, company logos, branding banners, team avatars | **Works** |

---

## 8. Summary & Sprint 4 Recommendations
1. **Zero Rebuilding Needed**: Deal acquisition, holding, financing, owners rep, and daily logs all have active database schemas and server functions. Do not re-architect them.
2. **Order Fulfillment**: Clean up the deprecated `create-order` Deno reference in old documentation since it was fully migrated into `payments.functions.ts`.
3. **Stripe Webhooks**: Wire the live Stripe webhook signing secret in production to automate `fulfill-order` without manual triggering.
