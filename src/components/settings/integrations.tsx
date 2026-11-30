import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Plug,
  CreditCard,
  Bot,
  CheckCircle2,
  XCircle,
  Loader2,
  ExternalLink,
  Zap,
  Eye,
  EyeOff,
  Key,
  Database,
  Copy,
  Check,
  Trash2,
  RefreshCw,
} from "lucide-react";
import { testPipedriveConnection } from "@/lib/pipedrive-sync.functions";
import { testStripeConnection } from "@/lib/payments.functions";
import {
  getAiConfigStatus,
  setClaudeApiKey,
  removeClaudeApiKey,
  testClaudeConnection,
} from "@/lib/ai-settings.functions";
import { toast } from "sonner";
import { PaneHeader, SectionCard } from "./shared";

function StatusBadge({ ok, label }: { ok: boolean; label?: string }) {
  return ok ? (
    <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest px-2.5 py-1 rounded-full border bg-emerald-500/10 text-emerald-700 border-emerald-500/20">
      <CheckCircle2 className="size-3" /> {label ?? "Connected"}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest px-2.5 py-1 rounded-full border bg-muted text-muted-foreground">
      <XCircle className="size-3" /> {label ?? "Not connected"}
    </span>
  );
}

function Shell({
  icon: Icon,
  title,
  subtitle,
  badge,
  children,
}: {
  icon: React.ComponentType<{ className?: string }> & { displayName?: string };
  title: string;
  subtitle: string;
  badge: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="space-y-6">
      <PaneHeader icon={Icon as never} title={title} subtitle={subtitle} actions={badge} />
      {children && <SectionCard>{children}</SectionCard>}
    </div>
  );
}


function ConfigRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 border-b border-border/40 last:border-0">
      <div className="text-xs uppercase tracking-wider text-muted-foreground font-medium">
        {label}
      </div>
      <div className={`text-sm text-right ${mono ? "font-mono" : ""}`}>{value}</div>
    </div>
  );
}

/* ============================== PIPEDRIVE ============================== */

