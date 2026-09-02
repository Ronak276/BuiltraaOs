import { useEffect, useState } from "react";
import { Sparkles, X } from "lucide-react";

const STORAGE_KEY = "buildos.beta-banner.dismissed.v1";

export function DemoBanner() {
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    try {
      setHidden(sessionStorage.getItem(STORAGE_KEY) === "1");
    } catch {
      setHidden(false);
    }
  }, []);

  if (hidden) return null;

  return (
    <div
      role="status"
      className="relative z-20 flex items-center justify-center gap-2 px-4 py-1.5 text-[11px] font-medium text-amber-950 bg-gradient-to-r from-amber-200/90 via-amber-100 to-amber-200/90 border-b border-amber-400/60 backdrop-blur-sm"
    >
      <Sparkles className="size-3.5 shrink-0 text-amber-700" aria-hidden />
      <span className="text-center leading-snug">
        <span className="font-display font-bold uppercase tracking-wider mr-1.5 px-1.5 py-0.5 rounded-sm bg-amber-500 text-[10px] text-[hsl(220_50%_12%)]">
          Beta
        </span>
        BuildOS is in beta — you're one of our first builders. Thanks for building with us.
      </span>
      <button
        onClick={() => {
          try {
            sessionStorage.setItem(STORAGE_KEY, "1");
          } catch {
            /* ignore */
          }
          setHidden(true);
        }}
        aria-label="Dismiss beta notice"
        className="ml-2 shrink-0 rounded-full p-0.5 text-amber-900/70 hover:text-amber-950 hover:bg-amber-300/60 transition"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

/** Small inline badge for placement next to titles / logos. */
export function DemoBadge({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-display font-bold uppercase tracking-widest bg-amber-500/20 text-amber-700 border border-amber-500/40 ${className}`}
      title="BuildOS is in beta"
    >
      <span className="size-1.5 rounded-full bg-amber-500" />
      Beta
    </span>
  );
}
