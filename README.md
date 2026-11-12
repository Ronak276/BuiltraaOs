# BuildOS Portal

BuildOS Portal is the construction operations application served at **https://buildosportal.com**.

## Requirements

- Node.js 20 or newer and npm
- Supabase CLI 3.x for local database work
- Docker Desktop or Podman for the local Supabase stack

## Local setup

1. Clone the repository and check out `buildbuddy_new`.
2. Install packages with `npm ci`.
3. Copy `.env.example` to `.env` and fill in values from BuildOS-owned accounts. Never commit `.env`.
4. Start the portal with `npm run dev` and open the local URL Vite prints.

Local Supabase migration replay has not been verified. Use `npx supabase start` and `npx supabase db reset` only in a disposable local environment after reviewing the migrations. Docker or Podman is required. Do not point reset commands at production.

`supabase db reset` is for the local development database. Do not point it at production.

## Commands

| Purpose | Command |
| --- | --- |
| Install locked dependencies | `npm ci` |
| Run local portal | `npm run dev` |
| Create production build | `npm run build` |
| Preview a built site | `npm run preview` |
| Deploy with the configured Cloudflare account | `npm run deploy` |
| Start local Supabase | `npx supabase start` |
| Recreate local database from migrations (local only) | `npx supabase db reset` |
| Create a migration | `npx supabase migration new <name>` |

## Environments and deployment

The canonical customer portal is `https://buildosportal.com` (`buildbuddy-a67.pages.dev` is not used). Staging and production must use separate Supabase projects and separate Cloudflare environment variables. Before deploying, BuildOS administrators should confirm the selected Cloudflare account, Pages project, domain, branch, and Supabase project. Configure secret values in the hosting provider; `.env.example` documents names only.

For Cloudflare, authenticate the BuildOS-owned Wrangler account, set the required build environment variables and secrets, then run `npm run deploy`. For Supabase Edge Functions (`permit-ai`, `fulfill-order`, `deliver-order`, `send-email`), configure function secrets (`ANTHROPIC_API_KEY`, `STRIPE_SECRET_KEY`, `PIPEDRIVE_API_TOKEN`, `RESEND_API_KEY`, `RESEND_FROM`) on the intended project before deploying functions. Do not use production credentials in local development or staging.

## Database migrations

All schema definitions live in `supabase/migrations/` (including `20261112180000_consolidate_missing_tables_and_settings_module.sql`, which consolidated all 15 previously unmigrated tables/settings/compliance/workday enhancements and replaced the legacy loose SQL files). To test a clean from-zero rebuild against a fresh local or disposable Supabase project:

```bash
npx supabase start
npx supabase db reset
```

Or against a fresh remote staging/test project:

```bash
npx supabase link --project-ref <TEST_PROJECT_REF>
npx supabase db push
```

## Authentication and services

Google sign-in is managed through Supabase Auth. No separate Google OAuth client key is required by this handover. Gemini is an optional backup document-extraction provider; Anthropic is the primary AI provider. Mapbox is not integrated and is out of scope. The current checked-in email implementation still includes Gmail/SMTP paths; moving it to BuildOS-owned Resend is pending the Resend key and verified sender. Gmail and SendGrid are not required by the client. Stripe live mode must use keys issued by BuildOS. Refer to `docs/API_KEY_MIGRATION.md` and `.env.example` for names and status; never put secret values in documentation.

## Handover references

- `docs/API_KEY_MIGRATION.md` - service ownership assumptions, credential names and rotation actions.
- `docs/BACKEND_INVENTORY.md`, `docs/STACK_DECISION.md`, `docs/REPO_PROD_DIVERGENCE.md` - existing architecture notes; review/update against the current BuildOS-owned deployment.
- `supabase/migrations/` - versioned schema history.

