import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import jsPDF from "jspdf";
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
import { Check, Download, PenLine, ShieldCheck } from "lucide-react";
import {
  buildOwnersRepAgreement,
  money,
  ownersRepQuote,
  type AgreementSection,
} from "@/lib/owners-rep-agreement";
import { signOwnersRepAgreement, type SignedAgreement } from "@/lib/owners-rep.functions";
import type { OwnersRepTier } from "@/components/owners-rep-tiers";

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
  const [initialInput, setInitialInput] = useState("");
  const [readToEnd, setReadToEnd] = useState<Record<string, boolean>>({});
  const [signedName, setSignedName] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hasDrawing, setHasDrawing] = useState(false);

  useEffect(() => {
    if (open) {
      setPage(0);
      setInitials({});
      setInitialInput("");
      setReadToEnd({});
      setSignedName(clientName ?? "");
      setHasDrawing(false);
    }
  }, [open, clientName]);

  const section = sections[page];
  const isLast = page === sections.length - 1;

  // Reset scroll + initial box on page change.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
    if (section) setInitialInput(initials[section.id]?.initials ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  // A short section may not scroll at all — treat it as read.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !section) return;
    if (el.scrollHeight - el.clientHeight < 24) {
      setReadToEnd((r) => (r[section.id] ? r : { ...r, [section.id]: true }));
    }
  }, [page, section, sections]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el || !section) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) {
      setReadToEnd((r) => (r[section.id] ? r : { ...r, [section.id]: true }));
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
    setInitials((m) => ({
      ...m,
      [section.id]: { sectionId: section.id, initials: v, at: new Date().toISOString() },
    }));
    return true;
  };

  const signMut = useMutation({
    mutationFn: async () => {
      if (!tier || !quote) throw new Error("No tier selected.");
      const c = canvasRef.current;
      if (!c || !hasDrawing) throw new Error("Please draw your signature.");
      return signOwnersRepAgreement({
        data: {
          tier: tier.id,
          constructionCost: quote.constructionCost,
          dealId: dealId ?? null,
          serviceId: serviceId ?? null,
          propertyAddress: propertyAddress ?? null,
          clientName: clientName ?? null,
          companyName: companyName ?? null,
          signedName: signedName.trim(),
          signedInitials: (initials[sections[sections.length - 1]!.id]?.initials ?? "").trim(),
          signatureDataUrl: c.toDataURL("image/png"),
          initials: Object.values(initials),
        },
      });
    },
    onSuccess: (agreement) => {
      toast.success("Agreement signed", { description: "You can now place your Owner's Rep order." });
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
      <DialogContent className="max-w-3xl max-h-[92vh] flex flex-col gap-4">
        <DialogHeader className="space-y-1">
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
        <div className="flex items-center gap-1.5">
          {sections.map((s, i) => (
            <div
              key={s.id}
              className={`h-1.5 flex-1 rounded-full ${
                initials[s.id] ? "bg-primary" : i === page ? "bg-primary/40" : "bg-muted"
              }`}
            />
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground -mt-2">
          Page {page + 1} of {sections.length} · {initialedCount}/{sections.length} initialed
        </p>

        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="flex-1 min-h-[240px] overflow-y-auto rounded-2xl border border-border bg-card p-5 space-y-3"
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
            </div>
          )}
        </div>

        {/* initial bar */}
        <div className="rounded-2xl border border-border bg-muted/30 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <PenLine className="size-4 text-primary shrink-0" />
            <span className="text-xs text-muted-foreground">
              {readToEnd[section.id]
                ? "Initial to confirm you've read this section."
                : "Scroll to the end of this section to initial."}
            </span>
          </div>
          <div className="flex items-center gap-2 sm:ml-auto">
            <Input
              value={initialInput}
              onChange={(e) => setInitialInput(e.target.value.slice(0, 4))}
              disabled={!readToEnd[section.id]}
              placeholder="ABC"
              aria-label="Your initials"
              className="w-24 text-center font-mono uppercase"
            />
            {pageInitialed && <Check className="size-4 text-primary" />}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0}>
            Back
          </Button>
          <Button variant="ghost" onClick={() => downloadAgreementPdf(sections, quote, propertyAddress ?? null)}>
            <Download className="size-4" /> PDF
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
                disabled={!readToEnd[section.id] || signMut.isPending}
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

export function downloadAgreementPdf(
  sections: AgreementSection[],
  quote: { tier: { tierLabel: string; name: string }; fee: number },
  propertyAddress: string | null,
  signed?: { name: string; initials: string; signatureDataUrl: string; signedAt: string } | null,
) {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const m = 56;
  let y = m;

  const footer = () => {
    doc.setFontSize(8);
    doc.setTextColor(140);
    doc.text("Underwritten on BuildOS. · Owner's Representative Services Agreement", m, H - 24);
  };
  const newPage = () => {
    footer();
    doc.addPage();
    y = m;
  };
  const need = (h: number) => {
    if (y + h > H - 56) newPage();
  };

  doc.setTextColor(20);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.text("BuildOS", m, y);
  y += 22;
  doc.setFontSize(14);
  doc.text("Owner's Representative Services Agreement", m, y);
  y += 18;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(90);
  doc.text(`${quote.tier.tierLabel} — ${quote.tier.name}`, m, y);
  y += 14;
  if (propertyAddress) {
    doc.text(propertyAddress, m, y);
    y += 14;
  }
  y += 10;

  for (const s of sections) {
    need(40);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(20);
    doc.text(s.title, m, y);
    y += 16;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(70);
    for (const p of s.body) {
      const lines = doc.splitTextToSize(p, W - m * 2) as string[];
      need(lines.length * 13 + 6);
      doc.text(lines, m, y);
      y += lines.length * 13 + 6;
    }
    for (const b of s.bullets ?? []) {
      const lines = doc.splitTextToSize(`•  ${b}`, W - m * 2 - 10) as string[];
      need(lines.length * 13 + 3);
      doc.text(lines, m + 10, y);
      y += lines.length * 13 + 3;
    }
    y += 10;
  }

  if (signed) {
    need(120);
    doc.setDrawColor(200);
    doc.line(m, y, W - m, y);
    y += 18;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(20);
    doc.text("Executed", m, y);
    y += 16;
    try {
      doc.addImage(signed.signatureDataUrl, "PNG", m, y, 180, 54);
    } catch {
      /* signature image unavailable */
    }
    y += 62;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(70);
    doc.text(`${signed.name} · initials ${signed.initials}`, m, y);
    y += 13;
    doc.text(`Signed ${new Date(signed.signedAt).toLocaleString()}`, m, y);
  }

  footer();
  doc.save("BuildOS-Owners-Rep-Agreement.pdf");
}
