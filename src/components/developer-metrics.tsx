import { useEffect, useMemo, useState } from "react";
import { useDealDerivedMetrics } from "@/hooks/use-deal-derived-metrics";
import { DEFAULT_CONTINGENCY_PCT } from "@/lib/deal-budget";
import { NumericInput } from "@/components/ui/numeric-input";
import { ChevronDown, ChevronUp } from "lucide-react";

type Item = {
  id: string;
  description: string | null;
  quantity: number | string | null;
  unit_cost: number | string | null;
  markup_pct?: number | string | null;
  category_name?: string | null;
};

type Props = {
  estimateId: string;
  items: Item[];
  taxPct: number;
  marginPct: number;
  /** Linked deal — buildable SF, dev budget and ARV are pulled live from its card. */
  dealId?: string | null;
};

const SOFT_KEYWORDS = ["soft", "preliminary", "permit", "design", "fee", "legal", "financing", "insurance"];
const isSoftCategory = (name: string) => {
  const n = (name ?? "").toLowerCase();
  return SOFT_KEYWORDS.some((k) => n.includes(k));
};

type Stored = {
  /** Manual overrides. When unset, the value is pulled from the linked deal card. */
  buildable_sf?: number;
  target_psf?: number;
  dev_budget?: number;
  arv?: number;
  contingency_pct?: number;
  paid?: Record<string, boolean>;
};

const lsKey = (id: string) => `dev-metrics:${id}`;

