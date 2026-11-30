import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Check, Star } from "lucide-react";

export const OWNERS_REP_MIN_FEE = 10000;
export const OWNERS_REP_LONG_ENGAGEMENT_MIN = 12000;
export const OWNERS_REP_ONBOARDING_FEE = 2500;

export type OwnersRepTier = {
  id: "oversight" | "owners_rep" | "full_delivery";
  tierLabel: string;
  name: string;
  pct: number;
  recommended?: boolean;
  summary: string;
  engagement: string;
  includesLabel: string;
  includes: string[];
};

export const OWNERS_REP_TIERS: OwnersRepTier[] = [
  {
    id: "oversight",
    tierLabel: "Tier 1",
    name: "Oversight",
    pct: 0.015,
    summary:
      "Your independent read on the project — we track in parallel with your GC and flag problems early. You and your GC keep full control of execution.",
    engagement: "Parallel tracking — we report, you and your GC act.",
    includesLabel: "What's included",
    includes: [
      "Independent budget tracking (committed vs. actual vs. remaining)",
      "Independent schedule & draw tracking",
      "Inspection & milestone monitoring",
      "Early-warning variance escalation — what we see, why, what we'd change",
      "Weekly status updates + Monthly Owner's Report",
      "Builtraa platform access — one source of truth",
    ],
  },
  {
    id: "owners_rep",
    tierLabel: "Tier 2",
    name: "Owner's Rep",
    pct: 0.02,
    recommended: true,
    summary:
      "Everything in Oversight, plus a full delivery team your GC can tap on demand — permits, scheduling, and draws handled on request.",
    engagement: "On-request execution + parallel tracking.",
    includesLabel: "Oversight, plus",
    includes: [
      "Permit & inspection coordination (on request)",
      "Subcontractor & vendor scheduling (on request)",
      "Material-purchase coordination",
      "Draw preparation & requests",
      "Liaison across GC, trades, vendors & owner",
      "Bi-weekly owner meetings",
    ],
  },
  {
    id: "full_delivery",
    tierLabel: "Tier 3",
    name: "Full Delivery",
    pct: 0.03,
    summary:
      "We run the day-to-day owner's-rep function across all three teams — proactively, not just on request — with a dedicated priority team.",
    engagement: "Active management across all functions.",
    includesLabel: "Owner's Rep, plus",
    includes: [
      "Proactive day-to-day project management",
      "Full construction-finance management (invoice intake, reconciliation, draws)",
      "Document control — RFI / change-order logs, punch list, closeout & warranty",
      "Dedicated priority team & response",
      "Weekly owner meetings + enhanced reporting",
    ],
  },
];

export const OWNERS_REP_DISCLOSURES = [
  "Fees are calculated on construction cost (hard + soft, excluding land) on the cost-to-complete / go-forward scope.",
  "Billing: 25% mobilization plus a one-time $2,500 onboarding/cleanup fee due at signing; the 75% balance is billed in equal monthly installments amortized over ten (10) months.",
  "Minimum project fee of $10,000 — $12,000 if the active engagement runs beyond ten (10) months.",
  "The fee is charged whether or not your GC uses our team — the independent tracking and the team's availability is the service.",
  "Builtraa is an independent owner's representative, not the GC, architect, or engineer. We do not direct means, methods, or site safety, and we do not guarantee any budget, schedule, or sale outcome.",
  "Where a Builtraa affiliate may bid or perform construction, we disclose that interest in writing before you commit and offer independent third-party review.",
  "Either party may terminate a project engagement on thirty (30) days' written notice; mobilization and onboarding fees are non-refundable.",
  "This quote is an estimate. Final fee is trued up on the same percentage basis if construction cost changes materially, and is confirmed in the signed Owner's Representative Services Agreement (Exhibit B).",
];

const money = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

export function ownersRepFee(constructionCost: number, pct: number) {
  const raw = Math.max(0, constructionCost) * pct;
  return Math.max(OWNERS_REP_MIN_FEE, Math.round(raw));
}

