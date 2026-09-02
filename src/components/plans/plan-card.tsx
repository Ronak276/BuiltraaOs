import { Check, Sparkles } from "lucide-react";
import type { Plan } from "@/lib/plans";

type Props = {
  plan: Plan;
  onSelect?: (plan: Plan) => void;
  compact?: boolean;
};

export function PlanCard({ plan, onSelect, compact }: Props) {
  const isEnterprise = plan.id === "enterprise";
  return (
    <div
      className={`relative flex flex-col rounded-2xl border bg-card transition ${
        plan.highlight
          ? "border-primary/60 shadow-xl shadow-primary/10 ring-1 ring-primary/20"
          : "border-border hover:border-primary/30"
      } ${compact ? "p-5" : "p-6 sm:p-7"}`}
    >
      {plan.highlight && (
        <div className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full brand-gradient px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-white shadow-md shadow-primary/30">
          <Sparkles className="size-3" /> Most popular
        </div>
      )}

      <div>
        <h3 className="font-display font-extrabold text-lg tracking-tight">{plan.name}</h3>
        <p className="text-xs text-muted-foreground mt-1 leading-relaxed min-h-[2.25rem]">
          {plan.tagline}
        </p>
      </div>

      <div className="mt-5 flex items-baseline gap-1">
        <span className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight tabular-nums">
          {plan.price}
        </span>
        <span className="text-sm text-muted-foreground">{plan.cadence}</span>
      </div>
      {plan.setup && (
        <div className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground mt-1">
          {plan.setup}
        </div>
      )}

      <ul className={`mt-5 space-y-2.5 ${compact ? "" : "sm:mt-6"}`}>
        {plan.features.map((f) => (
          <li key={f} className="flex items-start gap-2.5 text-sm">
            <Check className="size-4 mt-0.5 text-primary shrink-0" strokeWidth={2.5} />
            <span className="text-foreground/90">{f}</span>
          </li>
        ))}
      </ul>

      <div className="mt-6 pt-5 border-t border-border/70 mt-auto">
        <button
          type="button"
          onClick={() => onSelect?.(plan)}
          className={`w-full inline-flex items-center justify-center gap-1.5 rounded-md text-sm font-display font-bold px-4 py-2.5 min-h-[44px] transition ${
            plan.highlight
              ? "brand-gradient text-white hover:opacity-95 shadow-md shadow-primary/20"
              : isEnterprise
              ? "bg-foreground text-background hover:opacity-90"
              : "border border-border bg-background hover:border-primary/50 hover:bg-primary/5"
          }`}
        >
          {plan.cta}
        </button>
      </div>
    </div>
  );
}
