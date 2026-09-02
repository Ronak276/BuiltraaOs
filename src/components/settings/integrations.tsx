import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Plug,
  CreditCard,
  Bot,
  CheckCircle2,
  XCircle,
  Loader2,
  ExternalLink,
  Zap,
} from "lucide-react";
import { testPipedriveConnection } from "@/lib/pipedrive-sync.functions";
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
        <ConfigRow label="Target pipeline" value={<span className="font-mono">BUILDOS PIPELINE</span>} />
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
  return (
    <Shell
      icon={CreditCard}
      title="Stripe"
      subtitle="Accept deposits, draws and invoices for estimates and projects."
      badge={<StatusBadge ok label="Test mode" />}
    >
      <div>
        <ConfigRow
          label="Mode"
          value={
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 border border-amber-500/20">
              Test
            </span>
          }
        />
        <ConfigRow label="Secret key" value="sk_test_••••••••" mono />
        <ConfigRow label="Webhook endpoint" value="/api/public/stripe-webhook" mono />
        <ConfigRow label="Default currency" value="USD" />
        <ConfigRow
          label="Last payout"
          value={<span className="text-muted-foreground">No live activity in test mode</span>}
        />
      </div>
      <div className="flex items-center justify-between gap-3 pt-2">
        <a
          href="https://dashboard.stripe.com/test/dashboard"
          target="_blank"
          rel="noreferrer"
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
        >
          Open Stripe dashboard <ExternalLink className="size-3" />
        </a>
        <Button variant="outline" disabled>
          Switch to live (coming soon)
        </Button>
      </div>
    </Shell>
  );
}

/* =================================== AI ================================ */

export function AIPane() {
  return (
    <Shell
      icon={Bot}
      title="AI"
      subtitle="Foreman, contract extraction and document analysis are powered by Anthropic Claude. No setup required."
      badge={<StatusBadge ok label="Active" />}
    >
      <div>
        <ConfigRow label="Provider" value="Anthropic" />
        <ConfigRow label="Default model" value="claude-sonnet-4.5" mono />
        <ConfigRow label="API key" value="sk-ant-••••••••" mono />
        <ConfigRow label="Document extraction" value={<StatusBadge ok label="Enabled" />} />
        <ConfigRow label="Foreman chat" value={<StatusBadge ok label="Enabled" />} />
        <ConfigRow
          label="Usage"
          value={<span className="text-muted-foreground">Billed against your workspace credits</span>}
        />
      </div>
      <p className="text-xs text-muted-foreground pt-1">
        Managed by Lovable — no key management required on your side.
      </p>
    </Shell>
  );
}
