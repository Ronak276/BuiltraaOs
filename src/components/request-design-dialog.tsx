import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { z } from "zod";
import { Loader2, Upload, X, Sparkles } from "lucide-react";
import { createOrderAndCheckout } from "@/lib/payments.functions";
import { getStripeEnvironment, type StripeCheckoutSession } from "@/lib/stripe";
import { StripeCheckoutDialog } from "@/components/StripeCheckoutDialog";

const DESIGN_SERVICE_FALLBACK_PRICE = 3000;

const HOME_STYLES = [
  { id: "modern", label: "Modern" },
  { id: "traditional", label: "Traditional" },
  { id: "craftsman", label: "Craftsman" },
  { id: "other", label: "Other" },
] as const;

const BUDGET_RANGES = [
  { id: "under_500k", label: "Under $500K" },
  { id: "500k_750k", label: "$500K – $750K" },
  { id: "750k_1m", label: "$750K – $1M" },
  { id: "1m_1_5m", label: "$1M – $1.5M" },
  { id: "1_5m_plus", label: "$1.5M+" },
] as const;

const FormSchema = z.object({
  dealId: z.string().uuid({ message: "Select a property" }),
  home_style: z.enum(["modern", "traditional", "craftsman", "other"]),
  home_style_other: z.string().trim().max(120).optional(),
  bedrooms: z.coerce.number().int().min(1, "At least 1").max(10, "Max 10"),
  bathrooms: z.coerce.number().min(1, "At least 1").max(10, "Max 10"),
  must_haves: z.string().trim().max(1000).optional(),
  budget_range: z.enum(["under_500k", "500k_750k", "750k_1m", "1m_1_5m", "1_5m_plus"]),
});

type DealMini = {
  id: string;
  address: string | null;
  lot_size_sf: number | null;
  max_buildable_sf: number | null;
  zoning_code: string | null;
  subject_program: unknown;
  feasibility_data: unknown;
};

