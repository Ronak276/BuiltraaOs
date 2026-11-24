import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { CheckCircle2, Clock, Package, Truck } from "lucide-react";

export type OrderRow = {
  id: string;
  status: string;
  amount: number;
  eta: string | null;
  created_at: string;
  deal_id: string | null;
  service_id: string;
  pipedrive_synced: boolean;
  design_choice: string | null;
  services: { name: string } | null;
  deals: { address: string } | null;
  vendors: { name: string } | null;
};

const money = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

function statusBadge(status: string) {
  if (status === "Delivered")
    return { cls: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30", Icon: CheckCircle2 };
  if (status === "In Progress")
    return { cls: "bg-blue-500/15 text-blue-600 border-blue-500/30", Icon: Truck };
  if (status === "Ordered")
    return { cls: "bg-amber-500/15 text-amber-600 border-amber-500/30", Icon: Clock };
  return { cls: "bg-muted text-muted-foreground border-border", Icon: Package };
}

export function OrdersList({ dealId }: { dealId?: string }) {
  const qc = useQueryClient();
  const { data: orders = [], isLoading, isError, refetch } = useQuery({
    queryKey: dealId ? ["orders", "deal", dealId, "rich"] : ["orders", "all", "rich"],
    queryFn: async () => {
      let q = supabase
        .from("orders")
        .select(
          "id, status, amount, eta, created_at, deal_id, service_id, pipedrive_synced, design_choice, services:service_id(name), deals:deal_id(address), vendors:vendor_id(name)",
        )
        .in("status", ["Ordered", "In Progress", "Delivered"])
        .order("created_at", { ascending: false });
      if (dealId) q = q.eq("deal_id", dealId);
      const { data, error } = await q;
      if (error) throw error;
      return data as unknown as OrderRow[];
    },
  });

  const markDelivered = async (orderId: string) => {
    try {
      const { error } = await supabase.functions.invoke("deliver-order", { body: { order_id: orderId } });
      if (error) throw error;
      toast.success("Marked Delivered — placeholder file added to deal vault");
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["deal"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  };

  if (isError) {
    return <div role="alert">Could not load orders. <button type="button" className="underline" onClick={() => void refetch()}>Try again</button></div>;
  }

  if (isLoading) {
    return (
      <ul
        aria-busy="true"
        aria-live="polite"
        className="divide-y divide-border border border-border rounded-2xl bg-card overflow-hidden"
      >
        {Array.from({ length: 3 }).map((_, i) => (
          <li key={i} className="p-4 flex items-center gap-4">
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-center gap-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-16 rounded-md" />
              </div>
              <Skeleton className="h-3 w-56" />
              <Skeleton className="h-3 w-44" />
            </div>
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-8 w-24 rounded-md" />
          </li>
        ))}
      </ul>
    );
  }

  if (!orders.length) {
    return (
      <div className="border border-dashed border-border rounded-lg p-12 text-center">
        <h3 className="font-display text-base font-semibold">No orders yet</h3>
        <p className="text-sm text-muted-foreground mt-2 max-w-md mx-auto">
          Orders you place from a deal will appear here.
        </p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-border border border-border rounded-2xl bg-card overflow-hidden">
      {orders.map((o) => {
        const { cls, Icon } = statusBadge(o.status);
        return (
          <li key={o.id} className="p-4 flex items-center gap-4">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display font-semibold text-sm truncate">
                  {o.services?.name ?? "Service"}
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-display font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border ${cls}`}
                >
                  <Icon className="size-3" />
                  {o.status}
                </span>
                {o.pipedrive_synced && (
                  <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                    · Synced
                  </span>
                )}
              </div>
              <div className="text-xs text-muted-foreground mt-1 truncate">
                {o.deals?.address ?? "—"}
                {o.vendors?.name ? ` · Vendor: ${o.vendors.name}` : ""}
                {o.design_choice ? ` · ${o.design_choice}` : ""}
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                Delivered into your dashboard within {o.eta ?? "~48 hours"}
              </div>
            </div>
            <div className="text-right shrink-0 flex items-center gap-3">
              <div className="font-mono text-sm">{money(Number(o.amount) || 0)}</div>
              {!dealId && o.deal_id && (
                <Link
                  to="/deals/$dealId"
                  params={{ dealId: o.deal_id }}
                  className="text-xs text-primary hover:underline whitespace-nowrap"
                >
                  View deal →
                </Link>
              )}
              {o.status !== "Delivered" && (
                <Button size="sm" variant="outline" onClick={() => markDelivered(o.id)}>
                  Mark Delivered
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
