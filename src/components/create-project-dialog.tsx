import { useState, useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Building2, Plus, Loader2, Layers, Home } from "lucide-react";
import { createParentWithLots, type AllocationBasis } from "@/lib/project-lots.functions";

export interface CreateProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (projectId: string) => void;
}

const PHASES = ["Pre-Construction", "Permitting", "Horizontal", "Vertical", "Closeout"] as const;

export function CreateProjectDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateProjectDialogProps) {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [projectKind, setProjectKind] = useState<"single" | "multi_lot">("single");
  const [name, setName] = useState("");
  const [phase, setPhase] = useState<string>("Pre-Construction");
  const [description, setDescription] = useState("");
  const [address, setAddress] = useState("");
  const [estimateType, setEstimateType] = useState<"standard" | "blank">("standard");
  const [customLines, setCustomLines] = useState<string>("");
  const [lotCount, setLotCount] = useState<number>(3);
  const [allocationBasis, setAllocationBasis] = useState<AllocationBasis>("even");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) {
      setProjectKind("single");
      setName("");
      setPhase("Pre-Construction");
      setDescription("");
      setAddress("");
      setEstimateType("standard");
      setCustomLines("");
      setLotCount(3);
      setAllocationBasis("even");
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName || cleanName.length < 2) {
      toast.error("Please enter a valid project name (at least 2 characters)");
      return;
    }

    setSubmitting(true);
    try {
      if (projectKind === "multi_lot") {
        // Create Parent with Lot Children
        const res = await createParentWithLots({
          data: {
            name: name.trim(),
            description: description.trim() || undefined,
            lotCount,
            allocationBasis,
          },
        });

        qc.invalidateQueries({ queryKey: ["projects"] });
        toast.success(`Created ${name} with ${lotCount} lot children and shared allocation.`);
        onOpenChange(false);

        if (res.parentProjectId) {
          if (onCreated) {
            onCreated(res.parentProjectId);
          } else {
            navigate({ to: "/projects/$projectId", params: { projectId: res.parentProjectId } });
          }
        }
        return;
      }

      // Single Home Build
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("You must be signed in to create a project");

      let linkedDealId: string | null = null;
      // A project is expected to have a Deal Hub record. Create the deal first
      // so a failed deal insert cannot leave a project that appears disconnected.
      const { data: linkedDeal, error: dealError } = await supabase
        .from("deals")
        .insert({
          address: address.trim() || name.trim(),
          owner_id: user.id,
          status: "New",
          lifecycle: "pipeline",
        })
        .select("id")
        .single();
      if (dealError) throw dealError;
      linkedDealId = linkedDeal.id;

      const { data, error } = await supabase
        .from("projects")
        .insert({
          name: name.trim(),
          owner_id: user.id,
          current_phase: phase,
          description: description.trim() || null,
          status: "active",
          progress_pct: 0,
          deal_id: linkedDealId,
          source_deal_id: linkedDealId,
        })
        .select()
        .single();

      if (error) {
        if (linkedDealId) await supabase.from("deals").delete().eq("id", linkedDealId);
        throw error;
      }

      if (linkedDealId) {
        const { error: linkError } = await supabase
          .from("deals")
          .update({ project_id: data.id })
          .eq("id", linkedDealId);
        if (linkError) {
          await supabase.from("projects").delete().eq("id", data.id);
          await supabase.from("deals").delete().eq("id", linkedDealId);
          throw linkError;
        }
      }

      // If user selected "Blank Estimate", initialize an estimate with custom budget lines
      if (estimateType === "blank" && data?.id) {
        try {
          const { data: newEst } = await supabase
            .from("estimates")
            .insert({
              owner_id: user.id,
              project_id: data.id,
              deal_id: linkedDealId,
              name: `${name.trim()} - Blank Estimate`,
              status: "draft",
            })
            .select("id")
            .single();

          if (newEst?.id && customLines.trim()) {
            const rawLines = customLines
              .split("\n")
              .map((l) => l.trim())
              .filter(Boolean);

            const itemsToInsert = rawLines.map((line, idx) => {
              const match = line.match(/^([^:$]+)[:\s-]+\$?([0-9,.]+)/);
              const label = match ? match[1].trim() : line;
              const cost = match ? parseFloat(match[2].replace(/,/g, "")) || 0 : 0;
              return {
                estimate_id: newEst.id,
                description: label,
                category: "CON",
                cost_code: `0${Math.min(idx + 1, 9)}-1000`,
                quantity: 1,
                unit: "ls",
                unit_cost: cost,
                total_cost: cost,
                sort_order: idx + 1,
              };
            });

            if (itemsToInsert.length > 0) {
              await supabase.from("estimate_items").insert(itemsToInsert as any);
            }
          }
        } catch (estErr) {
          console.warn("[CreateProjectDialog] Custom blank estimate creation notice:", estErr);
        }
      }

      qc.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project created successfully");
      onOpenChange(false);

      if (data?.id) {
        if (onCreated) {
          onCreated(data.id);
        } else {
          navigate({ to: "/projects/$projectId", params: { projectId: data.id } });
        }
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to create project");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px] p-6 rounded-2xl border-border bg-card">
        <DialogHeader className="space-y-1">
          <DialogTitle className="font-display font-bold text-xl flex items-center gap-2 text-foreground">
            <Building2 className="size-5 text-primary" />
            New Project
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Set up a construction project to coordinate schedules, documents, and budgets.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {/* Structure Selector */}
          <div className="space-y-1.5">
            <Label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
              Project Structure
            </Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setProjectKind("single")}
                className={`flex items-center gap-2 p-2.5 rounded-xl border text-left text-xs transition cursor-pointer ${
                  projectKind === "single"
                    ? "border-primary bg-primary/10 text-primary font-semibold shadow-xs"
                    : "border-border bg-muted/20 text-muted-foreground hover:bg-muted/40"
                }`}
              >
                <Home className="size-4 shrink-0" />
                <div>
                  <p className="font-semibold text-foreground">Single Home</p>
                  <p className="text-[10px] text-muted-foreground font-normal">Standalone build</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setProjectKind("multi_lot")}
                className={`flex items-center gap-2 p-2.5 rounded-xl border text-left text-xs transition cursor-pointer ${
                  projectKind === "multi_lot"
                    ? "border-primary bg-primary/10 text-primary font-semibold shadow-xs"
                    : "border-border bg-muted/20 text-muted-foreground hover:bg-muted/40"
                }`}
              >
                <Layers className="size-4 shrink-0 text-amber-500" />
                <div>
                  <p className="font-semibold text-foreground flex items-center gap-1">
                    Multi-Lot Community
                  </p>
                  <p className="text-[10px] text-muted-foreground font-normal">Subdivision / Plat development</p>
                </div>
              </button>
            </div>
          </div>

          {/* Project Name */}
          <div className="space-y-1.5">
            <Label htmlFor="project-name" className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
              {projectKind === "multi_lot" ? "Development / Parent Name" : "Project Name"} <span className="text-destructive">*</span>
            </Label>
            <Input
              id="project-name"
              placeholder={projectKind === "multi_lot" ? "e.g. Kent 9 Subdivision or Oak Ridge Estates" : "e.g. 742 Evergreen Terrace or Modern Farmhouse"}
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={submitting}
              autoFocus
              className="bg-background"
            />
          </div>

          {/* Project Address */}
          <div className="space-y-1.5">
            <Label htmlFor="project-address" className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
              Property Address (Optional)
            </Label>
            <Input
              id="project-address"
              placeholder="e.g. 1020 E 93rd Ave, Tampa, FL 33612"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              disabled={submitting}
              className="bg-background"
            />
          </div>

          {projectKind === "multi_lot" ? (
            <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-primary/5 border border-primary/20">
              <div className="space-y-1">
                <Label htmlFor="lot-count" className="text-[10px] font-mono uppercase text-muted-foreground">
                  Number of Lots
                </Label>
                <Input
                  id="lot-count"
                  type="number"
                  min={1}
                  max={50}
                  value={lotCount}
                  onChange={(e) => setLotCount(Math.max(1, parseInt(e.target.value) || 1))}
                  className="bg-background font-mono text-sm"
                />
                <p className="text-[10px] text-muted-foreground font-mono">Will initialize Lot 1..{lotCount}</p>
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] font-mono uppercase text-muted-foreground">
                  Cost Allocation Basis
                </Label>
                <Select value={allocationBasis} onValueChange={(v) => setAllocationBasis(v as AllocationBasis)}>
                  <SelectTrigger className="bg-background text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="even" className="text-xs">Even Split (1/N per lot)</SelectItem>
                    <SelectItem value="sf_pro_rata" className="text-xs">SF Pro-Rata (by house size)</SelectItem>
                    <SelectItem value="manual" className="text-xs">Manual Custom %</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-[10px] text-muted-foreground font-mono">Printed on every cost line</p>
              </div>
            </div>
          ) : (
            /* Current Phase for single build */
            <div className="space-y-1.5">
              <Label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                Current Phase
              </Label>
              <Select value={phase} onValueChange={setPhase} disabled={submitting}>
                <SelectTrigger className="w-full bg-background">
                  <SelectValue placeholder="Select phase" />
                </SelectTrigger>
                <SelectContent>
                  {PHASES.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* D-3: Blank Estimate & Custom Budget Lines Option */}
          <div className="space-y-2 p-3 rounded-xl border border-border bg-muted/20">
            <div className="flex items-center justify-between">
              <Label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5 font-bold">
                <span>Budget &amp; Estimate Plan</span>
              </Label>
              <div className="flex items-center gap-1 bg-background p-0.5 rounded-lg border border-border">
                <button
                  type="button"
                  onClick={() => setEstimateType("standard")}
                  className={`px-2.5 py-1 text-xs rounded-md font-medium transition cursor-pointer ${
                    estimateType === "standard"
                      ? "bg-primary text-primary-foreground shadow-2xs font-bold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Standard CSI
                </button>
                <button
                  type="button"
                  onClick={() => setEstimateType("blank")}
                  className={`px-2.5 py-1 text-xs rounded-md font-medium transition cursor-pointer ${
                    estimateType === "blank"
                      ? "bg-primary text-primary-foreground shadow-2xs font-bold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Blank Estimate
                </button>
              </div>
            </div>

            {estimateType === "blank" && (
              <div className="space-y-1.5 pt-1">
                <Label htmlFor="custom-budget-lines" className="text-[10px] font-mono text-muted-foreground">
                  Custom Budget Lines (Optional — 1 line per item, e.g. "Framing: 45000")
                </Label>
                <Textarea
                  id="custom-budget-lines"
                  placeholder="e.g.&#10;Foundation &amp; Concrete: $35,000&#10;Framing Lumber: $42,000&#10;Plumbing Rough-in: $18,500"
                  value={customLines}
                  onChange={(e) => setCustomLines(e.target.value)}
                  disabled={submitting}
                  rows={3}
                  className="bg-background text-xs font-mono resize-none"
                />
                <p className="text-[10px] text-muted-foreground">
                  Initializes project with a clean blank estimate and creates your custom budget lines.
                </p>
              </div>
            )}
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <Label htmlFor="project-desc" className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
              Description (Optional)
            </Label>
            <Textarea
              id="project-desc"
              placeholder="Brief summary of the build scope or address..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={submitting}
              rows={3}
              className="bg-background resize-none"
            />
          </div>

          <DialogFooter className="gap-2 pt-3 sm:pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting || name.trim().length < 2}
              className="text-xs font-display font-bold uppercase tracking-wider"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                  Creating...
                </>
              ) : (
                <>
                  <Plus className="size-3.5 mr-1" />
                  Create Project
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
