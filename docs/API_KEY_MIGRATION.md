# BuildOS service and API key handover

This file lists credential names and ownership actions only. Secret values must stay in the relevant provider secret manager and must never be committed or included in handover documents.

| Service | Intended owner / scope | Secret names used | Current handover status |
| --- | --- | --- | --- |
| Supabase Auth and database | BuildOS | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase sign-in is the Google login path. Project ownership and target project still need confirmation; repo config currently points to a project that has not been verified as BuildOS-owned. |
| Anthropic | BuildOS | `ANTHROPIC_API_KEY` | BuildOS production key must be confirmed. Ask Rajeev to revoke the old October key and record the revocation. |
| Gemini | Optional backup only | `GEMINI_API_KEY` | Not a go-live dependency. No separate browser-exposed Gemini key is documented. |
| Resend | BuildOS, per client instruction | `RESEND_API_KEY`, `RESEND_FROM` | Migration to Resend is pending. BuildOS must provide the API key and verified sender identity; invitation contact must be a valid company address. |
| Stripe | BuildOS | `VITE_STRIPE_PUBLISHABLE_KEY`, `STRIPE_LIVE_API_KEY`, `PAYMENTS_LIVE_WEBHOOK_SECRET`; sandbox equivalents | User reports live keys are currently on the developer account. Replace with BuildOS-issued live keys and verify webhook/payment flows before revoking old credentials. |
| Cloudflare | BuildOS | deployment-specific secrets above plus the app environment | Wrangler is not authenticated here, so ownership, variables, secret names in account, and deployment cannot be verified. |
| Lovable gateway | BuildOS per client instruction | `LOVABLE_API_KEY` (optional gateway use) | Account owner is reported as BuildOS. Confirm whether this optional Stripe gateway remains active and that its secret is BuildOS-issued. |
| Google OAuth client | Not separately used for sign-in | None required by this handover | Google login uses Supabase Auth. |
| Mapbox | Out of scope | None | Not integrated in the reviewed application paths. |
| Gmail / SendGrid | Not required by client | None | The current checked-in email implementation still contains Gmail/SMTP delivery paths. Replace them with Resend after BuildOS supplies the credentials and verified sender. |

## Source cleanup and rotation notes

- The current checked-in mail service and Supabase Edge Function still contain Gmail/SMTP paths. The Resend migration is not part of this documentation-only update.
- A Gmail app credential was present in committed source. Do not repeat its value here. The account owner must revoke it, confirm revocation, and remove it from any active provider configuration; a later source cleanup does not erase it from Git history.
- Do not copy values from local `.env` files into this document. BuildOS administrators should place credentials in Cloudflare and Supabase secret stores and maintain different staging and production values.
- Do not revoke replaced Stripe or AI credentials until BuildOS-owned replacements are deployed and affected integrations are verified. The old Anthropic key is a separate revocation action assigned to Rajeev.

