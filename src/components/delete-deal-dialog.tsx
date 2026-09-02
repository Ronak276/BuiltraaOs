import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AlertTriangle } from "lucide-react";

export type DeletableDeal = {
  id: string;
  owner_id: string;
  address: string;
  city: string | null;
  state: string | null;
  status: string | null;
  decision: string | null;
  zoning_code: string | null;
  arv_estimate: number | null;
  strategy: string | null;
  created_at: string;
};

const REASON_OPTIONS: { value: string; label: string }[] = [
  { value: "not_feasible", label: "Not feasible to build" },
  { value: "pricing", label: "Pricing didn't work" },
  { value: "zoning_constraints", label: "Zoning / code constraints" },
  { value: "financing", label: "Couldn't get financing" },
  { value: "seller_withdrew", label: "Seller withdrew / off-market" },
  { value: "lost_to_competitor", label: "Lost to another buyer" },
  { value: "duplicate", label: "Duplicate deal" },
  { value: "wrong_data", label: "Wrong address / bad data" },
  { value: "test_data", label: "Test / placeholder data" },
  { value: "other", label: "Other" },
];

export function DeleteDealDialog({
  deal,
  onClose,
  onDeleted,
}: {
  deal: DeletableDeal | null;
  onClose: () => void;
  onDeleted?: (id: string) => void;
}) {
  const qc = useQueryClient();
  const [category, setCategory] = useState<string>("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (deal) {
      setCategory("");
      setNote("");
    }
  }, [deal?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleConfirm = async () => {
    if (!deal) return;
    if (!category) {
      toast.error("Pick a reason for deletion");
      return;
    }
    const trimmedNote = note.trim().slice(0, 1000);
    if (category === "other" && !trimmedNote) {
      toast.error("Please add a short note for 'Other'");
      return;
    }
    setSubmitting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not signed in");

      const { error: logError } = await supabase.from("deal_deletions").insert({
        deal_id: deal.id,
        owner_id: deal.owner_id,
        deleted_by: user.id,
        reason_category: category,
        reason_note: trimmedNote || null,
        address: deal.address,
        city: deal.city,
        state: deal.state,
        zoning_code: deal.zoning_code,
        status: deal.status,
        decision: deal.decision,
        strategy: deal.strategy,
        arv_estimate: deal.arv_estimate,
        deal_created_at: deal.created_at,
      });
      if (logError) throw logError;

      const { error: delError } = await supabase.from("deals").delete().eq("id", deal.id);
      if (delError) throw delError;

      toast.success("Deal deleted");
      qc.invalidateQueries({ queryKey: ["deals"] });
      onDeleted?.(deal.id);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete deal");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={!!deal} onOpenChange={(open) => { if (!open && !submitting) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <span className="size-9 rounded-full bg-destructive/10 text-destructive flex items-center justify-center shrink-0">
              <AlertTriangle className="size-4" />
            </span>
            <div>
              <DialogTitle>Delete this deal?</DialogTitle>
              <DialogDescription className="mt-0.5">
                {deal?.address ?? ""}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          <div className="space-y-1.5">
            <Label htmlFor="delete-reason-category">Reason</Label>
            <Select value={category} onValueChange={setCategory} disabled={submitting}>
              <SelectTrigger id="delete-reason-category">
                <SelectValue placeholder="Why are you deleting this deal?" />
              </SelectTrigger>
              <SelectContent>
                {REASON_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="delete-reason-note">
              Notes <span className="text-muted-foreground font-normal">(optional)</span>
            </Label>
            <Textarea
              id="delete-reason-note"
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 1000))}
              placeholder="Add context — what changed, lessons learned, etc."
              rows={3}
              disabled={submitting}
            />
            <p className="text-[11px] text-muted-foreground">
              We save this to your deletion log so you can review pipeline drop-off reasons later.
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button variant="destructive" onClick={handleConfirm} disabled={submitting || !category}>
            {submitting ? "Deleting…" : "Delete deal"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
