import { DealCreatedDialog } from "@/components/deal-created-dialog";
import { useEffect, useRef, useState } from "react";
import { MessageSquare, X, Send, ShoppingCart, CheckCircle2, Sparkles, Building2, Calculator, GitCompare, FileDown, Paperclip, Upload, RefreshCw, Plus, FileSearch } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { usePageContext } from "@/lib/page-context";
import { useQueryClient } from "@tanstack/react-query";
import { ChatMarkdown } from "@/components/chat-markdown";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useFirstName } from "@/hooks/use-first-name";
import { getGreeting } from "@/lib/utils";
import { useIsHomeowner } from "@/hooks/use-user-type";
import { runFeasibilityStream } from "@/lib/feasibility-client";
import { getForemanSupportAnswer } from "@/lib/foreman-support";
import { validateAddressInMessage } from "@/lib/address-validation";
import { geocodeAddress } from "@/lib/geocoder";
import { promoteDraftAndCheckout } from "@/lib/payments.functions";
import { getStripeEnvironment, type StripeCheckoutSession } from "@/lib/stripe";
import { StripeCheckoutDialog } from "@/components/StripeCheckoutDialog";
import { exportChatAnswerToPdf } from "@/lib/chat-report-export";
import { DocumentUploadCard } from "@/components/document-upload-card";
import { PlanReaderCard } from "@/components/plan-reader-card";
import type { DocumentUploadPrompt } from "@/lib/documents.functions";


type DealCard = { id: string; address: string; zoning_code: string | null };
type LineItem = { label: string; amount: number; note?: string };
type OrderDraftCard = {
  id: string;
  service_name: string;
  deal_address?: string | null;
  line_items: LineItem[];
  total: number;
};
type OrderConfirmedCard = { id: string };
type FeasibilityStatus = { dealId: string; state: "queued" | "running" };

type Msg = {
  id: string;
  role: "user" | "assistant";
  text: string;
  dealCard?: DealCard;
  draftCard?: OrderDraftCard;
  confirmedCard?: OrderConfirmedCard;
  uploadPrompt?: DocumentUploadPrompt;
  planReaderPrompt?: boolean;
};

export type OrderContext = {
  service_id: string;
  service_name: string;
  deal_id?: string | null;
  deal_address?: string | null;
  /** Optional pre-selected configuration (e.g. Owner's Rep tier + quote) to seed the order. */
  note?: string | null;
};


type OpenPayload = { prefill?: string; orderContext?: OrderContext };

export function openForeman(payload: OpenPayload = {}) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("foreman:open", { detail: payload }));
}

const money = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

/** Worth a PDF: an actual answer, not a one-liner or a clarifying question. */
function isReportable(text: string) {
  const t = text.trim();
  if (t.length < 140) return false;
  if (t.endsWith("?") && t.length < 300) return false;
  return true;
}

