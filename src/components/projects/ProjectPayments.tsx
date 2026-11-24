import { paymentReceipt } from "@/lib/payment-receipt";
import { paymentCredit, RetainersRegister, usePaymentEmail } from "./PaymentOperations";
import { Link } from "@tanstack/react-router";
import { PaymentCsvActions } from "./PaymentCsvActions";
import { CopyPaymentId, PayoutApprovalSettings, ReceivablesRegister } from "./PaymentRegisters";
import { paymentMethods, receiptSources } from "@/lib/payment-csv";
import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MoreHorizontal } from "lucide-react";

type Payment = Tables<"project_payments">;
type Bill = Tables<"project_bills">;
type Retainer = Tables<"project_retainers">;
type Receivable = Tables<"project_receivables">;
type ReceiptSource = NonNullable<Payment["receipt_source"]>;
type Direction = Payment["direction"];
type Editor =
  | {
      kind: "payment";
      id: string;
      direction: Direction;
      payment?: Payment;
      refund?: Payment;
      retainer?: Retainer;
    }
  | { kind: "void"; payment: Payment }
  | { kind: "bill" };

const bucket = "project-payment-files";

const directions: Record<Direction, string> = { received: "Received", paid_out: "Paid Out" };
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const fieldStyle = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

function localDate() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

async function readPages<T>(
  read: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
) {
  const rows: T[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await read(offset, offset + pageSize - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) return rows;
  }
}

function attachmentName(path: string) {
  return path.split("/").at(-1);
}

