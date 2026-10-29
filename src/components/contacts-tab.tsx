import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2, Search, Contact as ContactIcon, Loader2, Eye, Edit3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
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
      await onSubmit({
        name: name.trim(),
        contact_type: contactType,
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
                  <Plus className="size-4" /> Add Client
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
  const { data: contacts = [], isLoading } = useContacts();
  const { create, update, remove } = useContactActions();
  const [drafts, setDrafts] = useState<Record<string, Partial<Contact>>>({});
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());
  const pendingDrafts = useRef(new Map<string, Partial<Contact>>());
  const saveTimers = useRef(new Map<string, number>());
  const savingNow = useRef(new Set<string>());
  const saveDraftRef = useRef<(id: string) => Promise<void>>(async () => {});
  const [q, setQ] = useState("");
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

  const merged = useMemo(
    () =>
      contacts
        .map((c) => ({ ...c, ...drafts[c.id] }))
        .filter((c) =>
          q.trim()
            ? [c.name, c.company_name, c.email, c.phone, c.city, c.state, c.contact_type]
                .filter(Boolean)
                .join(" ")
                .toLowerCase()
                .includes(q.trim().toLowerCase())
            : true,
        ),
    [contacts, drafts, q],
  );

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

  return (
    <div className="space-y-5 w-full">
      {/* Header bar matching Vendor Directory layout */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <ContactIcon className="size-5 text-primary" /> Contacts &amp; Clients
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
          <Button
            onClick={() => setIsAddOpen(true)}
            className="gap-1.5 h-10 px-4 rounded-full shrink-0 whitespace-nowrap shadow-xs cursor-pointer font-medium"
          >
            <Plus className="size-4" /> Add Client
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
                      {f.label}
                    </th>
                  );
                })}
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap w-44 min-w-[150px]">Contact Role</th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap w-60 min-w-[210px]">Tied Job / Deal</th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap w-32 min-w-[120px]">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading &&
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i} className="border-t border-border/60">
                    <td colSpan={FIELDS.length + 3} className="px-3 py-2.5">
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
                    {savingIds.has(c.id) && <span className="mr-2 text-[10px] text-muted-foreground">Saving…</span>}
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => {
                        setSelectedContactId(c.id);
                        setSheetInitialEdit(false);
                      }}
                      className="size-7 text-muted-foreground hover:text-primary mr-0.5 cursor-pointer"
                      title="View Details in Sheet"
                      aria-label="View contact"
                    >
                      <Eye className="size-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => {
                        setSelectedContactId(c.id);
                        setSheetInitialEdit(true);
                      }}
                      className="size-7 text-muted-foreground hover:text-primary mr-0.5 cursor-pointer"
                      title="Edit Details in Sheet"
                      aria-label="Edit contact"
                    >
                      <Edit3 className="size-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => deleteContact(c.id)}
                      className="size-7 text-muted-foreground hover:text-destructive cursor-pointer"
                      aria-label="Remove contact"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </td>
                </tr>
              ))}
              {!isLoading && merged.length === 0 && (
                <tr>
                  <td colSpan={FIELDS.length + 3} className="px-4 py-14 text-center">
                    <p className="font-semibold text-sm">No contacts found</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Add the clients and partners you work with — then link them to the deal you're estimating or
                      analyzing for them.
                    </p>
                    <Button onClick={() => setIsAddOpen(true)} className="mt-4 gap-1.5 h-9 rounded-full text-xs">
                      <Plus className="size-3.5" /> Add Client
                    </Button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Client Dialog Modal */}
      <AddClientModal
        open={isAddOpen}
        onOpenChange={setIsAddOpen}
        deals={deals}
        onSubmit={async (data) => {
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
