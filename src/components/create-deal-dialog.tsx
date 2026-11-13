import * as React from "react";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Layers, Building2, MapPin, Sparkles, Loader2 } from "lucide-react";
import { createParentDealWithLots, type DealAllocationBasis } from "@/lib/deal-lots.functions";

interface CreateDealDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenForeman?: () => void;
}

export function CreateDealDialog({ open, onOpenChange, onOpenForeman }: CreateDealDialogProps) {
  const navigate = useNavigate();
  const [dealKind, setDealKind] = useState<"single" | "multi_lot">("multi_lot");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("Austin");
  const [state, setState] = useState("TX");
  const [lotCount, setLotCount] = useState<number>(3);
  const [allocationBasis, setAllocationBasis] = useState<DealAllocationBasis>("even");
  const [sharedSiteworkBudget, setSharedSiteworkBudget] = useState<string>("75000");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const reset = () => {
    setName("");
    setAddress("");
    setCity("Austin");
    setState("TX");
    setLotCount(3);
    setAllocationBasis("even");
    setSharedSiteworkBudget("75000");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dealKind === "single") {
      onOpenChange(false);
      if (onOpenForeman) onOpenForeman();
      return;
    }

    if (!name.trim()) {
      toast.error("Please enter a subdivision development name.");
      return;
    }

    const parsedSiteworkBudget = parseFloat(sharedSiteworkBudget.replace(/,/g, "")) || 0;

    setIsSubmitting(true);
    try {
      const res = await createParentDealWithLots({
        data: {
          name: name.trim(),
          address: address.trim() || undefined,
          city: city.trim() || undefined,
          state: state.trim() || undefined,
          lotCount,
          allocationBasis,
          sharedSiteworkBudget: parsedSiteworkBudget,
        },
      });

      if (res && res.parentDealId) {
        toast.success(`Created ${name} with ${lotCount} lot children!`);
        reset();
        onOpenChange(false);
        navigate({ to: "/deals/$dealId", params: { dealId: res.parentDealId } });
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to create subdivision deal.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px] bg-card border-border rounded-2xl shadow-xl">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="font-display font-bold text-xl text-foreground flex items-center gap-2">
              <Building2 className="size-5 text-primary" />
              New Deal / Plat Development
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Create a single property deal or initialize a multi-lot subdivision community.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4 space-y-4">
            {/* Kind Switcher */}
            <div className="grid grid-cols-2 gap-2 p-1 bg-muted/40 rounded-xl border border-border/80">
              <button
                type="button"
                onClick={() => setDealKind("single")}
                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-display font-bold transition ${
                  dealKind === "single"
                    ? "bg-card text-foreground shadow-xs border border-border"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Sparkles className="size-3.5 text-primary" /> Single Deal
              </button>
              <button
                type="button"
                onClick={() => setDealKind("multi_lot")}
                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-display font-bold transition ${
                  dealKind === "multi_lot"
                    ? "bg-card text-foreground shadow-xs border border-border"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Layers className="size-3.5 text-amber-500" /> Multi-Lot Community
              </button>
            </div>

            {dealKind === "single" ? (
              <div className="p-4 rounded-xl border border-border/60 bg-muted/20 text-center space-y-2">
                <p className="text-xs text-foreground font-medium">Single Parcel Instant Evaluation</p>
                <p className="text-[11px] text-muted-foreground">
                  Use Foreman AI to parse address, GIS, zoning code and generate real-time feasibility.
                </p>
              </div>
            ) : (
              <div className="space-y-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="subdivision-name" className="text-xs font-medium text-foreground">
                    Subdivision / Community Name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="subdivision-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Kent 9 Subdivision or Oak Ridge Estates"
                    className="text-xs h-9 bg-card"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="subdivision-address" className="text-xs font-medium text-foreground">
                    Base Address / Street
                  </Label>
                  <Input
                    id="subdivision-address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="e.g. 5210 Woodrow Ave"
                    className="text-xs h-9 bg-card"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="subdivision-city" className="text-xs font-medium text-foreground">
                      City
                    </Label>
                    <Input
                      id="subdivision-city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="text-xs h-9 bg-card"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="subdivision-state" className="text-xs font-medium text-foreground">
                      State
                    </Label>
                    <Input
                      id="subdivision-state"
                      value={state}
                      onChange={(e) => setState(e.target.value)}
                      className="text-xs h-9 bg-card"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1.5">
                    <Label htmlFor="lot-count" className="text-xs font-medium text-foreground">
                      Number of Lots
                    </Label>
                    <Input
                      id="lot-count"
                      type="number"
                      min={1}
                      max={20}
                      value={lotCount}
                      onChange={(e) => setLotCount(Math.max(1, parseInt(e.target.value) || 1))}
                      className="text-xs h-9 bg-card font-mono"
                    />
                    <p className="text-[10px] text-muted-foreground font-mono">Creates Lot 1..{lotCount} children</p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="alloc-basis" className="text-xs font-medium text-foreground">
                      Sitework Allocation
                    </Label>
                    <Select value={allocationBasis} onValueChange={(v) => setAllocationBasis(v as DealAllocationBasis)}>
                      <SelectTrigger id="alloc-basis" className="text-xs h-9 bg-card">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="even" className="text-xs">Even Split (1/N)</SelectItem>
                        <SelectItem value="sf_pro_rata" className="text-xs">SF Pro-Rata</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="sitework-budget" className="text-xs font-medium text-foreground">
                      Shared Sitework Budget ($)
                    </Label>
                    <span className="text-[10px] text-muted-foreground">Civil, grading, roads & utilities</span>
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">$</span>
                    <Input
                      id="sitework-budget"
                      type="text"
                      value={sharedSiteworkBudget}
                      onChange={(e) => setSharedSiteworkBudget(e.target.value)}
                      placeholder="e.g. 75,000"
                      className="text-xs h-9 bg-card pl-6 font-mono"
                    />
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    Allocates {allocationBasis === "even" ? "evenly across all lots" : "proportionally based on lot square footage"} ({lotCount > 0 && parseFloat(sharedSiteworkBudget.replace(/,/g, "")) ? `$${Math.round(parseFloat(sharedSiteworkBudget.replace(/,/g, "")) / lotCount).toLocaleString()} per lot base` : "$0"})
                  </p>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 pt-2 border-t border-border/60">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={isSubmitting} className="text-xs">
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting} className="text-xs brand-gradient text-white">
              {isSubmitting ? (
                <>
                  <Loader2 className="size-3.5 animate-spin mr-1.5" /> Initializing...
                </>
              ) : dealKind === "single" ? (
                "Launch Foreman"
              ) : (
                `Create Subdivision (${lotCount} Lots)`
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

