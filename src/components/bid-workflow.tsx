import { confirm } from "@/components/confirm-dialog";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCompanyVendors } from "@/hooks/use-company-vendors";
import { awardBidRequest, listBidAwardTasks, createBidRequest, listBidRequests, listRfiTemplates, previewBidRequest, saveRfiTemplate, sendBidRequest, type BidRequest, type BidPreview, type RfiTemplate } from "@/lib/bids.functions";

type Draft = { trade: string; subject: string; scope: string; questions: string };
type Source = { estimateId?: string; itemId?: string; dealId?: string; projectId?: string };
const empty: Draft = { trade: "", subject: "", scope: "", questions: "" };
const templatesKey = ["rfi-templates"] as const;
const control = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

function BidFields({ value, change, scopeLabel = "Scope" }: { value: Draft; change: (draft: Draft) => void; scopeLabel?: string }) {
  return (
    <div className="space-y-3">
      <label className="block space-y-1 text-sm">Trade<Input value={value.trade} required maxLength={100} onChange={(e) => change({ ...value, trade: e.target.value })} /></label>
      <label className="block space-y-1 text-sm">Subject<Input value={value.subject} required maxLength={200} onChange={(e) => change({ ...value, subject: e.target.value })} /></label>
      <label className="block space-y-1 text-sm">{scopeLabel}<Textarea value={value.scope} required maxLength={12000} onChange={(e) => change({ ...value, scope: e.target.value })} /></label>
      <label className="block space-y-1 text-sm">Questions<Textarea value={value.questions} maxLength={12000} onChange={(e) => change({ ...value, questions: e.target.value })} /></label>
    </div>
  );
}

