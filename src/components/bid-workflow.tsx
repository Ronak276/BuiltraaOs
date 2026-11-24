import { confirm } from "@/components/confirm-dialog";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useCompanyVendors } from "@/hooks/use-company-vendors";
import {
  awardBidRequest,
  listBidAwardTasks,
  createBidRequest,
  listBidRequests,
  listRfiTemplates,
  previewBidRequest,
  saveRfiTemplate,
  sendBidRequest,
  type BidRequest,
  type BidPreview,
  type RfiTemplate,
} from "@/lib/bids.functions";
import {
  Send,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileText,
  HelpCircle,
  Users,
  Trophy,
  ArrowRight,
  ShieldCheck,
  Building2,
  Layers,
  Sparkles,
} from "lucide-react";

type Draft = { trade: string; subject: string; scope: string; questions: string };
type Source = { estimateId?: string; itemId?: string; dealId?: string; projectId?: string };
const empty: Draft = { trade: "", subject: "", scope: "", questions: "" };
const templatesKey = ["rfi-templates"] as const;
const control = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm shadow-xs transition-colors focus:border-primary focus:outline-hidden focus:ring-1 focus:ring-primary";

function BidFields({ value, change, scopeLabel = "Scope & Specifications" }: { value: Draft; change: (draft: Draft) => void; scopeLabel?: string }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block space-y-1.5 text-sm font-medium">
          <span>Trade</span>
          <Input
            value={value.trade}
            placeholder="e.g. Roofing, Electrical, Plumbing"
            required
            maxLength={100}
            className="rounded-lg"
            onChange={(e) => change({ ...value, trade: e.target.value })}
          />
        </label>
        <label className="block space-y-1.5 text-sm font-medium">
          <span>Subject</span>
          <Input
            value={value.subject}
            placeholder="e.g. Roofing Bid Request - 123 Main St"
            required
            maxLength={200}
            className="rounded-lg"
            onChange={(e) => change({ ...value, subject: e.target.value })}
          />
        </label>
      </div>
      <label className="block space-y-1.5 text-sm font-medium">
        <span>{scopeLabel}</span>
        <Textarea
          value={value.scope}
          placeholder="Detail the complete scope of work, materials, and deliverables..."
          required
          rows={4}
          maxLength={12000}
          className="rounded-lg resize-y"
          onChange={(e) => change({ ...value, scope: e.target.value })}
        />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        <span>Questions for Vendors</span>
        <Textarea
          value={value.questions}
          placeholder="Specify lead times, warranty periods, dumpster inclusions, payment terms..."
          rows={3}
          maxLength={12000}
          className="rounded-lg resize-y"
          onChange={(e) => change({ ...value, questions: e.target.value })}
        />
      </label>
    </div>
  );
}

