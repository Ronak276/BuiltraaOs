import * as React from "react";
import { useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  XCircle,
  Clock,
  TrendingUp,
  TrendingDown,
  AlertCircle,
  FileText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useChangeOrders, useChangeOrderActions, type ChangeOrder } from "@/hooks/use-change-orders";

interface ChangeOrdersPanelProps {
  estimateId: string;
}

function money(n: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(Math.abs(n));
}

function formatDate(iso?: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function StatusBadge({ status }: { status: ChangeOrder["status"] }) {
  if (status === "approved")
    return <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 gap-1"><CheckCircle2 className="size-3" />Approved</Badge>;
  if (status === "rejected")
    return <Badge className="bg-red-100 text-red-700 border-red-200 gap-1"><XCircle className="size-3" />Rejected</Badge>;
  return <Badge className="bg-amber-100 text-amber-700 border-amber-200 gap-1"><Clock className="size-3" />Pending</Badge>;
}

function ImpactCell({ amount }: { amount: number }) {
  if (amount === 0) return <span className="text-muted-foreground">—</span>;
  const isPositive = amount > 0;
  return (
    <span className={`flex items-center gap-1 font-medium tabular-nums ${isPositive ? "text-destructive" : "text-emerald-600"}`}>
      {isPositive ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
      {isPositive ? "+" : "-"}{money(amount)}
    </span>
  );
}

export function ChangeOrdersPanel({ estimateId }: ChangeOrdersPanelProps) {
  const { data: cos = [], isLoading } = useChangeOrders(estimateId);
  const { approve, reject } = useChangeOrderActions(estimateId);
  const [rejectDialog, setRejectDialog] = useState<{ co: ChangeOrder } | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const pending = cos.filter((c) => c.status === "pending");
  const approved = cos.filter((c) => c.status === "approved");
  const rejected = cos.filter((c) => c.status === "rejected");

  const handleApprove = async (co: ChangeOrder) => {
    try {
      await approve.mutateAsync(co.id);
      toast.success(`CO #${co.co_number} approved. Budget updated.`);
    } catch { toast.error("Failed to approve. Please try again."); }
  };

  const handleRejectConfirm = async () => {
    if (!rejectDialog) return;
    try {
      await reject.mutateAsync({ coId: rejectDialog.co.id, reason: rejectReason.trim() || undefined });
      toast.success(`CO #${rejectDialog.co.co_number} rejected.`);
      setRejectDialog(null);
      setRejectReason("");
    } catch { toast.error("Failed to reject. Please try again."); }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <div className="animate-spin size-5 border-2 border-primary border-t-transparent rounded-full mr-3" />
        Loading change orders…
      </div>
    );
  }

  if (cos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground gap-3">
        <FileText className="size-10 opacity-30" />
        <p className="font-medium">No change orders yet</p>
        <p className="text-sm max-w-sm">
          Lock the budget, then request changes from locked line items. Each change is tracked with full approval history.
        </p>
      </div>
    );
  }

  const renderCORow = (co: ChangeOrder) => (
    <div
      key={co.id}
      className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 rounded-xl border border-border bg-card hover:bg-muted/30 transition-colors"
    >
      {/* CO Number + Description */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-mono font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded">
            CO #{co.co_number}
          </span>
          <StatusBadge status={co.status} />
          {co.co_type === "owner_facing" && (
            <Badge variant="outline" className="text-xs text-blue-600 border-blue-200">Owner-Facing</Badge>
          )}
        </div>
        <p className="mt-1.5 font-medium text-sm text-foreground">{co.description}</p>
        {co.line_item_description && (
          <p className="text-xs text-muted-foreground mt-0.5">Line: {co.line_item_description}</p>
        )}
        {co.notes && <p className="text-xs text-muted-foreground mt-0.5 italic">{co.notes}</p>}
        <p className="text-xs text-muted-foreground mt-1.5">
          Requested by <span className="font-medium">{co.requested_by_name || "Unknown"}</span> · {formatDate(co.requested_at)}
          {co.status === "approved" && co.approved_by_name && (
            <> · Approved by <span className="font-medium">{co.approved_by_name}</span> · {formatDate(co.approved_at)}</>
          )}
          {co.status === "rejected" && co.rejection_reason && (
            <> · Reason: <span className="font-medium">{co.rejection_reason}</span></>
          )}
        </p>
      </div>

      {/* Cost Impact */}
      <div className="sm:w-28 text-right">
        <ImpactCell amount={co.cost_impact} />
      </div>

      {/* Actions — only for pending */}
      {co.status === "pending" && (
        <div className="flex gap-2 sm:flex-col sm:w-auto">
          <Button
            size="sm"
            variant="outline"
            className="flex-1 sm:flex-none gap-1.5 text-emerald-700 border-emerald-200 hover:bg-emerald-50"
            onClick={() => handleApprove(co)}
            disabled={approve.isPending}
          >
            <CheckCircle2 className="size-3.5" /> Approve
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="flex-1 sm:flex-none gap-1.5 text-destructive border-red-200 hover:bg-red-50"
            onClick={() => setRejectDialog({ co })}
          >
            <XCircle className="size-3.5" /> Reject
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Summary bar */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Pending", count: pending.length, color: "text-amber-600 bg-amber-50 border-amber-200" },
          { label: "Approved", count: approved.length, color: "text-emerald-700 bg-emerald-50 border-emerald-200" },
          { label: "Rejected", count: rejected.length, color: "text-red-700 bg-red-50 border-red-200" },
        ].map((s) => (
          <div key={s.label} className={`rounded-xl border p-3 text-center ${s.color}`}>
            <p className="text-2xl font-bold">{s.count}</p>
            <p className="text-xs font-medium">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Pending first */}
      {pending.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 text-amber-600" />
            <h3 className="text-sm font-semibold">Awaiting Approval</h3>
          </div>
          {pending.map(renderCORow)}
        </div>
      )}

      {/* Approved */}
      {approved.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-emerald-600" />
            <h3 className="text-sm font-semibold">Approved</h3>
          </div>
          {approved.map(renderCORow)}
        </div>
      )}

      {/* Rejected */}
      {rejected.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <XCircle className="size-4 text-red-500" />
            <h3 className="text-sm font-semibold text-muted-foreground">Rejected</h3>
          </div>
          {rejected.map(renderCORow)}
        </div>
      )}

      {/* Reject reason dialog */}
      <Dialog open={!!rejectDialog} onOpenChange={(v) => { if (!v) { setRejectDialog(null); setRejectReason(""); } }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Reject CO #{rejectDialog?.co.co_number}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-muted-foreground">{rejectDialog?.co.description}</p>
            <div className="space-y-1.5">
              <Label htmlFor="reject-reason">Reason <span className="text-muted-foreground text-xs">(optional)</span></Label>
              <Input
                id="reject-reason"
                placeholder="e.g. Scope removed from project"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setRejectDialog(null); setRejectReason(""); }}>Cancel</Button>
            <Button variant="destructive" onClick={handleRejectConfirm} disabled={reject.isPending}>
              {reject.isPending ? "Rejecting…" : "Reject CO"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
