import { X } from "lucide-react";
import { PLANS, type Plan } from "@/lib/plans";
import { PlanCard } from "./plan-card";

type Props = {
  open: boolean;
  onClose: () => void;
  onSelect?: (plan: Plan) => void;
};

export function UpgradeModal({ open, onClose, onSelect }: Props) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 bg-background/80 backdrop-blur-md">
      <div className="relative w-full max-w-6xl max-h-[90vh] overflow-y-auto bg-card border border-border rounded-2xl p-6 sm:p-8 shadow-2xl shadow-primary/10">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 size-9 grid place-items-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent/60"
        >
          <X className="size-4" />
        </button>

        <div className="max-w-xl">
          <div className="text-[10px] font-mono uppercase tracking-wider text-primary">
            Upgrade
          </div>
          <h2 className="mt-2 font-display font-extrabold text-2xl sm:text-3xl tracking-tight">
            Choose the plan that fits how you build
          </h2>
          <p className="text-sm text-muted-foreground mt-2">
            Every plan includes the Foreman AI, marketplace access, and secure document
            storage. Upgrade or downgrade anytime.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
          {PLANS.map((p) => (
            <PlanCard key={p.id} plan={p} onSelect={onSelect} compact />
          ))}
        </div>

        <p className="mt-6 text-xs text-muted-foreground">
          Individual services can always be ordered without a subscription.
        </p>
      </div>
    </div>
  );
}
