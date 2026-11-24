import { useMutation } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type Receivable = Tables<"project_receivables">;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function CopyPaymentId({ id }: { id: string }) {
  return (
    <Button
      size="sm"
      variant="link"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(id);
          toast.success("Copied CSV ID");
        } catch {
          toast.error("Clipboard unavailable");
        }
      }}
    >
      Copy CSV ID
    </Button>
  );
}

export function PayoutApprovalSettings({
  projectId,
  limit,
  canManage,
  refresh,
}: {
  projectId: string;
  limit: number | null;
  canManage: boolean;
  refresh: () => Promise<void>;
}) {
  const save = useMutation({
    mutationFn: async (value: string) => {
      const { error } = await supabase.from("project_payment_settings").upsert({
        project_id: projectId,
        payout_approval_limit: value === "" ? null : Number(value),
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Payout approval limit saved");
    },
  });
  return (
    <details className="space-y-3 rounded-md border p-4">
      <summary className="cursor-pointer font-medium">Payout approval</summary>
      <p className="text-sm">
        {limit === null
          ? "No payout approval limit is set."
          : `Payouts above ${usd.format(limit)} require approval from another authorized user.`}
      </p>
      {canManage && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(String(new FormData(event.currentTarget).get("limit") ?? ""));
          }}
        >
          <label className="text-sm">
            Approval limit (USD)
            <Input
              key={limit ?? "unset"}
              name="limit"
              type="number"
              min="0"
              max="999999999999.99"
              step="0.01"
              defaultValue={limit ?? ""}
              placeholder="No limit"
            />
          </label>
          <Button type="submit" disabled={save.isPending}>
            Save limit
          </Button>
          {save.isError && (
            <p role="alert" className="text-sm text-destructive">
              {save.error.message}
            </p>
          )}
        </form>
      )}
    </details>
  );
}

export function ReceivablesRegister({
  projectId,
  rows,
  canEdit,
  refresh,
}: {
  projectId: string;
  rows: Receivable[];
  canEdit: boolean;
  refresh: () => Promise<void>;
}) {
  const save = useMutation({
    mutationFn: async (form: FormData) => {
      const label = String(form.get("label") ?? "").trim();
      const kind = form.get("kind") === "Milestone" ? "Milestone" : "Invoice";
      if (!label) throw new Error("Enter an invoice number or milestone name.");
      const { error } = await supabase.from("project_receivables").insert({
        project_id: projectId,
        kind,
        label,
        amount: Number(form.get("amount")),
        due_date: String(form.get("dueDate") ?? "") || null,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => refresh(),
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!save.isPending) save.mutate(new FormData(form), { onSuccess: () => form.reset() });
  };

  return (
    <details className="space-y-3 rounded-md border p-4">
      <summary className="cursor-pointer font-medium">Invoices and milestones</summary>
      {canEdit && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
          <label className="text-sm">
            Type
            <select
              name="kind"
              className="block h-9 rounded-md border border-input bg-background px-3"
            >
              <option>Invoice</option>
              <option>Milestone</option>
            </select>
          </label>
          <label className="text-sm">
            Invoice number or milestone
            <Input name="label" maxLength={200} required />
          </label>
          <label className="text-sm">
            Amount (USD)
            <Input
              name="amount"
              type="number"
              min="0.01"
              max="999999999999.99"
              step="0.01"
              required
            />
          </label>
          <label className="text-sm">
            Due date
            <Input name="dueDate" type="date" />
          </label>
          <Button type="submit" disabled={save.isPending}>
            Add
          </Button>
          {save.isError && (
            <p role="alert" className="text-sm text-destructive">
              {save.error.message}
            </p>
          )}
        </form>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            {[
              "Type",
              "Invoice / Milestone",
              "Due",
              "Amount",
              "Received",
              "Balance",
              "Status",
              "CSV",
            ].map((heading) => (
              <TableHead key={heading}>{heading}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={8}>No invoices or milestones recorded.</TableCell>
            </TableRow>
          )}
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell>{row.kind}</TableCell>
              <TableCell>{row.label}</TableCell>
              <TableCell>{row.due_date ?? "—"}</TableCell>
              <TableCell>{usd.format(row.amount)}</TableCell>
              <TableCell>{usd.format(row.paid_amount)}</TableCell>
              <TableCell>{usd.format(row.balance)}</TableCell>
              <TableCell>
                {row.balance === 0 ? "Paid" : row.paid_amount > 0 ? "Partial" : "Unpaid"}
              </TableCell>
              <TableCell>
                <CopyPaymentId id={row.id} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </details>
  );
}
