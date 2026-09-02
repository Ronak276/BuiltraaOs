import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { AlertTriangle, DollarSign, TrendingDown, Banknote, Hash } from "lucide-react";

type Task = {
  id: string;
  phase: string;
  name: string;
  task_type: "build" | "material_order" | "inspection" | "milestone" | "draw_request";
  start_date: string;
  end_date: string;
};
type Item = {
  id: string;
  estimate_id: string;
  category_name: string | null;
  description: string;
  line_type: string | null;
  quantity: number;
  unit_cost: number;
  markup_pct: number;
};

const parseISO = (iso: string) => new Date(iso + "T00:00:00Z");
const toISO = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => {
  const d = parseISO(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toISO(d);
};
const monthKey = (iso: string) => iso.slice(0, 7);
const fmtMoney = (n: number) =>
  (n < 0 ? "-" : "") + "$" + Math.abs(Math.round(n)).toLocaleString();
const fmtMonth = (k: string) => {
  const [y, m] = k.split("-");
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString(undefined, {
    month: "short",
    year: "numeric",
  });
};

// Split a line into {material, labor} cash buckets
function splitLine(item: Item): { material: number; labor: number } {
  const gross = item.quantity * item.unit_cost * (1 + (item.markup_pct || 0) / 100);
  const t = (item.line_type || "").toLowerCase();
  if (t === "material" || t === "product") return { material: gross, labor: 0 };
  if (t === "material & labor" || t === "material and labor")
    return { material: gross * 0.5, labor: gross * 0.5 };
  // service / labor / unknown
  return { material: 0, labor: gross };
}

// Fuzzy-match a line's category to a schedule phase
function matchPhase(category: string | null, phases: string[]): string {
  if (!category) return phases[0] ?? "General";
  const c = category.toLowerCase();
  for (const p of phases) if (p.toLowerCase() === c) return p;
  for (const p of phases) if (c.includes(p.toLowerCase()) || p.toLowerCase().includes(c)) return p;
  return phases[0] ?? category;
}

export function DrawSchedule({
  scheduleId,
  estimateId,
  scheduleStart,
  ownerId,
}: {
  scheduleId: string;
  estimateId: string | null;
  scheduleStart: string;
  ownerId: string;
}) {
  const qc = useQueryClient();
  const [depositPct, setDepositPct] = useState(12);
  const [matAtOrder, setMatAtOrder] = useState(50);
  const [matAtDelivery, setMatAtDelivery] = useState(50);
  const [subNetDays, setSubNetDays] = useState(15);
  const [leadDays, setLeadDays] = useState(14);
  const [drawLagDays, setDrawLagDays] = useState(7);

  const { data: tasks = [] } = useQuery({
    queryKey: ["schedule_tasks", scheduleId],
    queryFn: async () => {
      const { data } = await supabase
        .from("schedule_tasks")
        .select("id, phase, name, task_type, start_date, end_date")
        .eq("schedule_id", scheduleId)
        .order("sort_order");
      return (data ?? []) as Task[];
    },
  });

  const { data: items = [] } = useQuery({
    queryKey: ["estimate_items_for_draw", estimateId],
    enabled: !!estimateId,
    queryFn: async () => {
      const { data } = await supabase
        .from("estimate_items")
        .select("id, estimate_id, category_name, description, line_type, quantity, unit_cost, markup_pct")
        .eq("estimate_id", estimateId!);
      return (data ?? []) as Item[];
    },
  });

  const result = useMemo(() => {
    if (!tasks.length) return null;
    // Phase index — ignore previously-written draw_request tasks
    const realTasks = tasks.filter((t) => t.task_type !== "draw_request");
    const phases: string[] = [];
    const phaseTasks = new Map<string, Task[]>();
    for (const t of realTasks) {
      if (!phaseTasks.has(t.phase)) {
        phaseTasks.set(t.phase, []);
        phases.push(t.phase);
      }
      phaseTasks.get(t.phase)!.push(t);
    }
    const phaseInfo = new Map<
      string,
      { workStart: string; workEnd: string; orderDate: string; inspectDate: string }
    >();
    for (const p of phases) {
      const list = phaseTasks.get(p)!;
      const builds = list.filter((t) => t.task_type === "build" || t.task_type === "milestone");
      const orders = list.filter((t) => t.task_type === "material_order");
      const inspects = list.filter((t) => t.task_type === "inspection");
      const workStart = (builds[0] ?? list[0]).start_date;
      const wsAll = builds.length ? builds : list;
      const workEnd = wsAll.reduce((a, b) => (a > b.end_date ? a : b.end_date), wsAll[0].end_date);
      const orderDate = orders.length
        ? orders.reduce((a, b) => (a < b.start_date ? a : b.start_date), orders[0].start_date)
        : addDays(workStart, -leadDays);
      const inspectDate = inspects.length
        ? inspects.reduce((a, b) => (a > b.end_date ? a : b.end_date), inspects[0].end_date)
        : workEnd;
      phaseInfo.set(p, { workStart, workEnd, orderDate, inspectDate });
    }

    type Ev = { date: string; amount: number; kind: "out" | "in"; label: string };
    const events: Ev[] = [];
    const phaseCost = new Map<string, number>();
    let total = 0;

    for (const item of items) {
      const { material, labor } = splitLine(item);
      const cost = material + labor;
      total += cost;
      const phase = matchPhase(item.category_name, phases);
      phaseCost.set(phase, (phaseCost.get(phase) ?? 0) + cost);
      const info = phaseInfo.get(phase);
      if (!info) continue;
      if (material > 0) {
        events.push({
          date: info.orderDate,
          amount: -material * (matAtOrder / 100),
          kind: "out",
          label: `Material order: ${item.description}`,
        });
        events.push({
          date: info.workStart,
          amount: -material * (matAtDelivery / 100),
          kind: "out",
          label: `Material delivery: ${item.description}`,
        });
      }
      if (labor > 0) {
        events.push({
          date: addDays(info.workEnd, subNetDays),
          amount: -labor,
          kind: "out",
          label: `Sub net-${subNetDays}: ${item.description}`,
        });
      }
    }

    const deposit = total * (depositPct / 100);
    events.push({ date: scheduleStart, amount: deposit, kind: "in", label: "Initial deposit" });

    const draws: { phase: string; date: string; amount: number }[] = [];
    for (const p of phases) {
      const cost = phaseCost.get(p) ?? 0;
      if (cost <= 0) continue;
      const info = phaseInfo.get(p)!;
      const draw = cost * (1 - depositPct / 100); // reimburse only non-deposit portion proportionally
      const drawDate = addDays(info.inspectDate, drawLagDays);
      draws.push({ phase: p, date: drawDate, amount: draw });
      events.push({ date: drawDate, amount: draw, kind: "in", label: `Draw: ${p}` });
    }

    // Group by month
    const months = new Map<string, { cashIn: number; cashOut: number }>();
    for (const e of events) {
      const k = monthKey(e.date);
      if (!months.has(k)) months.set(k, { cashIn: 0, cashOut: 0 });
      const m = months.get(k)!;
      if (e.amount >= 0) m.cashIn += e.amount;
      else m.cashOut += e.amount;
    }
    const sortedKeys = [...months.keys()].sort();
    let running = 0;
    let maxNegative = 0;
    const rows = sortedKeys.map((k) => {
      const { cashIn, cashOut } = months.get(k)!;
      const net = cashIn + cashOut;
      running += net;
      if (running < maxNegative) maxNegative = running;
      return { month: k, cashIn, cashOut, net, running };
    });

    return {
      rows,
      total,
      deposit,
      drawsTotal: draws.reduce((s, d) => s + d.amount, 0),
      drawCount: draws.length,
      maxExposure: maxNegative,
      draws,
    };
  }, [tasks, items, depositPct, matAtOrder, matAtDelivery, subNetDays, leadDays, drawLagDays, scheduleStart]);

  // Sync draw_request tasks back into the schedule (replace prior set)
  const lastSig = useRef<string>("");
  useEffect(() => {
    if (!result || !ownerId) return;
    const sig = JSON.stringify(result.draws);
    if (sig === lastSig.current) return;
    lastSig.current = sig;
    (async () => {
      await supabase
        .from("schedule_tasks")
        .delete()
        .eq("schedule_id", scheduleId)
        .eq("task_type", "draw_request");
      if (result.draws.length === 0) {
        qc.invalidateQueries({ queryKey: ["schedule_tasks", scheduleId] });
        return;
      }
      const rows = result.draws.map((d, i) => ({
        schedule_id: scheduleId,
        owner_id: ownerId,
        phase: d.phase,
        name: `Draw Request #${i + 1} — ${d.phase}`,
        task_type: "draw_request" as const,
        start_date: d.date,
        end_date: d.date,
        duration_days: 1,
        sort_order: 9000 + i,
        status: "Open",
        amount: Math.round(d.amount),
      }));
      await supabase.from("schedule_tasks").insert(rows as never);
      qc.invalidateQueries({ queryKey: ["schedule_tasks", scheduleId] });
    })();
  }, [result, ownerId, scheduleId, qc]);


  if (!estimateId) {
    return (
      <div className="border border-border bg-card p-6 text-sm text-muted-foreground">
        Draw schedule requires a linked estimate.
      </div>
    );
  }
  if (!result) return null;

  return (
    <div className="space-y-6">
      <h2 className="font-display font-bold text-lg uppercase tracking-widest">
        Draw Schedule & Cash Flow
      </h2>

      {/* Assumptions */}
      <div className="border border-border bg-card p-4">
        <div className="text-[10px] font-mono uppercase text-muted-foreground mb-3">
          Cash-flow assumptions (editable)
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <Field label="Deposit %" value={depositPct} onChange={setDepositPct} suffix="%" />
          <Field label="Material @ Order" value={matAtOrder} onChange={setMatAtOrder} suffix="%" />
          <Field label="Material @ Delivery" value={matAtDelivery} onChange={setMatAtDelivery} suffix="%" />
          <Field label="Sub Net" value={subNetDays} onChange={setSubNetDays} suffix="d" />
          <Field label="Material Lead" value={leadDays} onChange={setLeadDays} suffix="d" />
          <Field label="Draw Lag" value={drawLagDays} onChange={setDrawLagDays} suffix="d" />
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi
          icon={TrendingDown}
          label="Max GC Cash Exposure"
          value={fmtMoney(result.maxExposure)}
          tone={result.maxExposure < 0 ? "bad" : "good"}
          sub={result.maxExposure < 0 ? "GC financing" : "Goal: $0"}
        />
        <Kpi icon={DollarSign} label="Initial Deposit" value={fmtMoney(result.deposit)} />
        <Kpi icon={Banknote} label="Total Draws" value={fmtMoney(result.drawsTotal)} />
        <Kpi icon={Hash} label="Number of Draws" value={String(result.drawCount)} />
      </div>

      {/* Monthly table */}
      <div className="border border-border bg-card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="text-[10px] font-mono uppercase text-muted-foreground border-b border-border">
            <tr>
              <th className="text-left p-3">Month</th>
              <th className="text-right p-3">Cash Out</th>
              <th className="text-right p-3">Cash In</th>
              <th className="text-right p-3">Net</th>
              <th className="text-right p-3">Cumulative</th>
              <th className="text-left p-3">Flag</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((r) => {
              const negative = r.running < 0;
              return (
                <tr key={r.month} className={cn("border-b border-border/50", negative && "bg-rose-500/5")}>
                  <td className="p-3 font-mono">{fmtMonth(r.month)}</td>
                  <td className="p-3 text-right tabular-nums text-rose-300">{fmtMoney(r.cashOut)}</td>
                  <td className="p-3 text-right tabular-nums text-emerald-300">{fmtMoney(r.cashIn)}</td>
                  <td className={cn("p-3 text-right tabular-nums", r.net < 0 ? "text-rose-300" : "text-foreground")}>
                    {fmtMoney(r.net)}
                  </td>
                  <td className={cn("p-3 text-right tabular-nums font-bold", negative ? "text-rose-400" : "text-emerald-300")}>
                    {fmtMoney(r.running)}
                  </td>
                  <td className="p-3">
                    {negative && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase text-rose-400">
                        <AlertTriangle className="size-3" /> GC financing — raise deposit % or pull draw earlier
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Field({
  label, value, onChange, suffix,
}: { label: string; value: number; onChange: (n: number) => void; suffix?: string }) {
  return (
    <label className="block">
      <div className="text-[10px] font-mono uppercase text-muted-foreground mb-1">{label}</div>
      <div className="relative">
        <Input
          type="number"
          value={value}
          onChange={(e) => onChange(Number(e.target.value) || 0)}
          className="pr-8"
        />
        {suffix && (
          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono uppercase text-muted-foreground">
            {suffix}
          </span>
        )}
      </div>
    </label>
  );
}

function Kpi({
  icon: Icon, label, value, sub, tone,
}: {
  icon: typeof DollarSign;
  label: string;
  value: string;
  sub?: string;
  tone?: "good" | "bad";
}) {
  return (
    <div className="border border-border bg-card p-4">
      <div className="flex items-center gap-2 text-[10px] font-mono uppercase text-muted-foreground mb-2">
        <Icon className="size-3.5" /> {label}
      </div>
      <div
        className={cn(
          "font-display font-bold text-2xl tabular-nums",
          tone === "bad" && "text-rose-400",
          tone === "good" && "text-emerald-300",
        )}
      >
        {value}
      </div>
      {sub && <div className="text-[10px] font-mono uppercase text-muted-foreground mt-1">{sub}</div>}
    </div>
  );
}
