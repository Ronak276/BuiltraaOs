import { useEffect, useState } from "react";
import { Sparkles, X } from "lucide-react";

const STORAGE_KEY = "buildos.beta-banner.dismissed.v1";

export function DemoBanner() {
  // Suppressed for production launch per Sprint 3 L8 launch surface freeze
  return null;
}

/** Small inline badge for placement next to titles / logos. */
export function DemoBadge({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-display font-bold uppercase tracking-widest bg-amber-500/20 text-amber-700 border border-amber-500/40 ${className}`}
      title="Builtraa is in beta"
    >
      <span className="size-1.5 rounded-full bg-amber-500" />
      Beta
    </span>
  );
}
