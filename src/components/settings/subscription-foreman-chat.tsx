import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Send, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { foremanSubscriptionChat, MAX_RETENTION_QUESTIONS } from "@/lib/subscription.functions";
import { SAVE_OFFER } from "@/lib/subscription-plans";

type Turn = { role: "user" | "assistant"; text: string };

/**
 * Foreman-assisted cancel / downgrade. Foreman may make its case up to five
 * times; after that the confirm button unlocks no matter what it says.
 */
export function SubscriptionForemanChat({
  intent,
  currentPlan,
  targetPlan,
  quoteSummary,
  confirmLabel,
  onConfirm,
  onAcceptOffer,
  onClose,
}: {
  intent: "cancel" | "downgrade";
  currentPlan: string;
  targetPlan: string | null;
  quoteSummary: string;
  confirmLabel: string;
  onConfirm: (reason: string) => Promise<void> | void;
  onAcceptOffer: () => Promise<void> | void;
  onClose: () => void;
}) {
  const chat = useServerFn(foremanSubscriptionChat);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [offered, setOffered] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const started = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);

  const asked = turns.filter((t) => t.role === "assistant").length;

  async function send(history: Turn[]) {
    setBusy(true);
    try {
      const res = await chat({
        data: { intent, currentPlan, targetPlan, quoteSummary, messages: history },
      });
      setTurns([...history, { role: "assistant", text: res.reply }]);
      if (res.allowChange) setAllowed(true);
      if (res.offer === SAVE_OFFER.id) setOffered(true);
    } catch (e) {
      setTurns([
        ...history,
        {
          role: "assistant",
          text: `${e instanceof Error ? e.message : "Foreman is unavailable right now."} You can still confirm your change below.`,
        },
      ]);
      setAllowed(true);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void send([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [turns, busy]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    void send([...turns, { role: "user", text }]);
  }

  const lastReason = [...turns].reverse().find((t) => t.role === "user")?.text ?? "";

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-background/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg bg-card border border-border rounded-2xl shadow-xl flex flex-col max-h-[85vh]">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="size-9 grid place-items-center rounded-xl bg-primary/10 text-primary shrink-0">
              <Sparkles className="size-4" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm">
                {intent === "cancel" ? "Cancel your plan" : "Change your plan"}
              </div>
              <p className="text-xs text-muted-foreground truncate">
                Foreman is here to help before you decide.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div ref={scroller} className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {turns.map((t, i) => (
            <div
              key={i}
              className={`text-sm leading-relaxed rounded-2xl px-4 py-2.5 max-w-[85%] ${
                t.role === "user"
                  ? "ml-auto bg-primary text-primary-foreground"
                  : "bg-muted/50 text-foreground"
              }`}
            >
              {t.text}
            </div>
          ))}
          {busy && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Foreman is typing…
            </div>
          )}

          {offered && (
            <div className="rounded-2xl border border-accent-amber/40 bg-accent-amber/10 p-4">
              <div className="font-display font-bold text-sm">{SAVE_OFFER.label}</div>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{SAVE_OFFER.blurb}</p>
              <button
                onClick={async () => {
                  setConfirming(true);
                  try {
                    await onAcceptOffer();
                    toast.success(`${SAVE_OFFER.label} applied to your account.`);
                    onClose();
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not apply the offer.");
                  } finally {
                    setConfirming(false);
                  }
                }}
                disabled={confirming}
                className="mt-3 px-4 py-2 rounded-lg bg-accent-amber text-background text-xs font-display font-bold uppercase tracking-wider disabled:opacity-60"
              >
                Keep my plan with 30% off
              </button>
            </div>
          )}
        </div>

        <form onSubmit={submit} className="px-5 py-3 border-t border-border/60 flex items-center gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Tell Foreman what's going on…"
            className="flex-1 bg-background border border-border rounded-lg px-3 py-2 text-sm outline-none focus:border-primary/50"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="p-2.5 rounded-lg bg-primary text-primary-foreground disabled:opacity-40"
            aria-label="Send"
          >
            <Send className="size-4" />
          </button>
        </form>

        <div className="px-5 py-4 border-t border-border/60 bg-muted/20 rounded-b-2xl">
          <p className="text-xs text-muted-foreground leading-relaxed">{quoteSummary}</p>
          <div className="flex items-center justify-between gap-3 mt-3 flex-wrap">
            <button onClick={onClose} className="text-xs font-medium text-muted-foreground hover:text-foreground">
              Never mind, keep everything
            </button>
            <button
              disabled={!allowed || confirming}
              onClick={async () => {
                setConfirming(true);
                try {
                  await onConfirm(lastReason);
                  onClose();
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Could not complete the change.");
                } finally {
                  setConfirming(false);
                }
              }}
              className="px-4 py-2.5 rounded-lg bg-foreground text-background text-xs font-display font-bold uppercase tracking-wider disabled:opacity-40"
            >
              {confirming ? "Working…" : confirmLabel}
            </button>
          </div>
          {!allowed && (
            <p className="text-[11px] text-muted-foreground mt-2">
              Answer Foreman, or ask again — this unlocks after {MAX_RETENTION_QUESTIONS - asked} more{" "}
              {MAX_RETENTION_QUESTIONS - asked === 1 ? "reply" : "replies"} at the latest.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
