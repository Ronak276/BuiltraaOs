import { useEffect, useRef, useState } from "react";
import { NumericInput } from "@/components/ui/numeric-input";
import { useServerFn } from "@tanstack/react-start";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import {
  extractPlanSet,
  splitTakeoff,
  PLAN_FIELD_LABELS,
  type PlanTakeoff,
} from "@/lib/plan-extraction.functions";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { FileText, Info, X } from "lucide-react";
import { toast } from "sonner";
import { generateConstructionEstimate } from "@/lib/estimates.functions";

export type ConstructionPrefill = Partial<{
  name: string;
  total_sf: string;
  wall_height_ft: string;
  garage: "none" | "1-car" | "2-car" | "3-car";
  lanai_sf: string;
  front_porch_sf: string;
  bedrooms: string;
  bathrooms: string;
  roof_type: "Shingle" | "Metal" | "Tile" | "Flat";
  finish_level: "Standard" | "Premium";
  region: string;
}>;

type PlanFile = { path: string; name: string; mime: string; size: number; dataBase64?: string };

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = reader.result as string;
      const b64 = res.split(",")[1] || "";
      resolve(b64);
    };
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}

const DEFAULTS = {
  name: "New Construction Estimate",
  total_sf: "2000",
  wall_height_ft: "9",
  garage: "2-car" as "none" | "1-car" | "2-car" | "3-car",
  lanai_sf: "0",
  front_porch_sf: "0",
  bedrooms: "3",
  bathrooms: "2",
  roof_type: "Shingle" as "Shingle" | "Metal" | "Tile" | "Flat",
  finish_level: "Standard" as "Standard" | "Premium",
  region: "Altadena, CA",
};

