import { useQuery, useQueryClient } from "@tanstack/react-query";
import { NumericInput } from "@/components/ui/numeric-input";
import { supabase } from "@/integrations/supabase/client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Calculator, Info, Wallet } from "lucide-react";
import { PaneHeader, SectionCard } from "./shared";


type Defaults = {
  hard_cost_per_sf: number;
  soft_cost_pct: number;
  contingency_pct: number;
  developer_fee_pct: number;
  default_deposit_pct: number;
  material_split_first: number;
  material_split_second: number;
  vendor_net_terms_days: number;
  material_lead_days: number;
  draw_funding_lag_days: number;
};

const DEFAULTS: Defaults = {
  hard_cost_per_sf: 90,
  soft_cost_pct: 12,
  contingency_pct: 10,
  developer_fee_pct: 5,
  default_deposit_pct: 30,
  material_split_first: 50,
  material_split_second: 50,
  vendor_net_terms_days: 15,
  material_lead_days: 5,
  draw_funding_lag_days: 7,
};

export function EstimateDefaultsPane() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["settings", "platform-defaults"],
    queryFn: async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return DEFAULTS;
      const { data, error } = await supabase
        .from("platform_defaults")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) throw error;
      if (!data) return DEFAULTS;
      return {
        hard_cost_per_sf: Number(data.hard_cost_per_sf),
        soft_cost_pct: Number(data.soft_cost_pct),
        contingency_pct: Number(data.contingency_pct),
        developer_fee_pct: Number(data.developer_fee_pct),
        default_deposit_pct: Number(data.default_deposit_pct),
        material_split_first: Number(data.material_split_first),
        material_split_second: Number(data.material_split_second),
        vendor_net_terms_days: Number(data.vendor_net_terms_days),
        material_lead_days: Number(data.material_lead_days ?? 5),
        draw_funding_lag_days: Number(data.draw_funding_lag_days),
      } as Defaults;
    },
  });

  const [form, setForm] = useState<Defaults>(data ?? DEFAULTS);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (data) setForm(data);
  }, [data]);

  const set = <K extends keyof Defaults>(k: K, v: number) =>
    setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    setSaving(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setSaving(false);
      return toast.error("Not signed in");
    }
    let { error } = await supabase
      .from("platform_defaults")
      .upsert({ user_id: user.id, ...form });

    // Graceful fallback if database migration hasn't been applied yet
    if (error && error.message?.includes("material_lead_days")) {
      const { material_lead_days: _, ...fallbackForm } = form;
      const retry = await supabase
        .from("platform_defaults")
        .upsert({ user_id: user.id, ...fallbackForm });
      if (!retry.error) {
        error = null;
        toast.info("Defaults saved. Please apply the Supabase migration to store material lead days.");
      }
    }

    setSaving(false);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["settings", "platform-defaults"] });
    qc.invalidateQueries({ queryKey: ["platform-defaults"] });
    toast.success("Defaults saved");
  };

  const matSum = form.material_split_first + form.material_split_second;

  return (
    <section className="space-y-6 max-w-3xl">
      <PaneHeader
        icon={Calculator}
        title="Estimate & Cash-Flow Defaults"
        subtitle="Global baselines that prefill every new estimate and draw schedule. You can still override per project."
      />

      <SectionCard
        icon={Calculator}
        title="Cost baselines"
        description="Applied to new estimates unless a project sets its own."
      >
        <Field label="Hard cost ($/SF)" hint="Industry baseline $87–$95">
          <NumInput value={form.hard_cost_per_sf} onChange={(v) => set("hard_cost_per_sf", v)} prefix="$" />
        </Field>
        <Field label="Soft costs (%)" hint="Design, permits, fees">
          <NumInput value={form.soft_cost_pct} onChange={(v) => set("soft_cost_pct", v)} suffix="%" />
        </Field>
        <Field label="Contingency (%)">
          <NumInput value={form.contingency_pct} onChange={(v) => set("contingency_pct", v)} suffix="%" />
        </Field>
        <Field label="Developer fee (%)">
          <NumInput value={form.developer_fee_pct} onChange={(v) => set("developer_fee_pct", v)} suffix="%" />
        </Field>
      </SectionCard>

      <SectionCard
        icon={Wallet}
        title="Payments & cash flow"
        description="How deposits, material splits, and draws are timed by default."
      >
        <Field label="Default deposit (%)" hint="Required up front on new estimates">
          <NumInput value={form.default_deposit_pct} onChange={(v) => set("default_deposit_pct", v)} suffix="%" />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-end gap-3">
          <Field label="Material split – on order (%)">
            <NumInput value={form.material_split_first} onChange={(v) => set("material_split_first", v)} suffix="%" />
          </Field>
          <div className="text-muted-foreground pb-3 text-center">/</div>
          <Field label="Material split – on delivery (%)">
            <NumInput value={form.material_split_second} onChange={(v) => set("material_split_second", v)} suffix="%" />
          </Field>
        </div>
        {matSum !== 100 && (
          <p className="text-xs text-amber-600 flex items-center gap-1.5">
            <Info className="size-3.5" /> Material split adds to {matSum}% — should equal 100%.
          </p>
        )}
        <Field label="Vendor net terms (days)" hint="Used when a vendor has no terms on file">
          <NumInput value={form.vendor_net_terms_days} onChange={(v) => set("vendor_net_terms_days", v)} suffix="days" />
        </Field>
        <Field label="Material lead (days before delivery)" hint="How early material money must be in hand when the vendor has no terms on file">
          <NumInput value={form.material_lead_days} onChange={(v) => set("material_lead_days", v)} suffix="days" />
        </Field>
        <Field label="Draw funding lag (days)" hint="Bank funding delay built into the draw schedule">
          <NumInput value={form.draw_funding_lag_days} onChange={(v) => set("draw_funding_lag_days", v)} suffix="days" />
        </Field>
      </SectionCard>

      <div className="flex justify-end">
        <Button onClick={save} disabled={saving} size="lg">
          {saving ? "Saving…" : "Save defaults"}
        </Button>
      </div>
    </section>
  );
}



function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[1fr_220px] items-center gap-3">
      <div>
        <Label className="text-sm font-medium">{label}</Label>
        {hint && <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>}
      </div>
      <div>{children}</div>
    </div>
  );
}

function NumInput({
  value,
  onChange,
  prefix,
  suffix,
}: {
  value: number;
  onChange: (v: number) => void;
  prefix?: string;
  suffix?: string;
}) {
  return (
    <div className="relative">
      {prefix && (
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          {prefix}
        </span>
      )}
      <NumericInput
        value={value}
        onCommit={(plain: string) => onChange(Number(plain || 0))}
        className={`flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${prefix ? "pl-7" : ""} ${suffix ? "pr-14" : ""} text-right tabular-nums`}
      />
      {suffix && (
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
          {suffix}
        </span>
      )}
    </div>
  );
}
