import * as React from "react";
import { useState } from "react";
import { toast } from "sonner";
import { PlusCircle, TrendingUp, TrendingDown, FileText } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useChangeOrderActions } from "@/hooks/use-change-orders";
import { formatUSD } from "@/lib/formatters";

interface ChangeOrderDialogProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  estimateId: string;
  lineItemId?: string;
  lineItemDescription?: string;
  availableItems?: Array<{ id: string; description: string; category_name?: string | null; cost_total?: number | null; unit_cost?: number | null; quantity?: number | null }>;
}

export function ChangeOrderDialog({
  open,
  onOpenChange,
  estimateId,
  lineItemId,
  lineItemDescription,
  availableItems = [],
}: ChangeOrderDialogProps) {
  const { create } = useChangeOrderActions(estimateId);

  const [selectedItemId, setSelectedItemId] = useState<string>(lineItemId || "none");
  const [description, setDescription] = useState("");
  const [costImpact, setCostImpact] = useState("");
  const [coType, setCoType] = useState<"internal" | "owner_facing">("internal");
  const [notes, setNotes] = useState("");

  React.useEffect(() => {
    if (lineItemId) {
      setSelectedItemId(lineItemId);
    }
  }, [lineItemId]);

  const chosenItem = availableItems.find((i) => i.id === selectedItemId);
  const activeLineDesc = lineItemDescription || chosenItem?.description;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const impact = parseFloat(costImpact.replace(/[^0-9.\-]/g, ""));
    if (!description.trim()) { toast.error("Please describe the change."); return; }
    if (isNaN(impact)) { toast.error("Please enter a valid cost impact amount."); return; }

    const finalLineItemId = selectedItemId && selectedItemId !== "none" ? selectedItemId : lineItemId;
    const finalLineDesc = activeLineDesc || undefined;

    try {
      await create.mutateAsync({
        estimateId,
        lineItemId: finalLineItemId,
        lineItemDescription: finalLineDesc,
        description: description.trim(),
        costImpact: impact,
        coType,
        notes: notes.trim() || undefined,
      });
      toast.success("Change Order submitted for approval.");
      setDescription(""); setCostImpact(""); setNotes(""); setCoType("internal");
      onOpenChange(false);
    } catch {
      toast.error("Failed to submit change order. Please try again.");
    }
  };

  const impactNum = parseFloat(costImpact.replace(/[^0-9.\-]/g, "")) || 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="size-5 text-primary" />
            Request Change Order
          </DialogTitle>
          {lineItemDescription && (
            <p className="text-sm text-muted-foreground mt-1">
              Line: <span className="font-medium text-foreground">{lineItemDescription}</span>
            </p>
          )}
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {/* Target Line Item */}
          {!lineItemId && availableItems.length > 0 && (
            <div className="space-y-1.5">
              <Label>Target Estimate Line Item</Label>
              <Select value={selectedItemId} onValueChange={setSelectedItemId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a line item (e.g. Dumpster)..." />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  <SelectItem value="none">General / No specific line item</SelectItem>
                  {availableItems.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.description} {item.category_name ? `(${item.category_name})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Description */}
          <div className="space-y-1.5">
            <Label htmlFor="co-description">Description of Change <span className="text-destructive">*</span></Label>
            <Textarea
              id="co-description"
              placeholder="What is changing and why? e.g. Added waterproofing membrane due to soil report findings."
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="resize-none"
            />
          </div>

          {/* Cost Impact */}
          <div className="space-y-1.5">
            <Label htmlFor="co-cost">Cost Impact <span className="text-destructive">*</span></Label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-medium">$</span>
              <Input
                id="co-cost"
                placeholder="e.g. 3500 or -1200"
                className="pl-7"
                value={costImpact}
                onChange={(e) => setCostImpact(e.target.value)}
              />
              {impactNum !== 0 && (
                <span className={`absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1 text-xs font-medium ${impactNum > 0 ? "text-destructive" : "text-emerald-600"}`}>
                  {impactNum > 0
                    ? <><TrendingUp className="size-3" /> +{formatUSD(impactNum, { decimals: 0 })}</>
                    : <><TrendingDown className="size-3" /> -{formatUSD(Math.abs(impactNum), { decimals: 0 })}</>}
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Use negative for reductions. e.g. -1200 for a $1,200 scope reduction.
            </p>
          </div>

          {/* Type */}
          <div className="space-y-1.5">
            <Label>Change Order Type</Label>
            <Select value={coType} onValueChange={(v) => setCoType(v as "internal" | "owner_facing")}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="internal">Internal — GC absorbs, not billed to owner</SelectItem>
                <SelectItem value="owner_facing">Owner-Facing — Billed to client</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Notes */}
          <div className="space-y-1.5">
            <Label htmlFor="co-notes">Notes <span className="text-muted-foreground text-xs">(optional)</span></Label>
            <Input
              id="co-notes"
              placeholder="Additional context or references..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={create.isPending} className="gap-2">
            <PlusCircle className="size-4" />
            {create.isPending ? "Submitting…" : "Submit CO"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
