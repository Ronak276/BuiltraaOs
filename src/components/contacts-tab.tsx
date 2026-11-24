import { usePermissions } from "@/hooks/use-permissions";
import { customerDuplicate, normalizeCustomerTags, previewCustomerImport, type CustomerImportPreview } from "@/lib/customer-directory";
import { resolveCompanyId } from "@/hooks/use-company-vendors";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2, Search, Contact as ContactIcon, Loader2, Eye, Edit3, MoreHorizontal, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { confirm } from "@/components/confirm-dialog";
import { supabase } from "@/integrations/supabase/client";
import { CONTACT_TYPES, useContacts, useContactActions, type Contact } from "@/hooks/use-contacts";
import { ContactDetailSheet } from "@/components/contact-detail-sheet";

type DealOption = { id: string; address: string | null; city: string | null; lot_number?: string | null };

const FIELDS: { key: keyof Contact; label: string; placeholder: string; width: string }[] = [
  { key: "name", label: "Client / Contact Name", placeholder: "Contact Name", width: "w-64 min-w-[240px]" },
  { key: "company_name", label: "Company / Organization", placeholder: "Company Name", width: "w-52 min-w-[180px]" },
  { key: "email", label: "Email", placeholder: "name@example.com", width: "w-56 min-w-[200px]" },
  { key: "phone", label: "Phone", placeholder: "(555) 000-0000", width: "w-40 min-w-[140px]" },
  { key: "city", label: "City", placeholder: "City", width: "w-36 min-w-[130px]" },
  { key: "state", label: "State", placeholder: "State", width: "w-24 min-w-[85px]" },
];

