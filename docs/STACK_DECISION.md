# BuildOS Architectural Decision Record: Custom Stack (No Lovable)
**Deliverable D7 — Architecture & Platform Decision**  
*Owner: Angie (Product) | Engineering Lead: UXT | Date: September 2026 | Status: APPROVED & ADOPTED | Revisit Date: March 31, 2027 (Q1 2027 Review)*

---

## 1. Executive Summary

BuildOS officially commits to an **independent, enterprise-grade Custom Stack**. We will **not** rely on or remain on Lovable for core production development, hosting, or AI gateway operations through Sprint 6 and beyond.

While Lovable served as a rapid ideation and prototype vehicle during the earliest exploratory phase, BuildOS has outgrown the capabilities and operational model of a low-code/AI wrapper platform. Operating on a custom stack gives engineering full control over data sovereignty, deployment determinism, CI/CD pipelines, and deep system integrations.

---

## 2. Context & Background

The team previously faced ambiguity regarding whether to maintain a dual-track approach (Lovable preview + Git repository) through Sprint 6. This ambiguity generated:
1. **Repository ↔ Production Divergence:** Synchronizing between low-code export loops and live Git repositories caused bundle races and outdated code revisions running in production (documented in [`docs/REPO_PROD_DIVERGENCE.md`](./REPO_PROD_DIVERGENCE.md)).
2. **AI Routing Confusion:** Dual routing paths (Direct Anthropic Messages API vs. Lovable OpenAI-compatible Gateway) created split failure modes and inconsistent telemetry.
3. **Engineering Overhead:** The engineering team (UXT) was formally blocked or constrained by platform limitations around advanced database transactions, background task resiliency, and custom worker runtimes.

Formally settling this decision is essential to establish accurate sprint timelines, cost models, and testing protocols.

---

## 3. The Decision: Full Custom Stack

BuildOS is engineered and deployed as an autonomous, production-grade SaaS on the following custom stack:

| Layer | Technology | Rationale & Advantage |
|---|---|---|
| **Frontend Framework** | **React 19 + TypeScript + Vite** | High-performance client-side rendering, strict typing, zero low-code abstractions. |
| **Routing & State** | **TanStack Router + TanStack Query** | Type-safe URL state, automated query caching, optimistic UI updates. |
| **Server & Edge Runtime** | **TanStack Start Server Functions / Nitro on Cloudflare Workers** | Edge-native API endpoints (`/api/*`), streaming SSE support, sub-second global latency. |
| **Database & Auth** | **Supabase (PostgreSQL 14.5 + RLS)** | Full relational schema, row-level security isolation, transactional integrity, JSONB support. |
| **File Storage** | **Supabase Storage (S3-Compatible)** | Secure document vault, blueprint takeoff uploads, field photo logging. |
| **AI Intelligence** | **Direct Anthropic Claude & Google Gemini APIs** | First-party streaming Messages API (`claude-sonnet-4-5` / `claude-sonnet-4-6`) and Gemini fallback. No third-party proxy markup or rate limits. |
| **Styling & UI** | **Tailwind CSS + Radix UI Primitives** | Custom design system matching modern development standards without template lock-in. |

---

## 4. Why "No Lovable"

1. **Deterministic Architecture:** Enterprise real-estate ERP workflows (6-spine cost codes, Gantt graph scheduling with critical-path cascades, multi-draw disbursement calculators) require fine-grained architectural control that cannot be maintained through prompt-generated code edits.
2. **Zero Platform Drift:** Commits to Git now map 1:1 with staging and production deployments via standard CI/CD. What is in `main` is what runs in production.
3. **Robust AI Pipeline:** Real-time zoning research and feasibility extraction stream directly via SSE from Cloudflare Workers with structured failure logs and background execution survival.
4. **Cost Transparency:** Removing intermediary platform fees and AI gateway margins dramatically lowers operating expenses as customer transaction volume scales.

---

## 5. Engineering & Operational Impact

* **For UXT (Engineering):** Unblocked. Full autonomy over dependencies, database migrations, server functions, and refactoring without keeping backward compatibility with Lovable generators.
* **For QA (Ganesh & Sarika):** All test scripts (including Sprint 2 TC-E01 through TC-E34) execute exclusively against the published custom URL. Testing against Lovable preview environments is deprecated.
* **For Product & Support (Angie):** Launch stability is guaranteed by our custom launch surface freeze (L8 feature flags) and verified background resiliency (D2). Support inquiries will be handled on a stable, deterministic deployment.

---

## 6. Deprecation & Cleanup Action Plan

1. **Remove Secondary Gateway Redundancies:** Fully consolidate AI routing to direct Anthropic/Gemini APIs; retire `ai-gateway.server.ts` fallback wrappers.
2. **CI/CD Standardization:** Route all deployments through GitHub Actions and Cloudflare Wrangler (`npm run deploy`).
3. **Documentation:** Update onboarding and developer guides to confirm that Git is the single source of truth.

---

*Decision approved and finalized by Angie (Product) and UXT Engineering.*