export function RfiTemplatesPane() {
  const qc = useQueryClient();
  const templates = useQuery<RfiTemplate[]>({ queryKey: templatesKey, queryFn: () => listRfiTemplates() });
  const [value, change] = useState(empty);
  const [busy, setBusy] = useState(false);

  return (
    <section className="max-w-2xl space-y-5 rounded-2xl border border-border/80 bg-card p-6 shadow-xs">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">RFI Templates</h2>
        <p className="text-sm text-muted-foreground">Pre-define trade scopes and standard vendor questionnaires for fast drafting.</p>
      </div>

      {templates.isError && <p role="alert" className="text-sm text-destructive">Templates could not be loaded.</p>}

      <label className="block space-y-1.5 text-sm font-medium">
        <span>Select template to edit</span>
        <select
          className={control}
          value={templates.data?.some((template) => template.trade === value.trade) ? value.trade : ""}
          onChange={(event) => {
            const template = templates.data?.find((item) => item.trade === event.target.value);
            change(template ? { ...template, scope: template.instructions } : empty);
          }}
        >
          <option value="">Create a new template...</option>
          {templates.data?.map((template) => (
            <option key={template.trade} value={template.trade}>
              {template.trade}
            </option>
          ))}
        </select>
      </label>

      <form
        className="space-y-4"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          try {
            await saveRfiTemplate({ data: value });
            change({ ...value, trade: value.trade.trim().toLowerCase() });
            await qc.invalidateQueries({ queryKey: templatesKey });
            toast.success("RFI template saved successfully");
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not save template.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <BidFields value={value} change={change} scopeLabel="Standard Instructions / Scope" />
        <Button disabled={busy} type="submit" className="rounded-lg">
          {busy ? "Saving..." : "Save Template"}
        </Button>
      </form>
    </section>
  );
}

export function RequestBids({ source, onSaved }: { source: Source; onSaved?: () => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Source | null>(null);
  const [value, change] = useState(empty);
  const [busy, setBusy] = useState(false);
  const active = selected ?? source;
  const seed = useQuery<BidPreview>({ queryKey: ["bid-seed", active], enabled: open, queryFn: () => previewBidRequest({ data: active }) });
  const availableLines = useQuery<BidPreview>({
    queryKey: ["bid-seed", source],
    enabled: open && !source.estimateId,
    queryFn: () => previewBidRequest({ data: source }),
  });
  const templates = useQuery<RfiTemplate[]>({ queryKey: templatesKey, enabled: open, queryFn: () => listRfiTemplates() });

  useEffect(() => {
    if (!open || !seed.data) return;
    const item = seed.data.item;
    if (!item) return;
    const trade = item.category_name || item.category || "";
    change({
      trade,
      subject: trade ? `${trade} Bid Request` : "Bid Request",
      scope: [item.description, item.quantity != null ? `Quantity: ${item.quantity} ${item.unit ?? ""}`.trim() : ""].filter(Boolean).join("\n"),
      questions: "Please specify your earliest start date, lead time, dumpster/haul-off inclusion, and warranty terms.",
    });
  }, [open, seed.data]);

  const template = templates.data?.find((item) => item.trade === value.trade.trim().toLowerCase());

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setSelected(null);
          change(empty);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" size="sm" className="gap-1.5 shadow-xs">
          <Sparkles className="size-3.5" />
          Request bids
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">Draft Trade RFI</DialogTitle>
        </DialogHeader>

        {!!availableLines.data?.lines.length && (
          <label className="block space-y-1.5 text-sm font-medium">
            <span>Pull from Estimate Line</span>
            <select
              className={control}
              value={selected?.itemId ?? ""}
              onChange={(event) => {
                const line = availableLines.data?.lines.find((item) => item.id === event.target.value);
                setSelected(line ? { ...source, estimateId: line.estimate_id, itemId: line.id } : null);
                change(empty);
              }}
            >
              <option value="">Enter scope manually</option>
              {availableLines.data.lines.map((line) => (
                <option key={line.id} value={line.id}>
                  {line.description}
                </option>
              ))}
            </select>
          </label>
        )}

        {seed.isError && <p role="alert" className="text-sm text-destructive">{seed.error.message}</p>}

        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            try {
              await createBidRequest({ data: { ...active, ...value } });
              await qc.invalidateQueries({ queryKey: ["bid-requests"] });
              toast.success("Draft saved. You can now select vendors and send RFIs.");
              setOpen(false);
              setSelected(null);
              change(empty);
              onSaved?.();
            } catch (error) {
              toast.error(error instanceof Error ? error.message : "Could not save draft.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {template && (
            <div className="flex items-center justify-between rounded-xl bg-primary/5 border border-primary/20 px-3.5 py-2.5">
              <span className="text-xs text-primary font-medium flex items-center gap-1.5">
                <Sparkles className="size-3.5" /> Template available for {value.trade}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs bg-background"
                onClick={() =>
                  change({
                    ...value,
                    subject: template.subject,
                    scope: [value.scope, template.instructions].filter(Boolean).join("\n\n"),
                    questions: template.questions,
                  })
                }
              >
                Apply Trade Template
              </Button>
            </div>
          )}

          <BidFields value={value} change={change} />

          <div className="rounded-xl border border-border/80 bg-muted/30 p-3.5 text-sm space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <FileText className="size-3.5" /> Plan Attachments
            </span>
            {seed.isLoading ? (
              <p className="text-muted-foreground text-xs">Checking project plan files…</p>
            ) : seed.data?.files.length ? (
              <ul className="list-disc pl-5 mt-1 text-xs space-y-0.5 font-medium">
                {seed.data.files.map((name, index) => (
                  <li key={index}>{name}</li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-xs">No plan documents attached (optional for trade RFI draft).</p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving draft..." : "Save Draft"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function BidComparison({ bid }: { bid: BidRequest }) {
  const qc = useQueryClient();
  const [taskId, setTaskId] = useState("");
  const [awarding, setAwarding] = useState(false);
  const responses = bid.bid_invitations.filter((invite) => invite.status === "responded");
  const canAward = !bid.awarded_at && responses.some((invite) => invite.bid_amount != null);
  const tasks = useQuery<Array<{ id: string; name: string; schedule: string }>>({
    queryKey: ["bid-award-tasks", bid.id],
    enabled: canAward,
    queryFn: () => listBidAwardTasks({ data: { requestId: bid.id } }),
  });

  if (!responses.length) return null;

  const award = async (invite: (typeof responses)[number]) => {
    setAwarding(true);
    try {
      if (
        !(await confirm({
          title: `Award bid to ${invite.vendor_name}?`,
          description: "This assigns the vendor, updates the linked estimate line item, and associates the selected schedule task.",
          confirmLabel: "Award Bid",
        }))
      )
        return;
      const data = { requestId: bid.id, invitationId: invite.id, taskId };
      let result = await awardBidRequest({ data });
      if (result.outcome === "warning") {
        const proceed = await confirm({
          title: "Vendor compliance warning",
          description: result.issues.join(" · "),
          confirmLabel: "Award anyway",
        });
        if (!proceed) return;
        result = await awardBidRequest({ data: { ...data, acknowledgeWarning: true } });
      }
      if (result.outcome !== "awarded") {
        toast.error("Bid award blocked", { description: result.issues.join(" · ") });
        return;
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["bid-requests"] }),
        qc.invalidateQueries({ queryKey: ["estimate_items"] }),
        qc.invalidateQueries({ queryKey: ["schedule_tasks"] }),
        qc.invalidateQueries({ queryKey: ["vendor-assignments"] }),
      ]);
      toast.success(`Bid successfully awarded to ${invite.vendor_name}!`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not award bid.");
    } finally {
      setAwarding(false);
    }
  };

  return (
    <section className="space-y-4 rounded-xl border border-border/80 bg-muted/20 p-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold flex items-center gap-1.5">
            <Trophy className="size-4 text-amber-500" />
            Bid Leveling & Comparison ({responses.length} {responses.length === 1 ? "response" : "responses"})
          </h4>
          <p className="text-xs text-muted-foreground">Compare vendor quotes side-by-side and award the contract.</p>
        </div>
        {canAward && (
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-muted-foreground whitespace-nowrap">Schedule Task:</label>
            <select
              className="h-8 rounded-md border border-border bg-background px-2.5 text-xs focus:ring-1 focus:ring-primary min-w-[180px]"
              value={taskId}
              onChange={(event) => setTaskId(event.target.value)}
            >
              <option value="">{tasks.isLoading ? "Loading tasks…" : "Select task to link..."}</option>
              {tasks.data?.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.schedule} · {task.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-border/70 bg-card shadow-2xs">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-border/80 bg-muted/40 text-muted-foreground">
              <th scope="col" className="py-2.5 px-3.5 font-medium">Comparison Criteria</th>
              {responses.map((invite) => {
                const isAwarded = bid.awarded_invitation_id === invite.id;
                return (
                  <th scope="col" key={invite.id} className={`min-w-40 py-2.5 px-3.5 font-semibold ${isAwarded ? "text-emerald-600 dark:text-emerald-400 bg-emerald-500/5" : "text-foreground"}`}>
                    <div className="flex items-center gap-1.5">
                      <span>{invite.vendor_name}</span>
                      {isAwarded && (
                        <Badge variant="outline" className="h-4.5 px-1.5 text-[10px] bg-emerald-500/10 text-emerald-600 border-emerald-500/30">
                          Awarded
                        </Badge>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            <tr>
              <th scope="row" className="py-2.5 px-3.5 font-medium text-muted-foreground">Total Bid Price</th>
              {responses.map((invite) => (
                <td key={invite.id} className="py-2.5 px-3.5 font-semibold text-foreground">
                  {invite.bid_amount == null ? <span className="text-muted-foreground font-normal">Pending price</span> : usd.format(invite.bid_amount)}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row" className="py-2.5 px-3.5 font-medium text-muted-foreground">Estimated Lead Time</th>
              {responses.map((invite) => (
                <td key={invite.id} className="py-2.5 px-3.5 text-muted-foreground">
                  {invite.lead_time_days == null ? "—" : `${invite.lead_time_days} days`}
                </td>
              ))}
            </tr>
            <tr className="align-top">
              <th scope="row" className="py-2.5 px-3.5 font-medium text-muted-foreground">Proposal Notes</th>
              {responses.map((invite) => (
                <td key={invite.id} className="py-2.5 px-3.5 text-xs text-muted-foreground whitespace-pre-wrap leading-relaxed">
                  {invite.response || "—"}
                </td>
              ))}
            </tr>
            {canAward && (
              <tr className="bg-muted/10">
                <th scope="row" className="py-2.5 px-3.5 font-medium text-muted-foreground">Action</th>
                {responses.map((invite) => (
                  <td key={invite.id} className="py-2.5 px-3.5">
                    {invite.bid_amount != null && (
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 gap-1.5 font-medium shadow-2xs"
                        disabled={!taskId || awarding}
                        onClick={() => void award(invite)}
                      >
                        <Trophy className="size-3.5" />
                        Award Contract
                      </Button>
                    )}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function StatusBadge({ status, expiresAt }: { status: string; expiresAt: string }) {
  const isExpired = status !== "responded" && status !== "delivery_failed" && Date.parse(expiresAt) < Date.now();
  if (isExpired) {
    return (
      <Badge variant="outline" className="gap-1 border-muted-foreground/30 text-muted-foreground bg-muted/40">
        <Clock className="size-3" /> Expired
      </Badge>
    );
  }
  switch (status) {
    case "responded":
      return (
        <Badge variant="outline" className="gap-1 border-emerald-500/30 text-emerald-600 bg-emerald-500/10">
          <CheckCircle2 className="size-3" /> Responded
        </Badge>
      );
    case "opened":
      return (
        <Badge variant="outline" className="gap-1 border-amber-500/30 text-amber-600 bg-amber-500/10">
          <Clock className="size-3" /> Opened
        </Badge>
      );
    case "sent":
      return (
        <Badge variant="outline" className="gap-1 border-sky-500/30 text-sky-600 bg-sky-500/10">
          <Send className="size-3" /> Sent
        </Badge>
      );
    case "delivery_failed":
      return (
        <Badge variant="outline" className="gap-1 border-destructive/30 text-destructive bg-destructive/10">
          <AlertCircle className="size-3" /> Delivery Failed
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="capitalize">
          {status.replaceAll("_", " ")}
        </Badge>
      );
  }
}

function BidCard({ bid }: { bid: BidRequest }) {
  const qc = useQueryClient();
  const { data: vendors = [] } = useCompanyVendors();
  const [selected, choose] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // Filter vendors that haven't been invited yet
  const invitedVendorIds = new Set(bid.bid_invitations.map((i) => i.vendor_id));
  const availableVendors = vendors.filter((v) => !invitedVendorIds.has(v.id));

  return (
    <article className="rounded-2xl border border-border/80 bg-card p-6 shadow-xs space-y-6 transition-all hover:border-border">
      {/* Header section */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-border/60">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold tracking-tight text-foreground">{bid.subject}</h3>
            {bid.awarded_at ? (
              <Badge variant="outline" className="gap-1 border-emerald-500/30 bg-emerald-500/10 text-emerald-600 font-medium">
                <CheckCircle2 className="size-3" /> Awarded
              </Badge>
            ) : (
              <Badge variant="secondary" className="font-normal text-xs">
                In Bidding
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground font-medium">
            <Badge variant="outline" className="bg-primary/5 text-primary border-primary/20">
              {bid.trade}
            </Badge>
            <span>•</span>
            <span>Created {new Date(bid.created_at).toLocaleDateString()}</span>
          </div>
        </div>
      </div>

      {/* Scope & Questions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-border/60 bg-muted/20 p-4 space-y-1.5">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <FileText className="size-3.5 text-primary" /> Scope of Work
          </h4>
          <p className="text-xs sm:text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">{bid.scope}</p>
        </div>

        {bid.questions ? (
          <div className="rounded-xl border border-border/60 bg-muted/20 p-4 space-y-1.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <HelpCircle className="size-3.5 text-amber-500" /> Vendor Questions
            </h4>
            <p className="text-xs sm:text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">{bid.questions}</p>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-border/60 bg-muted/10 p-4 flex items-center justify-center text-xs text-muted-foreground">
            No specific vendor questions specified
          </div>
        )}
      </div>

      {/* Vendor invitation section */}
      {!bid.awarded_at && (
        <div className="rounded-xl border border-border/80 bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Users className="size-3.5 text-primary" /> Invite Trade Vendors
              </h4>
              <p className="text-xs text-muted-foreground">Select qualified trade vendors from your directory to invite to bid.</p>
            </div>
            {selected.length > 0 && (
              <span className="text-xs font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                {selected.length} selected
              </span>
            )}
          </div>

          <div className="max-h-44 overflow-y-auto rounded-lg border border-border/60 divide-y divide-border/40 bg-background/50">
            {availableVendors.length === 0 ? (
              <p className="p-3 text-xs text-muted-foreground text-center">All available vendors have already been invited.</p>
            ) : (
              availableVendors.map((vendor) => {
                const isSelected = selected.includes(vendor.id);
                return (
                  <label
                    key={vendor.id}
                    className={`flex items-center justify-between px-3.5 py-2.5 text-xs sm:text-sm cursor-pointer transition-colors hover:bg-muted/40 ${
                      isSelected ? "bg-primary/5" : ""
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) =>
                          choose((previous) => (e.target.checked ? [...previous, vendor.id] : previous.filter((id) => id !== vendor.id)))
                        }
                        className="size-4 rounded border-border text-primary focus:ring-primary"
                      />
                      <div className="space-y-0.5">
                        <span className="font-medium text-foreground">{vendor.name}</span>
                        {vendor.trade && <span className="block text-[11px] text-muted-foreground">{vendor.trade}</span>}
                      </div>
                    </div>
                    {(vendor.marketplace_listed || vendor.marketplace_source_id) && (
                      <Badge variant="outline" className="gap-1 text-[10px] bg-secondary text-secondary-foreground border-border/60">
                        <ShieldCheck className="size-3 text-emerald-500" /> Marketplace Verified
                      </Badge>
                    )}
                  </label>
                );
              })
            )}
          </div>

          <div className="flex justify-end pt-1">
            <Button
              size="sm"
              disabled={busy || !selected.length}
              className="gap-1.5 shadow-xs"
              onClick={async () => {
                setBusy(true);
                try {
                  const result = await sendBidRequest({ data: { requestId: bid.id, vendorIds: selected } });
                  toast.info(`${result.sent} bid invitations sent successfully.`);
                  await qc.invalidateQueries({ queryKey: ["bid-requests"] });
                  choose([]);
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "Could not send bid request.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Send className="size-3.5" />
              {busy ? "Sending invitations..." : `Send Bid Request (${selected.length})`}
            </Button>
          </div>
        </div>
      )}

      {/* Leveling / Comparison */}
      <BidComparison bid={bid} />

      {/* Invitations & responses tracker table */}
      {!!bid.bid_invitations.length && (
        <div className="space-y-2 pt-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Building2 className="size-3.5 text-primary" /> Vendor Responses & Tracking
          </h4>
          <div className="overflow-x-auto rounded-xl border border-border/80 bg-card shadow-2xs">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-border/80 bg-muted/40 text-muted-foreground">
                  <th scope="col" className="py-2.5 px-3.5 font-medium">Vendor</th>
                  <th scope="col" className="py-2.5 px-3.5 font-medium">Status</th>
                  <th scope="col" className="py-2.5 px-3.5 font-medium">Quote Amount</th>
                  <th scope="col" className="py-2.5 px-3.5 font-medium">Lead Time</th>
                  <th scope="col" className="py-2.5 px-3.5 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {bid.bid_invitations.map((invite) => (
                  <tr key={invite.id} className="hover:bg-muted/30 transition-colors">
                    <td className="py-3 px-3.5 font-medium text-foreground">
                      <div className="flex items-center gap-2">
                        <span>{invite.vendor_name}</span>
                        {bid.awarded_invitation_id === invite.id && (
                          <Badge variant="outline" className="h-4.5 px-1.5 text-[10px] bg-emerald-500/10 text-emerald-600 border-emerald-500/30">
                            Awarded
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3.5">
                      <StatusBadge status={invite.status} expiresAt={invite.expires_at} />
                    </td>
                    <td className="py-3 px-3.5 font-medium text-foreground">
                      {invite.bid_amount != null ? usd.format(invite.bid_amount) : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="py-3 px-3.5 text-muted-foreground">
                      {invite.lead_time_days != null ? `${invite.lead_time_days} days` : "—"}
                    </td>
                    <td className="py-3 px-3.5 text-xs text-muted-foreground max-w-xs truncate">
                      {invite.response || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </article>
  );
}

export function BidsPanel({ source }: { source: Source }) {
  const bids = useQuery<BidRequest[]>({
    queryKey: ["bid-requests", source],
    queryFn: () => listBidRequests({ data: source }),
    refetchInterval: 15000,
  });

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-border/60">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Layers className="size-5 text-primary" />
            Trade Bids & RFIs
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Generate RFIs from project scopes, invite trade vendors, compare quotes, and award contracts.
          </p>
        </div>
        <RequestBids source={source} />
      </div>

      {bids.isLoading && (
        <div className="flex items-center justify-center p-8 text-sm text-muted-foreground">
          Loading bid requests…
        </div>
      )}

      {bids.isError && (
        <div role="alert" className="rounded-xl border border-destructive/20 bg-destructive/10 p-4 text-sm text-destructive">
          {bids.error.message}
        </div>
      )}

      {bids.data?.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border/80 p-12 text-center space-y-3">
          <div className="mx-auto size-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
            <FileText className="size-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-foreground">No bid requests yet</h3>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              Click &quot;Request bids&quot; above to create your first trade RFI draft from an estimate item or enter manual scope.
            </p>
          </div>
        </div>
      )}

      <div className="space-y-6">
        {bids.data?.map((bid) => (
          <BidCard key={bid.id} bid={bid} />
        ))}
      </div>
    </section>
  );
}