export function OwnersRepTierDialog({
  open,
  onOpenChange,
  defaultConstructionCost,
  costSourceLabel,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  defaultConstructionCost?: number | null;
  costSourceLabel?: string | null;
  onSelect: (payload: {
    tier: OwnersRepTier;
    constructionCost: number;
    fee: number;
    summaryLine: string;
  }) => void;
}) {
  const [costInput, setCostInput] = useState("");
  const [selected, setSelected] = useState<OwnersRepTier["id"]>("owners_rep");

  useEffect(() => {
    if (open) {
      setCostInput(defaultConstructionCost ? String(Math.round(defaultConstructionCost)) : "");
    }
  }, [open, defaultConstructionCost]);

  const cost = Number(costInput.replace(/[^0-9.]/g, "")) || 0;
  const tier = useMemo(() => OWNERS_REP_TIERS.find((t) => t.id === selected)!, [selected]);
  const fee = ownersRepFee(cost, tier.pct);
  const atMinimum = cost > 0 && cost * tier.pct < OWNERS_REP_MIN_FEE;
  const mobilization = Math.round(fee * 0.25);
  const balance = fee - mobilization;
  const monthly = Math.round(balance / 10);

  const submit = () => {
    const summaryLine = `${tier.tierLabel} — ${tier.name} (${(tier.pct * 100).toFixed(1)}% of construction cost). Construction cost (cost-to-complete) ${money(
      cost,
    )} → estimated fee ${money(fee)}${atMinimum ? " ($10,000 project minimum applied)" : ""}. Billing: ${money(
      mobilization,
    )} mobilization + $2,500 one-time onboarding/cleanup at signing, balance ${money(balance)} over 10 monthly installments of ~${money(monthly)}.`;
    onSelect({ tier, constructionCost: cost, fee, summaryLine });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-bold">Owner's Rep — choose your engagement</DialogTitle>
          <DialogDescription className="leading-relaxed">
            Three tiers, one platform. Every tier gives you an independent read on your project — separate from your
            GC's own numbers. The difference is how much your team leans on ours.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="rounded-2xl border border-border bg-muted/30 p-4">
            <Label htmlFor="orep-cost" className="text-xs font-display font-bold uppercase tracking-wider">
              Construction cost (cost-to-complete)
            </Label>
            <div className="mt-2 flex flex-col sm:flex-row sm:items-center gap-3">
              <Input
                id="orep-cost"
                inputMode="numeric"
                value={costInput}
                onChange={(e) => setCostInput(e.target.value)}
                placeholder="e.g. 650000"
                className="sm:max-w-xs font-mono"
              />
              <p className="text-xs text-muted-foreground">
                {costSourceLabel
                  ? `Pre-filled from ${costSourceLabel}. Hard + soft costs, excluding land — edit if your go-forward scope differs.`
                  : "Hard + soft costs, excluding land — the go-forward scope."}
              </p>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {OWNERS_REP_TIERS.map((t) => {
              const isSel = t.id === selected;
              const tFee = ownersRepFee(cost, t.pct);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelected(t.id)}
                  className={`text-left rounded-2xl border p-4 flex flex-col gap-3 transition ${
                    isSel ? "border-primary ring-2 ring-primary/30 bg-primary/5" : "border-border bg-background hover:border-primary/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-display font-bold uppercase tracking-wider text-muted-foreground">
                      {t.tierLabel} · {t.name}
                    </span>
                    {t.recommended && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-display font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-primary/15 text-primary">
                        <Star className="size-3" /> Recommended
                      </span>
                    )}
                  </div>
                  <div>
                    <div className="font-display text-2xl font-bold text-primary">
                      {(t.pct * 100).toFixed(1)}%
                    </div>
                    <div className="text-xs text-muted-foreground">of construction cost (cost-to-complete)</div>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">{t.summary}</p>
                  <div>
                    <p className="text-[10px] font-display font-bold uppercase tracking-wider text-foreground/70 mb-1.5">
                      {t.includesLabel}
                    </p>
                    <ul className="space-y-1">
                      {t.includes.map((line) => (
                        <li key={line} className="flex gap-1.5 text-xs text-muted-foreground leading-relaxed">
                          <Check className="size-3.5 shrink-0 mt-0.5 text-primary" />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <p className="text-[11px] text-muted-foreground italic">{t.engagement}</p>
                  <div className="mt-auto pt-2 border-t border-border/60">
                    <span className="text-xs text-muted-foreground">Your estimated fee</span>
                    <div className="font-mono font-bold text-base text-foreground">
                      {cost > 0 ? money(tFee) : "Enter cost"}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="rounded-2xl border border-border p-4 space-y-2">
            <h4 className="font-display font-bold text-sm">Your quote — {tier.tierLabel} {tier.name}</h4>
            {cost > 0 ? (
              <div className="grid gap-2 sm:grid-cols-2 text-sm">
                <Row label="Construction cost (CTC)" value={money(cost)} />
                <Row label={`Tier fee (${(tier.pct * 100).toFixed(1)}%)`} value={money(fee)} />
                <Row label="Mobilization (25%, at signing)" value={money(mobilization)} />
                <Row label="One-time onboarding / cleanup" value={money(OWNERS_REP_ONBOARDING_FEE)} />
                <Row label="Balance (75%)" value={money(balance)} />
                <Row label="Monthly × 10" value={`~${money(monthly)}`} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Enter your construction cost above to see the fee for each tier.
              </p>
            )}
            {atMinimum && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                The $10,000 per-project minimum applies to this project.
              </p>
            )}
          </div>

          <div className="rounded-2xl bg-muted/30 border border-border p-4">
            <h4 className="font-display font-bold text-xs uppercase tracking-wider mb-2">Disclosures</h4>
            <ul className="space-y-1.5">
              {OWNERS_REP_DISCLOSURES.map((d) => (
                <li key={d} className="text-[11px] text-muted-foreground leading-relaxed">
                  • {d}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={cost <= 0}>
            Continue with {tier.tierLabel} — {cost > 0 ? money(fee) : "—"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/50 pb-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-mono font-semibold text-sm text-foreground">{value}</span>
    </div>
  );
}