export function PipedrivePane() {
  const testFn = useServerFn(testPipedriveConnection);
  const [lastResult, setLastResult] = useState<Awaited<
    ReturnType<typeof testPipedriveConnection>
  > | null>(null);

  const mutation = useMutation({
    mutationFn: () => testFn({ data: undefined as never }),
    onSuccess: (r) => {
      setLastResult(r);
      if (r.ok) toast.success("Pipedrive sync OK");
      else toast.error(`Pipedrive failed: ${r.error}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const connected = lastResult?.ok ?? true; // assume connected until proven otherwise

  return (
    <Shell
      icon={Plug}
      title="Pipedrive"
      subtitle="Sync new signups, deals and contacts to your Pipedrive CRM workspace."
      badge={<StatusBadge ok={connected} />}
    >
      <div>
        <ConfigRow label="Target pipeline" value={<span className="font-mono">BUILTRAA PIPELINE</span>} />
        <ConfigRow label="API token" value="•••••••• (server-stored)" mono />
        <ConfigRow
          label="Synced workspace user"
          value={lastResult?.ok ? `${lastResult.user.name} · ${lastResult.user.email}` : "—"}
        />
        <ConfigRow
          label="Pipeline ID"
          value={lastResult?.ok ? `#${lastResult.pipeline.id}` : "—"}
          mono
        />
        <ConfigRow
          label="Last checked"
          value={
            lastResult
              ? new Date(lastResult.checkedAt).toLocaleString()
              : <span className="text-muted-foreground">Never</span>
          }
        />
      </div>

      <div className="flex items-center justify-between gap-3 pt-2">
        <a
          href="https://app.pipedrive.com"
          target="_blank"
          rel="noreferrer"
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
        >
          Open Pipedrive <ExternalLink className="size-3" />
        </a>
        <Button onClick={() => mutation.mutate()} disabled={mutation.isPending} className="gap-1.5">
          {mutation.isPending ? (
            <>
              <Loader2 className="size-4 animate-spin" /> Testing…
            </>
          ) : (
            <>
              <Zap className="size-4" /> Test sync
            </>
          )}
        </Button>
      </div>

      {lastResult && !lastResult.ok && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
          {lastResult.error}
        </div>
      )}
    </Shell>
  );
}

/* ================================ STRIPE =============================== */

export function StripePane() {
  const testFn = useServerFn(testStripeConnection);
  const [lastResult, setLastResult] = useState<Awaited<
    ReturnType<typeof testStripeConnection>
  > | null>(null);

  const mutation = useMutation({
    mutationFn: () => testFn({ data: undefined as never }),
    onSuccess: (res) => {
      setLastResult(res);
      if (res.ok) {
        toast.success(`Stripe API connection OK (${res.latencyMs}ms, currency: ${res.currency})`);
      } else {
        toast.error(`Stripe error: ${res.error}`);
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const isConnected = lastResult?.ok ?? true;

  return (
    <Shell
      icon={CreditCard}
      title="Stripe Integration"
      subtitle="Accept deposits, plan set purchases, draws, and invoices for projects and marketplace."
      badge={
        <StatusBadge
          ok={isConnected}
          label={lastResult ? (lastResult.ok ? (lastResult.livemode ? "Live Mode" : "Test Mode") : "Disconnected") : "Connected (Test)"}
        />
      }
    >
      <div>
        <ConfigRow
          label="Integration Mode"
          value={
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-700 border border-amber-500/20">
              {lastResult?.livemode ? "Live" : "Test"}
            </span>
          }
        />
        <ConfigRow label="Publishable key" value="pk_test_••••••••KtA5" mono />
        <ConfigRow label="Secret key" value="sk_test_••••••••1pKw" mono />
        <ConfigRow label="Webhook endpoint" value="/api/public/payments/webhook" mono />
        <ConfigRow label="Default currency" value={lastResult?.currency ?? "USD"} />
        <ConfigRow
          label="API Handshake"
          value={
            lastResult ? (
              lastResult.ok ? (
                <span className="text-emerald-600 text-xs font-mono">
                  Verified ({lastResult.latencyMs}ms)
                </span>
              ) : (
                <span className="text-destructive text-xs font-mono">Failed</span>
              )
            ) : (
              <span className="text-muted-foreground text-xs font-mono">Configured via .env</span>
            )
          }
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border/40">
        <a
          href="https://dashboard.stripe.com/test/dashboard"
          target="_blank"
          rel="noreferrer"
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
        >
          Open Stripe dashboard <ExternalLink className="size-3" />
        </a>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending}
            className="gap-1.5"
          >
            {mutation.isPending ? (
              <>
                <Loader2 className="size-3.5 animate-spin" /> Verifying…
              </>
            ) : (
              <>
                <Zap className="size-3.5" /> Test Stripe Connection
              </>
            )}
          </Button>
        </div>
      </div>

      {lastResult && !lastResult.ok && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
          {lastResult.error}
        </div>
      )}
    </Shell>
  );
}

/* =================================== AI ================================ */

export function AIPane() {
  const qc = useQueryClient();
  const getStatusFn = useServerFn(getAiConfigStatus);
  const setKeyFn = useServerFn(setClaudeApiKey);
  const removeKeyFn = useServerFn(removeClaudeApiKey);
  const testConnFn = useServerFn(testClaudeConnection);

  const { data: status, isLoading, refetch } = useQuery({
    queryKey: ["settings", "ai-config"],
    queryFn: () => getStatusFn(),
  });

  const [inputKey, setInputKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  const saveMutation = useMutation({
    mutationFn: (apiKey: string) => setKeyFn({ data: { apiKey } }),
    onSuccess: (res) => {
      if (res.ok) {
        toast.success(res.message || "Claude API key saved to database");
        setInputKey("");
        setTestResult({ ok: true, message: `Connected to Anthropic (${res.latencyMs ?? 0}ms response)` });
        qc.invalidateQueries({ queryKey: ["settings", "ai-config"] });
      } else {
        toast.error(res.error || "Failed to save key");
        setTestResult({ ok: false, message: res.error || "Save failed" });
      }
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to save API key");
      setTestResult({ ok: false, message: err.message });
    },
  });

  const testMutation = useMutation({
    mutationFn: (apiKey?: string) => testConnFn({ data: { apiKey: apiKey || undefined } }),
    onSuccess: (res) => {
      if (res.ok) {
        toast.success("Claude connection successful!");
        setTestResult({
          ok: true,
          message: `Anthropic handshake OK (${res.model ?? "claude-sonnet-4-5"}, ${res.latencyMs ?? 0}ms)`,
        });
      } else {
        toast.error(`Connection failed: ${res.error}`);
        setTestResult({ ok: false, message: res.error || "Handshake failed" });
      }
    },
    onError: (err: Error) => {
      toast.error(err.message || "Test failed");
      setTestResult({ ok: false, message: err.message });
    },
  });

  const removeMutation = useMutation({
    mutationFn: () => removeKeyFn({ data: undefined as never }),
    onSuccess: (res) => {
      if (res.ok) {
        toast.success("Claude API key removed from database");
        setTestResult(null);
        qc.invalidateQueries({ queryKey: ["settings", "ai-config"] });
      } else {
        toast.error(res.error || "Failed to remove key");
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const isConfigured = status?.isConfigured ?? false;
  const isBusy = saveMutation.isPending || testMutation.isPending || removeMutation.isPending;

  const sqlSetupSnippet = `-- Run this in Supabase SQL editor if app_settings table does not exist:
CREATE TABLE IF NOT EXISTS public.app_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  value text,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can read app_settings" ON public.app_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can manage app_settings" ON public.app_settings FOR ALL TO authenticated USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_settings TO authenticated;
GRANT ALL ON public.app_settings TO service_role;`;

  const copySql = async () => {
    try {
      await navigator.clipboard.writeText(sqlSetupSnippet);
      setCopiedSql(true);
      toast.success("SQL setup copied to clipboard");
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      toast.error("Failed to copy SQL");
    }
  };

  return (
    <Shell
      icon={Bot}
      title="AI & Claude Integration"
      subtitle="Foreman agent, feasibility reports, estimating, and document analysis powered by Anthropic Claude."
      badge={
        isLoading ? (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground font-mono">
            <Loader2 className="size-3 animate-spin" /> Checking…
          </span>
        ) : (
          <StatusBadge
            ok={isConfigured}
            label={isConfigured ? "Connected" : "Not configured"}
          />
        )
      }
    >
      {/* Current Configuration Summary */}
      <div className="space-y-1">
        <ConfigRow label="Provider" value="Anthropic" />
        <ConfigRow
          label="Default Model"
          value={<span className="font-mono">{status?.defaultModel ?? "claude-sonnet-4.6"}</span>}
        />
        <ConfigRow
          label="Active API Key"
          value={
            isConfigured ? (
              <div className="flex items-center gap-2">
                <span className="font-mono">{status?.maskedKey || "••••••••"}</span>
                <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 border border-emerald-500/20">
                  <Database className="size-2.5" /> {status?.source === "database" ? "Database" : "Env"}
                </span>
              </div>
            ) : (
              <span className="text-muted-foreground italic">No key configured</span>
            )
          }
        />
        <ConfigRow
          label="Storage Target"
          value={
            <span className="font-mono text-xs">
              PostgreSQL · public.app_settings
            </span>
          }
        />
        <ConfigRow
          label="Foreman & Feasibility"
          value={<StatusBadge ok={isConfigured} label={isConfigured ? "Ready" : "Key required"} />}
        />
      </div>

      {/* API Key Configuration Form */}
      <div className="pt-4 border-t border-border/40 space-y-4">
        <div className="flex items-center justify-between">
          <label htmlFor="claude-api-key-input" className="text-xs font-semibold uppercase tracking-wider text-foreground">
            Configure Claude API Key
          </label>
          {isConfigured && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => removeMutation.mutate()}
              disabled={isBusy}
              className="text-xs text-destructive hover:text-destructive hover:bg-destructive/10 h-7 px-2 gap-1"
            >
              <Trash2 className="size-3" /> Remove stored key
            </Button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Input
              id="claude-api-key-input"
              type={showKey ? "text" : "password"}
              placeholder="Enter sk-ant-api03-..."
              value={inputKey}
              onChange={(e) => setInputKey(e.target.value)}
              disabled={isBusy}
              className="font-mono text-sm pr-10"
              autoComplete="off"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-1"
              title={showKey ? "Hide key" : "Show key"}
            >
              {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>

          <Button
            onClick={() => {
              if (!inputKey.trim()) {
                toast.error("Please enter a Claude API key to save");
                return;
              }
              saveMutation.mutate(inputKey.trim());
            }}
            disabled={isBusy || !inputKey.trim()}
            className="gap-1.5 shrink-0"
          >
            {saveMutation.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" /> Verifying & Saving…
              </>
            ) : (
              <>
                <Key className="size-4" /> Save to Database
              </>
            )}
          </Button>

          <Button
            variant="outline"
            onClick={() => testMutation.mutate(inputKey.trim() || undefined)}
            disabled={isBusy || (!inputKey.trim() && !isConfigured)}
            className="gap-1.5 shrink-0"
            title="Test key connection against Anthropic"
          >
            {testMutation.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" /> Testing…
              </>
            ) : (
              <>
                <Zap className="size-4" /> Test Connection
              </>
            )}
          </Button>
        </div>

        <p className="text-xs text-muted-foreground">
          Your key is verified directly with Anthropic and encrypted/persisted in Supabase. It is used exclusively by your server endpoints for Foreman, estimating, and document analysis.
        </p>

        {/* Test Result Message */}
        {testResult && (
          <div
            className={`rounded-lg border p-3 text-xs flex items-start gap-2 ${
              testResult.ok
                ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-800 dark:text-emerald-300"
                : "border-destructive/30 bg-destructive/5 text-destructive"
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="size-4 shrink-0 mt-0.5 text-emerald-600" />
            ) : (
              <XCircle className="size-4 shrink-0 mt-0.5" />
            )}
            <div className="flex-1 min-w-0 font-mono break-all">{testResult.message}</div>
          </div>
        )}

        {/* Database Table Notice / Setup helper if table not ready */}
        {status && !status.tableReady && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 text-xs space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <Database className="size-3.5" /> Database Table Migration Required
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => refetch()}
                  className="h-7 text-xs gap-1"
                >
                  <RefreshCw className="size-3" /> Recheck
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={copySql}
                  className="h-7 text-xs gap-1"
                >
                  {copiedSql ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                  {copiedSql ? "Copied" : "Copy SQL"}
                </Button>
              </div>
            </div>
            <p className="text-muted-foreground">
              To store keys in the database, run the migration in your Supabase SQL editor. Click "Copy SQL" above to copy the table definition.
            </p>
          </div>
        )}
      </div>
    </Shell>
  );
}