export function RequestDesignDialog({
  open,
  onOpenChange,
  dealId,
  allowPropertyPicker = false,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  dealId?: string | null;
  allowPropertyPicker?: boolean;
}) {
  const qc = useQueryClient();
  const [submitting, setSubmitting] = useState(false);
  const [selectedDealId, setSelectedDealId] = useState<string>(dealId ?? "");
  const [style, setStyle] = useState<typeof HOME_STYLES[number]["id"]>("modern");
  const [styleOther, setStyleOther] = useState("");
  const [bedrooms, setBedrooms] = useState("3");
  const [bathrooms, setBathrooms] = useState("2");
  const [mustHaves, setMustHaves] = useState("");
  const [budgetRange, setBudgetRange] = useState<typeof BUDGET_RANGES[number]["id"]>("750k_1m");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [checkoutSession, setCheckoutSession] = useState<StripeCheckoutSession | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  useEffect(() => {
    if (dealId) setSelectedDealId(dealId);
  }, [dealId]);

  // Reset when closed
  useEffect(() => {
    if (!open) {
      setErrors({});
      setSubmitting(false);
    }
  }, [open]);

  // Look up the chosen deal — needed to auto-attach feasibility
  const { data: deal } = useQuery({
    queryKey: ["design-request", "deal", selectedDealId],
    enabled: !!selectedDealId,
    queryFn: async (): Promise<DealMini | null> => {
      const { data, error } = await supabase
        .from("deals")
        .select("id, address, lot_size_sf, max_buildable_sf, zoning_code, subject_program, feasibility_data")
        .eq("id", selectedDealId)
        .maybeSingle();
      if (error) throw error;
      return data as DealMini | null;
    },
  });

  // Property picker (only when no dealId given)
  const { data: deals = [] } = useQuery({
    queryKey: ["design-request", "my-deals"],
    enabled: allowPropertyPicker && open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deals")
        .select("id, address")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as { id: string; address: string }[];
    },
  });

  // Look up the Design Service so we use the live price
  const { data: designService } = useQuery({
    queryKey: ["design-service"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("services")
        .select("id, name, base_price")
        .ilike("name", "%Design Service%")
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data as { id: string; name: string; base_price: number } | null;
    },
  });

  const priceUsd = Number(designService?.base_price) || DESIGN_SERVICE_FALLBACK_PRICE;

  const onSubmit = async () => {
    const parsed = FormSchema.safeParse({
      dealId: selectedDealId,
      home_style: style,
      home_style_other: style === "other" ? styleOther : undefined,
      bedrooms,
      bathrooms,
      must_haves: mustHaves,
      budget_range: budgetRange,
    });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        errs[String(issue.path[0] ?? "_")] = issue.message;
      }
      setErrors(errs);
      return;
    }
    if (style === "other" && !styleOther.trim()) {
      setErrors({ home_style_other: "Tell us a bit about the style" });
      return;
    }
    if (!designService?.id) {
      toast.error("Design Service is not configured yet");
      return;
    }
    setSubmitting(true);
    const t = toast.loading("Creating your design request…");

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Please sign in");

      // 1) Upload inspiration photo (optional)
      let inspirationPath: string | null = null;
      if (photoFile) {
        const ext = photoFile.name.split(".").pop()?.toLowerCase() || "jpg";
        const path = `design-inspiration/${selectedDealId}/${user.id}/${Date.now()}.${ext}`;
        const up = await supabase.storage.from("deal-files").upload(path, photoFile, {
          cacheControl: "3600",
          upsert: false,
          contentType: photoFile.type || undefined,
        });
        if (up.error) throw new Error(`Photo upload failed: ${up.error.message}`);
        inspirationPath = path;
      }

      // 2) Snapshot feasibility data to attach to the order
      const fd = (deal?.feasibility_data ?? {}) as Record<string, unknown>;
      const envelope = (fd.max_buildable_envelope ?? {}) as Record<string, unknown>;
      const sp = (deal?.subject_program ?? {}) as Record<string, { value?: unknown }>;

      const attachedFeasibility = {
        lot_size_sf: deal?.lot_size_sf ?? null,
        max_buildable_sf: deal?.max_buildable_sf ?? (Number(envelope.max_buildable_sf) || null),
        zoning_code: deal?.zoning_code ?? null,
        finished_living_sf: sp?.finished_living_sf?.value ?? null,
        existing_bedrooms: sp?.bedrooms?.value ?? null,
        existing_bathrooms: sp?.bathrooms?.value ?? null,
      };

      const designRequest = {
        home_style: style === "other" ? styleOther.trim() : style,
        bedrooms: Number(bedrooms),
        bathrooms: Number(bathrooms),
        must_haves: mustHaves.trim() || null,
        budget_range: budgetRange,
        budget_range_label: BUDGET_RANGES.find((b) => b.id === budgetRange)?.label ?? budgetRange,
        inspiration_photo_path: inspirationPath,
      };

      // 3) Create order + Stripe embedded checkout via server function
      const returnUrl = `${window.location.origin}/deals/${selectedDealId}?checkout=success`;
      const res = await createOrderAndCheckout({
        data: {
          deal_id: selectedDealId,
          service_id: designService.id,
          amount: priceUsd,
          design_choice: "Custom Design Request",
          order_details: {
            kind: "design_request",
            design_request: designRequest,
            attached_feasibility: attachedFeasibility,
          },
          line_items: [
            { label: `${designService.name} — project management`, amount: priceUsd },
            { label: "Design cost (architect fees, billed after consult)", amount: 0 },
          ],
          return_url: returnUrl,
          environment: getStripeEnvironment(),
        },
      });
      if ("error" in res) throw new Error(res.error);

      toast.success("Complete payment to submit your request", { id: t });
      qc.invalidateQueries({ queryKey: ["orders"] });
      setCheckoutSession(res);
      setCheckoutOpen(true);
      setSubmitting(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create design request", { id: t });
      setSubmitting(false);
    }
  };

  const closeCheckout = (v: boolean) => {
    setCheckoutOpen(v);
    if (!v) {
      setCheckoutSession(null);
      qc.invalidateQueries({ queryKey: ["orders"] });
    }
  };

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center gap-2">
            <Sparkles className="size-4 text-amber-500" />
            Request a Design
          </DialogTitle>
          <DialogDescription>
            We'll pair you with an architect who'll turn your lot and your wish-list into permit-ready drawings.
            Your property's feasibility data is attached automatically.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 pt-2">
          {allowPropertyPicker && (
            <div className="space-y-1.5">
              <Label htmlFor="property">Property</Label>
              <Select value={selectedDealId} onValueChange={setSelectedDealId}>
                <SelectTrigger id="property">
                  <SelectValue placeholder="Pick a property" />
                </SelectTrigger>
                <SelectContent>
                  {deals.map((d) => (
                    <SelectItem key={d.id} value={d.id}>{d.address}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.dealId && <p className="text-xs text-destructive">{errors.dealId}</p>}
            </div>
          )}

          {selectedDealId && deal && (
            <div className="rounded-lg border border-amber-200/60 dark:border-amber-800/40 bg-amber-50/40 dark:bg-amber-950/10 px-3 py-2.5">
              <div className="text-[10px] font-mono uppercase tracking-widest text-amber-700 dark:text-amber-400">
                Attached automatically
              </div>
              <div className="text-xs text-foreground/85 mt-1 leading-relaxed">
                {deal.address ?? "Property"} ·{" "}
                {deal.lot_size_sf ? `${Number(deal.lot_size_sf).toLocaleString()} sf lot` : "lot size TBD"}
                {deal.max_buildable_sf ? ` · ${Number(deal.max_buildable_sf).toLocaleString()} sf buildable` : ""}
                {deal.zoning_code ? ` · zoning ${deal.zoning_code}` : ""}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label>Home style</Label>
            <RadioGroup
              value={style}
              onValueChange={(v) => setStyle(v as typeof style)}
              className="grid grid-cols-2 gap-2"
            >
              {HOME_STYLES.map((s) => (
                <label
                  key={s.id}
                  htmlFor={`style-${s.id}`}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 cursor-pointer transition ${
                    style === s.id ? "border-primary bg-primary/5" : "border-border hover:border-primary/40"
                  }`}
                >
                  <RadioGroupItem id={`style-${s.id}`} value={s.id} />
                  <span className="text-sm">{s.label}</span>
                </label>
              ))}
            </RadioGroup>
            {style === "other" && (
              <Input
                placeholder="Describe the style you have in mind"
                value={styleOther}
                onChange={(e) => setStyleOther(e.target.value)}
                maxLength={120}
              />
            )}
            {errors.home_style_other && <p className="text-xs text-destructive">{errors.home_style_other}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="beds">Bedrooms</Label>
              <Input
                id="beds"
                type="number"
                min={1}
                max={10}
                value={bedrooms}
                onChange={(e) => setBedrooms(e.target.value)}
              />
              {errors.bedrooms && <p className="text-xs text-destructive">{errors.bedrooms}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="baths">Bathrooms</Label>
              <Input
                id="baths"
                type="number"
                min={1}
                max={10}
                step="0.5"
                value={bathrooms}
                onChange={(e) => setBathrooms(e.target.value)}
              />
              {errors.bathrooms && <p className="text-xs text-destructive">{errors.bathrooms}</p>}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="musts">Must-haves</Label>
            <Textarea
              id="musts"
              placeholder="Open kitchen, primary suite on the main floor, big windows in the back, two-car garage…"
              value={mustHaves}
              onChange={(e) => setMustHaves(e.target.value)}
              maxLength={1000}
              rows={3}
            />
            <div className="text-[10px] text-muted-foreground text-right">{mustHaves.length}/1000</div>
          </div>

          <div className="space-y-1.5">
            <Label>Inspiration photo (optional)</Label>
            {photoFile ? (
              <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2">
                <div className="text-sm truncate">{photoFile.name}</div>
                <button
                  type="button"
                  onClick={() => setPhotoFile(null)}
                  className="text-muted-foreground hover:text-destructive"
                  aria-label="Remove photo"
                >
                  <X className="size-4" />
                </button>
              </div>
            ) : (
              <label className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-border px-3 py-4 text-sm text-muted-foreground hover:border-primary/50 hover:text-foreground cursor-pointer transition">
                <Upload className="size-4" />
                <span>Drop a photo or click to upload</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    if (f.size > 50 * 1024 * 1024) {
                      toast.error("Photo must be 50 MB or smaller");
                      return;
                    }
                    setPhotoFile(f);
                  }}
                />
              </label>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="budget">Budget range</Label>
            <Select value={budgetRange} onValueChange={(v) => setBudgetRange(v as typeof budgetRange)}>
              <SelectTrigger id="budget">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BUDGET_RANGES.map((b) => (
                  <SelectItem key={b.id} value={b.id}>{b.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="rounded-lg bg-muted/40 border border-border px-3 py-3 text-xs text-foreground/80 leading-relaxed">
            <div className="flex items-center justify-between">
              <span className="font-display font-bold text-sm text-foreground">Design Service fee</span>
              <span className="font-mono font-bold text-base text-foreground">
                ${priceUsd.toLocaleString()}
              </span>
            </div>
            <p className="mt-1 text-muted-foreground">
              Flat project-management fee. The architect's design cost is quoted after your first consult and billed separately. Test-mode checkout — no real card needed.
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={onSubmit} disabled={submitting || !selectedDealId}>
            {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
            {submitting ? "Creating…" : `Submit & Pay $${priceUsd.toLocaleString()}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <StripeCheckoutDialog
      session={checkoutSession}
      open={checkoutOpen}
      onOpenChange={closeCheckout}
      title="Complete your design request"
    />
    </>
  );
}
