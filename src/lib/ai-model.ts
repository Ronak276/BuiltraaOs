// Single shared Claude model id for the Foreman agent and the estimating /
// underwriting / scheduling / acquisition server functions.
//
// EXCLUDED on purpose: src/lib/foreman-feasibility.ts and src/routes/api/chat.ts
// stay pinned to claude-sonnet-4-5 because their web_search/web_fetch tool
// versions are proven only on that model (see CLAUDE.md). Don't fold either
// onto this constant without re-verifying its web tooling on 4-6 first.
export const MODEL = "claude-sonnet-4-6";
