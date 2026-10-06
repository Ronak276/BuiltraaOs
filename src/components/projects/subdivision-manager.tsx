import * as React from "react";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  Layers,
  Building2,
  DollarSign,
  TrendingUp,
  Percent,
  Plus,
  ArrowRight,
  FileText,
  Calculator,
  Calendar,
  CheckCircle2,
  Clock,
  Sparkles,
  Trash2,
  Info,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatUSD } from "@/lib/formatters";
import {
  useSubdivisionRollup,
  useSubdivisionMutations,
  type AllocationBasis,
  type SharedSiteCostItem,
} from "@/hooks/use-project-lots";

interface SubdivisionManagerProps {
  projectId: string;
  projectName: string;
}

export function SubdivisionManager({ projectId, projectName }: SubdivisionManagerProps) {
  const { data: rollup, isLoading } = useSubdivisionRollup(projectId);
  const { addLot, updateAllocations } = useSubdivisionMutations(projectId);

  const [addCostOpen, setAddCostOpen] = useState(false);
  const [costName, setCostName] = useState("");
  const [costAmount, setCostAmount] = useState("");
  const [costCategory, setCostCategory] = useState("Site Work");

  const [addLotOpen, setAddLotOpen] = useState(false);
  const [lotNum, setLotNum] = useState("");
  const [lotAddr, setLotAddr] = useState("");
  const [lotModel, setLotModel] = useState("Model A - The Cypress (2,400 SF)");
  const [lotSf, setLotSf] = useState("2400");
  const [lotVerticalBudget, setLotVerticalBudget] = useState("250000");

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-12 text-muted-foreground font-mono text-xs">
        <div className="animate-spin size-4 border-2 border-primary border-t-transparent rounded-full mr-2" />
        Loading subdivision structure & lot rollups…
      </div>
    );
  }

  if (!rollup || !rollup.isParent) {
    return null;
  }

  const handleBasisChange = async (basis: AllocationBasis) => {
    try {
      await updateAllocations.mutateAsync({
        allocationBasis: basis,
        sharedCosts: rollup.sharedCosts,
      });
      toast.success(`Allocation rule updated to ${basis === "even" ? "Even Split" : basis === "sf_pro_rata" ? "SF Pro-Rata" : "Manual"}`);
    } catch {
      toast.error("Failed to update allocation rule");
    }
  };

  const handleAddCost = async () => {
    const amt = parseFloat(costAmount.replace(/[^0-9.]/g, ""));
    if (!costName.trim() || isNaN(amt) || amt <= 0) {
      toast.error("Please enter a valid cost name and positive amount");
      return;
    }

    const newCost: SharedSiteCostItem = {
      id: crypto.randomUUID(),
      name: costName.trim(),
      amount: amt,
      category: costCategory,
      created_at: new Date().toISOString(),
    };

    try {
      await updateAllocations.mutateAsync({
        sharedCosts: [...rollup.sharedCosts, newCost],
        allocationBasis: rollup.allocationBasis,
      });
      toast.success(`Added shared cost of ${formatUSD(amt, { decimals: 0 })}. Allocated down to ${rollup.lots.length} lots.`);
      setAddCostOpen(false);
      setCostName("");
      setCostAmount("");
    } catch {
      toast.error("Failed to add shared cost");
    }
  };

  const handleRemoveCost = async (costId: string) => {
    try {
      const updated = rollup.sharedCosts.filter((c) => c.id !== costId);
      await updateAllocations.mutateAsync({
        sharedCosts: updated,
        allocationBasis: rollup.allocationBasis,
      });
      toast.success("Shared cost removed and lot allocations updated.");
    } catch {
      toast.error("Failed to remove shared cost");
    }
  };

  const handleCreateLot = async () => {
    if (!lotNum.trim()) {
      toast.error("Please enter a lot number");
      return;
    }

    try {
      await addLot.mutateAsync({
        lotNumber: lotNum.trim(),
        address: lotAddr.trim() || undefined,
        modelName: lotModel,
        finishedLivingSf: parseInt(lotSf) || 2400,
        verticalBudget: parseFloat(lotVerticalBudget.replace(/[^0-9.]/g, "")) || 250000,
      });
      toast.success(`Created ${lotNum} and cloned parent plan set & permit package.`);
      setAddLotOpen(false);
      setLotNum("");
      setLotAddr("");
    } catch {
      toast.error("Failed to add lot child");
    }
  };

  const lotCount = Math.max(rollup.lots.length, 1);
  const basisLabel =
    rollup.allocationBasis === "even"
      ? `Even Split (1/${lotCount} per lot)`
      : rollup.allocationBasis === "sf_pro_rata"
        ? "Square Footage Pro-Rata (by home size)"
        : "Manual Split";

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="p-4 rounded-2xl bg-primary/5 border border-primary/20 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="size-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
            <Layers className="size-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display font-bold text-base text-foreground">
                {rollup.parentName} — Subdivision Master
              </h2>
              <Badge variant="outline" className="bg-primary/10 text-primary border-primary/30 text-[10px] font-mono">
                {rollup.lots.length} Lot Children
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Shared infrastructure costs allocate down to lots on a stated basis. Plan sets and permits clone automatically.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="text-xs gap-1.5"
            onClick={() => setAddCostOpen(true)}
          >
            <Plus className="size-3.5" /> Add Shared Site Cost
          </Button>
          <Button
            size="sm"
            className="text-xs gap-1.5 brand-gradient text-white font-semibold shadow-xs"
            onClick={() => {
              setLotNum(`Lot ${rollup.lots.length + 1}`);
              setLotAddr(`${100 + (rollup.lots.length + 1) * 2} ${projectName.split(" ")[0]} Way`);
              setAddLotOpen(true);
            }}
          >
            <Plus className="size-3.5" /> Add Lot Child
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
          <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <DollarSign className="size-3 text-amber-500" />
            Shared Site Budget
          </p>
          <p className="text-2xl font-display font-bold text-foreground mt-1 tabular-nums">
            {formatUSD(rollup.totalSharedSiteCost, { decimals: 0 })}
          </p>
          <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
            {rollup.sharedCosts.length} shared cost item{rollup.sharedCosts.length !== 1 ? "s" : ""}
          </p>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
          <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Building2 className="size-3 text-primary" />
            Vertical Construction
          </p>
          <p className="text-2xl font-display font-bold text-foreground mt-1 tabular-nums">
            {formatUSD(rollup.totalVerticalBudget, { decimals: 0 })}
          </p>
          <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
            Sum of all {rollup.lots.length} lot houses
          </p>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
          <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <TrendingUp className="size-3 text-emerald-500" />
            Total Development Cost
          </p>
          <p className="text-2xl font-display font-bold text-foreground mt-1 tabular-nums">
            {formatUSD(rollup.totalDevelopmentCost, { decimals: 0 })}
          </p>
          <p className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
            Site Infrastructure + Vertical
          </p>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
          <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Percent className="size-3 text-primary" />
            Blended Project Margin
          </p>
          <p className="text-2xl font-display font-bold text-accent-yellow mt-1 tabular-nums">
            {rollup.blendedMarginPct}%
          </p>
          <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
            Rollup across all lots
          </p>
        </div>
      </div>

      {/* Shared Cost Allocator Section */}
      <div className="bg-card border border-border rounded-2xl p-5 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div>
            <h3 className="font-display font-bold text-sm text-foreground flex items-center gap-2">
              <DollarSign className="size-4 text-amber-500" />
              Shared Site Costs & Allocation Rule
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Cost items that apply to the whole site and allocate down to each lot's individual P&amp;L.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono text-muted-foreground">Allocation Basis:</span>
            <Select value={rollup.allocationBasis} onValueChange={(v) => handleBasisChange(v as AllocationBasis)}>
              <SelectTrigger className="w-52 h-8 text-xs font-mono bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="even" className="text-xs">Even Split (Equal 1/N per lot)</SelectItem>
                <SelectItem value="sf_pro_rata" className="text-xs">SF Pro-Rata (by home size)</SelectItem>
                <SelectItem value="manual" className="text-xs">Manual Custom %</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {rollup.sharedCosts.length === 0 ? (
          <div className="py-6 text-center text-muted-foreground text-xs font-mono space-y-2">
            <p>No shared site costs added yet.</p>
            <Button size="sm" variant="outline" className="text-xs" onClick={() => setAddCostOpen(true)}>
              <Plus className="size-3 mr-1" /> Add First Shared Site Cost
            </Button>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {rollup.sharedCosts.map((sc) => {
              const perLotShare = Math.round(sc.amount / lotCount);
              return (
                <div key={sc.id} className="py-3 flex items-center justify-between gap-4 text-xs font-mono">
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-semibold text-foreground text-sm truncate">{sc.name}</p>
                    <p className="text-[11px] text-muted-foreground flex items-center gap-2">
                      <span className="px-1.5 py-0.2 rounded bg-muted text-[10px]">{sc.category || "Site Work"}</span>
                      <span>Lineage: <b className="text-primary">{basisLabel}</b></span>
                      <span>· Share per lot: <b className="text-foreground">{formatUSD(perLotShare, { decimals: 0 })}</b></span>
                    </p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <span className="font-bold text-sm text-foreground tabular-nums">
                      {formatUSD(sc.amount, { decimals: 0 })}
                    </span>
                    <button
                      onClick={() => handleRemoveCost(sc.id)}
                      className="text-muted-foreground/60 hover:text-destructive p-1 rounded"
                      title="Remove shared cost"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Lot Children Table */}
      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-xs">
        <div className="p-4 border-b border-border bg-muted/20 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Building2 className="size-4 text-primary" />
            <h3 className="font-display font-bold text-sm">Subdivision Lots ({rollup.lots.length})</h3>
          </div>
          <span className="text-xs text-muted-foreground font-mono">
            Direct Vertical + Allocated Shared = True Lot Cost
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-2.5 text-left">Lot #</th>
                <th className="px-4 py-2.5 text-left">Address</th>
                <th className="px-4 py-2.5 text-left">Model / Plan</th>
                <th className="px-3 py-2.5 text-right">Living SF</th>
                <th className="px-3 py-2.5 text-right">Vertical Budget</th>
                <th className="px-3 py-2.5 text-right">Allocated Shared</th>
                <th className="px-3 py-2.5 text-right">Total Cost</th>
                <th className="px-3 py-2.5 text-right">Target ARV</th>
                <th className="px-3 py-2.5 text-right">Margin %</th>
                <th className="px-3 py-2.5 text-center">Permit</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rollup.lots.map((lot) => (
                <tr key={lot.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-4 py-3 font-mono font-bold text-primary whitespace-nowrap">
                    {lot.lot_number}
                  </td>
                  <td className="px-4 py-3 font-medium text-foreground whitespace-nowrap">
                    {lot.address}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                    {lot.model_name}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums">
                    {lot.finished_living_sf.toLocaleString()} SF
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-foreground">
                    {formatUSD(lot.vertical_budget, { decimals: 0 })}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                    +{formatUSD(lot.allocated_shared_cost, { decimals: 0 })}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums font-bold text-foreground">
                    {formatUSD(lot.total_cost, { decimals: 0 })}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-muted-foreground">
                    {formatUSD(lot.arv, { decimals: 0 })}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                    {lot.margin_pct}%
                  </td>
                  <td className="px-3 py-3 text-center">
                    <Badge variant="outline" className="text-[10px] font-mono py-0">
                      {lot.permit_status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <Link
                      to="/projects/$projectId"
                      params={{ projectId: lot.id }}
                      className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-primary hover:underline"
                    >
                      View Lot <ArrowRight className="size-3" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border bg-muted/40 font-mono font-bold text-foreground">
                <td colSpan={3} className="px-4 py-3">SUBDIVISION TOTAL</td>
                <td className="px-3 py-3 text-right">
                  {rollup.lots.reduce((s, l) => s + l.finished_living_sf, 0).toLocaleString()} SF
                </td>
                <td className="px-3 py-3 text-right">
                  {formatUSD(rollup.totalVerticalBudget, { decimals: 0 })}
                </td>
                <td className="px-3 py-3 text-right text-amber-600 dark:text-amber-400">
                  +{formatUSD(rollup.totalSharedSiteCost, { decimals: 0 })}
                </td>
                <td className="px-3 py-3 text-right text-sm">
                  {formatUSD(rollup.totalDevelopmentCost, { decimals: 0 })}
                </td>
                <td className="px-3 py-3 text-right text-muted-foreground">
                  {formatUSD(rollup.lots.reduce((s, l) => s + l.arv, 0), { decimals: 0 })}
                </td>
                <td className="px-3 py-3 text-right text-emerald-600 dark:text-emerald-400">
                  {rollup.blendedMarginPct}%
                </td>
                <td colSpan={2}></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Add Shared Cost Dialog */}
      <Dialog open={addCostOpen} onOpenChange={setAddCostOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <DollarSign className="size-5 text-amber-500" />
              Add Shared Site Cost
            </DialogTitle>
            <DialogDescription className="text-xs">
              Costs added here automatically allocate down to all {rollup.lots.length} lots based on {basisLabel}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-2">
            <div className="space-y-1">
              <Label htmlFor="cost-name" className="text-xs">Description of Site Cost</Label>
              <Input
                id="cost-name"
                placeholder="e.g. Civil Grading & Storm Water Connection"
                value={costName}
                onChange={(e) => setCostName(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="cost-amt" className="text-xs">Total Amount ($)</Label>
              <Input
                id="cost-amt"
                placeholder="e.g. 30000"
                value={costAmount}
                onChange={(e) => setCostAmount(e.target.value)}
                className="text-xs font-mono"
              />
              {costAmount && (
                <p className="text-[11px] font-mono text-muted-foreground pt-0.5">
                  Share per lot: <b className="text-primary">{formatUSD(Math.round((parseFloat(costAmount) || 0) / lotCount), { decimals: 0 })}</b>
                </p>
              )}
            </div>

            <div className="space-y-1">
              <Label className="text-xs">Category</Label>
              <Select value={costCategory} onValueChange={setCostCategory}>
                <SelectTrigger className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Site Work" className="text-xs">Site Work & Excavation</SelectItem>
                  <SelectItem value="Civil & Utilities" className="text-xs">Civil & Utilities</SelectItem>
                  <SelectItem value="Land & Acquisition" className="text-xs">Land & Acquisition</SelectItem>
                  <SelectItem value="Permits & Soft Costs" className="text-xs">Permits & Soft Costs</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAddCostOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={handleAddCost} disabled={updateAllocations.isPending} className="gap-1.5">
              <Plus className="size-3.5" />
              {updateAllocations.isPending ? "Adding…" : "Add & Allocate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Lot Child Dialog */}
      <Dialog open={addLotOpen} onOpenChange={setAddLotOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="size-5 text-primary" />
              Add Lot Child
            </DialogTitle>
            <DialogDescription className="text-xs">
              Clones the master plan set and permit package template automatically.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="lot-num" className="text-xs">Lot Number</Label>
                <Input
                  id="lot-num"
                  placeholder="e.g. Lot 4"
                  value={lotNum}
                  onChange={(e) => setLotNum(e.target.value)}
                  className="text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="lot-sf" className="text-xs">Living SF</Label>
                <Input
                  id="lot-sf"
                  placeholder="2400"
                  value={lotSf}
                  onChange={(e) => setLotSf(e.target.value)}
                  className="text-xs font-mono"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="lot-addr" className="text-xs">Street Address</Label>
              <Input
                id="lot-addr"
                placeholder="e.g. 108 Kent Way"
                value={lotAddr}
                onChange={(e) => setLotAddr(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs">Model Selection</Label>
              <Select value={lotModel} onValueChange={setLotModel}>
                <SelectTrigger className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Model A - The Cypress (2,400 SF)" className="text-xs">Model A - The Cypress (2,400 SF)</SelectItem>
                  <SelectItem value="Model B - The Magnolia (2,800 SF)" className="text-xs">Model B - The Magnolia (2,800 SF)</SelectItem>
                  <SelectItem value="Model C - The Palmetto (3,200 SF)" className="text-xs">Model C - The Palmetto (3,200 SF)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="lot-budget" className="text-xs">Vertical Construction Budget ($)</Label>
              <Input
                id="lot-budget"
                placeholder="250000"
                value={lotVerticalBudget}
                onChange={(e) => setLotVerticalBudget(e.target.value)}
                className="text-xs font-mono"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAddLotOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={handleCreateLot} disabled={addLot.isPending} className="gap-1.5 brand-gradient text-white font-semibold">
              <Plus className="size-3.5" />
              {addLot.isPending ? "Creating…" : "Create Lot"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
