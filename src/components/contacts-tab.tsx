import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2, Search, Contact as ContactIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { confirm } from "@/components/confirm-dialog";
import { supabase } from "@/integrations/supabase/client";
import { CONTACT_TYPES, useContacts, useContactActions, type Contact } from "@/hooks/use-contacts";

type DealOption = { id: string; address: string | null; city: string | null; lot_number?: string | null };

const FIELDS: { key: keyof Contact; label: string; width?: string }[] = [
  { key: "name", label: "Client / Contact Name", width: "w-52 min-w-[200px]" },
  { key: "company_name", label: "Company / Organization", width: "w-44" },
  { key: "email", label: "Email", width: "w-48" },
  { key: "phone", label: "Phone", width: "w-36" },
  { key: "city", label: "City", width: "w-32" },
  { key: "state", label: "State", width: "w-16" },
];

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

  const addContact = async () => {
    const hasUnfilledClient = contacts.some((contact) =>
      contact.name.trim().toLowerCase() === "new client" &&
      !contact.company_name && !contact.email && !contact.phone && !contact.city && !contact.state,
    );
    if (hasUnfilledClient) {
      toast.info("Fill in the existing New Client row before adding another client.");
      return;
    }
    try {
      await create({ name: "New Client", contact_type: "client" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add contact");
    }
  };

  const deleteContact = async (id: string) => {
    if (!(await confirm({ title: "Remove contact?", confirmLabel: "Remove", destructive: true }))) return;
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

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <ContactIcon className="size-5 text-primary" /> Contacts &amp; Clients
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Direct clients, buyers, lenders, architects, and trade partners tied to active jobs and properties.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="size-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search clients & contacts…"
              className="h-10 pl-8 w-full sm:w-64"
            />
          </div>
          <Button onClick={addContact} className="gap-1.5 min-h-[44px]">
            <Plus className="size-4" /> Add Client
          </Button>
        </div>
      </header>

      <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                {FIELDS.map((f) => (
                  <th key={String(f.key)} className={`text-left px-4 py-3 font-medium whitespace-nowrap ${f.width ?? ""}`}>
                    {f.label}
                  </th>
                ))}
                <th className="text-left px-4 py-3 font-medium whitespace-nowrap">Contact Role</th>
                <th className="text-left px-4 py-3 font-medium whitespace-nowrap">Tied Job / Deal</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {isLoading &&
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i} className="border-t border-border/60">
                    <td colSpan={FIELDS.length + 3} className="px-4 py-3">
                      <Skeleton className="h-6 w-full" />
                    </td>
                  </tr>
                ))}
              {merged.map((c) => (
                <tr key={c.id} className="border-t border-border/60 hover:bg-muted/20">
                  {FIELDS.map((f) => (
                    <td key={String(f.key)} className={`px-4 py-2 ${f.width ?? ""}`}>
                      <div className="flex items-center gap-1.5">
                        <Input
                          value={(c[f.key] as string | null) ?? ""}
                          onChange={(e) => setDraft(c.id, { [f.key]: e.target.value } as Partial<Contact>)}
                          onBlur={() => void saveDraftRef.current(c.id)}
                          className={`h-9 border-transparent hover:border-input focus:border-input ${f.width ?? ""}`}
                        />
                        {f.key === "name" && (
                          <Link
                            to="/contacts/$contactId"
                            params={{ contactId: c.id }}
                            className="shrink-0 text-xs font-medium text-primary underline-offset-2 hover:underline"
                          >
                            Profile
                          </Link>
                        )}
                      </div>
                    </td>
                  ))}
                  <td className="px-4 py-2">
                    <select
                      value={c.contact_type ?? "client"}
                      onChange={(e) => setDraft(c.id, { contact_type: e.target.value })}
                      onBlur={() => void saveDraftRef.current(c.id)}
                      className="h-9 w-40 rounded-md border border-input bg-background px-2 text-sm"
                      aria-label="Contact type"
                    >
                      {CONTACT_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-2">
                    <select
                      value={c.deal_id ?? ""}
                      onChange={(e) => setDraft(c.id, { deal_id: e.target.value || null })}
                      onBlur={() => void saveDraftRef.current(c.id)}
                      className="h-9 w-52 rounded-md border border-input bg-background px-2 text-sm"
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
                  <td className="px-4 py-2 text-right whitespace-nowrap">
                    {savingIds.has(c.id) && <span className="mr-2 text-xs text-muted-foreground">Saving…</span>}
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => deleteContact(c.id)}
                      className="text-muted-foreground hover:text-destructive"
                      aria-label="Remove contact"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </td>
                </tr>
              ))}
              {!isLoading && merged.length === 0 && (
                <tr>
                  <td colSpan={FIELDS.length + 3} className="px-4 py-14 text-center">
                    <p className="font-semibold">No contacts yet</p>
                    <p className="text-sm text-muted-foreground mt-1">
                      Add the clients and partners you work with — then link them to the deal you're estimating or
                      analyzing for them.
                    </p>
                    <Button onClick={addContact} className="mt-4 gap-1.5">
                      <Plus className="size-4" /> Add your first contact
                    </Button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
