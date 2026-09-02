import { useEffect, useSyncExternalStore } from "react";

/**
 * Lightweight ambient page context so Foreman knows what the user is currently
 * looking at (e.g. the schedule for a specific property) instead of asking
 * "which property do you mean?".
 */
let current: string | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function setPageContext(value: string | null) {
  if (current === value) return;
  current = value;
  emit();
}

export function getPageContext(): string | null {
  return current;
}

export function usePageContext(): string | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => null,
  );
}

/** Publishes context while the component is mounted, clearing it on unmount. */
export function useProvidePageContext(value: string | null) {
  useEffect(() => {
    setPageContext(value);
    return () => setPageContext(null);
  }, [value]);
}
