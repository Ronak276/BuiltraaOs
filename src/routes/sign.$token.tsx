import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, useEffect } from "react";
import { toast } from "sonner";
import { getSignatureRequestByToken, submitSignature } from "@/lib/estimate-extras.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { formatUSD, formatDateTimeUS } from "@/lib/formatters";

export const Route = createFileRoute("/sign/$token")({
  component: SignPage,
  notFoundComponent: () => (
    <div className="min-h-screen flex items-center justify-center p-8">
      <p className="text-muted-foreground">This signing link is invalid or has expired.</p>
    </div>
  ),
  errorComponent: () => (
    <div className="min-h-screen flex items-center justify-center p-8">
      <p className="text-muted-foreground">We couldn't load this signing link. It may have been revoked.</p>
    </div>
  ),
});

function SignPage() {
  const { token } = Route.useParams();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["sign", token],
    queryFn: () => getSignatureRequestByToken({ data: { token } }),
    retry: false,
  });

  if (isLoading) return <div className="p-12 text-center text-muted-foreground">Loading…</div>;
  if (error) throw notFound();
  if (!data) return null;

  const { request, estimate, items } = data;

  const lineTotal = (i: { quantity: number; unit_cost: number; markup_pct: number | null }) =>
    Number(i.quantity) * Number(i.unit_cost) * (1 + Number(i.markup_pct ?? 0) / 100);
  const subtotal = items.reduce((s, i) => s + lineTotal(i as never), 0);
  const tax = subtotal * (Number(estimate?.tax_pct ?? 0) / 100);
  const margin = (subtotal + tax) * (Number(estimate?.margin_pct ?? 0) / 100);
  const total = subtotal + tax + margin;

  const groups = new Map<string, typeof items>();
  for (const it of items) {
    const k = (it.category_name as string) ?? (it.category as string) ?? "Items";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(it);
  }

  const alreadyDone = request.status === "signed" || request.status === "declined";
  const isInternal = request.recipient_kind === "internal";

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-4xl mx-auto p-6 md:p-10 space-y-8">
        <header className="space-y-1">
          <p className="text-xs uppercase tracking-widest text-muted-foreground">
            {isInternal ? "Internal approval" : "Estimate review"}
          </p>
          <h1 className="text-3xl font-bold">{estimate?.name ?? "Estimate"}</h1>
          <p className="text-sm text-muted-foreground">
            For {request.recipient_name} &lt;{request.recipient_email}&gt;
          </p>
        </header>

        {request.message && (
          <div className="bg-muted/50 border border-border rounded p-4 whitespace-pre-wrap text-sm">
            {request.message}
          </div>
        )}

        <section className="space-y-6">
          {Array.from(groups.entries()).map(([name, list]) => (
            <div key={name} className="border border-border rounded">
              <div className="px-4 py-2 bg-muted/40 font-semibold text-sm uppercase tracking-wide">{name}</div>
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className="text-left px-4 py-2">Description</th>
                    <th className="text-right px-4 py-2 w-20">Qty</th>
                    <th className="text-left px-4 py-2 w-16">Unit</th>
                    <th className="text-right px-4 py-2 w-28">Unit Cost</th>
                    <th className="text-right px-4 py-2 w-28">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {list.map((it, i) => (
                    <tr key={i} className="align-top">
                      <td className="px-4 py-2">
                        <div className="font-medium">{it.description}</div>
                        {it.details && <div className="text-xs text-muted-foreground mt-1 whitespace-pre-wrap">{it.details}</div>}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{Number(it.quantity)}</td>
                      <td className="px-4 py-2">{it.unit}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatUSD(Number(it.unit_cost), { decimals: 2 })}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatUSD(lineTotal(it as never), { decimals: 2 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>

        <section className="bg-muted/30 border border-border rounded p-4 space-y-1 text-sm">
          <Row label="Subtotal" value={subtotal} />
          <Row label={`Tax (${estimate?.tax_pct ?? 0}%)`} value={tax} />
          <Row label={`Margin (${estimate?.margin_pct ?? 0}%)`} value={margin} />
          <div className="h-px bg-border my-2" />
          <Row label="TOTAL" value={total} bold />
        </section>

        {(() => {
          const draws = (estimate as { draw_schedule?: unknown } | null)?.draw_schedule as
            | { draws?: Array<{ name: string; milestone: string; percent: number; amount: number; description: string }> }
            | null
            | undefined;
          if (!draws?.draws?.length) return null;
          return (
            <section className="space-y-2">
              <h2 className="font-semibold text-lg">Payment draw schedule</h2>
              <div className="border border-border rounded divide-y divide-border">
                {draws.draws.map((d, i) => (
                  <div key={i} className="p-3 flex justify-between items-start gap-4 text-sm">
                    <div>
                      <div className="font-medium">{d.name} <span className="text-muted-foreground">— {d.milestone}</span></div>
                      <div className="text-xs text-muted-foreground">{d.description}</div>
                    </div>
                    <div className="text-right tabular-nums whitespace-nowrap">
                      <div className="font-semibold">{formatUSD(Number(d.amount), { decimals: 0 })}</div>
                      <div className="text-xs text-muted-foreground">{d.percent}%</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })()}


        {estimate?.terms_and_conditions && (
          <section className="space-y-2">
            <h2 className="font-semibold text-lg">Terms &amp; conditions</h2>
            <div className="border border-border rounded p-4 text-sm whitespace-pre-wrap">{estimate.terms_and_conditions}</div>
          </section>
        )}

        {alreadyDone ? (
          <section className="border border-border rounded p-6 text-center bg-muted/30">
            <p className="text-lg font-semibold">
              {request.status === "signed" ? "Thank you — this has been signed." : "This request was declined."}
            </p>
            {request.signed_name && (
              <p className="text-sm text-muted-foreground mt-2">
                Signed by {request.signed_name} on {formatDateTimeUS(request.signed_at)}
              </p>
            )}
          </section>
        ) : (
          <SignBlock
            token={token}
            isInternal={isInternal}
            defaultName={request.recipient_name}
            onDone={() => qc.invalidateQueries({ queryKey: ["sign", token] })}
          />
        )}
      </div>
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: number; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "font-bold text-lg" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums">{formatUSD(value, { decimals: 2 })}</span>
    </div>
  );
}

function SignBlock({
  token,
  isInternal,
  defaultName,
  onDone,
}: {
  token: string;
  isInternal: boolean;
  defaultName: string;
  onDone: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [notes, setNotes] = useState("");
  const [decision, setDecision] = useState<"approved" | "rejected">("approved");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const hasInk = useRef(false);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
  }, []);

  const start = (x: number, y: number) => {
    drawing.current = true;
    const ctx = canvasRef.current?.getContext("2d");
    ctx?.beginPath();
    ctx?.moveTo(x, y);
  };
  const move = (x: number, y: number) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    ctx?.lineTo(x, y);
    ctx?.stroke();
    hasInk.current = true;
  };
  const end = () => { drawing.current = false; };
  const clear = () => {
    const c = canvasRef.current; const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    hasInk.current = false;
  };

  const pos = (e: React.MouseEvent | React.TouchEvent) => {
    const c = canvasRef.current!;
    const rect = c.getBoundingClientRect();
    const p = "touches" in e ? e.touches[0] : e;
    return { x: (p.clientX - rect.left) * (c.width / rect.width), y: (p.clientY - rect.top) * (c.height / rect.height) };
  };

  const mut = useMutation({
    mutationFn: async () => {
      if (!hasInk.current) throw new Error("Please draw your signature.");
      if (!name.trim()) throw new Error("Type your full name.");
      const dataUrl = canvasRef.current!.toDataURL("image/png");
      return submitSignature({
        data: {
          token,
          signed_name: name.trim(),
          signature_data_url: dataUrl,
          decision: isInternal ? decision : undefined,
          decision_notes: notes.trim() || undefined,
        },
      });
    },
    onSuccess: () => { toast.success("Submitted. Thank you!"); onDone(); },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Submission failed"),
  });

  return (
    <section className="border border-border rounded p-6 space-y-4">
      <h2 className="font-semibold text-lg">
        {isInternal ? "Approve this estimate" : "Sign this estimate"}
      </h2>
      {isInternal && (
        <div className="flex gap-2 text-sm">
          {(["approved", "rejected"] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDecision(d)}
              className={`px-3 py-1.5 rounded border ${decision === d ? "border-foreground" : "border-border text-muted-foreground"}`}
            >
              {d === "approved" ? "Approve" : "Reject"}
            </button>
          ))}
        </div>
      )}
      <div className="space-y-1.5">
        <Label>Full legal name</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label>Signature</Label>
        <div className="border border-border rounded bg-white">
          <canvas
            ref={canvasRef}
            width={600}
            height={180}
            className="w-full touch-none rounded"
            onMouseDown={(e) => { const p = pos(e); start(p.x, p.y); }}
            onMouseMove={(e) => { const p = pos(e); move(p.x, p.y); }}
            onMouseUp={end}
            onMouseLeave={end}
            onTouchStart={(e) => { e.preventDefault(); const p = pos(e); start(p.x, p.y); }}
            onTouchMove={(e) => { e.preventDefault(); const p = pos(e); move(p.x, p.y); }}
            onTouchEnd={end}
          />
        </div>
        <button type="button" onClick={clear} className="text-xs text-muted-foreground underline">Clear</button>
      </div>
      <div className="space-y-1.5">
        <Label>Notes (optional)</Label>
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
      </div>
      <Button onClick={() => mut.mutate()} disabled={mut.isPending} className="w-full">
        {mut.isPending ? "Submitting…" : isInternal ? (decision === "approved" ? "Approve estimate" : "Submit rejection") : "Sign & submit"}
      </Button>
      <p className="text-xs text-muted-foreground">By signing, you agree the typed name and drawn signature represent your legal signature on this document.</p>
    </section>
  );
}
