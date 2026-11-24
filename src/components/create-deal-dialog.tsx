import { customerDuplicate } from "@/lib/customer-directory";
import { supabase } from "@/integrations/supabase/client";
import { useContacts, useContactActions } from "@/hooks/use-contacts";
import * as React from "react";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DealCreatedDialog } from "@/components/deal-created-dialog";
import { DEAL_INTAKE_STAGES, parseDealIntakeStage } from "@/lib/deal-intake";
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
import { createParentDealWithLots, type DealAllocationBasis, type LotChildInput } from "@/lib/deal-lots.functions";

interface CreateDealDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenForeman?: () => void;
}

interface CustomLotItem {
  lotNumber: string;
  address: string;
  livingSf: string;
  modelName: string;
  arvEstimate: string;
}

export function CreateDealDialog({ open, onOpenChange, onOpenForeman }: CreateDealDialogProps) {
  const qc = useQueryClient();
  const [stage, setStage] = useState("");
  const [createdDealId, setCreatedDealId] = useState<string | null>(null);
  const { data: contacts = [] } = useContacts();
  const { create } = useContactActions();
  const [customerId, setCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [dealKind, setDealKind] = useState<"single" | "multi_lot">("multi_lot");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [lotCount, setLotCount] = useState<number>(3);
  const [allocationBasis, setAllocationBasis] = useState<DealAllocationBasis>("sf_pro_rata");
  const [sharedSiteworkBudget, setSharedSiteworkBudget] = useState<string>("");
  const [customLots, setCustomLots] = useState<CustomLotItem[]>([
    { lotNumber: "Lot 1", address: "", livingSf: "", modelName: "", arvEstimate: "" },
    { lotNumber: "Lot 2", address: "", livingSf: "", modelName: "", arvEstimate: "" },
    { lotNumber: "Lot 3", address: "", livingSf: "", modelName: "", arvEstimate: "" },
  ]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleLotCountChange = (newCount: number) => {
    const validCount = Math.max(1, Math.min(20, newCount));
    setLotCount(validCount);
    setCustomLots((prev) => {
      const updated = [...prev];
      if (updated.length < validCount) {
        for (let i = updated.length + 1; i <= validCount; i++) {
          updated.push({
            lotNumber: `Lot ${i}`,
            address: "",
            livingSf: "",
            modelName: "",
            arvEstimate: "",
          });
        }
      } else if (updated.length > validCount) {
        return updated.slice(0, validCount);
      }
      return updated;
    });
  };

  const updateLotItem = (index: number, field: keyof CustomLotItem, value: string) => {
    setCustomLots((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const reset = () => {
    setCustomerId(""); setCustomerName(""); setCustomerEmail("");
    setName("");
    setAddress("");
    setCity("");
    setState("");
    setStage("");
    setLotCount(3);
    setAllocationBasis("sf_pro_rata");
    setSharedSiteworkBudget("");
    setCustomLots([
      { lotNumber: "Lot 1", address: "", livingSf: "", modelName: "", arvEstimate: "" },
      { lotNumber: "Lot 2", address: "", livingSf: "", modelName: "", arvEstimate: "" },
      { lotNumber: "Lot 3", address: "", livingSf: "", modelName: "", arvEstimate: "" },
    ]);
  };

  const parsedSiteworkBudget = parseFloat(sharedSiteworkBudget.replace(/,/g, "")) || 0;
  const totalSfSum = customLots.reduce((sum, l) => sum + (parseFloat(l.livingSf) || 0), 0);

  const needsLivingSf = allocationBasis === "sf_pro_rata" && parsedSiteworkBudget > 0;
  const allocationReady = !needsLivingSf || customLots.every((lot) => Number(lot.livingSf) > 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const selectedStage = parseDealIntakeStage(stage);
    if (!selectedStage) {
      toast.error("Choose a deal stage.");
      return;
    }

    if (dealKind === "multi_lot" && !name.trim()) {
      toast.error("Please enter a subdivision development name.");
      return;
    }

    if (dealKind === "multi_lot" && !allocationReady) {
      toast.error("Enter Living SF for each lot to allocate sitework by SF.");
      return;
    }

    const payloadLots: LotChildInput[] = customLots.map((l, idx) => ({
      lotNumber: l.lotNumber.trim() || `Lot ${idx + 1}`,
      address: l.address.trim() || (address.trim() ? `${address.trim()} - ${l.lotNumber || `Lot ${idx + 1}`}` : undefined),
      livingSf: parseFloat(l.livingSf) || undefined,
      modelName: l.modelName.trim() || undefined,
      arvEstimate: parseFloat(l.arvEstimate.replace(/,/g, "")) || undefined,
    }));

    setIsSubmitting(true);
    try {
      if (dealKind === "single" && !address.trim()) throw new Error("Enter the property address.");
      if (customerId === "new" && !customerName.trim()) throw new Error("Enter the customer name.");
      if (customerId === "new" && customerDuplicate({ name: customerName, email: customerEmail }, contacts)) {
        throw new Error("This customer already exists. Select them from the list.");
      }
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Sign in to create a deal.");
      const selectedCustomer = customerId === "new"
        ? (await create({ name: customerName.trim(), email: customerEmail.trim() || null, contact_type: "client" })).id
        : customerId || undefined;
      if (customerId === "new") setCustomerId(selectedCustomer!);
      if (dealKind === "single") {
        const { data, error } = await supabase.from("deals").insert({
          address: address.trim(), city: city.trim() || null, state: state.trim() || null,
          status: selectedStage, customer_id: selectedCustomer, owner_id: user.id,
        }).select("id").single();
        if (error) throw error;
        reset();
        onOpenChange(false);
        setCreatedDealId(data.id);
        void qc.invalidateQueries({ queryKey: ["deals"] });
        return;
      }
      const res = await createParentDealWithLots({
        data: {
          name: name.trim(),
          address: address.trim() || undefined,
          city: city.trim() || undefined,
          state: state.trim() || undefined,
          customerId: selectedCustomer,
          stage: selectedStage,
          lotCount,
          allocationBasis,
          sharedSiteworkBudget: parsedSiteworkBudget,
          lots: payloadLots,
        },
      });

      if (res && res.parentDealId) {
        toast.success(`Created ${name} with ${lotCount} lot children!`);
        reset();
        onOpenChange(false);
        setCreatedDealId(res.parentDealId);
        void qc.invalidateQueries({ queryKey: ["deals"] });
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to create subdivision deal.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
    <DealCreatedDialog dealId={createdDealId} onClose={() => setCreatedDealId(null)} />
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[520px] bg-card border-border rounded-2xl shadow-xl">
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
            <div className="space-y-2">
              <Label htmlFor="deal-customer">Customer</Label>
              <select id="deal-customer" value={customerId} onChange={(event) => setCustomerId(event.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                <option value="">Select a customer</option>
                {contacts.filter((contact) => ["client", "prospect"].includes(contact.contact_type) && !contact.archived_at).map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}
                <option value="new">Create customer</option>
              </select>
              {customerId === "new" && <>
                <Input required aria-label="Customer name" placeholder="Customer name" value={customerName} onChange={(event) => setCustomerName(event.target.value)} />
                <Input type="email" aria-label="Customer email" placeholder="Customer email" value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} />
              </>}
              {dealKind === "single" && <Input required aria-label="Property address" placeholder="Property address" value={address} onChange={(event) => setAddress(event.target.value)} />}
            </div>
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

            <div className="space-y-1.5">
              <Label htmlFor="new-deal-stage">Deal stage</Label>
              <select id="new-deal-stage" required value={stage} onChange={(event) => setStage(event.target.value)}
                className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                <option value="">Select a stage</option>
                {DEAL_INTAKE_STAGES.map((value) => <option key={value}>{value}</option>)}
              </select>
            </div>
            {dealKind === "single" ? (
              <div className="p-4 rounded-xl border border-border/60 bg-muted/20 text-center space-y-2">
                <p className="text-xs text-foreground font-medium">Single property deal</p>
                {onOpenForeman && (
                  <Button type="button" variant="outline" size="sm" onClick={() => {
                    onOpenChange(false);
                    onOpenForeman();
                  }}>Create with Foreman</Button>
                )}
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
                      onChange={(e) => handleLotCountChange(parseInt(e.target.value) || 1)}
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
                        <SelectItem value="sf_pro_rata" className="text-xs">SF Pro-Rata (Exact by SF)</SelectItem>
                        <SelectItem value="even" className="text-xs">Even Split (1/N)</SelectItem>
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
                    Allocates {allocationBasis === "even" ? "evenly across all lots" : "proportionally based on each lot's Living SF"} ({lotCount > 0 && parsedSiteworkBudget ? `$${Math.round(parsedSiteworkBudget / lotCount).toLocaleString()} avg / lot` : "$0"})
                  </p>
                </div>

                {/* Per-Lot Configuration Grid */}
                <div className="pt-2 border-t border-border/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Layers className="size-3.5 text-primary" /> Lot Breakdown & Address Assignment
                    </Label>
                    <span className="text-[10px] text-muted-foreground font-mono">
                      Total Living SF: {totalSfSum.toLocaleString()} SF
                    </span>
                  </div>

                  <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                    {customLots.map((lot, idx) => {
                      const lotSfVal = parseFloat(lot.livingSf) || 0;
                      const sharePct = totalSfSum > 0 ? (lotSfVal / totalSfSum) : 0;
                      const estimatedShare = allocationBasis === "sf_pro_rata"
                        ? Math.round(parsedSiteworkBudget * sharePct)
                        : Math.round(parsedSiteworkBudget / lotCount);

                      return (
                        <div key={idx} className="p-2.5 rounded-lg border border-border bg-muted/20 space-y-2 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-bold text-primary text-[11px] px-1.5 py-0.5 rounded bg-primary/10">
                              {lot.lotNumber}
                            </span>
                            <span className="text-[10px] font-mono text-muted-foreground">
                              {allocationReady ? (
                                <>{allocationBasis === "sf_pro_rata" ? `${(sharePct * 100).toFixed(1)}% share` : "Even share"} • Sitework: <strong className="text-amber-600">${estimatedShare.toLocaleString()}</strong></>
                              ) : "Enter Living SF for every lot to preview the split."}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <Label className="text-[10px] text-muted-foreground">Address / Street</Label>
                              <Input
                                value={lot.address}
                                onChange={(e) => updateLotItem(idx, "address", e.target.value)}
                                placeholder={address.trim() ? `${address.trim()} - ${lot.lotNumber}` : `e.g. 10${idx + 1} Elm St`}
                                className="text-xs h-7 bg-card mt-0.5"
                              />
                            </div>
                            <div>
                              <Label className="text-[10px] text-muted-foreground">Living SF</Label>
                              <Input
                                type="number"
                                value={lot.livingSf}
                                onChange={(e) => updateLotItem(idx, "livingSf", e.target.value)}
                                min={1}
                                placeholder="Enter Living SF"
                                className="text-xs h-7 bg-card font-mono mt-0.5"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <Label className="text-[10px] text-muted-foreground">House Model (Optional)</Label>
                              <Input
                                value={lot.modelName}
                                onChange={(e) => updateLotItem(idx, "modelName", e.target.value)}
                                placeholder="e.g. Custom Plan (leave blank if TBD)"
                                className="text-xs h-7 bg-card mt-0.5"
                              />
                            </div>
                            <div>
                              <Label className="text-[10px] text-muted-foreground">Target ARV $ (Optional)</Label>
                              <Input
                                value={lot.arvEstimate}
                                onChange={(e) => updateLotItem(idx, "arvEstimate", e.target.value)}
                                placeholder="Optional ARV"
                                className="text-xs h-7 bg-card font-mono mt-0.5"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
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
                "Create deal"
              ) : (
                `Create Subdivision (${lotCount} Lots)`
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    </>
  );
}

