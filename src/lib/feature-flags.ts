// Simple client-side feature flags. Default off. Enable by setting the
// corresponding env var to "true" at build time, e.g. VITE_PLANS_ENABLED=true.
export const PLANS_ENABLED =
  (import.meta.env.VITE_PLANS_ENABLED as string | undefined) === "true";
