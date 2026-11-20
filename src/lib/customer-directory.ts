import type { Contact } from "@/hooks/use-contacts";

export function customerDuplicate(candidate: Partial<Contact>, existing: Partial<Contact>[]) {
  const normalize = (value?: string | null) => value?.trim().toLowerCase() ?? "";
  const email = normalize(candidate.email);
  const name = normalize(candidate.name);
  const company = normalize(candidate.company_name);
  return existing.some((contact) => ["client", "prospect"].includes(contact.contact_type ?? "client") &&
    ((email && email === normalize(contact.email)) ||
      (name && name === normalize(contact.name) && company === normalize(contact.company_name))));
}

export function normalizeCustomerTags(input: string) {
  const tags = new Map<string, string>();
  for (const part of input.split(",")) {
    const tag = part.trim().replace(/\s+/g, " ");
    if (tag && !tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), tag);
  }
  return [...tags.values()];
}

type CustomerImportRow = Partial<Contact> & { name: string };
type CustomerImportIssue = { row: number; reason: string };
export type CustomerImportPreview = { rows: CustomerImportRow[]; issues: CustomerImportIssue[] };

export function previewCustomerImport(source: Record<string, unknown>[], existing: Partial<Contact>[]): CustomerImportPreview {
  const rows: CustomerImportRow[] = [];
  const issues: CustomerImportIssue[] = [];
  const emailValid = (email?: string) => !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  for (const [index, input] of source.entries()) {
    const fields = Object.fromEntries(Object.entries(input).map(([key, value]) => [
      key.trim().toLowerCase().replace(/[ _-]+/g, ""), String(value ?? "").trim(),
    ]));
    const name = fields.customername || fields.name || fields.companyname || fields.company;
    const row: CustomerImportRow = {
      name, contact_type: "client", company_name: fields.companyname || fields.company || null,
      email: fields.email || null, phone: fields.phone || null, city: fields.city || null, state: fields.state || null,
      customer_status: fields.status?.toLowerCase() === "inactive" ? "inactive" : "active",
    };
    const reason = !name ? "Customer name is required"
      : !emailValid(fields.email) || !emailValid(fields.contactemail) ? "Invalid email address"
      : fields.status && !["active", "inactive"].includes(fields.status.toLowerCase()) ? "Status must be Active or Inactive"
      : customerDuplicate(row, existing) || customerDuplicate(row, rows) ? "Duplicate customer"
      : null;
    if (reason) {
      issues.push({ row: ((input as { __rowNum__?: number }).__rowNum__ ?? index + 1) + 1, reason });
      continue;
    }
    if (fields.contactname) {
      const personId = crypto.randomUUID();
      row.primary_contact_id = personId;
      row.related_contacts = [{ id: personId, name: fields.contactname, email: fields.contactemail || null, phone: fields.contactphone || null, role: null }];
    }
    rows.push(row);
  }
  return { rows, issues };
}

export function isCustomerAgreementName(name: string) {
  const label = name.replace(/[_-]+/g, " ");
  return /\b(client|customer|homeowner|property owner)\s+(?:(?:service|construction|building)\s+)?(?:agreement|contract)\b/i.test(label)
    && !/\bsubcontractor\b/i.test(label);
}