export function DeveloperMetrics({ estimateId, items, taxPct, marginPct, dealId }: Props) {
  const [state, setState] = useState<Stored>({});
  const [isCollapsed, setIsCollapsed] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(lsKey(estimateId));
      if (raw) setState(JSON.parse(raw));
    } catch {/* noop */}
  }, [estimateId]);

  const update = (patch: Partial<Stored>) => {
    setState((s) => {
      const next = { ...s, ...patch };
      try { localStorage.setItem(lsKey(estimateId), JSON.stringify(next)); } catch {/* noop */}
      return next;
    });
  };

  // Group totals by category
  const { hardTotal, softTotal, byCategory, contingency, total } = useMemo(() => {
    const groups = new Map<string, number>();
    let contingency = 0;
    for (const it of items) {
      const cat = (it.category_name as string) ?? "Uncategorized";
      const cost = Number(it.quantity || 0) * Number(it.unit_cost || 0);
      const lineTotal = cost * (1 + Number(it.markup_pct || 0) / 100);
      groups.set(cat, (groups.get(cat) ?? 0) + lineTotal);
      if (/contingenc/i.test(it.description ?? "")) contingency += lineTotal;
    }
    let hard = 0;
    let soft = 0;
    const paid = state.paid ?? {};
    const byCategory: { name: string; total: number; soft: boolean; paid: boolean }[] = [];
    for (const [name, t] of groups) {
      const soft_ = isSoftCategory(name);
      if (soft_) soft += t; else hard += t;
      const isPaidDefault = soft_;
      byCategory.push({ name, total: t, soft: soft_, paid: paid[name] ?? isPaidDefault });
    }
    const markedUp = hard + soft;
    const tax = markedUp * (taxPct / 100);
    const margin = (markedUp + tax) * (marginPct / 100);
    return { hardTotal: hard, softTotal: soft, byCategory, contingency, total: markedUp + tax + margin };
  }, [items, taxPct, marginPct, state.paid]);

  const { data: deal } = useDealDerivedMetrics(dealId ?? null, total);

  // Deal card is the source of truth; a manual entry here overrides it.
  const sf = Number(state.buildable_sf ?? deal?.buildableSf ?? 0);
  const targetPsf = Number(state.target_psf || 0);
  const budget = Number(state.dev_budget ?? deal?.budget.totalCost ?? 0);
  const arv = Number(state.arv ?? deal?.arv ?? 0);

  const sfFromDeal = state.buildable_sf == null && !!deal?.buildableSf;
  const budgetFromDeal = state.dev_budget == null && !!deal?.budget.totalCost;
  const arvFromDeal = state.arv == null && !!deal?.arv;

  const hardPsf = sf > 0 ? hardTotal / sf : 0;
  const softPsf = sf > 0 ? softTotal / sf : 0;
  const allInPsf = sf > 0 ? total / sf : 0;

  const psfFlag: Flag = !targetPsf || !allInPsf ? "neutral" : allInPsf <= targetPsf ? "green" : allInPsf <= targetPsf * 1.1 ? "amber" : "red";
  const budgetVar = budget ? total - budget : 0;
  const budgetPct = budget ? (budgetVar / budget) * 100 : 0;
  const budgetFlag: Flag = !budget ? "neutral" : total <= budget ? "green" : total <= budget * 1.05 ? "amber" : "red";
  const softShare = total > 0 ? (softTotal / total) * 100 : 0;
  const softFlag: Flag = softShare > 18 ? "amber" : "neutral";
  const contingencyPct = Number(state.contingency_pct ?? DEFAULT_CONTINGENCY_PCT);
  const contingencyAssumed = contingency <= 0 && hardTotal > 0;
  const contingencyAmount = contingencyAssumed ? hardTotal * (contingencyPct / 100) : contingency;
  const contingencyPctOfHard = hardTotal > 0 ? (contingencyAmount / hardTotal) * 100 : 0;

  const paidTotal = byCategory.filter((c) => c.paid).reduce((s, c) => s + c.total, 0);
  const unpaidTotal = byCategory.filter((c) => !c.paid).reduce((s, c) => s + c.total, 0);

  const margin = arv ? (arv - total) / arv : 0;
  const marginPctVal = margin * 100;
  const marginFlag: Flag = !arv ? "neutral" : marginPctVal >= 20 ? "green" : marginPctVal >= 10 ? "amber" : "red";

  const banner = useMemo(() => {
    if (!sf && !budget && !arv) return "Set buildable SF, target $/SF, budget, or ARV to see your project health.";
    const parts: string[] = [];
    if (targetPsf && allInPsf) {
      const dPct = ((allInPsf - targetPsf) / targetPsf) * 100;
      if (psfFlag === "green") parts.push(`On target — all-in $${allInPsf.toFixed(0)}/SF vs $${targetPsf.toFixed(0)}`);
      else if (psfFlag === "amber") parts.push(`Close to target — all-in $${allInPsf.toFixed(0)}/SF, ${dPct.toFixed(0)}% over $${targetPsf.toFixed(0)}`);
      else parts.push(`Over target — all-in $${allInPsf.toFixed(0)}/SF, ${dPct.toFixed(0)}% above $${targetPsf.toFixed(0)}`);
    }
    if (budget) {
      if (budgetFlag === "green") parts.push(`within budget ($${fmt(total)} of $${fmt(budget)})`);
      else parts.push(`${budgetPct >= 0 ? "over" : "under"} budget by ${Math.abs(budgetPct).toFixed(1)}%`);
    }
    if (arv) {
      if (marginFlag === "green") parts.push(`${marginPctVal.toFixed(0)}% projected margin`);
      else if (marginFlag === "amber") parts.push(`margin tight at ${marginPctVal.toFixed(0)}%`);
      else parts.push(`margin compressed to ${marginPctVal.toFixed(0)}%`);
    }
    return parts.join(" · ");
  }, [sf, budget, arv, targetPsf, allInPsf, psfFlag, budgetFlag, marginFlag, budgetPct, marginPctVal, total]);

  const bannerColor: Flag = [psfFlag, budgetFlag, marginFlag].includes("red")
    ? "red"
    : [psfFlag, budgetFlag, marginFlag].includes("amber")
      ? "amber"
      : [psfFlag, budgetFlag, marginFlag].some((f) => f === "green")
        ? "green"
        : "neutral";

  return (
    <div className="space-y-3">
      <div className={`px-5 py-3 border ${flagBorder(bannerColor)} ${flagBg(bannerColor)} text-sm font-mono flex items-center justify-between gap-3`}>
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-[10px] uppercase tracking-widest opacity-70 shrink-0">Developer Health</span>
          <span className="text-foreground truncate">{banner}</span>
        </div>
        <button
          type="button"
          onClick={() => setIsCollapsed(!isCollapsed)}
          className="inline-flex items-center gap-1 text-xs font-mono px-2 py-1 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
          title={isCollapsed ? "Expand reporting" : "Collapse reporting"}
        >
          {isCollapsed ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
          <span>{isCollapsed ? "Expand" : "Collapse"}</span>
        </button>
      </div>

      {!isCollapsed && (
        <>
          {/* Inputs — pulled from the deal card unless overridden here */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <InputField
          label="Buildable SF"
          value={state.buildable_sf ?? (deal?.buildableSf ?? undefined)}
          onChange={(v) => update({ buildable_sf: v })}
          fromDeal={sfFromDeal}
          onReset={() => update({ buildable_sf: undefined })}
          hint={deal?.buildableSf ? undefined : dealId ? "Not set on the deal card yet" : undefined}
        />
        <InputField
          label="Target $/SF"
          value={state.target_psf}
          onChange={(v) => update({ target_psf: v })}
          prefix="$"
          hint="You set this target"
        />
        <InputField
          label="Dev Budget"
          value={state.dev_budget ?? (deal?.budget.totalCost ? Math.round(deal.budget.totalCost) : undefined)}
          onChange={(v) => update({ dev_budget: v })}
          prefix="$"
          fromDeal={budgetFromDeal}
          onReset={() => update({ dev_budget: undefined })}
          hint={
            budgetFromDeal && deal
              ? `Construction + acquisition + holding + financing + sales · ${deal.monthsSource}`
              : undefined
          }
        />
        <InputField
          label="ARV / Finished"
          value={state.arv ?? (deal?.arv ?? undefined)}
          onChange={(v) => update({ arv: v })}
          prefix="$"
          fromDeal={arvFromDeal}
          onReset={() => update({ arv: undefined })}
          hint={arvFromDeal ? "From the deal's ARV analysis" : dealId && !deal?.arv ? "Run ARV on the deal card" : undefined}
        />
      </div>

      {budgetFromDeal && deal ? (
        <div className="border border-border bg-card px-4 py-2.5 text-[11px] font-mono text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
          <span className="uppercase tracking-widest text-[10px]">Dev budget build-up</span>
          <span>Construction ${fmt(deal.budget.construction)}</span>
          <span>Acquisition ${fmt(deal.budget.acquisitionCost)}</span>
          <span>Holding ${fmt(deal.budget.holding)}</span>
          <span>Financing ${fmt(deal.budget.financing)}</span>
          <span>Sales ${fmt(deal.budget.sales)}</span>
        </div>
      ) : null}

      {contingencyAssumed ? (
        <div className="border border-amber-500/40 bg-amber-500/5 px-4 py-2.5 text-[11px] font-mono flex items-center gap-2 flex-wrap">
          <span className="uppercase tracking-widest text-[10px] text-muted-foreground">Contingency</span>
          <span className="text-foreground">
            No contingency line in this estimate — applying
          </span>
          <input
            type="number"
            value={contingencyPct}
            min={0}
            step={0.5}
            onChange={(e) => update({ contingency_pct: Number(e.target.value) })}
            className="w-14 bg-transparent border-b border-amber-500/50 text-center text-foreground focus:outline-none"
          />
          <span className="text-foreground">% of hard cost = ${fmt(contingencyAmount)}</span>
        </div>
      ) : null}

      {/* KPI band */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Hard Cost $/SF" value={sf ? `$${hardPsf.toFixed(0)}` : "—"} sub={`$${fmt(hardTotal)} hard`} />
        <Stat label="Soft Cost $/SF" value={sf ? `$${softPsf.toFixed(0)}` : "—"} sub={`$${fmt(softTotal)} soft`} />
        <Stat
          label="All-In $/SF"
          value={sf ? `$${allInPsf.toFixed(0)}` : "—"}
          sub={targetPsf ? `vs $${targetPsf.toFixed(0)} target` : "set a target"}
          flag={psfFlag}
        />
        <Stat
          label="Total Project Cost"
          value={`$${fmt(total)}`}
          sub={budget ? `${budgetVar >= 0 ? "+" : ""}${budgetPct.toFixed(1)}% vs budget` : "no budget set"}
          flag={budgetFlag}
        />
        <Stat
          label="Soft % of Total"
          value={total ? `${softShare.toFixed(1)}%` : "—"}
          sub={softShare > 18 ? "above 18% threshold" : "healthy mix"}
          flag={softFlag}
        />
        <Stat
          label="Contingency"
          value={contingencyAmount ? `$${fmt(contingencyAmount)}` : "—"}
          sub={
            contingencyAmount
              ? `${contingencyPctOfHard.toFixed(1)}% of hard${contingencyAssumed ? " · assumed, none in estimate" : ""}`
              : "none flagged"
          }
          flag={contingencyAssumed ? "amber" : "neutral"}
        />
        <Stat label="Fees Paid to Date" value={`$${fmt(paidTotal)}`} sub={`${byCategory.filter((c) => c.paid).length} categories`} />
        <Stat label="Remaining to Pay" value={`$${fmt(unpaidTotal)}`} sub={`${byCategory.filter((c) => !c.paid).length} categories`} />
        {arv > 0 && (
          <Stat
            label="Projected Margin"
            value={`${marginPctVal.toFixed(1)}%`}
            sub={`$${fmt(arv - total)} on $${fmt(arv)} ARV`}
            flag={marginFlag}
          />
        )}
      </div>
        </>
      )}
    </div>
  );
}


type Flag = "green" | "amber" | "red" | "neutral";

function flagBorder(f: Flag) {
  return f === "green" ? "border-emerald-500/50" : f === "amber" ? "border-amber-500/50" : f === "red" ? "border-red-500/50" : "border-border";
}
function flagBg(f: Flag) {
  return f === "green" ? "bg-emerald-500/10" : f === "amber" ? "bg-amber-500/10" : f === "red" ? "bg-red-500/10" : "bg-card";
}
function flagText(f: Flag) {
  return f === "green" ? "text-emerald-400" : f === "amber" ? "text-amber-400" : f === "red" ? "text-red-400" : "text-accent-yellow";
}

function Stat({ label, value, sub, flag = "neutral" }: { label: string; value: string; sub?: string; flag?: Flag }) {
  return (
    <div className={`border ${flagBorder(flag)} ${flagBg(flag)} p-4`}>
      <p className="text-[10px] font-mono uppercase text-muted-foreground">{label}</p>
      <p className={`text-2xl font-display font-bold ${flagText(flag)}`}>{value}</p>
      {sub && <p className="text-[10px] font-mono text-muted-foreground mt-1">{sub}</p>}
    </div>
  );
}

function InputField({
  label,
  value,
  onChange,
  prefix,
  fromDeal,
  onReset,
  hint,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  prefix?: string;
  /** True when the shown value came from the linked deal card rather than a manual entry. */
  fromDeal?: boolean;
  onReset?: () => void;
  hint?: string;
}) {
  const [v, setV] = useState<string>(value != null ? String(value) : "");
  useEffect(() => { setV(value != null ? String(value) : ""); }, [value]);
  return (
    <div className={`bg-card border p-3 ${fromDeal ? "border-accent-yellow/40" : "border-border"}`}>
      <div className="flex items-center gap-1.5 mb-1">
        <p className="text-[10px] font-mono uppercase text-muted-foreground">{label}</p>
        {fromDeal && (
          <span className="text-[9px] font-mono uppercase px-1 py-px rounded bg-accent-yellow/15 text-accent-yellow">
            From deal
          </span>
        )}
        {!fromDeal && onReset && value != null && (
          <button
            type="button"
            onClick={onReset}
            className="ml-auto text-[9px] font-mono uppercase text-muted-foreground hover:text-accent-yellow"
          >
            Use deal
          </button>
        )}
      </div>
      <div className="flex items-baseline gap-1">
        {prefix && <span className="text-muted-foreground text-sm">{prefix}</span>}
        <NumericInput
          value={v}
          onCommit={(plain) => {
            setV(plain);
            onChange(plain === "" ? undefined : Number(plain));
          }}
          placeholder="—"
          className="w-full bg-transparent text-lg font-display font-bold tabular-nums focus:outline-none"
        />
      </div>
      {hint && <p className="text-[9px] font-mono text-muted-foreground mt-1 leading-tight">{hint}</p>}
    </div>
  );
}

function fmt(n: number) {
  return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}
