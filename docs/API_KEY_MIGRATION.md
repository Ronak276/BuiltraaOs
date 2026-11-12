# BuildOS Service Ownership & API Key Migration

This file lists **credential names and ownership actions only**. Secret values must stay in the relevant provider secret manager and must never be committed or included in handover documents.

## 1. Service Ownership & Key Migration Matrix

| Service | Usage / Scope | Secret Names Used | Current Owner | Target Owner | Status & Action Required |
| --- | --- | --- | --- | --- | --- |
| **GitHub Repository** | Source code (`BuildosAngie/BuildOS---UXDLAB-Site-`) | N/A | BuildOS | BuildOS | **Complete** — Latest code is on the BuildOS-owned repository; no code remains on external repos. |
| **Supabase (Auth & DB)** | Postgres DB, RLS, Storage, Google Login | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` | BuildOS / Dev | BuildOS | Confirm BuildOS Owner access on prod & separate staging/test project. |
| **Google Login (OAuth)** | User sign-in | Managed via Supabase Auth | Supabase Auth | BuildOS | **No action needed** — Google login is handled through Supabase Auth; no separate OAuth client key is required. |
| **Anthropic (Claude)** | Primary AI (Foreman, Feasibility, Permit AI) | `ANTHROPIC_API_KEY` | BuildOS (Prod) | BuildOS | Production is on BuildOS company key. **Rajeev** to revoke old `"october-key"`. |
| **Gemini (Google Cloud)** | Optional backup OCR only | `GEMINI_API_KEY` | N/A | BuildOS (optional) | **Not needed** — Optional backup only; not a launch dependency. |
| **Mapbox** | Tier-3 geocoder fallback | `VITE_MAPBOX_TOKEN`, `MAPBOX_TOKEN` | None | N/A | **Out of scope** — Not integrated in active flows; free ArcGIS/Nominatim geocoding is used. |
| **Stripe** | Marketplace checkout & webhooks | `VITE_STRIPE_PUBLISHABLE_KEY`, `VITE_PAYMENTS_CLIENT_TOKEN`, `STRIPE_LIVE_API_KEY`, `STRIPE_SANDBOX_API_KEY`, `STRIPE_SECRET_KEY`, `PAYMENTS_LIVE_WEBHOOK_SECRET`, `PAYMENTS_SANDBOX_WEBHOOK_SECRET` | Developer account | BuildOS | **Action Required** — Live Stripe keys are still on the developer account. BuildOS to issue live keys & webhook secret; swap and verify before revoking old keys. |
| **Resend** | Transactional email | `RESEND_API_KEY`, `RESEND_FROM` | Pending BuildOS | BuildOS | **Action Required** — BuildOS to provide Resend API key and verified sender (`buildosportal.com`); correct invitation email was needed. |
| **Gmail / SendGrid** | Legacy `send-email` SMTP path | `GMAIL_USER`, `GMAIL_PASS`, `SMTP_*` | Developer account (Gmail); Nobody owns SendGrid | Decommission | **Decommission** — Not needed once Resend is active. Revoke old Gmail app credential and remove Gmail/SMTP fallback. |
| **Lovable** | Project / optional gateway | `LOVABLE_API_KEY` | BuildOS | BuildOS | **Complete** — BuildOS owns the Lovable project. Confirm if `LOVABLE_API_KEY` is still required. |
| **Cloudflare** | Hosting (`buildosportal.com`) | See Section 2 below | BuildOS / Dev | BuildOS | Canonical domain is `https://buildosportal.com` (`buildbuddy-a67.pages.dev` is not used). Ensure BuildOS Owner access & staging/prod separation. |
| **Pipedrive** | Optional CRM order sync | `PIPEDRIVE_API_TOKEN`, `PIPEDRIVE_RETRY_ALLOWLIST` | Optional | BuildOS | Confirm whether Pipedrive sync is active in production. |

---

## 2. Secret Names by Platform (Names Only — No Values)

### Cloudflare Pages / Workers (`https://buildosportal.com`)
- **App Origin & Routing:** `APP_URL`, `PUBLIC_APP_ORIGIN`, `SITE_URL`, `VITE_APP_URL`, `VITE_SITE_URL`
- **Supabase:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`
- **AI Providers:** `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` *(optional)*, `LOVABLE_API_KEY` *(optional)*
- **Payments (Stripe):** `VITE_STRIPE_PUBLISHABLE_KEY`, `VITE_PAYMENTS_CLIENT_TOKEN`, `STRIPE_LIVE_API_KEY`, `STRIPE_SANDBOX_API_KEY`, `STRIPE_SECRET_KEY`, `PAYMENTS_LIVE_WEBHOOK_SECRET`, `PAYMENTS_SANDBOX_WEBHOOK_SECRET`
- **Email (Resend / Legacy):** `RESEND_API_KEY`, `RESEND_FROM` *(and legacy `GMAIL_USER`, `GMAIL_PASS`, `SMTP_*` until Resend cutover)*
- **Cron & Integrations:** `FOREMAN_CRON_SECRET`, `PIPEDRIVE_API_TOKEN`, `PIPEDRIVE_RETRY_ALLOWLIST`

### Supabase Edge Functions (`supabase/functions/*`)
- **Auto-injected by Supabase:** `SUPABASE_URL`, `SUPABASE_ANON_KEY`
- **`permit-ai`:** `ANTHROPIC_API_KEY`
- **`fulfill-order`:** `STRIPE_SECRET_KEY`, `PIPEDRIVE_API_TOKEN`
- **`send-email`:** `GMAIL_USER`, `GMAIL_PASS` *(to be replaced by `RESEND_API_KEY`, `RESEND_FROM`)*
- **`deliver-order`:** Uses `SUPABASE_URL`, `SUPABASE_ANON_KEY`
