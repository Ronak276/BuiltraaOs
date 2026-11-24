import type { Database, Tables } from "@/integrations/supabase/types";

export const paymentMethods = ["Check", "Wire", "ACH", "Cash", "Card", "Other"] as const;
export const receiptSources = ["Client", "Lender", "Self-funded", "Other"] as const;
export type PaymentInsert = Database["public"]["Tables"]["project_payments"]["Insert"];
type Payment = Tables<"project_payments">;
type CsvRow = { line: number; cells: string[]; error?: string };
export type PaymentImportRow = {
  line: number;
  payment?: PaymentInsert;
  error?: string;
  saved?: boolean;
};

const headers = [
  "direction",
  "payment_date",
  "method",
  "amount",
  "reference",
  "check_number",
  "bill_id",
  "receipt_source",
  "receivable_id",
  "status",
  "void_reason",
  "funding_draw_id",
  "coi_release_reason",
  "bill_splits",
  "applied_amount",
  "refund_of",
  "retainer_id",
] as const;

function parseRows(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let field = "";
  let state: "plain" | "quoted" | "closed" = "plain";
  let line = 1;
  let start = 1;
  let error: string | undefined;
  const endField = () => {
    cells.push(field);
    field = "";
    state = "plain";
  };
  const endRow = () => {
    endField();
    if (error || cells.some((cell) => cell.trim())) rows.push({ line: start, cells, error });
    if (rows.length > 501) throw new Error("Import up to 500 payment rows per file.");
    cells = [];
    error = undefined;
  };

  const contents = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < contents.length; i++) {
    const char = contents[i];
    if (state === "quoted") {
      if (char === '"' && contents[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        state = "closed";
      } else {
        field += char;
        if (char === "\n") line++;
      }
    } else if (char === "\n") {
      endRow();
      start = ++line;
    } else if (char === ",") {
      endField();
    } else if (char === '"' && state === "plain" && field === "") {
      state = "quoted";
    } else {
      if (state === "closed" || char === '"') error = "Invalid CSV quoting.";
      field += char;
    }
  }
  if ((state as string) === "quoted") error = "Unclosed quoted field.";
  endRow();
  return rows;
}

export function readPaymentCsv(
  text: string,
  projectId: string,
  billIds: ReadonlySet<string>,
  receivableIds: ReadonlySet<string>,
  defaultSource: NonNullable<Payment["receipt_source"]>,
): PaymentImportRow[] {
  const [header, ...rows] = parseRows(text);
  if (!header || header.error) throw new Error("Enter a valid CSV header.");
  const columns = header.cells.map((cell) => cell.trim().toLowerCase());
  const required = ["direction", "payment_date", "method", "amount"];
  if (
    new Set(columns).size !== columns.length ||
    required.some((name) => !columns.includes(name))
  ) {
    throw new Error("Use a unique header for direction, payment_date, method, and amount.");
  }
  if (!rows.length) throw new Error("The file contains no payments.");

  return rows.map((row) => {
    const fail = (error: string): PaymentImportRow => ({ line: row.line, error });
    if (row.error) return fail(row.error);
    if (row.cells.length !== columns.length)
      return fail("The number of fields differs from the header.");
    const field = (name: string) => row.cells[columns.indexOf(name)]?.trim() ?? "";
    const direction = field("direction").toLowerCase().replace(/ +/g, "_");
    const date = field("payment_date");
    const method = paymentMethods.find(
      (item) => item.toLowerCase() === field("method").toLowerCase(),
    );
    const amount = Number(field("amount"));
    const bill = field("bill_id");
    let splits: Record<string, number> = {};
    if (field("bill_splits")) {
      try {
        const data: unknown = JSON.parse(field("bill_splits"));
        if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
        const pairs = Object.entries(data);
        if (
          pairs.some(
            ([id, amount]) =>
              !billIds.has(id) ||
              typeof amount !== "number" ||
              !Number.isFinite(amount) ||
              amount <= 0,
          )
        )
          throw new Error();
        splits = Object.fromEntries(pairs);
      } catch {
        return fail("Use a JSON object of project bill IDs and positive amounts for bill splits.");
      }
    }
    const splitCount = Object.keys(splits).length;
    const receivable = field("receivable_id");
    const check = field("check_number");
    const source = receiptSources.find(
      (item) => item.toLowerCase() === field("receipt_source").toLowerCase(),
    );
    if (direction !== "received" && direction !== "paid_out")
      return fail("Use received or paid_out for direction.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000"))
      return fail("Use a valid YYYY-MM-DD date.");
    const parsedDate = new Date(date + "T00:00:00Z");
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date)
      return fail("Use a valid YYYY-MM-DD date.");
    if (!method) return fail("Choose a supported payment method.");
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(field("amount")) || !(amount > 0))
      return fail("Use a positive amount with up to two decimal places.");
    if (method === "Check" && !check) return fail("A check number is required.");
    if (direction === "paid_out" && (splitCount ? Boolean(bill) : !billIds.has(bill)))
      return fail("Use a vendor bill ID from this project for the payout.");
    if (direction === "received" && (bill || splitCount))
      return fail("A received payment cannot have a vendor bill.");
    if (receivable && (direction !== "received" || !receivableIds.has(receivable)))
      return fail("Use an invoice or milestone ID from this project on a received payment.");
    if (field("receipt_source") && (direction !== "received" || !source))
      return fail("Invalid receipt source.");
    if (
      (field("status") && field("status").toLowerCase() !== "posted") ||
      field("void_reason") ||
      field("funding_draw_id") ||
      field("refund_of") ||
      field("retainer_id")
    ) {
      return fail("Only posted manual payments can be imported.");
    }

    return {
      line: row.line,
      payment: {
        id: crypto.randomUUID(),
        project_id: projectId,
        direction,
        payment_date: date,
        method,
        amount,
        reference: field("reference") || null,
        check_number: method === "Check" ? check : null,
        bill_id: bill || null,
        bill_splits: splits,
        coi_release_reason: field("coi_release_reason") || null,
        applied_amount: field("applied_amount") ? Number(field("applied_amount")) : null,
        receivable_id: receivable || null,
        attachment_path: null,
        receipt_source: direction === "received" ? (source ?? defaultSource) : null,
      },
    };
  });
}

export function paymentCsv(payments: Payment[]) {
  const escape = (value: string | number | null | Record<string, number>) => {
    const raw = typeof value === "object" && value ? JSON.stringify(value) : String(value ?? "");
    const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(raw) ? "'" + raw : raw;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return (
    [
      headers.join(","),
      ...payments.map((payment) =>
        headers
          .map((name) =>
            escape(
              name === "status"
                ? payment.void_reason
                  ? "voided"
                  : payment.approval_status
                : payment[name],
            ),
          )
          .join(","),
      ),
    ].join("\r\n") + "\r\n"
  );
}