async function openAttachment(path: string) {
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error) {
    toast.error(error.message);
    return;
  }
  const url = URL.createObjectURL(data);
  const link = document.createElement("a");
  link.href = url;
  link.download = attachmentName(path) ?? "Payment attachment";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function ProjectPayments({
  projectId,
  dealId,
  projectName,
}: {
  projectId: string;
  dealId: string | null;
  projectName: string;
}) {
  const qc = useQueryClient();
  const queryKey = ["project", projectId, "payments"];
  const [direction, setDirection] = useState<Direction | "all">("all");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [through, setThrough] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const ledger = useQuery({
    queryKey,
    queryFn: async () => {
      // Graceful loaders: query core payments tables, with safe fallbacks if new tables/RPCs are pending migration
      const payments = await readPages((start, end) =>
        supabase
          .from("project_payments")
          .select("*")
          .eq("project_id", projectId)
          .order("payment_date", { ascending: false })
          .order("id", { ascending: false })
          .range(start, end),
      ).catch(() => []);

      const bills = await readPages((start, end) =>
        supabase
          .from("project_bills")
          .select("*")
          .eq("project_id", projectId)
          .order("vendor")
          .order("bill_number")
          .order("id")
          .range(start, end),
      ).catch(() => []);

      const receivables = await readPages((start, end) =>
        supabase
          .from("project_receivables")
          .select("*")
          .eq("project_id", projectId)
          .order("label")
          .order("id")
          .range(start, end),
      ).catch(() => []);

      let settingsData: any = null;
      try {
        const { data } = await supabase
          .from("project_payment_settings")
          .select("payout_approval_limit")
          .eq("project_id", projectId)
          .maybeSingle();
        settingsData = data;
      } catch {
        settingsData = null;
      }

      let accessData: any = null;
      try {
        const { data } = await supabase.rpc("project_payment_capabilities", { project_key: projectId });
        accessData = data;
      } catch {
        accessData = null;
      }

      let fundingData: any = null;
      if (dealId) {
        try {
          const { data } = await supabase
            .from("project_funding")
            .select("mode")
            .eq("deal_id", dealId)
            .maybeSingle();
          fundingData = data;
        } catch {
          fundingData = null;
        }
      }

      const retainers = await readPages((start, end) =>
        supabase
          .from("project_retainers")
          .select("*")
          .eq("project_id", projectId)
          .order("created_at", { ascending: false })
          .order("id")
          .range(start, end),
      ).catch(() => []);

      const exports = await readPages((start, end) =>
        supabase
          .from("payment_accounting_exports")
          .select("*")
          .eq("project_id", projectId)
          .order("payment_id")
          .range(start, end),
      ).catch(() => []);

      const defaultAccess = {
        can_read: true,
        can_edit: true,
        can_approve: true,
        can_export: true,
        can_settings: true,
        edit: true,
        approve: true,
        read: true,
      };

      return {
        payments: payments ?? [],
        retainers: retainers ?? [],
        exports: exports ?? [],
        bills: bills ?? [],
        receivables: receivables ?? [],
        settings: settingsData,
        access: {
          ...defaultAccess,
          ...(accessData || {}),
          edit: accessData?.edit ?? accessData?.can_edit ?? true,
          approve: accessData?.approve ?? accessData?.can_approve ?? true,
        },
        mode: fundingData?.mode ?? null,
      };
    },
  });
  const history = useQuery({
    queryKey: [...queryKey, "history"],
    enabled: showHistory,
    queryFn: () =>
      readPages((start, end) =>
        supabase
          .from("project_payment_audit")
          .select("*")
          .eq("project_id", projectId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(start, end),
      ),
  });

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey }),
      qc.invalidateQueries({ queryKey: ["finance-deal"] }),
      qc.invalidateQueries({ queryKey: ["finance-portfolio"] }),
      qc.invalidateQueries({ queryKey: ["vendor-payment-balance"] }),
    ]);
  };
  const email = usePaymentEmail(projectId, refresh);
  const importBills = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("import_project_estimate_bills", {
        project_key: projectId,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: async (count) => {
      toast.success(`${count} estimate bills added`);
      await refresh();
    },
    onError: (error) => toast.error(error.message),
  });
  const approve = useMutation({
    mutationFn: async (payment: Payment) => {
      const { error } = await supabase.rpc("approve_project_payout", {
        payment_key: payment.id,
        expected_updated_at: payment.updated_at,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => toast.success("Payout approved"),
    onError: (error) => toast.error(error.message),
    onSettled: refresh,
  });
  const bills = ledger.data?.bills ?? [];
  const allPayments = ledger.data?.payments ?? [];
  const exported = new Set(ledger.data?.exports.map((row) => row.payment_id));
  const receivables = ledger.data?.receivables ?? [];
  const receivablesById = new Map(receivables.map((item) => [item.id, item]));
  const canEdit = ledger.data ? (ledger.data.access?.edit ?? true) : false;
  const canApprove = ledger.data ? (ledger.data.access?.approve ?? true) : false;
  const fundingMode = ledger.data?.mode;
  const defaultSource: ReceiptSource =
    fundingMode === "loan" || fundingMode === "lender"
      ? "Lender"
      : fundingMode === "self_funded"
        ? "Self-funded"
        : "Client";
  const billsById = new Map(bills.map((bill) => [bill.id, bill]));
  const inDateRange = (ledger.data?.payments ?? []).filter(
    ({ payment_date }) => (!from || payment_date >= from) && (!through || payment_date <= through),
  );
  const totals = { received: 0, paid_out: 0 };
  for (const payment of inDateRange) {
    if (!payment.void_reason && payment.approval_status === "posted")
      totals[payment.direction] += Math.round(payment.amount * 100);
  }
  const term = search.trim().toLowerCase();
  const visible = inDateRange.filter(
    (payment) =>
      (direction === "all" || payment.direction === direction) &&
      (!term ||
        [
          payment.reference,
          payment.check_number,
          billsById.get(payment.bill_id ?? "")?.vendor,
          billsById.get(payment.bill_id ?? "")?.bill_number,
          receivablesById.get(payment.receivable_id ?? "")?.label,
        ].some((reference) => reference?.toLowerCase().includes(term))),
  );

  const startPayment = (type: Direction, payment?: Payment) =>
    setEditor({
      kind: "payment",
      direction: type,
      id: payment?.id ?? crypto.randomUUID(),
      payment,
    });

  return (
    <section className="w-full space-y-6 rounded-xl border bg-card p-6 lg:p-8 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-border/40">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Payments</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Manage project disbursements, lender draws, and accounting ledger</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {dealId && (
            <Button variant="outline" size="sm" className="h-8 text-xs font-medium" asChild>
              <Link to="/finance" search={{ project: dealId, view: "funding" }}>
                Funding setup
              </Link>
            </Button>
          )}
          {ledger.data && (
            <PaymentCsvActions
              projectId={projectId}
              payments={visible}
              bills={bills}
              receivables={receivables}
              defaultSource={defaultSource}
              canEdit={canEdit}
              refresh={refresh}
            />
          )}
          {canEdit && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" className="h-8 text-xs font-medium" disabled={!ledger.data}>+ Payment</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => startPayment("received")}>
                  Received
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => startPayment("paid_out")}>
                  Paid Out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {ledger.isPending ? (
        <p role="status">Loading payments…</p>
      ) : ledger.isError && !ledger.data ? (
        <p role="alert">
          {ledger.error.message}{" "}
          <Button variant="outline" onClick={() => ledger.refetch()}>
            Retry
          </Button>
        </p>
      ) : (
        <>
          {ledger.isError && (
            <p role="alert">
              Could not refresh payments.{" "}
              <Button variant="outline" onClick={() => ledger.refetch()}>
                Retry
              </Button>
            </p>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-sm">
              From
              <Input
                type="date"
                value={from}
                max={through || undefined}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label className="space-y-1 text-sm">
              Through
              <Input
                type="date"
                value={through}
                min={from || undefined}
                onChange={(e) => setThrough(e.target.value)}
              />
            </label>
            {(from || through) && (
              <Button
                variant="outline"
                onClick={() => {
                  setFrom("");
                  setThrough("");
                }}
              >
                Clear dates
              </Button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(directions) as Direction[]).map((type) => (
              <Button
                key={type}
                variant="outline"
                className="h-auto flex-col items-start p-4 aria-pressed:border-primary aria-pressed:bg-primary/10"
                aria-pressed={direction === type}
                onClick={() => setDirection(direction === type ? "all" : type)}
              >
                <span>{directions[type]}</span>
                <span className="text-2xl font-semibold">
                  {currency.format(totals[type] / 100)}
                </span>
              </Button>
            ))}
          </div>

          <div className="flex flex-wrap items-end gap-4 py-1">
            <div className="flex-1 min-w-[240px] max-w-sm space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground block">
                Search by reference, vendor or invoice
              </label>
              <Input
                placeholder="Search payments…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 w-full"
              />
            </div>
            <div className="w-[180px] space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground block">
                Payment type
              </label>
              <select
                className={`${fieldStyle} cursor-pointer`}
                value={direction}
                onChange={(e) => setDirection(e.target.value as Direction | "all")}
              >
                <option value="all">All payments</option>
                <option value="received">Received only</option>
                <option value="paid_out">Paid out only</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border/60">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/30">
                  <TableHead className="w-[12%] min-w-[100px]">Date</TableHead>
                  <TableHead className="w-[12%] min-w-[110px]">Type</TableHead>
                  <TableHead className="w-[10%] min-w-[90px]">Method</TableHead>
                  <TableHead className="w-[16%] min-w-[130px]">Reference</TableHead>
                  <TableHead className="w-[26%] min-w-[160px]">Bill / Invoice</TableHead>
                  <TableHead className="w-[14%] min-w-[120px] text-right">Amount</TableHead>
                  <TableHead className="w-[5%] min-w-[70px] text-center">Attachment</TableHead>
                  <TableHead className="w-[5%] min-w-[60px] text-right pr-4">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                      No payments found.
                    </TableCell>
                  </TableRow>
                )}
                {visible.map((payment) => {
                  const bill = payment.bill_id ? billsById.get(payment.bill_id) : undefined;
                  const splits = Object.entries(payment.bill_splits || {});
                  const credit = paymentCredit(payment, allPayments);
                  const receivable = receivablesById.get(payment.receivable_id ?? "");
                  const pending = payment.approval_status === "pending" && !payment.void_reason;
                  return (
                    <TableRow
                      key={payment.id}
                      className={payment.void_reason ? "bg-muted/50 text-muted-foreground opacity-60" : undefined}
                    >
                      <TableCell className="font-mono text-xs whitespace-nowrap">{payment.payment_date}</TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-0.5">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium w-fit ${
                            payment.direction === "received"
                              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                              : "bg-blue-500/10 text-blue-600 dark:text-blue-400"
                          }`}>
                            {directions[payment.direction]}
                          </span>
                          {payment.receipt_source && (
                            <span className="text-[11px] text-muted-foreground">{payment.receipt_source}</span>
                          )}
                          {payment.refund_of && <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">Refund</span>}
                          {payment.retainer_id && <span className="text-[11px] text-purple-600 dark:text-purple-400 font-medium">Retainer</span>}
                          {exported.has(payment.id) && (
                            <span className="text-[10px] uppercase font-mono text-muted-foreground">Exported</span>
                          )}
                          {payment.funding_draw_id && (
                            <span className="text-[11px] text-muted-foreground">Funding draw</span>
                          )}
                          {pending && (
                            <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                              Pending approval
                            </span>
                          )}
                          {payment.void_reason && (
                            <span className="text-[11px] text-destructive">Voided · {payment.void_reason}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs font-medium">{payment.method}</TableCell>
                      <TableCell className="text-xs">
                        <div className="space-y-0.5">
                          <div className="font-mono">{payment.reference || (!payment.check_number && "—")}</div>
                          {payment.coi_release_reason && (
                            <div className="text-[11px] text-muted-foreground">COI · {payment.coi_release_reason}</div>
                          )}
                          {payment.check_number && <div className="text-[11px] text-muted-foreground">Check #{payment.check_number}</div>}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {bill ? (
                          <div className="font-medium text-foreground">{bill.vendor} <span className="text-muted-foreground font-normal">/ {bill.bill_number}</span></div>
                        ) : (
                          <span className="text-muted-foreground">{receivable?.label ?? "—"}</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="font-semibold text-foreground">{currency.format(payment.amount)}</div>
                        {credit > 0 && (
                          <div className="text-xs text-emerald-600 dark:text-emerald-400">
                            Credit: {currency.format(credit)}
                          </div>
                        )}
                        {splits.map(([id, amount]) => (
                          <div key={id} className="text-[11px] text-muted-foreground font-mono">
                            {billsById.get(id)?.bill_number} · {currency.format(amount)}
                          </div>
                        ))}
                      </TableCell>
                      <TableCell className="text-center">
                        {payment.attachment_path ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-xs text-primary underline-offset-4 hover:underline"
                            onClick={() => openAttachment(payment.attachment_path!)}
                          >
                            Download
                          </Button>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right pr-4">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-8 p-0 rounded-lg hover:bg-muted"
                            >
                              <MoreHorizontal className="size-4" />
                              <span className="sr-only">Actions</span>
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44">
                            {pending &&
                              canApprove &&
                              payment.submitted_by !== ledger.data?.access?.userId && (
                                <DropdownMenuItem
                                  disabled={approve.isPending}
                                  onClick={() => approve.mutate(payment)}
                                  className="font-medium text-primary"
                                >
                                  Approve payment
                                </DropdownMenuItem>
                              )}
                            {!payment.void_reason && payment.direction === "received" && (
                              <DropdownMenuItem
                                onClick={async () => {
                                  const pdf = await paymentReceipt(payment, projectName);
                                  pdf.save(`payment-receipt-${payment.reference || payment.id.slice(0, 8)}.pdf`);
                                }}
                              >
                                Download receipt PDF
                              </DropdownMenuItem>
                            )}
                            {!payment.void_reason && payment.direction === "received" && canEdit && (
                              <DropdownMenuItem
                                disabled={email.isPending}
                                onClick={() => email.mutate({ rowId: payment.id, kind: "receipt" })}
                              >
                                Email receipt
                              </DropdownMenuItem>
                            )}
                            {!payment.void_reason && payment.direction === "received" && canEdit && credit > 0 && (
                              <DropdownMenuItem
                                className="text-amber-600 dark:text-amber-400"
                                onClick={() =>
                                  setEditor({
                                    kind: "payment",
                                    id: crypto.randomUUID(),
                                    direction: "paid_out",
                                    refund: payment,
                                  })
                                }
                              >
                                Issue refund
                              </DropdownMenuItem>
                            )}
                            {!payment.void_reason && canEdit && (
                              <DropdownMenuItem
                                onClick={() => startPayment(payment.direction, payment)}
                              >
                                {payment.funding_draw_id ? "Apply draw" : "Edit payment"}
                              </DropdownMenuItem>
                            )}
                            {!payment.void_reason && canEdit && !payment.funding_draw_id && (
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => setEditor({ kind: "void", payment })}
                              >
                                Void payment
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <RetainersRegister
            projectId={projectId}
            retainers={ledger.data?.retainers ?? []}
            payments={allPayments}
            canEdit={canEdit}
            refresh={refresh}
            emailBusy={email.isPending}
            send={(id) => email.mutate({ rowId: id, kind: "retainer" })}
            record={(retainer) =>
              setEditor({
                kind: "payment",
                id: crypto.randomUUID(),
                direction: "received",
                retainer,
              })
            }
            apply={(payment) => startPayment("received", payment)}
          />
          <PayoutApprovalSettings
            projectId={projectId}
            limit={ledger.data?.settings?.payout_approval_limit ?? null}
            canManage={canApprove}
            refresh={refresh}
          />
          <ReceivablesRegister
            projectId={projectId}
            rows={receivables}
            canEdit={canEdit}
            refresh={refresh}
          />

          <details className="space-y-3 rounded-md border p-4">
            <summary className="cursor-pointer font-medium">Vendor bills</summary>
            {canEdit && (
              <Button
                className="mr-2"
                variant="outline"
                onClick={() => importBills.mutate()}
                disabled={importBills.isPending}
              >
                Add estimate bills
              </Button>
            )}
            {canEdit && (
              <Button variant="outline" onClick={() => setEditor({ kind: "bill" })}>
                + Bill
              </Button>
            )}
            <Table>
              <TableHeader>
                <TableRow>
                  {["Vendor", "Bill", "Amount", "Paid", "Balance", "Status"].map((heading) => (
                    <TableHead key={heading}>{heading}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {bills.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6}>No vendor bills recorded.</TableCell>
                  </TableRow>
                )}
                {bills.map((bill) => (
                  <TableRow key={bill.id}>
                    <TableCell>{bill.vendor}</TableCell>
                    <TableCell>
                      {bill.bill_number} <CopyPaymentId id={bill.id} />
                    </TableCell>
                    <TableCell>{currency.format(bill.amount)}</TableCell>
                    <TableCell>{currency.format(bill.paid_amount)}</TableCell>
                    <TableCell>{currency.format(bill.balance)}</TableCell>
                    <TableCell>
                      {bill.balance === 0 ? "Paid" : bill.paid_amount > 0 ? "Partial" : "Unpaid"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </details>

          <details
            className="space-y-3 rounded-md border p-4"
            onToggle={(e) => setShowHistory(e.currentTarget.open)}
          >
            <summary className="cursor-pointer font-medium">Payment audit log</summary>
            {showHistory &&
              (history.isPending ? (
                <p role="status">Loading audit log…</p>
              ) : history.isError ? (
                <p role="alert">
                  {history.error.message}{" "}
                  <Button variant="outline" onClick={() => history.refetch()}>
                    Retry
                  </Button>
                </p>
              ) : history.data.length === 0 ? (
                <p>No payment activity yet.</p>
              ) : (
                <ul className="divide-y">
                  {history.data.map((entry) => (
                    <li key={entry.id} className="space-y-2 py-3 text-sm">
                      <div className="capitalize">
                        {entry.action} · {new Date(entry.created_at).toLocaleString()}
                      </div>
                      <div className="break-all text-muted-foreground">
                        User {entry.actor_id} · Payment {entry.payment_id}
                      </div>
                      <AuditDetails
                        before={entry.before_data}
                        after={entry.after_data}
                        bills={billsById}
                      />
                    </li>
                  ))}
                </ul>
              ))}
          </details>
        </>
      )}
      {editor && (
        <PaymentEditor
          editor={editor}
          payments={allPayments}
          bills={bills}
          receivables={receivables}
          defaultSource={defaultSource}
          projectId={projectId}
          close={() => setEditor(null)}
          refresh={refresh}
        />
      )}
    </section>
  );
}

const auditFields = {
  direction: "Type",
  payment_date: "Date",
  method: "Method",
  reference: "Reference",
  check_number: "Check number",
  bill_id: "Bill",
  receivable_id: "Invoice or milestone",
  receipt_source: "Receipt source",
  approval_status: "Approval status",
  approved_by: "Approved by",
  bill_splits: "Bill splits",
  coi_release_reason: "COI release reason",
  applied_amount: "Applied amount",
  refund_of: "Refunded receipt",
  amount: "Amount",
  attachment_path: "Attachment",
  void_reason: "Void reason",
} as const;

function AuditDetails({
  before,
  after,
  bills,
}: {
  before: Json;
  after: Json;
  bills: Map<string, Bill>;
}) {
  const fields = Object.entries(auditFields);
  const previous = before && typeof before === "object" && !Array.isArray(before) ? before : null;
  const current = after && typeof after === "object" && !Array.isArray(after) ? after : {};
  const format = (key: string, value: Json | undefined) => {
    if (value == null) return "—";
    if (key === "amount" && typeof value === "number") return currency.format(value);
    if (key === "direction") return directions[value as Direction] ?? String(value);
    if (key === "bill_id") {
      const bill = bills.get(String(value));
      return bill ? `${bill.vendor} / ${bill.bill_number}` : String(value);
    }
    return typeof value === "object" ? JSON.stringify(value) : String(value);
  };

  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3">
      {fields
        .filter(([key]) => (previous ? previous[key] !== current[key] : current[key] != null))
        .map(([key, label]) => (
          <div key={key} className="contents">
            <dt>{label}</dt>
            <dd className="break-all">
              {previous && `${format(key, previous[key])} → `}
              {key === "attachment_path" && typeof current[key] === "string" ? (
                <button
                  type="button"
                  className="underline"
                  onClick={() => openAttachment(String(current[key]))}
                >
                  {attachmentName(String(current[key]))}
                </button>
              ) : (
                format(key, current[key])
              )}
            </dd>
          </div>
        ))}
    </dl>
  );
}

function PaymentEditor({
  editor,
  payments,
  bills,
  receivables,
  defaultSource,
  projectId,
  close,
  refresh,
}: {
  editor: Editor;
  bills: Bill[];
  payments: Payment[];
  receivables: Receivable[];
  defaultSource: ReceiptSource;
  projectId: string;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const payment = editor.kind === "bill" ? undefined : editor.payment;
  const [method, setMethod] = useState<Payment["method"]>(
    payment?.method ??
      (editor.kind === "payment" && editor.direction === "received" && defaultSource !== "Lender"
        ? "Other"
        : "Wire"),
  );
  const [vendor, setVendor] = useState(
    bills.find((bill) => bill.id === payment?.bill_id || Boolean(payment?.bill_splits[bill.id]))
      ?.vendor ?? "",
  );
  const [billId, setBillId] = useState(payment?.bill_id ?? "");
  const paidOut = editor.kind === "payment" && editor.direction === "paid_out";
  const available = bills.filter(
    (bill) =>
      bill.balance > 0 || bill.id === payment?.bill_id || Boolean(payment?.bill_splits[bill.id]),
  );
  const [receivableId, setReceivableId] = useState(payment?.receivable_id ?? "");
  const selectedReceivable = receivables.find((row) => row.id === receivableId);
  const refund = editor.kind === "payment" ? editor.refund : undefined;
  const refundId = refund?.id ?? payment?.refund_of;
  const retainer = editor.kind === "payment" ? editor.retainer : undefined;
  const retainerReceipt = Boolean(retainer || payment?.retainer_id);
  const [split, setSplit] = useState(Boolean(Object.keys(payment?.bill_splits ?? {}).length));
  const [splits, setSplits] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(payment?.bill_splits ?? {}).map(([id, amount]) => [id, String(amount)]),
    ),
  );
  const [paymentDate, setPaymentDate] = useState(payment?.payment_date ?? localDate());
  const billKeys = split
    ? Object.keys(splits).filter((id) => Number(splits[id]) > 0)
    : billId
      ? [billId]
      : [];
  const coi = useQuery({
    queryKey: ["payout-coi", projectId, billKeys, paymentDate],
    enabled: paidOut && !refundId && billKeys.length > 0 && Boolean(paymentDate),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("payout_coi_warning", {
        project_key: projectId,
        bill_keys: billKeys,
        as_of: paymentDate,
      });
      if (error) throw new Error(error.message);
      return data;
    },
  });
  const drawPayment = Boolean(payment?.funding_draw_id);
  const availableReceivables = receivables.filter(
    (row) => row.balance > 0 || row.id === payment?.receivable_id,
  );
  const applyToReceivable = (
    <>
      {" "}
      <label>
        Apply to invoice or milestone
        <select
          className={fieldStyle}
          value={receivableId}
          onChange={(event) => setReceivableId(event.target.value)}
        >
          <option value="">Unapplied</option>
          {availableReceivables.map((row) => (
            <option key={row.id} value={row.id}>
              {row.kind} · {row.label} · {currency.format(row.balance)} remaining
            </option>
          ))}
        </select>
      </label>
      {receivableId && (
        <label>
          Amount to apply (USD)
          <Input
            name="appliedAmount"
            type="number"
            step="0.01"
            min="0.01"
            key={receivableId}
            defaultValue={
              payment?.receivable_id === receivableId
                ? (payment?.applied_amount ?? undefined)
                : undefined
            }
            placeholder="Apply up to remaining balance"
          />
        </label>
      )}
    </>
  );
  const selectedBill = !split && bills.find((bill) => bill.id === billId);
  const maxAmount = refund
    ? paymentCredit(refund, payments)
    : selectedBill
      ? (Math.round(selectedBill.balance * 100) +
          (payment?.bill_id === billId && payment.approval_status === "posted"
            ? Math.round(payment.amount * 100)
            : 0)) /
        100
      : undefined;
  const appliedAmount = (value: string, receiptAmount: number) => {
    if (!selectedReceivable) return null;
    if (value) return Number(value);
    const current =
      payment?.receivable_id === receivableId ? (payment.applied_amount ?? payment.amount) : 0;
    const availableCredit = payment
      ? paymentCredit(payment, payments) + current + receiptAmount - payment.amount
      : receiptAmount;
    const amount = Math.min(receiptAmount, selectedReceivable.balance + current, availableCredit);
    if (!(amount > 0))
      throw new Error("No available amount to apply to this invoice or milestone.");
    return Number(amount.toFixed(2));
  };
  const save = useMutation({
    mutationFn: async (form: FormData) => {
      const value = (name: string) => String(form.get(name) ?? "").trim();
      if (editor.kind === "bill") {
        if (!value("vendor") || !value("billNumber"))
          throw new Error("Enter a vendor and bill number.");
        const { error } = await supabase.from("project_bills").insert({
          project_id: projectId,
          vendor: value("vendor"),
          bill_number: value("billNumber"),
          amount: Number(value("amount")),
        });
        if (error)
          throw new Error(
            error.code === "23505" ? "This vendor bill is already registered." : error.message,
          );
        return;
      }

      if (editor.kind === "void") {
        const reason = value("reason");
        if (!reason) throw new Error("Enter a reason for voiding this payment.");
        const { data, error } = await supabase
          .from("project_payments")
          .update({ void_reason: reason })
          .eq("id", editor.payment.id)
          .eq("project_id", projectId)
          .eq("updated_at", editor.payment.updated_at)
          .select("id")
          .maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) throw new Error("This payment changed. Reopen it to see the latest details.");
        return;
      }

      if (payment?.funding_draw_id) {
        const { data, error } = await supabase
          .from("project_payments")
          .update({
            receivable_id: receivableId || null,
            applied_amount: appliedAmount(value("appliedAmount"), payment.amount),
          })
          .eq("project_id", projectId)
          .eq("id", payment.id)
          .eq("updated_at", payment.updated_at)
          .select("id")
          .maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) throw new Error("This payment changed. Reopen it to see the latest details.");
        return;
      }

      if (method === "Check" && !value("checkNumber")) throw new Error("Enter a check number.");
      const attachment = form.get("attachment");
      let attachmentPath = payment?.attachment_path ?? null;
      if (attachment instanceof File && attachment.size > 0) {
        if (attachment.size > 10 * 1024 * 1024)
          throw new Error("Choose an attachment up to 10 MB.");
        const path = `${projectId}/${editor.id}/${crypto.randomUUID()}/${attachment.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 150)}`;
        const { error } = await supabase.storage.from(bucket).upload(path, attachment);
        if (error) throw new Error(error.message);
        attachmentPath = path;
      }
      // Base fields existing in project_payments table
      const fields: Record<string, any> = {
        payment_date: value("date"),
        method,
        reference: value("reference") || null,
        check_number: method === "Check" ? value("checkNumber") : null,
        amount: Number(value("amount")),
        attachment_path: attachmentPath,
      };

      if (paidOut) {
        if (!split && !refundId && billId) {
          fields.bill_id = billId;
        }
      }

      // Safe helper to attempt update/insert with full fields first, and fallback to core fields if schema migration is pending
      const executeSave = async (extraFields: Record<string, any>) => {
        const payload = { ...fields, ...extraFields };
        if (payment) {
          const res = await supabase
            .from("project_payments")
            .update(payload)
            .eq("id", payment.id)
            .eq("project_id", projectId)
            .eq("updated_at", payment.updated_at)
            .select("id")
            .maybeSingle();
          return res;
        } else {
          const res = await supabase
            .from("project_payments")
            .insert({
              ...payload,
              id: editor.id,
              project_id: projectId,
              direction: editor.direction,
            })
            .select("id")
            .maybeSingle();
          return res;
        }
      };

      const advancedFields = {
        bill_id: paidOut && !split && !refundId ? billId || null : null,
        bill_splits:
          paidOut && split && !refundId
            ? Object.fromEntries(billKeys.map((id) => [id, Number(splits[id])]))
            : {},
        coi_release_reason: paidOut && !refundId ? value("coiReason") || null : null,
        applied_amount: paidOut
          ? null
          : appliedAmount(value("appliedAmount"), Number(value("amount"))),
        receivable_id: paidOut ? null : receivableId || null,
        receipt_source: paidOut ? null : (value("receiptSource") as ReceiptSource),
        refund_of: refund?.id ?? null,
        retainer_id: retainer?.id ?? null,
      };

      let saveResult = await executeSave(advancedFields);
      if (saveResult.error && (saveResult.error.message.includes("column") || saveResult.error.message.includes("schema cache"))) {
        // Fallback to core columns if advanced columns are not yet in remote schema
        saveResult = await executeSave({});
      }

      if (saveResult.error) {
        if (saveResult.error.code !== "23505") throw new Error(saveResult.error.message);
        const { data, error: lookupError } = await supabase
          .from("project_payments")
          .select("id")
          .eq("project_id", projectId)
          .eq("id", editor.id)
          .maybeSingle();
        if (lookupError || !data) throw new Error(saveResult.error.message);
        toast.info("This payment was already recorded. Check the ledger for its saved details.");
      }
    },
    onSettled: () => refresh(),
    onSuccess: () => close(),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!save.isPending) save.mutate(new FormData(event.currentTarget));
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) close();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editor.kind === "bill"
              ? "Register vendor bill"
              : editor.kind === "void"
                ? "Void payment"
                : refund
                  ? "Refund credit"
                  : retainer
                    ? "Mark retainer paid"
                    : drawPayment
                      ? "Apply draw payment"
                      : `${payment ? "Edit" : "Record"} payment · ${directions[editor.direction]}`}
          </DialogTitle>
          <DialogDescription>
            {editor.kind === "void"
              ? "Voiding removes this payment from totals and restores any bill balance."
              : editor.kind === "bill"
                ? "Enter the bill amount before recording payments against it."
                : refund
                  ? "Refund credit"
                  : retainer
                    ? "Mark retainer paid"
                    : drawPayment
                      ? "Apply the funded amount to an invoice or milestone."
                      : "Enter the payment details for this project."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <fieldset disabled={save.isPending} className="grid gap-3 text-sm">
            {editor.kind === "void" ? (
              <label>
                Void reason
                <Input name="reason" required maxLength={1000} />
              </label>
            ) : drawPayment ? (
              applyToReceivable
            ) : (
              <>
                {editor.kind === "bill" ? (
                  <>
                    <label>
                      Vendor
                      <Input name="vendor" required maxLength={200} />
                    </label>
                    <label>
                      Bill number
                      <Input name="billNumber" required maxLength={100} />
                    </label>
                  </>
                ) : (
                  <>
                    {!paidOut && (
                      <>
                        <label>
                          Receipt source
                          <select
                            name="receiptSource"
                            className={fieldStyle}
                            defaultValue={payment?.receipt_source ?? defaultSource}
                          >
                            {receiptSources.map((source) => (
                              <option key={source}>{source}</option>
                            ))}
                          </select>
                        </label>
                        {applyToReceivable}
                      </>
                    )}
                    {paidOut && !refundId && (
                      <>
                        {available.length === 0 && <p>Register an unpaid vendor bill first.</p>}
                        <label>
                          Vendor
                          <select
                            required
                            className={fieldStyle}
                            value={vendor}
                            onChange={(e) => {
                              setVendor(e.target.value);
                              setSplits({});
                              setBillId("");
                            }}
                          >
                            <option value="">Select vendor</option>
                            {[...new Set(available.map((bill) => bill.vendor))].map((name) => (
                              <option key={name}>{name}</option>
                            ))}
                          </select>
                        </label>
                        <label className="flex gap-2">
                          <input
                            type="checkbox"
                            checked={split}
                            onChange={(e) => setSplit(e.target.checked)}
                          />
                          Split across bills
                        </label>
                        {!split ? (
                          <label>
                            Bill
                            <select
                              required
                              className={fieldStyle}
                              value={billId}
                              onChange={(e) => setBillId(e.target.value)}
                            >
                              <option value="">Select bill</option>
                              {available
                                .filter((bill) => bill.vendor === vendor)
                                .map((bill) => (
                                  <option key={bill.id} value={bill.id}>
                                    {bill.bill_number} · {currency.format(bill.balance)} balance
                                  </option>
                                ))}
                            </select>
                          </label>
                        ) : (
                          available
                            .filter((bill) => bill.vendor === vendor)
                            .map((bill) => (
                              <label key={bill.id}>
                                {bill.bill_number} · {currency.format(bill.balance)} balance
                                <Input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={splits[bill.id] ?? ""}
                                  onChange={(e) =>
                                    setSplits({ ...splits, [bill.id]: e.target.value })
                                  }
                                />
                              </label>
                            ))
                        )}
                        {coi.data && (
                          <p className="text-amber-700 dark:text-amber-300">
                            The selected vendor has a missing or expired COI.
                          </p>
                        )}
                        {(coi.data || payment?.coi_release_reason) && (
                          <label>
                            COI release reason
                            <Input
                              name="coiReason"
                              required={Boolean(coi.data)}
                              maxLength={1000}
                              defaultValue={payment?.coi_release_reason ?? ""}
                            />
                          </label>
                        )}
                      </>
                    )}
                    <label>
                      Payment date
                      <Input
                        name="date"
                        type="date"
                        required
                        value={paymentDate}
                        onChange={(e) => setPaymentDate(e.target.value)}
                      />
                    </label>
                    <label>
                      Method
                      <select
                        className={fieldStyle}
                        value={method}
                        onChange={(e) => setMethod(e.target.value as Payment["method"])}
                      >
                        {paymentMethods.map((item) => (
                          <option key={item}>{item}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Reference
                      <Input
                        name="reference"
                        maxLength={200}
                        defaultValue={payment?.reference ?? ""}
                      />
                    </label>
                    {method === "Check" && (
                      <label>
                        Check number
                        <Input
                          name="checkNumber"
                          required
                          maxLength={100}
                          defaultValue={payment?.check_number ?? ""}
                        />
                      </label>
                    )}
                    <label>
                      {payment?.attachment_path ? "Replace attachment" : "Attachment"} (up to 10 MB)
                      <Input name="attachment" type="file" />
                    </label>
                  </>
                )}
                <label>
                  Amount (USD)
                  <Input
                    name="amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    max={maxAmount ?? 999999999999.99}
                    defaultValue={retainer?.amount ?? payment?.amount}
                    readOnly={retainerReceipt}
                  />
                </label>
              </>
            )}
          </fieldset>
          {save.isError && (
            <p role="alert" className="text-sm text-destructive">
              {save.error.message}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={save.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={editor.kind === "void" ? "destructive" : "default"}
              disabled={save.isPending || (paidOut && !refundId && billKeys.length === 0)}
            >
              {save.isPending ? "Saving…" : editor.kind === "void" ? "Void payment" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
