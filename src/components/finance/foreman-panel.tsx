import { useState } from "react";
import { Sparkles, SendHorizonal } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { DEFAULT_PARAMS, type ReportParams } from "@/lib/finance/custom-report";
import type { FinanceScope } from "@/lib/finance/types";

const EXAMPLES = [
  "Financing costs across all projects this year",
  "Construction spend by vendor over $10k",
  "What did we pay each vendor last month",
];

/**
 * Ask Foreman. Foreman only picks the report parameters; the report itself is
 * assembled from platform records, so nothing in the result is estimated.
 */
export function ForemanPanel({
  scope,
  dealId,
  onParams,
}: {
  scope: FinanceScope;
  dealId: string | null;
  onParams: (params: ReportParams) => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const run = async (text: string) => {
    if (!text.trim()) return;
    setBusy(true);
    setNote(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const res = await fetch("/api/finance-report", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${session?.access_token ?? ""}`,
        },
        body: JSON.stringify({ prompt: text, scope, project: dealId }),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<ReportParams> & { error?: string; note?: string };
      if (!res.ok || json.error) throw new Error(json.error || "Foreman could not build that report");
      const params: ReportParams = {
        ...DEFAULT_PARAMS,
        ...json,
        categories: Array.isArray(json.categories) ? json.categories : [],
        vendors: Array.isArray(json.vendors) ? json.vendors : [],
      };
      setNote(json.note ?? null);
      onParams(params);
      setPrompt("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Foreman is unavailable right now");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold">Ask Foreman</h3>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Describe the report you want. Foreman builds it from what's already in Builtraa and never estimates a figure.
      </p>
      <Textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={3}
        placeholder="e.g. construction spend by vendor over $10k on Harriet St"
        className="mt-3"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void run(prompt);
        }}
      />
      <Button className="mt-2 w-full" onClick={() => void run(prompt)} disabled={busy}>
        <SendHorizonal className="mr-1.5 h-4 w-4" />
        {busy ? "Building…" : "Build report"}
      </Button>
      {note && <p className="mt-3 rounded-lg bg-muted/50 p-3 text-xs leading-relaxed">{note}</p>}
      <div className="mt-4 space-y-1.5">
        <div className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">Try</div>
        {EXAMPLES.map((e) => (
          <button
            key={e}
            onClick={() => void run(e)}
            disabled={busy}
            className="block w-full rounded-lg border px-3 py-2 text-left text-xs hover:bg-muted/50 disabled:opacity-50"
          >
            {e}
          </button>
        ))}
      </div>
    </div>
  );
}
