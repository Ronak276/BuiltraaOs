import { useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function DealCreatedDialog({ dealId, onClose }: { dealId: string | null; onClose: () => void }) {
  const navigate = useNavigate();
  return (
    <Dialog open={!!dealId} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Deal created</DialogTitle>
          <DialogDescription>Open the new deal now or continue on this page.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Stay here</Button>
          <Button type="button" onClick={() => {
            if (!dealId) return;
            onClose();
            void navigate({ to: "/deals/$dealId", params: { dealId } });
          }}>Go to deal</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
