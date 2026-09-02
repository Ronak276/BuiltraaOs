# Repo ↔ Prod Divergence — Feasibility Engine (2026-07-09)

A short postmortem-style note from the feasibility test audit. The finding is
narrow but the rule it produces is load-bearing.

## What I found

While auditing three test-parcel feasibility runs, the live results contained a
**deterministic buildable-envelope** computation — the deal rows'
`feasibility_data.__debug.envelope` held `coverage_cap`, `coverage_cap_applied`,
`max_buildable_source`, and a populated `derived_envelope` object.

That code **did not exist in GitHub `main`** at audit time. `main`'s
`buildInitialFeasibilityDealPatch` still took the model's value straight through
(`max_buildable_sf: cleanDimension(feas.max_buildable_sf)`), with no
`deriveBuildableEnvelope`, no `derived_envelope`, and no envelope debug block.

So the code running in production (via the Lovable deployment) was **ahead of**
the source of truth on GitHub. Prod had logic that `main` did not.

> Status: **reconciled.** Merging PR #6 (`claude/feasibility-population-fix-e0q4o4`)
> into `main` brought `deriveBuildableEnvelope` and the envelope logic into the
> repo. The divergence is closed as of that merge. This note exists so the
> *detection gap* that let it happen doesn't recur.

## How I found it

1. Inspected the live deal rows: `feasibility_data.__debug.envelope` referenced
   fields (`coverage_cap`, `derived_envelope`, `max_buildable_source`) with
   concrete values.
2. Grepped GitHub `main` for those same identifiers — **zero matches**.
3. Read the **deployed** `src/lib/foreman-feasibility.ts` via the Lovable
   project's file API and found the full `deriveBuildableEnvelope` implementation
   there.
4. Compared: deployed source contained the envelope logic; `main` did not — while
   both stamped the **identical** `code_rev`.

The tell was that the runtime debug output referenced code that a full-repo
search could not find. That mismatch — "prod emits a field the repo can't
produce" — is the signature of a repo↔prod divergence.

## Why `code_rev` failed to catch it

`FEASIBILITY_CODE_REV` exists specifically to make bundle/deploy-race confusion
diagnosable from a deal row alone. It is stamped into both the job envelope and
`feasibility_data.__debug`.

But it only works if it is **bumped whenever behavior changes**. The envelope
logic was added to the deployed bundle **without** changing the rev — both the
pre-envelope and post-envelope versions of the code carried
`"2026-07-09.2-appraiser-first"`. So the one field designed to distinguish two
different code states reported them as identical. It could not have flagged the
divergence, because from its perspective nothing had changed.

(As of the PR #6 merge, `main` and prod agree again — but the rev is *still*
`2026-07-09.2-appraiser-first`, i.e. it never moved across a real behavioral
change. That is the gap to close.)

## The rule that follows

1. **Any code that reaches prod must exist in `main`.** The Lovable deployment is
   not a place code may live independently of the repo. If it runs in
   production, it is committed to `main` — no prod-only edits, no exceptions.
   Reconcile (commit/merge) before or immediately after any deploy, never "later."

2. **`code_rev` must bump on every feasibility logic change.** The moment
   `foreman-feasibility.ts` behavior changes — prompt, tool budget, envelope
   math, emit path, anything that alters what a run produces — bump
   `FEASIBILITY_CODE_REV` in the same change. An unchanged rev must be a reliable
   guarantee of unchanged behavior; if the rev can lie, the whole
   diagnose-from-the-row scheme (which the 23 Wren Dr postmortem depends on) is
   compromised.

3. **Detection:** a runtime-emitted field or debug value that a full-repo search
   cannot account for means prod is ahead of `main` — treat it as a divergence
   until proven otherwise.

A lightweight enforcement path already on the roadmap: the post-launch CI task
(resync the lockfile + add a GitHub Actions typecheck on every PR). A CI that
runs against `main` also makes "prod ahead of `main`" structurally harder,
because prod would have to pass through the same gate.