export function ConstructionEstimateDialog({
  open,
  onClose,
  onCreated,
  prefill,
  dealId,
  prefilledKeys = [],
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
  prefill?: ConstructionPrefill;
  dealId?: string | null;
  prefilledKeys?: string[];
}) {
  const generate = useServerFn(generateConstructionEstimate);
  const analyzePlans = useServerFn(extractPlanSet);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({ ...DEFAULTS, ...(prefill ?? {}) });
  const [planFiles, setPlanFiles] = useState<PlanFile[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [takeoff, setTakeoff] = useState<PlanTakeoff | null>(null);
  const [readFields, setReadFields] = useState<string[]>([]);
  const [missingFields, setMissingFields] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  // Re-apply prefill whenever the dialog is re-opened with fresh deal data
  useEffect(() => {
    if (open) {
      setForm({ ...DEFAULTS, ...(prefill ?? {}) });
      setPlanFiles([]);
      setTakeoff(null);
      setReadFields([]);
      setMissingFields([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, JSON.stringify(prefill ?? {})]);

  const prefilled = new Set(prefilledKeys);

  const update = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const onPickFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const user = auth.user;
      if (!user) throw new Error("Sign in required");
      const added: PlanFile[] = [];
      for (const file of Array.from(files).slice(0, 8 - planFiles.length)) {
        const path = `${user.id}/plan-uploads/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
        const b64 = await fileToBase64(file);
        try {
          const up = await supabase.storage.from("estimate-files").upload(path, file);
          if (up.error) throw new Error(up.error.message);
          added.push({ path, name: file.name, mime: file.type || "application/pdf", size: file.size, dataBase64: b64 });
        } catch (uploadErr) {
          // Storage bucket may not exist — store the reference locally so the
          // form still works (plan analysis reads from the stored path on the
          // server side, but the dialog can continue without blocking).
          console.warn("[plan-upload] Storage upload failed, storing reference locally:", uploadErr);
          const localKey = `estimate_plan_files_${user.id}`;
          try {
            const existing = JSON.parse(localStorage.getItem(localKey) || "[]");
            existing.push({ path, name: file.name, mime: file.type || "application/pdf", size: file.size, ts: Date.now() });
            localStorage.setItem(localKey, JSON.stringify(existing));
          } catch {}
          added.push({ path, name: file.name, mime: file.type || "application/pdf", size: file.size, dataBase64: b64 });
          toast.warning(`"${file.name}" reference saved locally — cloud storage unavailable`, {
            description: "The estimate will still be generated. Plan analysis may be limited.",
          });
        }
      }
      setPlanFiles((p) => [...p, ...added]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };


  const removePlanFile = async (path: string) => {
    setPlanFiles((p) => p.filter((f) => f.path !== path));
    await supabase.storage.from("estimate-files").remove([path]);
  };

  const runPlanAnalysis = async () => {
    if (!planFiles.length) return;
    setAnalyzing(true);
    try {
      const { takeoff: result } = await analyzePlans({
        data: {
          files: planFiles.map((f) => ({
            path: f.path,
            name: f.name,
            mime: f.mime,
            dataBase64: f.dataBase64,
          })),
        },
      });
      const { confident, missing } = splitTakeoff(result);
      setTakeoff(result);
      setMissingFields(missing);
      setReadFields(Object.keys(confident));
      applyTakeoff(confident);
      toast.success(
        Object.keys(confident).length
          ? `Foreman read ${Object.keys(confident).length} item(s) off your plans`
          : "Foreman could not confirm anything on this plan set",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Plan analysis failed");
    } finally {
      setAnalyzing(false);
    }
  };

  const applyTakeoff = (c: Record<string, unknown>) => {
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? String(Math.round(v)) : undefined);
    setForm((f) => ({
      ...f,
      total_sf: n(c.living_sf) ?? n(c.total_sf) ?? f.total_sf,
      wall_height_ft: n(c.wall_height_ft) ?? f.wall_height_ft,
      lanai_sf: n(c.lanai_sf) ?? f.lanai_sf,
      front_porch_sf: n(c.front_porch_sf) ?? f.front_porch_sf,
      bedrooms: n(c.bedrooms) ?? f.bedrooms,
      bathrooms: typeof c.bathrooms === "number" ? String(c.bathrooms) : f.bathrooms,
      roof_type:
        c.roof_type === "Shingle" || c.roof_type === "Tile" || c.roof_type === "Metal" || c.roof_type === "Flat" ? c.roof_type : f.roof_type,
      garage:
        c.garage === "none" || c.garage === "1-car" || c.garage === "2-car" || c.garage === "3-car"
          ? c.garage
          : f.garage,
    }));
  };

  const submit = async () => {
    setSubmitting(true);
    let timedOut = false;
    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      setSubmitting(false);
      toast.error("Estimate generation is taking longer than expected. Please check Working Estimates or try again.", {
        duration: 6000,
      });
    }, 75_000);

    try {
      const result = await generate({
        data: {
          name: form.name.trim(),
          asset_type: "sfr",
          total_sf: Number(form.total_sf),
          wall_height_ft: Number(form.wall_height_ft),
          garage: form.garage,
          lanai_sf: Number(form.lanai_sf || 0),
          front_porch_sf: Number(form.front_porch_sf || 0),
          bedrooms: Number(form.bedrooms),
          bathrooms: Number(form.bathrooms),
          roof_type: form.roof_type,
          finish_level: form.finish_level,
          region: form.region.trim(),
          deal_id: dealId ?? null,
          plan_takeoff: takeoff ? (takeoff as Record<string, unknown>) : null,
          plan_missing: missingFields,
          plan_files: planFiles,
        },
      });
      clearTimeout(timeoutTimer);
      if (!timedOut) {
        onCreated(result.estimateId);
      }
    } catch (err) {
      clearTimeout(timeoutTimer);
      if (!timedOut) {
        toast.error(err instanceof Error ? err.message : "Failed to generate estimate");
      }
    } finally {
      clearTimeout(timeoutTimer);
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !submitting && onClose()}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Construction Estimate · Single-Family Residential</DialogTitle>
        </DialogHeader>
        {dealId && prefilled.size > 0 ? (
          <p className="text-xs text-muted-foreground -mt-1">
            We pre-filled what we already know from this deal. Review and fill in the rest, then generate.
          </p>
        ) : null}
        <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-2">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Plan set (optional)
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Upload the plans (PDF or images — floor plan, elevations, foundation, electrical, survey) and Foreman
                will read the takeoff and fill in what it can confirm.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={fileRef}
                type="file"
                multiple
                accept="application/pdf,image/*"
                className="hidden"
                onChange={(e) => void onPickFiles(e.target.files)}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={uploading || analyzing || planFiles.length >= 8}
                onClick={() => fileRef.current?.click()}
              >
                {uploading ? "Uploading…" : "Upload plans"}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!planFiles.length || analyzing || uploading}
                onClick={() => void runPlanAnalysis()}
              >
                {analyzing ? "Reading plans…" : "Analyze with Foreman"}
              </Button>
            </div>
          </div>

          {planFiles.length ? (
            <ul className="space-y-1">
              {planFiles.map((f) => (
                <li key={f.path} className="flex items-center gap-2 text-xs">
                  <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{f.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${f.name}`}
                    className="ml-auto shrink-0 text-muted-foreground hover:text-destructive"
                    disabled={analyzing}
                    onClick={() => void removePlanFile(f.path)}
                  >
                    <X className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {takeoff ? (
            <div className="rounded-lg border border-border bg-background p-2.5 space-y-1.5">
              <p className="text-xs font-semibold">
                {readFields.length
                  ? `Foreman read ${readFields.length} item(s) off your plan set.`
                  : "Foreman couldn't confirm anything on this plan set."}
              </p>
              {readFields.length ? (
                <p className="text-[11px] text-muted-foreground">
                  Confirmed: {readFields.map((k) => PLAN_FIELD_LABELS[k] ?? k).join(", ")}.
                </p>
              ) : null}
              {missingFields.length ? (
                <p className="text-[11px] text-muted-foreground">
                  Not found in the plan set (we'll fall back to template assumptions for these):{" "}
                  {missingFields.join(", ")}.
                </p>
              ) : null}
              {typeof takeoff.notes === "string" && takeoff.notes ? (
                <p className="text-[11px] italic text-muted-foreground">{takeoff.notes}</p>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-3 py-2">
          <Row fromDeal={prefilled.has("name")} label="Estimate Name" className="col-span-2">
            <Input value={form.name} onChange={(e) => update("name", e.target.value)} />
          </Row>
          <Row label="Asset Type">
            <Select value="sfr" disabled>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="sfr">Single-Family Residential</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-[10px] text-muted-foreground mt-1">Multifamily / Commercial coming soon</p>
          </Row>
          <Row fromDeal={prefilled.has("region")} label="Region (city, state)">
            <Input value={form.region} onChange={(e) => update("region", e.target.value)} />
          </Row>
          <Row fromDeal={prefilled.has("total_sf")} label="Living Square Feet" info="Heated, air-conditioned interior area — excludes garage, lanai, and porches.">
            <NumericInput value={form.total_sf} onCommit={(plain: string) => update("total_sf", plain)} className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm tabular-nums shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" />
          </Row>
          <Row label="Wall Height (ft)">
            <Input type="number" value={form.wall_height_ft} onChange={(e) => update("wall_height_ft", e.target.value)} />
          </Row>
          <Row fromDeal={prefilled.has("bedrooms")} label="Bedrooms">
            <Input type="number" value={form.bedrooms} onChange={(e) => update("bedrooms", e.target.value)} />
          </Row>
          <Row fromDeal={prefilled.has("bathrooms")} label="Bathrooms">
            <Input type="number" value={form.bathrooms} onChange={(e) => update("bathrooms", e.target.value)} />
          </Row>
          <Row label="Garage">
            <Select value={form.garage} onValueChange={(v) => update("garage", v as typeof form.garage)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                <SelectItem value="1-car">1-car</SelectItem>
                <SelectItem value="2-car">2-car</SelectItem>
                <SelectItem value="3-car">3-car</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          <Row label="Roof Type">
            <Select value={form.roof_type} onValueChange={(v) => update("roof_type", v as typeof form.roof_type)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Shingle">Shingle</SelectItem>
                <SelectItem value="Metal">Metal</SelectItem>
                <SelectItem value="Tile">Tile</SelectItem>
                <SelectItem value="Flat">Flat Roof</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          <Row label="Finish Level">
            <Select value={form.finish_level} onValueChange={(v) => update("finish_level", v as typeof form.finish_level)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <TooltipProvider delayDuration={150}>
                  <SelectItem value="Standard">
                    <span className="inline-flex items-center gap-1.5">
                      Standard
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span
                            role="button"
                            tabIndex={0}
                            aria-label="Standard finish info"
                            onClick={(e) => e.stopPropagation()}
                            onPointerDown={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                            className="inline-flex text-muted-foreground hover:text-foreground"
                          >
                            <Info className="size-3.5" />
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="right" className="max-w-xs">
                          Builder-grade, functional finishes.
                        </TooltipContent>
                      </Tooltip>
                    </span>
                  </SelectItem>
                  <SelectItem value="Premium">
                    <span className="inline-flex items-center gap-1.5">
                      Premium
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span
                            role="button"
                            tabIndex={0}
                            aria-label="Premium finish info"
                            onClick={(e) => e.stopPropagation()}
                            onPointerDown={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                            className="inline-flex text-muted-foreground hover:text-foreground"
                          >
                            <Info className="size-3.5" />
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="right" className="max-w-xs">
                          Upgraded finishes and mid-to-high-end materials.
                        </TooltipContent>
                      </Tooltip>
                    </span>
                  </SelectItem>
                </TooltipProvider>
              </SelectContent>
            </Select>
          </Row>
          <Row label="Lanai SF (optional)" info="Covered, screened-in outdoor living area attached to the home. Enter square footage.">
            <NumericInput value={form.lanai_sf} onCommit={(plain: string) => update("lanai_sf", plain)} className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm tabular-nums shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" />
          </Row>
          <Row label="Front Porch SF (optional)" info="Covered entry area at the front of the home. Enter square footage.">
            <NumericInput value={form.front_porch_sf} onCommit={(plain: string) => update("front_porch_sf", plain)} className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm tabular-nums shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" />
          </Row>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button onClick={submit} disabled={submitting}>
            {submitting ? "Generating…" : "Generate Estimate"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, children, className, info, fromDeal }: { label: string; children: React.ReactNode; className?: string; info?: string; fromDeal?: boolean }) {
  return (
    <div className={className}>
      <div className="flex items-center gap-1.5">
        <Label className="text-[10px] font-mono uppercase text-muted-foreground">{label}</Label>
        {info ? (
          <TooltipProvider delayDuration={150}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  role="button"
                  tabIndex={0}
                  aria-label={`${label} info`}
                  className="inline-flex text-muted-foreground hover:text-foreground"
                >
                  <Info className="size-3" />
                </span>
              </TooltipTrigger>
              <TooltipContent side="right" className="max-w-xs">
                {info}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        ) : null}
        {fromDeal ? (
          <span className="ml-auto text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-primary/10 text-primary">
            From deal
          </span>
        ) : null}
      </div>
      <div className="mt-1">{children}</div>
    </div>
  );
}