function AddClientModal({
  open,
  onOpenChange,
  deals,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deals: DealOption[];
  onSubmit: (data: Partial<Contact> & { name: string }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [contactType, setContactType] = useState("client");
  const [person, setPerson] = useState({ name: "", email: "", phone: "" });
  const [companyName, setCompanyName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [dealId, setDealId] = useState("");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const resetForm = () => {
    setName("");
    setContactType("client");
    setPerson({ name: "", email: "", phone: "" });
    setCompanyName("");
    setEmail("");
    setPhone("");
    setCity("");
    setState("");
    setDealId("");
    setNotes("");
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) resetForm();
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Client / Contact Name is required");
      return;
    }

    setIsSubmitting(true);
    try {
      const related = person.name.trim() ? { id: crypto.randomUUID(), name: person.name.trim(), email: person.email.trim() || null, phone: person.phone.trim() || null, role: null } : null;
      await onSubmit({
        name: name.trim(),
        contact_type: contactType,
        ...(related && { related_contacts: [related], primary_contact_id: related.id }),
        company_name: companyName.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        city: city.trim() || null,
        state: state.trim() || null,
        deal_id: dealId || null,
        notes: notes.trim() || null,
      });
      resetForm();
      onOpenChange(false);
      toast.success("Client added successfully");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add client");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl p-6 sm:rounded-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader className="pb-3 border-b border-border/60">
          <div className="flex items-center gap-3">
            <div className="size-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <ContactIcon className="size-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-foreground">
                Add New Client / Contact
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Add direct clients, buyers, lenders, or architects and tie them to active jobs.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {/* Row 1: Name and Role */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground flex items-center gap-1">
                <span>Client / Contact Name</span>
                <span className="text-destructive">*</span>
              </Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. John Doe / Sarah Jenkins"
                required
                autoFocus
                className="h-9 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">Contact Role</Label>
              <select
                value={contactType}
                onChange={(e) => setContactType(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {CONTACT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 2: Company & Tied Deal */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">Company / Organization</Label>
              <Input
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g. Apex Homes / Family Trust"
                className="h-9 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">Tied Job / Deal</Label>
              <select
                value={dealId}
                onChange={(e) => setDealId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring truncate"
              >
                <option value="">No deal linked</option>
                {deals.map((d) => (
                  <option key={d.id} value={d.id}>
                    {[d.address, d.city].filter(Boolean).join(", ") || "Untitled Job"}
                    {d.lot_number ? ` (Lot ${d.lot_number})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 3: Email & Phone */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">Email Address</Label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. client@example.com"
                className="h-9 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">Phone Number</Label>
              <Input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. (555) 123-4567"
                className="h-9 text-sm"
              />
            </div>
          </div>

          {/* Row 4: City & State */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2 space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">City</Label>
              <Input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Seattle"
                className="h-9 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">State</Label>
              <Input
                value={state}
                onChange={(e) => setState(e.target.value)}
                placeholder="WA"
                maxLength={20}
                className="h-9 text-sm uppercase"
              />
            </div>
          </div>

          <fieldset className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-3">
            <legend className="px-1 text-sm font-medium">Primary contact person</legend>
            <Input aria-label="Contact person name" placeholder="Contact name" value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} />
            <Input type="email" aria-label="Contact person email" placeholder="Contact email" value={person.email} onChange={(e) => setPerson({ ...person, email: e.target.value })} />
            <Input aria-label="Contact person phone" placeholder="Contact phone" value={person.phone} onChange={(e) => setPerson({ ...person, phone: e.target.value })} />
          </fieldset>

          {/* Row 5: Notes */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-foreground">Notes / Comments</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any special requirements, preferred contact time, or project notes..."
              rows={2}
              className="text-sm resize-none"
            />
          </div>

          <DialogFooter className="pt-3 border-t border-border/60 gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting} className="gap-1.5">
              {isSubmitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Adding…
                </>
              ) : (
                <>
                  <Plus className="size-4" /> Add customer
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ContactsTab() {
  const { can, ready } = usePermissions();
  const { data: contacts = [], isLoading } = useContacts();
  const { create, createMany, update, remove } = useContactActions();
  const [drafts, setDrafts] = useState<Record<string, Partial<Contact>>>({});
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());
  const pendingDrafts = useRef(new Map<string, Partial<Contact>>());
  const saveTimers = useRef(new Map<string, number>());
  const savingNow = useRef(new Set<string>());
  const saveDraftRef = useRef<(id: string) => Promise<void>>(async () => {});
  const [q, setQ] = useState("");
  const [status, filterStatus] = useState("all");
  const [tagFilter, setTagFilter] = useState("");
  const [archiveView, setArchiveView] = useState(false);
  const [archiveSaving, setArchiveSaving] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: keyof Contact; asc: boolean }>({ key: "name", asc: true });
  const [importing, setImporting] = useState(false);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [sheetInitialEdit, setSheetInitialEdit] = useState<boolean>(false);

  const { data: deals = [] } = useQuery({
    queryKey: ["contacts-deal-options"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deals")
        .select("id, address, city")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as DealOption[];
    },
  });

  const tags = useMemo(() => {
    const visibleTags = contacts.filter((contact) => !!contact.archived_at === archiveView)
      .flatMap((contact) => contact.customer_tags ?? []);
    return normalizeCustomerTags(visibleTags.join(",")).sort((a, b) => a.localeCompare(b));
  }, [contacts, archiveView]);

  const merged = useMemo(() => {
    const search = q.trim().toLowerCase();
    return contacts.map((contact) => ({ ...contact, ...drafts[contact.id] }))
      .filter((contact) => !!contact.archived_at === archiveView)
      .filter((contact) => !tagFilter || (contact.customer_tags ?? []).some((tag) => tag.toLowerCase() === tagFilter))
      .filter((contact) => status === "all" || (contact.customer_status ?? "active") === status)
      .filter((contact) => !search || [
        contact.name, contact.company_name, contact.email, contact.phone, contact.city, contact.state, contact.contact_type,
        ...(contact.customer_tags ?? []),
        ...(contact.related_contacts ?? []).flatMap((person) => [person.name, person.email, person.phone]),
      ].filter(Boolean).join(" ").toLowerCase().includes(search))
      .sort((a, b) => String(a[sort.key] ?? "").localeCompare(String(b[sort.key] ?? ""), undefined, { numeric: true }) * (sort.asc ? 1 : -1));
  }, [contacts, drafts, q, status, sort, archiveView, tagFilter]);

  async function setArchived(contact: Contact) {
    const restore = !!contact.archived_at;
    setArchiveSaving(contact.id);
    try {
      await update(contact.id, { archived_at: restore ? null : new Date().toISOString() });
      toast.success(restore ? "Customer restored" : "Customer archived");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update archive status.");
    } finally { setArchiveSaving(null); }
  }

  async function saveTags(contact: Contact, input: HTMLInputElement) {
    const previous = contact.customer_tags ?? [];
    const next = normalizeCustomerTags(input.value);
    if (next.length > 30 || next.some((tag) => tag.length > 64)) {
      input.value = previous.join(", ");
      toast.error("Use up to 30 tags, with 64 characters per tag.");
      return;
    }
    input.value = next.join(", ");
    if (JSON.stringify(previous) === JSON.stringify(next)) return;
    try { await update(contact.id, { customer_tags: next }); }
    catch (error) {
      input.value = previous.join(", ");
      toast.error(error instanceof Error ? error.message : "Could not save customer tags.");
    }
  }

  function sortBy(key: keyof Contact) {
    setSort((previous) => ({ key, asc: previous.key !== key || !previous.asc }));
  }

  const [importPreview, setImportPreview] = useState<CustomerImportPreview | null>(null);
  async function importCustomers(file: File) {
    setImporting(true);
    try {
      const xlsx = await import("xlsx");
      const workbook = xlsx.read(await file.arrayBuffer(), { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet) throw new Error("The file does not contain a customer sheet.");
      const raw = xlsx.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
      const companyId = await resolveCompanyId();
      const existing = contacts.filter((contact) => contact.company_id === companyId);
      setImportPreview(previewCustomerImport(raw, existing));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not read the customer import.");
    } finally { setImporting(false); }
  }

  const saveDraft = async (id: string) => {
    const patch = pendingDrafts.current.get(id);
    if (!patch || Object.keys(patch).length === 0) return;
    const timer = saveTimers.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    saveTimers.current.delete(id);
    if (savingNow.current.has(id)) return;
    pendingDrafts.current.delete(id);
    savingNow.current.add(id);
    setSavingIds((ids) => new Set(ids).add(id));
    try {
      await update(id, patch);
      setDrafts((d) => {
        const current = d[id];
        if (!current) return d;
        const remaining = { ...current };
        for (const key of Object.keys(patch) as (keyof Contact)[]) {
          if (Object.is(current[key], patch[key])) delete remaining[key];
        }
        if (Object.keys(remaining).length === 0) {
          const { [id]: _drop, ...rest } = d;
          return rest;
        }
        return { ...d, [id]: remaining };
      });
    } catch (e) {
      pendingDrafts.current.set(id, { ...patch, ...pendingDrafts.current.get(id) });
      toast.error(e instanceof Error ? e.message : "Could not auto-save contact");
    } finally {
      savingNow.current.delete(id);
      setSavingIds((ids) => {
        const next = new Set(ids);
        next.delete(id);
        return next;
      });
      if (pendingDrafts.current.has(id)) {
        const nextTimer = window.setTimeout(() => void saveDraftRef.current(id), 0);
        saveTimers.current.set(id, nextTimer);
      }
    }
  };
  saveDraftRef.current = saveDraft;

  const setDraft = (id: string, patch: Partial<Contact>) => {
    setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
    pendingDrafts.current.set(id, { ...pendingDrafts.current.get(id), ...patch });
    const oldTimer = saveTimers.current.get(id);
    if (oldTimer !== undefined) window.clearTimeout(oldTimer);
    saveTimers.current.set(id, window.setTimeout(() => void saveDraftRef.current(id), 700));
  };

  useEffect(() => () => {
    for (const timer of saveTimers.current.values()) window.clearTimeout(timer);
    saveTimers.current.clear();
  }, []);

  const isBlankClient = (contact: Contact) =>
    contact.name.trim().toLowerCase() === "new client" &&
    !contact.company_name &&
    !contact.email &&
    !contact.phone &&
    !contact.city &&
    !contact.state;

  const deleteContact = async (id: string) => {
    const contact = contacts.find((c) => c.id === id);
    const isBlank = contact && isBlankClient(contact);
    if (!isBlank) {
      if (!(await confirm({ title: "Remove contact?", confirmLabel: "Remove", destructive: true }))) return;
    }
    try {
      await remove(id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove contact");
    }
  };

  const dealLabel = (d: DealOption) => {
    const loc = [d.address, d.city].filter(Boolean).join(", ");
    const lot = d.lot_number ? ` (Lot ${d.lot_number})` : "";
    return `${loc || "Untitled Job / Property"}${lot}`;
  };

  const selectedContact = contacts.find((c) => c.id === selectedContactId) || null;

  if (!can.edit) {
    return (
      <section className="space-y-3">
        <h1 className="text-xl font-bold">Customers &amp; Contacts</h1>
        <Input aria-label="Search contacts" placeholder="Search contacts" value={q} onChange={(event) => setQ(event.target.value)} />
        {(!ready || isLoading) && <p>Loading contacts…</p>}
        {merged.map((contact) => <Link key={contact.id} to="/contacts/$contactId" params={{ contactId: contact.id }} className="block rounded-lg border p-3">
          <strong>{contact.name}</strong><span className="ml-2 text-sm text-muted-foreground">{contact.company_name}</span>
        </Link>)}
      </section>
    );
  }

  return (
    <div className="space-y-5 w-full">
      {/* Header bar matching Vendor Directory layout */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <ContactIcon className="size-5 text-primary" /> Customers &amp; Contacts
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Direct clients, buyers, lenders, architects, and trade partners tied to active jobs and properties.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
          <div className="relative">
            <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search clients & contacts…"
              className="h-10 pl-9 pr-3 rounded-full border-border bg-card w-full sm:w-56 lg:w-64 text-sm shadow-xs focus-visible:ring-primary/20"
            />
          </div>
          <select aria-label="Customer archive view" className="h-10 rounded-md border bg-background px-2 text-sm"
            value={archiveView ? "archived" : "current"} onChange={(event) => {
              setArchiveView(event.target.value === "archived"); setTagFilter(""); filterStatus("all");
            }}>
            <option value="current">Current customers</option><option value="archived">Archived customers</option>
          </select>
          <select aria-label="Filter customers by tag" className="h-10 rounded-md border bg-background px-2 text-sm" value={tagFilter}
            onChange={(event) => setTagFilter(event.target.value)}>
            <option value="">All tags</option>
            {tags.map((tag) => <option key={tag.toLowerCase()} value={tag.toLowerCase()}>{tag}</option>)}
          </select>
          <select aria-label="Customer status filter" className="h-10 rounded-md border bg-background px-2 text-sm" value={status} onChange={(e) => filterStatus(e.target.value)}>
            <option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
          </select>
          <label className="cursor-pointer rounded-md border px-3 py-2 text-sm">
            {importing ? "Importing…" : "Import customers"}
            <input type="file" accept=".xlsx,.xls,.csv" aria-label="Import customers" className="sr-only" disabled={importing} onChange={(event) => {
              const file = event.target.files?.[0]; event.target.value = ""; if (file) void importCustomers(file);
            }} />
          </label>
          {importPreview && <Dialog open onOpenChange={(open) => { if (!open && !importing) setImportPreview(null); }}>
            <DialogContent className="max-w-xl">
              <DialogHeader><DialogTitle>Preview customer import</DialogTitle></DialogHeader>
              <p className="text-sm">{importPreview.rows.length} ready to import · {importPreview.issues.length} invalid</p>
              <ul className="max-h-52 overflow-auto text-sm">
                {importPreview.issues.map((issue) => <li key={issue.row}>Row {issue.row} · {issue.reason}</li>)}
                {importPreview.rows.map((row, index) => <li key={index}>{row.name}{row.email && ` · ${row.email}`}</li>)}
              </ul>
              <Button disabled={importing || !importPreview.rows.length} onClick={async () => {
                setImporting(true);
                try {
                  await createMany(importPreview.rows);
                  toast.success(`Imported ${importPreview.rows.length} customers.`);
                  setImportPreview(null);
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "Customer import failed.");
                } finally { setImporting(false); }
              }}>Import valid rows</Button>
            </DialogContent>
          </Dialog>}
          <Button
            onClick={() => setIsAddOpen(true)}
            className="gap-1.5 h-10 px-4 rounded-full shrink-0 whitespace-nowrap shadow-xs cursor-pointer font-medium"
          >
            <Plus className="size-4" /> Add customer
          </Button>
        </div>
      </header>

      {/* Full-width Responsive Table Card */}
      <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden w-full">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground border-b border-border/80 sticky top-0 z-20">
              <tr>
                {FIELDS.map((f) => {
                  const isName = f.key === "name";
                  return (
                    <th
                      key={String(f.key)}
                      className={cn(
                        "text-left px-3 py-2.5 font-semibold whitespace-nowrap",
                        f.width,
                        isName && "sticky left-0 z-20 bg-muted/95 backdrop-blur-xs border-r border-border/50 shadow-[6px_0_10px_-4px_rgba(0,0,0,0.06)]",
                      )}
                    >
                      <button type="button" onClick={() => sortBy(f.key)}>{f.label}{sort.key === f.key && (sort.asc ? " ↑" : " ↓")}</button>
                    </th>
                  );
                })}
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap w-44 min-w-[150px]"><button type="button" onClick={() => sortBy("contact_type")}>Contact role</button></th>
                <th className="px-3 py-2 text-left"><button type="button" onClick={() => sortBy("customer_status")}>Status</button></th>
                <th className="px-3 py-2 text-left">Primary contact</th>
                <th className="min-w-40 px-3 py-2 text-left">Tags</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap w-60 min-w-[210px]">Tied Job / Deal</th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap w-32 min-w-[120px]">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading &&
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i} className="border-t border-border/60">
                    <td colSpan={FIELDS.length + 6} className="px-3 py-2.5">
                      <Skeleton className="h-7 w-full" />
                    </td>
                  </tr>
                ))}
              {merged.map((c) => (
                <tr key={c.id} className="border-t border-border/50 hover:bg-muted/20 transition-colors">
                  {FIELDS.map((f) => {
                    const isName = f.key === "name";
                    return (
                      <td
                        key={String(f.key)}
                        className={cn(
                          "px-2.5 py-1.5 align-middle",
                          f.width,
                          isName && "sticky left-0 z-10 bg-card/95 backdrop-blur-xs border-r border-border/50 shadow-[6px_0_10px_-4px_rgba(0,0,0,0.06)]",
                        )}
                      >
                        <div className="flex items-center gap-1.5">
                          <Input
                            value={(c[f.key] as string | null) ?? ""}
                            placeholder={f.placeholder}
                            onChange={(e) => setDraft(c.id, { [f.key]: e.target.value } as Partial<Contact>)}
                            onBlur={() => void saveDraftRef.current(c.id)}
                            className="h-8 text-xs px-2.5 py-1 rounded-md w-full shadow-2xs font-normal bg-background/80 hover:bg-background focus:bg-background border border-input hover:border-ring focus:border-primary focus-visible:ring-1 focus-visible:ring-primary/30"
                          />
                          {isName && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedContactId(c.id);
                                setSheetInitialEdit(false);
                              }}
                              className="shrink-0 p-1 text-muted-foreground hover:text-primary transition rounded cursor-pointer"
                              title="Open Slide-Over Sheet"
                            >
                              <Eye className="size-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    );
                  })}
                  <td className="px-2.5 py-1.5 align-middle">
                    <select
                      value={c.contact_type ?? "client"}
                      onChange={(e) => setDraft(c.id, { contact_type: e.target.value })}
                      onBlur={() => void saveDraftRef.current(c.id)}
                      className="h-8 w-full rounded-md border border-input bg-background/80 hover:bg-background focus:bg-background px-2 text-xs shadow-2xs focus:outline-none focus:ring-1 focus:ring-primary"
                      aria-label="Contact type"
                    >
                      {CONTACT_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <select aria-label={`Status for ${c.name}`} value={c.customer_status ?? "active"}
                      onChange={(e) => setDraft(c.id, { customer_status: e.target.value === "inactive" ? "inactive" : "active" })}
                      className="rounded border bg-background px-2 py-1">
                      <option value="active">Active</option><option value="inactive">Inactive</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">{c.related_contacts?.find((person) => person.id === c.primary_contact_id)?.name || "—"}</td>
                  <td className="px-3 py-2">
                    <Input key={(c.customer_tags ?? []).join(",")} aria-label={`Tags for ${c.name}`} className="h-8 min-w-36 text-xs"
                      defaultValue={(c.customer_tags ?? []).join(", ")} placeholder="Comma-separated tags"
                      onBlur={(event) => void saveTags(c, event.currentTarget)}
                      onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} />
                  </td>
                  <td className="px-2.5 py-1.5 align-middle">
                    <select
                      value={c.deal_id ?? ""}
                      onChange={(e) => setDraft(c.id, { deal_id: e.target.value || null })}
                      onBlur={() => void saveDraftRef.current(c.id)}
                      className="h-8 w-full rounded-md border border-input bg-background/80 hover:bg-background focus:bg-background px-2 text-xs shadow-2xs focus:outline-none focus:ring-1 focus:ring-primary truncate"
                      aria-label="Linked deal"
                    >
                      <option value="">No deal linked</option>
                      {deals.map((d) => (
                        <option key={d.id} value={d.id}>
                          {dealLabel(d)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2.5 py-1.5 text-right whitespace-nowrap align-middle">
                    <div className="flex items-center justify-end gap-1">
                      {savingIds.has(c.id) && <span className="mr-2 text-[10px] text-muted-foreground font-mono">Saving…</span>}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-7 p-0 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                            aria-label="Contact actions"
                          >
                            <MoreHorizontal className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44">
                          <DropdownMenuItem asChild>
                            <Link to="/contacts/$contactId" params={{ contactId: c.id }} className="flex items-center gap-2 cursor-pointer">
                              <User className="size-3.5" /> Full Profile
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              setSelectedContactId(c.id);
                              setSheetInitialEdit(false);
                            }}
                            className="flex items-center gap-2 cursor-pointer"
                          >
                            <Eye className="size-3.5" /> Quick View
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              setSelectedContactId(c.id);
                              setSheetInitialEdit(true);
                            }}
                            className="flex items-center gap-2 cursor-pointer"
                          >
                            <Edit3 className="size-3.5" /> Edit Details
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={archiveSaving !== null}
                            onClick={() => void setArchived(c)}
                            className="flex items-center gap-2 cursor-pointer"
                          >
                            {archiveSaving === c.id ? "Saving…" : c.archived_at ? "Restore Contact" : "Archive Contact"}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => deleteContact(c.id)}
                            className="flex items-center gap-2 text-destructive focus:text-destructive cursor-pointer"
                          >
                            <Trash2 className="size-3.5" /> Delete Contact
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </td>
                </tr>
              ))}
              {!isLoading && merged.length === 0 && (
                <tr>
                  <td colSpan={FIELDS.length + 6} className="px-4 py-14 text-center">
                    <p className="font-semibold text-sm">{archiveView ? "No archived customers found" : "No contacts found"}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Add the clients and partners you work with — then link them to the deal you're estimating or
                      analyzing for them.
                    </p>
                    <Button onClick={() => setIsAddOpen(true)} className="mt-4 gap-1.5 h-9 rounded-full text-xs">
                      <Plus className="size-3.5" /> Add customer
                    </Button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add customer Dialog Modal */}
      <AddClientModal
        open={isAddOpen}
        onOpenChange={setIsAddOpen}
        deals={deals}
        onSubmit={async (data) => {
          const companyId = await resolveCompanyId();
          if (["client", "prospect"].includes(data.contact_type ?? "client") && customerDuplicate(data, contacts.filter((contact) => contact.company_id === companyId))) {
            throw new Error("A matching customer already exists. Open their existing profile to update it.");
          }
          await create(data);
        }}
      />

      {/* View & Edit Slide-Over Sheet */}
      <ContactDetailSheet
        contact={selectedContact}
        open={!!selectedContactId}
        onOpenChange={(isOpen) => {
          if (!isOpen) setSelectedContactId(null);
        }}
        deals={deals}
        initialEditMode={sheetInitialEdit}
        onDeleteContact={deleteContact}
      />
    </div>
  );
}