export function RfiTemplatesPane() {
  const qc = useQueryClient();
  const templates = useQuery<RfiTemplate[]>({ queryKey: templatesKey, queryFn: () => listRfiTemplates() });
  const [value, change] = useState(empty);
  const [busy, setBusy] = useState(false);

  return (
    <section className="max-w-2xl space-y-4">
      <h2 className="text-xl font-semibold">RFI Templates</h2>
      {templates.isError && <p role="alert" className="text-sm text-destructive">Templates could not be loaded.</p>}
      <label className="block space-y-1 text-sm">Open trade template
        <select className={control} value={templates.data?.some((template) => template.trade === value.trade) ? value.trade : ""} onChange={(event) => {
          const template = templates.data?.find((item) => item.trade === event.target.value);
          change(template ? { ...template, scope: template.instructions } : empty);
        }}>
          <option value="">New template</option>
          {templates.data?.map((template) => <option key={template.trade}>{template.trade}</option>)}
        </select>
      </label>
      <form className="space-y-3" onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        try {
          await saveRfiTemplate({ data: value });
          change({ ...value, trade: value.trade.trim().toLowerCase() });
          await qc.invalidateQueries({ queryKey: templatesKey });
          toast.success("RFI template saved");
        } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save template."); }
        finally { setBusy(false); }
      }}>
        <BidFields value={value} change={change} scopeLabel="Instructions" />
        <Button disabled={busy} type="submit">Save template</Button>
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
  const availableLines = useQuery<BidPreview>({ queryKey: ["bid-seed", source], enabled: open && !source.estimateId, queryFn: () => previewBidRequest({ data: source }) });
  const templates = useQuery<RfiTemplate[]>({ queryKey: templatesKey, enabled: open, queryFn: () => listRfiTemplates() });
  useEffect(() => {
    if (!open || !seed.data) return;
    const item = seed.data.item;
    if (!item) return;
    const trade = item.category_name || item.category || "";
    change({
      trade,
      subject: trade ? `${trade} bid request` : "Bid request",
      scope: [item.description, item.quantity != null ? `Quantity: ${item.quantity} ${item.unit ?? ""}`.trim() : ""].filter(Boolean).join("\n"),
      questions: "",
    });
  }, [open, seed.data]);

  const template = templates.data?.find((item) => item.trade === value.trade.trim().toLowerCase());
  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) { setSelected(null); change(empty); } }}>
      <DialogTrigger asChild><Button type="button" variant="outline" size="sm">Request bids</Button></DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Draft trade RFI</DialogTitle></DialogHeader>
        {!!availableLines.data?.lines.length && <label className="block space-y-1 text-sm">Estimate line
          <select className={control} value={selected?.itemId ?? ""} onChange={(event) => {
            const line = availableLines.data?.lines.find((item) => item.id === event.target.value);
            setSelected(line ? { ...source, estimateId: line.estimate_id, itemId: line.id } : null);
            change(empty);
          }}>
            <option value="">Enter scope manually</option>
            {availableLines.data.lines.map((line) => <option key={line.id} value={line.id}>{line.description}</option>)}
          </select>
        </label>}
        {seed.isError && <p role="alert" className="text-sm text-destructive">{seed.error.message}</p>}
        <form className="space-y-3" onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          try {
            await createBidRequest({ data: { ...active, ...value } });
            await qc.invalidateQueries({ queryKey: ["bid-requests"] });
            toast.success("Draft saved. Open Bids to send it.");
            setOpen(false);
            setSelected(null);
            change(empty);
            onSaved?.();
          } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save draft."); }
          finally { setBusy(false); }
        }}>
          {template && <Button type="button" variant="outline" size="sm" onClick={() => change({
            ...value, subject: template.subject, scope: [value.scope, template.instructions].filter(Boolean).join("\n\n"), questions: template.questions,
          })}>Apply trade template</Button>}
          <BidFields value={value} change={change} />
          <div className="text-sm">
            <strong>Plan attachments</strong>
            {seed.isLoading ? <p>Loading plan files…</p> : seed.data?.files.length
              ? <ul className="list-disc pl-5">{seed.data.files.map((name, index) => <li key={index}>{name}</li>)}</ul>
              : <p className="text-muted-foreground">Upload a plan set before saving.</p>}
          </div>
          <Button type="submit" disabled={busy || !seed.data?.files.length}>Save draft</Button>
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
  const canAward = !!bid.estimate_item_id && !bid.awarded_at && responses.some((invite) => invite.bid_amount != null);
  const tasks = useQuery<Array<{ id: string; name: string; schedule: string }>>({
    queryKey: ["bid-award-tasks", bid.id],
    enabled: canAward,
    queryFn: () => listBidAwardTasks({ data: { requestId: bid.id } }),
  });
  if (!responses.length) return null;

  const award = async (invite: (typeof responses)[number]) => {
    setAwarding(true);
    try {
      if (!await confirm({
        title: `Award bid to ${invite.vendor_name}?`,
        description: "This updates the linked estimate line and assigns the selected schedule task.",
        confirmLabel: "Award bid",
      })) return;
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
      toast.success("Bid awarded and estimate and schedule updated.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not award bid.");
    } finally {
      setAwarding(false);
    }
  };

  return (
    <section className="space-y-3 border-t border-border pt-3">
      <h4 className="text-sm font-semibold">Compare bids</h4>
      {!bid.estimate_item_id && !bid.awarded_at && <p className="text-sm text-muted-foreground">Create a request from an estimate line to award it.</p>}
      {canAward && <label className="block max-w-lg space-y-1 text-sm">Schedule task to assign
        <select className={control} value={taskId} onChange={(event) => setTaskId(event.target.value)}>
          <option value="">{tasks.isLoading ? "Loading tasks…" : "Select a task"}</option>
          {tasks.data?.map((task) => <option key={task.id} value={task.id}>{task.schedule} · {task.name}</option>)}
        </select>
      </label>}
      {tasks.isError && <p role="alert" className="text-sm text-destructive">{tasks.error.message}</p>}
      {canAward && tasks.data?.length === 0 && <p className="text-sm text-muted-foreground">Add a task to the linked schedule before awarding.</p>}
      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-left text-sm">
          <thead><tr><th scope="col" className="p-2">Comparison</th>{responses.map((invite) => (
            <th scope="col" key={invite.id} className="min-w-36 p-2">{invite.vendor_name}{bid.awarded_invitation_id === invite.id && " · Awarded"}</th>
          ))}</tr></thead>
          <tbody>
            <tr className="border-t"><th scope="row" className="p-2">Total bid</th>{responses.map((invite) => <td key={invite.id} className="p-2">{invite.bid_amount == null ? "No price submitted" : usd.format(invite.bid_amount)}</td>)}</tr>
            <tr className="border-t"><th scope="row" className="p-2">Lead time</th>{responses.map((invite) => <td key={invite.id} className="p-2">{invite.lead_time_days == null ? "—" : `${invite.lead_time_days} days`}</td>)}</tr>
            <tr className="border-t align-top"><th scope="row" className="p-2">Scope notes</th>{responses.map((invite) => <td key={invite.id} className="whitespace-pre-wrap p-2">{invite.response || "—"}</td>)}</tr>
            {canAward && <tr className="border-t"><th scope="row" className="p-2">Award</th>{responses.map((invite) => (
              <td key={invite.id} className="p-2">{invite.bid_amount != null && <Button
                type="button" size="sm" disabled={!taskId || awarding} onClick={() => void award(invite)}
                aria-label={`Award bid to ${invite.vendor_name}`}
              >Award</Button>}</td>
            ))}</tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function BidCard({ bid }: { bid: BidRequest }) {
  const qc = useQueryClient();
  const { data: vendors = [] } = useCompanyVendors();
  const [selected, choose] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <article className="space-y-3 rounded-xl border border-border p-4">
      <h3 className="font-semibold">{bid.subject}</h3>
      <p className="text-sm text-muted-foreground">{bid.trade}</p>
      <p className="whitespace-pre-wrap text-sm">{bid.scope}</p>
      {bid.questions && <p className="whitespace-pre-wrap text-sm">{bid.questions}</p>}
      {!bid.awarded_at && <>
      <fieldset className="max-h-40 space-y-1 overflow-auto rounded-md border p-2 text-sm">
        <legend>Select vendors</legend>
        {vendors.filter((vendor) => vendor.email).map((vendor) => <label key={vendor.id} className="flex items-center gap-2">
          <input type="checkbox" checked={selected.includes(vendor.id)} onChange={(e) => choose((previous) => e.target.checked
            ? [...previous, vendor.id] : previous.filter((id) => id !== vendor.id))} />{vendor.name}
          {(vendor.marketplace_listed || vendor.marketplace_source_id) && <span className="rounded border px-1.5 text-xs">Marketplace</span>}
        </label>)}
      </fieldset>
      <Button size="sm" disabled={busy || !selected.length} onClick={async () => {
        setBusy(true);
        try {
          const result = await sendBidRequest({ data: { requestId: bid.id, vendorIds: selected } });
          toast.info(`${result.sent} sent, ${result.failed} failed.`);
          await qc.invalidateQueries({ queryKey: ["bid-requests"] });
          choose([]);
        } catch (error) { toast.error(error instanceof Error ? error.message : "Could not send bid request."); }
        finally { setBusy(false); }
      }}>Send bid request</Button>
      </>}
      <BidComparison bid={bid} />
      {!!bid.bid_invitations.length && (
        <table className="w-full text-left text-sm">
          <thead><tr><th>Vendor</th><th>Status</th><th>Response</th></tr></thead>
          <tbody>{bid.bid_invitations.map((invite) => <tr key={invite.id} className="border-t align-top">
            <td className="py-2">{invite.vendor_name}</td>
            <td className="py-2 capitalize">{invite.status !== "responded" && invite.status !== "delivery_failed" && Date.parse(invite.expires_at) < Date.now()
              ? "Expired" : invite.status.replaceAll("_", " ")}</td>
            <td className="whitespace-pre-wrap py-2">{invite.response || "—"}</td>
          </tr>)}</tbody>
        </table>
      )}
    </article>
  );
}

export function BidsPanel({ source }: { source: Source }) {
  const bids = useQuery<BidRequest[]>({ queryKey: ["bid-requests", source], queryFn: () => listBidRequests({ data: source }), refetchInterval: 15000 });
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Bids</h2><RequestBids source={source} /></div>
      {bids.isLoading && <p>Loading bid requests…</p>}
      {bids.isError && <p role="alert" className="text-sm text-destructive">{bids.error.message}</p>}
      {bids.data?.length === 0 && <p className="text-sm text-muted-foreground">No bid requests yet.</p>}
      {bids.data?.map((bid) => <BidCard key={bid.id} bid={bid} />)}
    </section>
  );
}
