import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowDown, Check, Download, FolderCheck, PenLine, ShieldCheck } from "lucide-react";
import {
  buildOwnersRepAgreement,
  money,
  ownersRepQuote,
  type AgreementSection,
} from "@/lib/owners-rep-agreement";
import {
  finalizeOwnersRepAgreement,
  signOwnersRepAgreement,
  type SignedAgreement,
} from "@/lib/owners-rep.functions";
import type { OwnersRepTier } from "@/components/owners-rep-tiers";
import { buildOwnersRepAgreementPdf, type ExhibitAProject } from "@/lib/owners-rep-pdf";
import { supabase } from "@/integrations/supabase/client";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  OWNERS_REP_FOLDER_NAME,
  storeOwnersRepContractInFolder,
} from "@/lib/owners-rep-storage";


type InitialRecord = { sectionId: string; initials: string; at: string };

export function OwnersRepAgreementDialog({
  open,
  onOpenChange,
  tier,
  constructionCost,
  dealId,
  serviceId,
  propertyAddress,
  clientName,
  companyName,
  onSigned,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  tier: OwnersRepTier | null;
  constructionCost: number;
  dealId?: string | null;
  serviceId?: string | null;
  propertyAddress?: string | null;
  clientName?: string | null;
  companyName?: string | null;
  onSigned: (agreement: SignedAgreement) => void;
}) {
  const quote = useMemo(
    () => (tier ? ownersRepQuote(tier.id, constructionCost) : null),
    [tier, constructionCost],
  );
  const sections = useMemo<AgreementSection[]>(
    () =>
      quote
        ? buildOwnersRepAgreement({
            quote,
            clientName: clientName ?? null,
            companyName: companyName ?? null,
            propertyAddress: propertyAddress ?? null,
          })
        : [],
    [quote, clientName, companyName, propertyAddress],
  );

  const [page, setPage] = useState(0);
  const [initials, setInitials] = useState<Record<string, InitialRecord>>({});
  const [savedInitials, setSavedInitials] = useState("");
  const [initialInput, setInitialInput] = useState("");
  const [readToEnd, setReadToEnd] = useState<Record<string, boolean>>({});
  const [signedName, setSignedName] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hasDrawing, setHasDrawing] = useState(false);
  const [exhibitsReviewed, setExhibitsReviewed] = useState(false);

  // Option to store contract in Document Vault
  const [storeInFolder, setStoreInFolder] = useState(true);

  // Fetch all deals belonging to this owner so Exhibit A can list them dynamically
  const { data: ownerDeals } = useQuery({
    queryKey: ["owner-deals-for-exhibit-a"],
    queryFn: async () => {
      const { data: userAuth } = await supabase.auth.getUser();
      const uid = userAuth?.user?.id;
      if (!uid) return [];
      const { data } = await supabase
        .from("deals")
        .select("id, address, apn, lifecycle, status, strategy")
        .eq("owner_id", uid)
        .order("created_at", { ascending: true });
      return data ?? [];
    },
    enabled: open,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (open) {
      setPage(0);
      setInitials({});
      setInitialInput(savedInitials || "");
      setReadToEnd({});
      setSignedName(clientName ?? "");
      setHasDrawing(false);
      setExhibitsReviewed(false);
      setStoreInFolder(true);
    }
  }, [open, clientName, savedInitials]);

  const section = sections[page];
  const isLast = page === sections.length - 1;

  // Reset scroll + initial box ONLY on page/section change (not when typing initials)
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
    if (section) {
      const existing = initials[section.id]?.initials;
      setInitialInput(existing || savedInitials || "");
    }
    // Explicitly omit initials & savedInitials to prevent scroll reset while typing
  }, [page, section]);

  // Robust scroll checking for short & scrollable sections alike
  const checkScrollState = () => {
    const el = scrollRef.current;
    if (!el || !section) return;
    const isUnscrollable = el.scrollHeight - el.clientHeight <= 36;
    const isScrolledToBottom = Math.ceil(el.scrollTop + el.clientHeight) >= el.scrollHeight - 50;
    if (isUnscrollable || isScrolledToBottom) {
      setReadToEnd((r) => (r[section.id] ? r : { ...r, [section.id]: true }));
    }
  };

  // IntersectionObserver on bottom sentinel for foolproof mobile and desktop scroll-end detection
  useEffect(() => {
    if (!open || !section) return;
    checkScrollState();

    const sentinel = sentinelRef.current;
    const container = scrollRef.current;
    if (!sentinel || !container) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setReadToEnd((r) => (r[section.id] ? r : { ...r, [section.id]: true }));
        }
      },
      {
        root: container,
        threshold: 0.05,
        rootMargin: "0px 0px 48px 0px", // Generous margin so mobile touch / slightly short scrolls trigger immediately
      },
    );

    observer.observe(sentinel);

    const t1 = setTimeout(checkScrollState, 60);
    const t2 = setTimeout(checkScrollState, 200);
    const t3 = setTimeout(checkScrollState, 450);

    return () => {
      observer.disconnect();
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [open, page, section]);

  const onScroll = () => {
    checkScrollState();
  };

  const scrollToBottom = () => {
    sentinelRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    if (section) {
      setReadToEnd((r) => ({ ...r, [section.id]: true }));
    }
  };

  /* ------- signature pad ------- */
  useEffect(() => {
    if (!isLast) return;
    const c = canvasRef.current;
    if (!c) return;
    const ratio = window.devicePixelRatio || 1;
    const rect = c.getBoundingClientRect();
    c.width = rect.width * ratio;
    c.height = rect.height * ratio;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#111827";
  }, [isLast]);

  const drawing = useRef(false);
  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const { x, y } = pos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
  };
  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const { x, y } = pos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
    setHasDrawing(true);
  };
  const endDraw = () => {
    drawing.current = false;
  };
  const clearSig = () => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (c && ctx) ctx.clearRect(0, 0, c.width, c.height);
    setHasDrawing(false);
  };

  const recordInitial = () => {
    if (!section) return false;
    const v = initialInput.trim().toUpperCase();
    if (v.length < 2) {
      toast.error("Enter at least two letters for your initials.");
      return false;
    }
    setSavedInitials(v);
    setInitials((m) => ({
      ...m,
      [section.id]: { sectionId: section.id, initials: v, at: new Date().toISOString() },
    }));
    return true;
  };

  const signMut = useMutation({
    mutationFn: async () => {
      if (!tier || !quote) throw new Error("No tier selected.");
      if (!exhibitsReviewed) throw new Error("Review and acknowledge Exhibits A and B before signing.");
      const c = canvasRef.current;
      if (!c || !hasDrawing) throw new Error("Please draw your signature.");
      const signatureDataUrl = c.toDataURL("image/png");
      const signedInitials = (
        initials[sections[sections.length - 1]!.id]?.initials ?? initialInput
      ).trim().toUpperCase();
      const signerName = signedName.trim();

      // 1. Submit signed contract to backend
      const agreement = await signOwnersRepAgreement({
        data: {
          tier: tier.id,
          constructionCost: quote.constructionCost,
          dealId: dealId ?? null,
          serviceId: serviceId ?? null,
          propertyAddress: propertyAddress ?? null,
          clientName: clientName ?? null,
          companyName: companyName ?? null,
          signedName: signerName,
          signedInitials: signedInitials,
          signatureDataUrl: signatureDataUrl,
          initials: Object.values(initials),
        },
      });

      // 2. Generate and store official branded PDF against the account
      let wasStoredInFolder = false;
      let finalizedAgreement: SignedAgreement;
      try {
        const pdfRes = await buildOwnersRepAgreementPdf(
          sections,
          quote,
          propertyAddress ?? null,
          {
            name: signerName,
            initials: signedInitials,
            signatureDataUrl: signatureDataUrl,
            signedAt: agreement.signed_at || new Date().toISOString(),
          },
          {
            clientName: clientName ?? signerName,
            companyName: companyName ?? null,
            // Map the owner's real deals into ExhibitAProject rows for Exhibit A.
            // For the deal being signed, show actual construction cost from the quote.
            // For all other deals, show the quote construction cost or targeted budget.
            projects: ownerDeals && ownerDeals.length > 0
              ? ownerDeals.map<ExhibitAProject>((d, i) => {
                  const tierPct = quote.tier.pct < 1
                    ? (quote.tier.pct * 100).toFixed(1)
                    : String(quote.tier.pct);
                  const isCurrentDeal = d.id === dealId;
                  const costStr = isCurrentDeal && quote.constructionCost
                    ? `$${Math.round(quote.constructionCost).toLocaleString("en-US")}`
                    : quote.constructionCost
                      ? `$${Math.round(quote.constructionCost).toLocaleString("en-US")}`
                      : "Targeted Budget";
                  return {
                    num: String(i + 1),
                    project: d.address.split(",")[0] ?? d.address,
                    address: [
                      d.address,
                      d.apn ? `APN: ${d.apn}` : "",
                    ].filter(Boolean).join(" — "),
                    stage: d.lifecycle ?? d.status ?? "In Progress",
                    cost: costStr,
                    tier: `${quote.tier.tierLabel} (${tierPct}%)`,
                  };
                })
              : propertyAddress
                ? [{
                    num: "1",
                    project: propertyAddress.split(",")[0] || propertyAddress,
                    address: propertyAddress,
                    stage: "In Progress",
                    cost: quote.constructionCost
                      ? `$${Math.round(quote.constructionCost).toLocaleString("en-US")}`
                      : "$500,000 (Target Budget)",
                    tier: `${quote.tier.tierLabel} (${quote.tier.pct < 1 ? (quote.tier.pct * 100).toFixed(1) : quote.tier.pct}%)`,
                  }]
                : [{
                    num: "1",
                    project: companyName || clientName || "Primary Project Engagement",
                    address: "Address to be scheduled upon kickoff",
                    stage: "Underwriting / In Progress",
                    cost: quote.constructionCost
                      ? `$${Math.round(quote.constructionCost).toLocaleString("en-US")}`
                      : "$500,000 (Target Budget)",
                    tier: `${quote.tier.tierLabel} (${quote.tier.pct < 1 ? (quote.tier.pct * 100).toFixed(1) : quote.tier.pct}%)`,
                  }],
          },
        );

        const pdfBlob = pdfRes.getBlob();

        // 3. If storage option is enabled, file directly into "Owner's Representative" folder in this module
        if (storeInFolder) {
          const { data: userAuth } = await supabase.auth.getUser();
          const uid = userAuth?.user?.id || "user";
          await storeOwnersRepContractInFolder({
            dealId: dealId ?? null,
            ownerId: uid,
            agreementId: agreement.id,
            tierLabel: quote.tier.tierLabel,
            pdfBlob,
            signerName,
          });
          wasStoredInFolder = true;
        } else {
          // Default backup upload
          const { data: userAuth } = await supabase.auth.getUser();
          const ownerId = userAuth?.user?.id;
          if (!ownerId) throw new Error("Could not identify the agreement owner for storage.");
          const storagePrefix = dealId ?? `module_${ownerId}`;
          const storagePath = `agreements/${storagePrefix}/${agreement.id}.pdf`;
          const { error: uploadError } = await supabase.storage.from("deal-files").upload(storagePath, pdfBlob, {
            contentType: "application/pdf",
            upsert: true,
          });
          if (uploadError) throw new Error(`Could not store the executed agreement PDF: ${uploadError.message}`);
        }

        // Mark the agreement signed only after its executed PDF is durably stored.
        finalizedAgreement = await finalizeOwnersRepAgreement({
          data: { agreementId: agreement.id },
        });

        // Trigger download of signed PDF for the customer
        pdfRes.download(
          `BuildOS-Owners-Rep-Agreement-${agreement.id.slice(0, 8)}-Executed.pdf`,
        );
      } catch (pdfErr) {
        console.warn("Could not save PDF to storage:", pdfErr);
        throw pdfErr instanceof Error ? pdfErr : new Error("Could not save the executed agreement PDF.");
      }

      return { agreement: finalizedAgreement, wasStoredInFolder };
    },
    onSuccess: ({ agreement, wasStoredInFolder }) => {
      toast.success("Agreement signed & recorded", {
        description: wasStoredInFolder
          ? `Stored in the "${OWNERS_REP_FOLDER_NAME}" folder in this module. Executed PDF downloaded.`
          : "Your signed agreement has been recorded and downloaded.",
      });
      onOpenChange(false);
      onSigned(agreement);
    },
    onError: (e: Error) => toast.error("Couldn't sign the agreement", { description: e.message }),
  });

  if (!tier || !quote || !section) return null;

  const initialedCount = Object.keys(initials).length;
  const pageInitialed = !!initials[section.id];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[92vh] h-[92vh] sm:h-auto sm:max-h-[88vh] flex flex-col overflow-hidden gap-3">
        <DialogHeader className="space-y-1 shrink-0">
          <DialogTitle className="font-display text-lg font-bold flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" />
            Owner's Representative Services Agreement
          </DialogTitle>
          <DialogDescription>
            {quote.tier.tierLabel} — {quote.tier.name} · Fee {money(quote.fee)} · {money(quote.dueAtSigning)} due at
            signing. Read each section and initial it to continue.
          </DialogDescription>
        </DialogHeader>

        {/* progress */}
        <div className="flex items-center gap-1.5 shrink-0">
          {sections.map((s, i) => (
            <div
              key={s.id}
              className={`h-1.5 flex-1 rounded-full ${
                initials[s.id] ? "bg-primary" : i === page ? "bg-primary/40" : "bg-muted"
              }`}
            />
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground -mt-1 shrink-0">
          Page {page + 1} of {sections.length} · {initialedCount}/{sections.length} initialed
        </p>

        {/* Scrollable contract content container */}
        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-5 space-y-3"
        >
          <h3 className="font-display font-bold text-base">{section.title}</h3>
          {section.body.map((p, i) => (
            <p key={i} className="text-sm leading-relaxed text-muted-foreground">
              {p}
            </p>
          ))}
          {section.bullets && (
            <ul className="space-y-1.5 pt-1">
              {section.bullets.map((b) => (
                <li key={b} className="flex gap-2 text-sm text-muted-foreground leading-relaxed">
                  <Check className="size-3.5 mt-0.5 shrink-0 text-primary" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          )}

          {isLast && (
            <div className="pt-4 space-y-4 border-t border-border mt-4">
              <div className="rounded-xl border border-border bg-muted/30 p-4 grid gap-1.5 sm:grid-cols-2">
                <Money label="Due at signing" value={money(quote.dueAtSigning)} />
                <Money label={`Monthly × ${quote.installments}`} value={money(quote.monthly)} />
                <Money label="Mobilization (25%)" value={money(quote.mobilization)} />
                <Money label="Onboarding (one-time)" value={money(quote.onboarding)} />
                <Money label="Total engagement fee" value={money(quote.fee)} />
              </div>

              <label className="flex items-start gap-3 rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm">
                <Checkbox checked={exhibitsReviewed} onCheckedChange={(checked) => setExhibitsReviewed(checked === true)} />
                <span>
                  I reviewed <strong>Exhibit A</strong> (project list and scope) and <strong>Exhibit B</strong> (selected tier and fee).
                  The selected tier is <strong>{quote.tier.tierLabel}</strong> at {quote.tier.pct < 1 ? (quote.tier.pct * 100).toFixed(1) : quote.tier.pct}%.
                </span>
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="orep-signed-name" className="text-xs font-display font-bold uppercase tracking-wider">
                    Full legal name
                  </Label>
                  <Input
                    id="orep-signed-name"
                    value={signedName}
                    onChange={(e) => setSignedName(e.target.value)}
                    placeholder="Jane Q. Builder"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-display font-bold uppercase tracking-wider">Signature</Label>
                  <div className="rounded-xl border border-border bg-background">
                    <canvas
                      ref={canvasRef}
                      className="w-full h-24 touch-none cursor-crosshair"
                      onPointerDown={startDraw}
                      onPointerMove={moveDraw}
                      onPointerUp={endDraw}
                      onPointerLeave={endDraw}
                    />
                  </div>
                  <button type="button" onClick={clearSig} className="text-[11px] text-muted-foreground underline">
                    Clear signature
                  </button>
                </div>
              </div>

              {/* Option to store contract in Owner's Representative folder in this module */}
              <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <FolderCheck className="size-4 text-primary shrink-0 mt-0.5" />
                    <div>
                      <div className="text-xs font-display font-bold text-foreground flex items-center gap-1.5">
                        Store contract in Owner's Representative folder
                        <span className="text-[10px] px-1.5 py-0.2 bg-primary/10 text-primary font-mono rounded">
                          Recommended
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed">
                        Filing your signed legal contract into the dedicated{" "}
                        <span className="font-semibold text-foreground">"{OWNERS_REP_FOLDER_NAME}"</span> folder
                        in this module gives you instant access to verified terms, download, and review anytime.
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={storeInFolder}
                    onCheckedChange={setStoreInFolder}
                    aria-label="Store in Owner's Representative folder"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Sentinel element to trigger IntersectionObserver when bottom is reached */}
          <div ref={sentinelRef} className="h-2 w-full shrink-0" aria-hidden="true" />
        </div>

        {/* initial bar */}
        <div className="rounded-2xl border border-border bg-muted/30 p-3 flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <PenLine className="size-4 text-primary shrink-0" />
            <span className="text-xs text-muted-foreground">
              {readToEnd[section.id]
                ? "Initial to confirm you've read this section."
                : "Scroll to the end of this section to initial."}
            </span>
            {!readToEnd[section.id] && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={scrollToBottom}
                className="h-6 text-[11px] gap-1 px-2 py-0 border-primary/30 text-primary hover:bg-primary/10 shrink-0"
              >
                <ArrowDown className="size-3" />
                Scroll down
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2 sm:ml-auto">
            <Input
              value={initialInput}
              onChange={(e) => {
                const val = e.target.value.slice(0, 4);
                setInitialInput(val);
                if (val.trim().length >= 2) setSavedInitials(val.trim().toUpperCase());
              }}
              disabled={!readToEnd[section.id]}
              placeholder="ABC"
              aria-label="Your initials"
              className="w-24 text-center font-mono uppercase"
            />
            {pageInitialed && <Check className="size-4 text-primary" />}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button variant="outline" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0}>
            Back
          </Button>
          <Button
            variant="ghost"
            onClick={async () => {
              const c = canvasRef.current;
              const sigData = hasDrawing && c ? c.toDataURL("image/png") : null;
              const signedData =
                sigData && signedName.trim()
                  ? {
                      name: signedName.trim(),
                      initials: (
                        initials[sections[sections.length - 1]?.id]?.initials ?? initialInput
                      ).trim().toUpperCase(),
                      signatureDataUrl: sigData,
                      signedAt: new Date().toISOString(),
                    }
                  : null;
              const res = await buildOwnersRepAgreementPdf(
                sections,
                quote,
                propertyAddress ?? null,
                signedData,
                {
                  clientName: signedName.trim() || clientName || null,
                  companyName: companyName ?? null,
                },
              );
              res.download();
            }}
          >
            <Download className="size-4" /> Download PDF
          </Button>
          <div className="ml-auto flex items-center gap-2">
            {!isLast ? (
              <Button
                onClick={() => {
                  if (recordInitial()) setPage((p) => p + 1);
                }}
                disabled={!readToEnd[section.id]}
              >
                Initial & continue
              </Button>
            ) : (
              <Button
                onClick={() => {
                  if (!recordInitial()) return;
                  if (!signedName.trim()) return toast.error("Enter your full legal name.");
                  if (!hasDrawing) return toast.error("Please draw your signature.");
                  signMut.mutate();
                }}
                disabled={!readToEnd[section.id] || !exhibitsReviewed || signMut.isPending}
              >
                {signMut.isPending ? "Signing…" : "Sign agreement"}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Money({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/50 pb-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-mono font-semibold text-sm text-foreground">{value}</span>
    </div>
  );
}

export async function downloadAgreementPdf(
  sections: AgreementSection[],
  quote: {
    tier: { tierLabel: string; name: string; pct: number };
    fee: number;
    mobilization: number;
    onboarding: number;
    monthly: number;
    installments: number;
    constructionCost: number;
    minimumApplied?: boolean;
  },
  propertyAddress: string | null,
  signed?: { name: string; initials: string; signatureDataUrl: string; signedAt: string } | null,
  options?: { clientName?: string | null; companyName?: string | null },
) {
  const res = await buildOwnersRepAgreementPdf(sections, quote, propertyAddress, signed, options);
  return res.download();
}