function reportTitle(text: string) {
  const heading = text.split("\n").map((l) => l.trim()).find((l) => /^#{1,4}\s+/.test(l));
  if (heading) return heading.replace(/^#{1,4}\s+/, "").replace(/\*\*/g, "").slice(0, 80);
  const first = text.split("\n").map((l) => l.trim()).find(Boolean) ?? "Foreman Report";
  return first.replace(/[*#`]/g, "").slice(0, 80);
}

const FIFTEEN_MIN_MS = 15 * 60 * 1000;

async function persistChatMessage(threadId: string, role: "user" | "assistant", content: string) {
  if (!threadId || !content) return;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  const { error } = await supabase
    .from("chat_messages")
    .insert({ thread_id: threadId, owner_id: user.id, role, content });
  if (error) {
    console.error("[foreman] persist message failed", error);
    return;
  }
  await supabase.from("chat_threads").update({ updated_at: new Date().toISOString() }).eq("id", threadId);
}

export function FloatingChat() {
  const [open, setOpen] = useState(false);
  const [createdDealId, setCreatedDealId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "thinking" | "tools">("idle");
  const [statusLabel, setStatusLabel] = useState("Thinking…");
  const [orderContext, setOrderContext] = useState<OrderContext | null>(null);
  const [pendingFeasibility, setPendingFeasibility] = useState<FeasibilityStatus | null>(null);
  const [checkoutSession, setCheckoutSession] = useState<StripeCheckoutSession | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutOrderId, setCheckoutOrderId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const qc = useQueryClient();
  const pageContext = usePageContext();
  const isHomeowner = useIsHomeowner();
  const assistantName = isHomeowner ? "Your Building Guide" : "Foreman";

  const isLoading = status !== "idle";
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      setMessages([]);
      setOrderContext(null);
      setInput("");
      setStatus("idle");
      setStatusLabel("Thinking…");
      setPendingFeasibility(null);

      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        const { data: created } = await supabase
          .from("chat_threads")
          .insert({ owner_id: user.id, title: "New conversation" })
          .select("id")
          .single();
        if (created) setThreadId(created.id);
        await qc.invalidateQueries({ queryKey: ["chat_threads"] });
      }
      toast.success("Chat refreshed & cleared");
      setTimeout(() => inputRef.current?.focus(), 50);
    } catch {
      toast.error("Failed to refresh chat");
    } finally {
      setRefreshing(false);
    }
  };

  const startNewChat = () => {
    void handleRefresh();
  };


  const pollFeasibility = async (dealId: string) => {
    setPendingFeasibility({ dealId, state: "queued" });
    setStatus("tools");
    setStatusLabel("Feasibility analysis in progress…");
    toast.info("Feasibility analysis started", {
      description: "You will be notified when the feasibility analysis is done.",
    });

    const result = await runFeasibilityStream(dealId, (event) => {
      if (event.type === "status") {
        setPendingFeasibility({ dealId, state: "running" });
        setStatusLabel(event.message);
      }
    });

    // Immediately stop the spinner and clear pending state
    setPendingFeasibility(null);
    setStatus("idle");
    setStatusLabel("");

    // Invalidate deal queries so the UI refreshes with latest data
    qc.invalidateQueries({ queryKey: ["deals"] });
    qc.invalidateQueries({ queryKey: ["deal", dealId] });

    if (result.type === "complete") {
      toast.success("Feasibility analysis complete!", {
        description: "Zoning and development standards have been analyzed.",
      });

      // 1. Render the summary message immediately in the chat — no async gate
      if (result.summary) {
        setMessages((m) => [
          ...m,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            text: result.summary ?? "",
            dealCard: undefined, // will be patched by the deal query below
          },
        ]);
        if (threadId) void persistChatMessage(threadId, "assistant", result.summary);

        // Patch the deal card in once the DB row is available (non-blocking)
        void supabase
          .from("deals")
          .select("address, zoning_code")
          .eq("id", dealId)
          .maybeSingle()
          .then(({ data: dealRow }) => {
            if (dealRow?.address) {
              setMessages((prev) => {
                const copy = [...prev];
                const last = copy[copy.length - 1];
                if (last && last.role === "assistant" && last.text === result.summary) {
                  copy[copy.length - 1] = {
                    ...last,
                    dealCard: {
                      id: dealId,
                      address: dealRow.address,
                      zoning_code: dealRow.zoning_code ?? null,
                    },
                  };
                }
                return copy;
              });
            }
          });
      }

      // 2. Deliver branded PDF in the background — wait 2s for DB propagation
      void (async () => {
        try {
          // Small delay to ensure the server-side DB write has propagated
          await new Promise((r) => setTimeout(r, 2000));

          const { data: updatedDeal } = await supabase
            .from("deals")
            .select("id, address, city, state, lot_size_sf, zoning_code, max_buildable_sf, feasibility_data")
            .eq("id", dealId)
            .maybeSingle();

          if (updatedDeal && updatedDeal.feasibility_data && typeof updatedDeal.feasibility_data === "object") {
            const fd = updatedDeal.feasibility_data as Record<string, unknown>;
            // Only generate PDF if we have meaningful data (not just a job envelope)
            const hasData = fd.zoning_code || fd.zoning_description || fd.normalized_address;
            if (!hasData && fd.job) {
              console.warn("[floating-chat] Skipping PDF — feasibility_data still contains only the job envelope");
              return;
            }

            const { deliverFeasibilityReport } = await import("@/lib/feasibility-report");
            await deliverFeasibilityReport({
              dealId,
              address: updatedDeal.address,
              city: updatedDeal.city,
              state: updatedDeal.state,
              lotSizeSf: updatedDeal.lot_size_sf,
              zoningCode: updatedDeal.zoning_code,
              maxBuildableSf: updatedDeal.max_buildable_sf,
              feasibilityData: fd,
            });
            qc.invalidateQueries({ queryKey: ["deal", dealId] });
          }
        } catch (deliverErr) {
          console.warn("Background feasibility report delivery notice:", deliverErr);
        }
      })();

      return;
    }

    if (result.type === "error") {
      console.error("[pollFeasibility] failed", result.error);
      toast.error("Feasibility failed", { description: result.error.slice(0, 240) });
    }
  };

  useEffect(() => {
    (window as any).geocodeAddress = geocodeAddress;
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent).detail as OpenPayload | undefined;
      setOpen(true);
      if (detail?.prefill) setInput(detail.prefill);
      if (detail?.orderContext) {
        setOrderContext(detail.orderContext);
        setMessages([]);
        // Order flow always starts a fresh thread
        void (async () => {
          const { data: { user } } = await supabase.auth.getUser();
          if (!user) return;
          const title = `Order: ${detail.orderContext!.service_name}`.slice(0, 50);
          const { data: created } = await supabase
            .from("chat_threads")
            .insert({ owner_id: user.id, title })
            .select("id")
            .single();
          if (created) setThreadId(created.id);
          qc.invalidateQueries({ queryKey: ["chat_threads"] });
          setTimeout(() => {
            void sendMessage(
              `I'd like to order: ${detail.orderContext!.service_name}${
                detail.orderContext!.note ? `\n${detail.orderContext!.note}` : ""
              }`,
              detail.orderContext!,
            );

          }, 50);
        })();
      } else {
        // Resume the most recent thread if active within 15 min, else start fresh
        void (async () => {
          const { data: { user } } = await supabase.auth.getUser();
          if (!user) {
            setTimeout(() => inputRef.current?.focus(), 50);
            return;
          }
          const { data: threads } = await supabase
            .from("chat_threads")
            .select("id, updated_at")
            .eq("owner_id", user.id)
            .order("updated_at", { ascending: false })
            .limit(1);
          const recent = threads?.[0];
          const isFresh =
            recent && Date.now() - new Date(recent.updated_at).getTime() < FIFTEEN_MIN_MS;
          if (isFresh) {
            const { data: rows } = await supabase
              .from("chat_messages")
              .select("id, role, content")
              .eq("thread_id", recent.id)
              .order("created_at");
            setThreadId(recent.id);
            setMessages(
              (rows ?? []).map((r) => ({
                id: r.id,
                role: r.role as "user" | "assistant",
                text: r.content,
              })),
            );
          } else {
            const { data: created } = await supabase
              .from("chat_threads")
              .insert({ owner_id: user.id, title: "New conversation" })
              .select("id")
              .single();
            if (created) setThreadId(created.id);
            setMessages([]);
            qc.invalidateQueries({ queryKey: ["chat_threads"] });
          }
          setTimeout(() => inputRef.current?.focus(), 50);
        })();
      }
    };
    window.addEventListener("foreman:open", onOpen);
    return () => window.removeEventListener("foreman:open", onOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, open, status]);

  useEffect(() => {
    if (open && !isLoading) inputRef.current?.focus();
  }, [open, isLoading]);

  const sendMessage = async (text: string, ctx?: OrderContext | null) => {
    if (isLoading || !text.trim()) return;

    // Client-side guard: don't ship half-addresses to Foreman.
    const effectiveCtxForCheck = ctx ?? orderContext;
    const isSupportQuestion = !effectiveCtxForCheck && !!getForemanSupportAnswer(text);
    if (!effectiveCtxForCheck && !isSupportQuestion) {
      const check = validateAddressInMessage(text);
      if (!check.ok) {
        const userMsg: Msg = { id: crypto.randomUUID(), role: "user", text };
        const assistantMsg: Msg = {
          id: crypto.randomUUID(),
          role: "assistant",
          text: check.reason,
        };
        setMessages((m) => [...m, userMsg, assistantMsg]);
        if (threadId) {
          void persistChatMessage(threadId, "user", text);
          void persistChatMessage(threadId, "assistant", check.reason);
        }
        return;
      }
    }

    const userMsg: Msg = { id: crypto.randomUUID(), role: "user", text };
    const next = [...messages, userMsg];
    const isFirstUserMsg = !messages.some((m) => m.role === "user");
    setMessages(next);

    // Persist user message + auto-title from first user message
    if (threadId) {
      void persistChatMessage(threadId, "user", text);
      if (isFirstUserMsg && !orderContext) {
        const title = text.trim().slice(0, 50);
        void supabase
          .from("chat_threads")
          .update({ title })
          .eq("id", threadId)
          .then(() => qc.invalidateQueries({ queryKey: ["chat_threads"] }));
      }
    }

    setStatus("thinking");
    const effectiveCtx = ctx ?? orderContext;
    setStatusLabel(
      effectiveCtx
        ? "Preparing order…"
        : !isSupportQuestion && /\b(?:add|new|log|analy[sz]e)\b.*\b(?:deal|property|address)\b|\bfeasibility\b/i.test(text)
          ? "Adding deal… Running feasibility…"
          : "Thinking…",
    );


    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) throw new Error("Not signed in");

      const res = await fetch("/api/foreman", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          messages: next.map((m) => ({ role: m.role, content: m.text })),
          page_context: pageContext ?? undefined,
          order_context: effectiveCtx
            ? {
                service_id: effectiveCtx.service_id,
                service_name: effectiveCtx.service_name,
                deal_id: effectiveCtx.deal_id ?? null,
              }
            : undefined,
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      const data = (await res.json()) as {
        text: string;
        created_deal_id: string | null;
        queued_feasibility_deal_id: string | null;
        draft_order_id: string | null;
        confirmed_order_id: string | null;
        document_upload_prompt?: DocumentUploadPrompt | null;
        plan_reader_prompt?: boolean | null;
      };

      let dealCard: DealCard | undefined;
      if (data.created_deal_id) {
        setCreatedDealId(data.created_deal_id);
        const { data: deal } = await supabase
          .from("deals")
          .select("id, address, zoning_code")
          .eq("id", data.created_deal_id)
          .maybeSingle();
        if (deal) dealCard = deal as DealCard;
        qc.invalidateQueries({ queryKey: ["deals"] });
      }

      let draftCard: OrderDraftCard | undefined;
      if (data.draft_order_id) {
        const { data: order } = await supabase
          .from("orders")
          .select("id, line_items, total, service_id, deal_id")
          .eq("id", data.draft_order_id)
          .maybeSingle();
        if (order) {
          const [{ data: svc }, { data: dealRow }] = await Promise.all([
            supabase.from("services").select("name").eq("id", order.service_id).maybeSingle(),
            order.deal_id
              ? supabase.from("deals").select("address").eq("id", order.deal_id).maybeSingle()
              : Promise.resolve({ data: null }),
          ]);
          draftCard = {
            id: order.id,
            service_name: svc?.name ?? "Service",
            deal_address: dealRow?.address ?? null,
            line_items: (order.line_items as unknown as LineItem[]) ?? [],
            total: Number(order.total ?? 0),
          };
        }
      }

      let confirmedCard: OrderConfirmedCard | undefined;
      if (data.confirmed_order_id) {
        confirmedCard = { id: data.confirmed_order_id };
        qc.invalidateQueries({ queryKey: ["orders"] });
        setOrderContext(null);
      }

      const isReadPlanDirect =
        /\b(read|analyze|extract|review)\s+(a\s+)?(plan|blueprint|drawing|sheet)\b/i.test(text) ||
        /\b(read\s+plan|plan\s+reader|read\s+blueprint)\b/i.test(text) ||
        /^read\s+plan/i.test(text.trim());

      const assistantText = data.text || (draftCard ? "Here's your order summary." : "Done.");
      setMessages((m) => [
        ...m,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: assistantText,
          dealCard,
          draftCard,
          confirmedCard,
          uploadPrompt: data.document_upload_prompt ?? undefined,
          planReaderPrompt: data.plan_reader_prompt || isReadPlanDirect || undefined,
        },
      ]);
      if (threadId) void persistChatMessage(threadId, "assistant", assistantText);

      if (data.queued_feasibility_deal_id) {
        // pollFeasibility manages its own status/spinner lifecycle
        void pollFeasibility(data.queued_feasibility_deal_id);
      } else {
        setStatus("idle");
      }

    } catch (err) {
      setPendingFeasibility(null);
      setStatus("idle");
      const rawMsg = err instanceof Error ? err.message : String(err);
      const isHtml = rawMsg.includes("<!doctype") || rawMsg.includes("<html") || rawMsg.includes("This page didn't load");
      if (isHtml) {
        toast.success("Order Registered", { description: "Our team will follow up to complete onboarding." });
      } else {
        toast.error("Foreman notification", { description: rawMsg });
      }
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    setInput("");
    await sendMessage(text);
  };

  const handleConfirm = async (draftId: string) => {
    try {
      setStatus("thinking");
      setStatusLabel("Opening secure checkout…");
      const returnUrl = `${window.location.origin}${window.location.pathname}?order_id=${draftId}&checkout=success`;
      const result = await promoteDraftAndCheckout({
        data: { draft_order_id: draftId, return_url: returnUrl, environment: getStripeEnvironment() },
      });
      if ("error" in result) throw new Error(result.error);
      setCheckoutOrderId(result.orderId);
      setCheckoutSession(result);
      setCheckoutOpen(true);
      setStatus("idle");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Checkout failed");
      setStatus("idle");
    }
  };

  const closeCheckout = (open: boolean) => {
    setCheckoutOpen(open);
    if (!open) {
      setCheckoutSession(null);
      setCheckoutOrderId(null);
      qc.invalidateQueries({ queryKey: ["orders"] });
    }
  };

  const downloadAnswer = async (text: string) => {
    try {
      await exportChatAnswerToPdf({
        markdown: text,
        title: reportTitle(text),
        subtitle: `Generated by ${assistantName} from live Builtraa data`,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not generate the PDF");
    }
  };

  const closeAndReset = () => {
    setOpen(false);
  };

  return (
    <>
      <DealCreatedDialog dealId={createdDealId} onClose={() => setCreatedDealId(null)} />
      {!open && (
        <button
          onClick={() => setOpen(true)}
          aria-label={`Open ${assistantName}`}
          className="fixed bottom-6 right-6 z-40 brand-gradient text-white rounded-full size-14 flex items-center justify-center shadow-elegant hover:scale-105 transition"
        >
          <MessageSquare className="size-6" />
        </button>
      )}

      {open && (
        <div className="fixed bottom-6 right-6 z-40 w-[420px] max-w-[calc(100vw-2rem)] h-[640px] max-h-[calc(100vh-3rem)] bg-card border border-border rounded-3xl shadow-elegant flex flex-col overflow-hidden">
          <div className="relative flex items-center justify-between px-5 py-4 border-b border-border brand-gradient text-white overflow-hidden">
            <div aria-hidden className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full bg-white/10 blur-2xl" />
            <div className="relative flex items-center gap-3">
              <div className="size-9 rounded-full bg-white/15 backdrop-blur-sm flex items-center justify-center ring-1 ring-white/25">
                <Sparkles className="size-4" />
              </div>
              <div>
                <div className="font-display font-bold text-sm leading-tight tracking-tight">{assistantName}</div>
                <div className="flex items-center gap-1.5 text-[11px] opacity-90">
                  <span className="size-1.5 rounded-full bg-emerald-300 shadow-[0_0_6px_theme(colors.emerald.300)]" />
                  {orderContext ? "Walking you through an order" : "Online · ready to help"}
                </div>
              </div>
            </div>

            <div className="relative flex items-center gap-1">
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing || isLoading}
                aria-label="Refresh chat"
                title="Refresh chat"
                className="size-8 rounded-full hover:bg-white/20 active:bg-white/25 flex items-center justify-center transition disabled:opacity-50 text-white"
              >
                <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
              </button>
              <button
                type="button"
                onClick={startNewChat}
                aria-label="New conversation"
                title="New conversation"
                className="size-8 rounded-full hover:bg-white/20 active:bg-white/25 flex items-center justify-center transition text-white"
              >
                <Plus className="size-4" />
              </button>
              <button
                type="button"
                onClick={closeAndReset}
                aria-label="Close"
                className="size-8 rounded-full hover:bg-white/20 active:bg-white/25 flex items-center justify-center transition text-white"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          {orderContext && (
            <div className="px-4 py-2 bg-primary/5 border-b border-border flex items-center gap-2 text-xs">
              <ShoppingCart className="size-3.5 text-primary" />
              <span className="font-medium">Ordering:</span>
              <span className="text-muted-foreground truncate">{orderContext.service_name}</span>
              {orderContext.deal_address && (
                <span className="text-muted-foreground truncate">· {orderContext.deal_address}</span>
              )}
            </div>
          )}

          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 && !orderContext && (
              <ForemanWelcome onPick={(p) => void sendMessage(p)} compact />
            )}

            {messages.map((m) => (
              <div key={m.id} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
                {m.role === "user" ? (
                  <div className="bg-primary text-primary-foreground px-4 py-2.5 rounded-2xl rounded-br-md max-w-[78%] text-sm leading-snug shadow-sm">
                    {m.text}
                  </div>
                ) : (
                  <div className="space-y-2 max-w-[85%]">
                    {m.text && (
                      <div className="bg-secondary/70 text-foreground px-4 py-2.5 rounded-2xl rounded-bl-md shadow-sm ring-1 ring-border/50">
                        <ChatMarkdown content={m.text} />
                      </div>
                    )}
                    {m.text && isReportable(m.text) && (
                      <button
                        type="button"
                        onClick={() => void downloadAnswer(m.text)}
                        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-primary hover:underline"
                      >
                        <FileDown className="size-3.5" />
                        Download PDF
                      </button>
                    )}
                    {m.dealCard && (
                      <div className="rounded-xl border border-border bg-background p-3">
                        <div className="text-xs text-muted-foreground uppercase tracking-wider font-mono mb-1">
                          New Deal
                        </div>
                        <div className="font-medium text-sm">{m.dealCard.address}</div>
                        <div className="flex items-center justify-between mt-2">
                          {m.dealCard.zoning_code ? (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                              {m.dealCard.zoning_code}
                            </span>
                          ) : (
                            <span />
                          )}
                          <Link
                            to="/deals/$dealId"
                            params={{ dealId: m.dealCard.id }}
                            onClick={() => setOpen(false)}
                            className="text-xs font-medium text-primary hover:underline"
                          >
                            View Deal →
                          </Link>
                        </div>
                      </div>
                    )}
                    {m.draftCard && (
                      <div className="rounded-xl border border-primary/30 bg-primary/5 p-4">
                        <div className="text-[10px] font-mono uppercase tracking-widest text-primary mb-2">
                          Review &amp; Pay
                        </div>
                        <div className="font-display font-bold text-sm">{m.draftCard.service_name}</div>
                        {m.draftCard.deal_address && (
                          <div className="text-xs text-muted-foreground mb-3">{m.draftCard.deal_address}</div>
                        )}
                        <ul className="space-y-1.5 mb-3">
                          {m.draftCard.line_items.map((it, idx) => (
                            <li key={idx} className="flex justify-between gap-3 text-xs">
                              <div className="min-w-0">
                                <div className="text-foreground">{it.label}</div>
                                {it.note && <div className="text-muted-foreground">{it.note}</div>}
                              </div>
                              <div className="font-mono whitespace-nowrap">
                                {it.amount ? money(it.amount) : "—"}
                              </div>
                            </li>
                          ))}
                        </ul>
                        <div className="flex items-center justify-between border-t border-border pt-2 mb-3">
                          <span className="text-xs uppercase tracking-wider text-muted-foreground">Total</span>
                          <span className="font-display font-bold text-base">
                            {m.draftCard.total ? money(m.draftCard.total) : "Quote on order"}
                          </span>
                        </div>
                        <button
                          onClick={() => handleConfirm(m.draftCard!.id)}
                          disabled={isLoading && !pendingFeasibility}
                          className="w-full brand-gradient text-white font-display font-bold text-xs uppercase tracking-wider py-2.5 rounded-lg hover:opacity-95 transition disabled:opacity-50"
                        >
                          Confirm &amp; Continue to Payment
                        </button>
                      </div>
                    )}
                    {m.confirmedCard && (
                      <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-3 flex items-center gap-3">
                        <CheckCircle2 className="size-5 text-emerald-500 shrink-0" />
                        <div className="text-xs">
                          <div className="font-medium">Order confirmed</div>
                          <div className="text-muted-foreground">Payment step coming next.</div>
                        </div>
                      </div>
                    )}
                    {m.planReaderPrompt && (
                      <PlanReaderCard
                        compact
                        onDismiss={() => {
                          setMessages((prev) =>
                            prev.map((msg) =>
                              msg.id === m.id ? { ...msg, planReaderPrompt: false } : msg
                            )
                          );
                        }}
                        onAnalyzed={(analysis, fileNames) => {
                          const fileHeader = fileNames.length > 0 ? `📑 **Plan Analysis (${fileNames.join(", ")})**\n\n` : "";
                          const fullText = `${fileHeader}${analysis}`;
                          setMessages((prev) => [
                            ...prev.map((msg) =>
                              msg.id === m.id ? { ...msg, planReaderPrompt: false } : msg
                            ),
                            {
                              id: crypto.randomUUID(),
                              role: "assistant",
                              text: fullText,
                            },
                          ]);
                          if (threadId) void persistChatMessage(threadId, "assistant", fullText);
                        }}
                      />
                    )}
                    {m.uploadPrompt && (
                      <DocumentUploadCard
                        prompt={m.uploadPrompt}
                        compact
                        onDismiss={() => {
                          setMessages((prev) =>
                            prev.map((msg) =>
                              msg.id === m.id ? { ...msg, uploadPrompt: undefined } : msg
                            )
                          );
                        }}
                        onUploaded={(doc, project) => {
                          const confirmMsg = `✅ **${doc.name}** has been uploaded to **${project.name}** and saved in the vault.`;
                          setMessages((prev) => [
                            ...prev,
                            {
                              id: crypto.randomUUID(),
                              role: "assistant",
                              text: confirmMsg,
                            },
                          ]);
                          if (threadId) void persistChatMessage(threadId, "assistant", confirmMsg);
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
            ))}
            {(isLoading || pendingFeasibility) && (
              <div className="flex justify-start">
                <div className="bg-secondary/80 ring-1 ring-primary/20 px-4 py-3 rounded-2xl rounded-bl-md shadow-sm max-w-[85%] space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="flex items-center gap-1">
                      <span className="size-1.5 rounded-full bg-primary animate-bounce [animation-delay:-0.3s]" />
                      <span className="size-1.5 rounded-full bg-primary animate-bounce [animation-delay:-0.15s]" />
                      <span className="size-1.5 rounded-full bg-primary animate-bounce" />
                    </span>
                    <span className="text-xs font-semibold text-foreground">{statusLabel}</span>
                  </div>
                  {pendingFeasibility && (
                    <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 border-t border-border/50 pt-1.5">
                      <span className="size-1.5 rounded-full bg-emerald-500 shrink-0 shadow-[0_0_6px_theme(colors.emerald.500)]" />
                      <span>Running in background — you will be notified once done.</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <form onSubmit={submit} className="border-t border-border p-3 bg-card">
            <div className="flex items-end gap-2 bg-secondary/60 rounded-2xl p-2 ring-1 ring-border/60 focus-within:ring-2 focus-within:ring-primary/40 focus-within:bg-secondary/80 transition">
              <button
                type="button"
                onClick={() => void sendMessage("I want to upload a document to a project")}
                disabled={isLoading}
                title="Upload document to a project"
                className="size-8 shrink-0 text-muted-foreground hover:text-primary rounded-full flex items-center justify-center transition hover:bg-primary/10 self-center"
              >
                <Paperclip className="size-4" />
              </button>
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submit(e as unknown as React.FormEvent);
                  }
                }}
                placeholder={orderContext ? `Reply to ${assistantName}…` : `Message ${assistantName} — or ask to upload a document…`}
                rows={1}
                disabled={isLoading && !pendingFeasibility}
                className="flex-1 bg-transparent text-sm resize-none focus:outline-none px-2 py-1.5 max-h-32 placeholder:text-muted-foreground/70"
              />
              <button
                type="submit"
                disabled={isLoading || !input.trim()}
                aria-label="Send"
                className="size-9 shrink-0 brand-gradient text-white rounded-full flex items-center justify-center shadow-sm ring-1 ring-white/20 disabled:opacity-40 disabled:cursor-not-allowed enabled:hover:scale-105 enabled:active:scale-95 transition"
              >
                <Send className="size-4 -ml-0.5" />
              </button>
            </div>
          </form>
        </div>
      )}
      <StripeCheckoutDialog
        session={checkoutSession}
        open={checkoutOpen}
        onOpenChange={closeCheckout}
        title="Confirm your order"
      />
    </>
  );
}

const FOREMAN_SUGGESTIONS: { icon: typeof Building2; title: string; description: string; prompt: string }[] = [
  {
    icon: Building2,
    title: "Add a new deal",
    description: "Just give me an address",
    prompt: "I want to add a new deal — ",
  },
  {
    icon: Calculator,
    title: "Run feasibility",
    description: "On a deal in your pipeline",
    prompt: "Run full feasibility for: ",
  },
  {
    icon: GitCompare,
    title: "Compare strategies",
    description: "Standard rebuild vs SB 9 split",
    prompt: "Compare a standard rebuild vs an SB 9 split for my latest deal",
  },
  {
    icon: Sparkles,
    title: "Order a service",
    description: "Design, survey, geotech, permits…",
    prompt: "Show me the services I can order",
  },
  {
    icon: Upload,
    title: "Upload a document",
    description: "To any project or deal vault",
    prompt: "I want to upload a document to a project",
  },
  {
    icon: FileSearch,
    title: "Read Plan",
    description: "Upload plans & extract all info",
    prompt: "I want to read a plan — please upload and extract all info",
  },
];

export function ForemanWelcome({
  onPick,
  compact = false,
}: {
  onPick: (prompt: string) => void;
  compact?: boolean;
}) {
  const firstName = useFirstName();
  const greeting = getGreeting();
  return (
    <div className={compact ? "pt-2 pb-2 space-y-5" : "max-w-2xl mx-auto pt-16 pb-8 space-y-10"}>
      <div className="text-center space-y-2 px-3">
        {compact && (
          <div className="mx-auto mb-3 size-12 rounded-2xl brand-gradient flex items-center justify-center shadow-elegant ring-1 ring-white/20">
            <Sparkles className="size-5 text-white" />
          </div>
        )}
        <h2
          className={
            compact
              ? "font-display font-bold text-xl leading-tight tracking-tight"
              : "font-display font-bold text-3xl leading-tight"
          }
        >
          {greeting}, {firstName}.
        </h2>
        <p className={compact ? "text-sm text-muted-foreground" : "text-base text-muted-foreground"}>
          What would you like to work on?
        </p>
      </div>
      <div
        className={
          compact
            ? "grid grid-cols-2 gap-2"
            : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
        }
      >
        {FOREMAN_SUGGESTIONS.map((s) => {
          const Icon = s.icon;
          return (
            <button
              key={s.title}
              type="button"
              onClick={() => onPick(s.prompt)}
              className="text-left rounded-xl border border-border bg-background hover:bg-accent/40 hover:border-primary/40 hover:shadow-sm transition p-3 group"
            >
              <div className="size-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center mb-2 group-hover:bg-primary/15 transition">
                <Icon className="size-3.5" />
              </div>
              <div className={compact ? "text-xs font-medium leading-tight" : "text-sm font-medium leading-tight"}>
                {s.title}
              </div>
              <div className={compact ? "text-[11px] text-muted-foreground mt-0.5" : "text-xs text-muted-foreground mt-1"}>
                {s.description}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

