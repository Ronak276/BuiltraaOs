import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Sparkles, CheckCircle2, Clock, Truck, CreditCard } from "lucide-react";

type Row = {
  id: string;
  status: string;
  amount: number;
  created_at: string;
  pipedrive_synced: boolean;
  order_details: { kind?: string; design_request?: Record<string, unknown> } | null;
  services: { name: string } | null;
};

function statusVisual(status: string) {
  if (status === "Delivered") return { Icon: CheckCircle2, label: "Plans delivered", tone: "emerald" };
  if (status === "In Progress") return { Icon: Truck, label: "Architect is on it", tone: "blue" };
  if (status === "Ordered") return { Icon: CreditCard, label: "Payment received — routing your request", tone: "amber" };
  return { Icon: Clock, label: status, tone: "muted" };
}

export function DesignRequestStatusCard({ dealId }: { dealId: string }) {
  const { data: order } = useQuery({
    queryKey: ["design-order", dealId],
    queryFn: async (): Promise<Row | null> => {
      const { data, error } = await supabase
        .from("orders")
        .select("id, status, amount, created_at, pipedrive_synced, order_details, services:service_id(name)")
        .eq("deal_id", dealId)
        .in("status", ["Ordered", "In Progress", "Delivered"])
        .order("created_at", { ascending: false });
      if (error) throw error;
      const rows = (data ?? []) as unknown as Row[];
      return rows.find((r) => r.order_details?.kind === "design_request") ?? null;
    },
  });

  if (!order) return null;

  const { Icon, label, tone } = statusVisual(order.status);
  const req = (order.order_details?.design_request ?? {}) as Record<string, unknown>;
  const toneClasses: Record<string, string> = {
    emerald: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
    blue: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
    amber: "bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/30",
    muted: "bg-muted text-muted-foreground border-border",
  };

  return (
    <div className="mt-5 rounded-2xl border border-amber-300/60 dark:border-amber-800/40 bg-gradient-to-br from-amber-50/70 via-card to-card dark:from-amber-950/15 overflow-hidden">
      <div className="px-5 py-4 flex items-start gap-3">
        <div className="size-9 rounded-lg bg-amber-400/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
          <Sparkles className="size-4" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="font-display font-bold text-sm text-foreground">Your design request</h4>
            <span className={`inline-flex items-center gap-1 text-[10px] font-display font-bold uppercase tracking-widest px-2 py-0.5 rounded-md border ${toneClasses[tone]}`}>
              <Icon className="size-3" />
              {label}
            </span>
            {order.pipedrive_synced && (
              <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                · Routed to design team
              </span>
            )}
          </div>
          <div className="mt-1.5 text-xs text-muted-foreground">
            Submitted {new Date(order.created_at).toLocaleDateString(undefined, { dateStyle: "medium" })}
            {req.home_style ? ` · ${String(req.home_style)}` : ""}
            {req.bedrooms ? ` · ${String(req.bedrooms)} bd` : ""}
            {req.bathrooms ? ` / ${String(req.bathrooms)} ba` : ""}
            {req.budget_range_label ? ` · ${String(req.budget_range_label)}` : ""}
          </div>
          <p className="mt-2 text-xs text-foreground/75 leading-relaxed">
            {order.status === "Ordered" && "We've received your payment and are pairing you with an architect. Expect a kickoff call within 1–2 business days."}
            {order.status === "In Progress" && "Your architect is preparing concept options. You'll see drawings in your Documents tab when they're ready."}
            {order.status === "Delivered" && "Your concept package is in the Documents tab. Take your time — we'll set up a review call when you're ready."}
          </p>
        </div>
        <div className="text-right font-mono text-sm font-bold text-foreground shrink-0">
          ${Number(order.amount).toLocaleString()}
        </div>
      </div>
    </div>
  );
}
