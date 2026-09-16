import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2, Truck, Search, Contact as ContactIcon } from "lucide-react";
import { TopBar } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { confirm } from "@/components/confirm-dialog";
import { useCompanyVendors, useVendorActions, type CompanyVendor } from "@/hooks/use-company-vendors";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ContactsTab } from "@/components/contacts-tab";

export const Route = createFileRoute("/_authenticated/vendors")({
  head: () => ({
    meta: [
      { title: "BuildOS — Directory" },
      { name: "description", content: "Your company's vendor directory — subs, suppliers and trade partners you assign to estimate line items and schedule tasks." },
      { property: "og:title", content: "BuildOS — Directory" },
      { property: "og:description", content: "Manage the vendors your team assigns to estimates and schedules." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DirectoryPage,
});

const FIELDS: { key: keyof CompanyVendor; label: string; width?: string; numeric?: boolean }[] = [
  { key: "name", label: "Name", width: "w-56 min-w-[220px]" },
  { key: "category", label: "Trade / Category", width: "w-40" },
  { key: "contact_name", label: "Primary contact", width: "w-40" },
  { key: "phone", label: "Phone", width: "w-36" },
  { key: "email", label: "Email", width: "w-48" },
  { key: "deposit_pct", label: "Deposit %", width: "w-24", numeric: true },
  { key: "net_days", label: "Net days", width: "w-24", numeric: true },
  { key: "payment_terms", label: "Payment notes", width: "w-40" },
  { key: "city", label: "City", width: "w-32" },
  { key: "state", label: "State", width: "w-16" },
];

function DirectoryPage() {
  return (
    <div>
      <TopBar title="Directory" />
      <div className="p-4 sm:p-6">
        <Tabs defaultValue="vendors" className="space-y-6">
          <TabsList>
            <TabsTrigger value="vendors" className="gap-1.5">
              <Truck className="size-4" /> Vendors
            </TabsTrigger>
            <TabsTrigger value="contacts" className="gap-1.5">
              <ContactIcon className="size-4" /> Contacts
            </TabsTrigger>
          </TabsList>
          <TabsContent value="vendors">
            <VendorsPanel />
          </TabsContent>
          <TabsContent value="contacts">
            <ContactsTab />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

function VendorsPanel() {
  const { data: vendors = [], isLoading } = useCompanyVendors();
  const { create, update, remove } = useVendorActions();
  const [drafts, setDrafts] = useState<Record<string, Partial<CompanyVendor>>>({});
  const [q, setQ] = useState("");

  const merged = useMemo(
    () =>
      vendors
        .map((v) => ({ ...v, ...drafts[v.id] }))
        .filter((v) =>
          q.trim()
            ? [v.name, v.category, v.contact_name, v.city, v.state]
                .filter(Boolean)
                .join(" ")
                .toLowerCase()
                .includes(q.trim().toLowerCase())
            : true,
        ),
    [vendors, drafts, q],
  );

  const setDraft = (id: string, patch: Partial<CompanyVendor>) =>
    setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));

  const save = async (id: string) => {
    const patch = drafts[id];
    if (!patch) return;
    try {
      await update(id, patch);
      setDrafts((d) => {
        const { [id]: _drop, ...rest } = d;
        return rest;
      });
      toast.success("Vendor saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save vendor");
    }
  };

  const addVendor = async () => {
    try {
      await create({ name: "New vendor" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add vendor");
    }
  };

  const deleteVendor = async (id: string) => {
    if (!(await confirm({ title: "Remove vendor?", confirmLabel: "Remove", destructive: true }))) return;
    try {
      await remove(id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove vendor");
    }
  };

  return (
    <div className="space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold flex items-center gap-2">
              <Truck className="size-5 text-amber-500" /> Vendor directory
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Your company's subs, suppliers and trade partners. Assign them to estimate line items and schedule tasks.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="size-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search vendors…"
                className="h-10 pl-8 w-full sm:w-56"
              />
            </div>
            <Button onClick={addVendor} className="gap-1.5 min-h-[44px]">
              <Plus className="size-4" /> Add vendor
            </Button>
          </div>
        </header>

        <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1200px] text-sm">
              <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  {FIELDS.map((f) => (
                    <th key={String(f.key)} className={`text-left px-4 py-3 font-medium whitespace-nowrap ${f.width ?? ""}`}>
                      {f.label}
                    </th>
                  ))}
                  <th className="text-center px-4 py-3 font-medium">Active</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {isLoading &&
                  Array.from({ length: 4 }).map((_, i) => (
                    <tr key={i} className="border-t border-border/60">
                      <td colSpan={FIELDS.length + 2} className="px-4 py-3">
                        <Skeleton className="h-6 w-full" />
                      </td>
                    </tr>
                  ))}
                {merged.map((v) => (
                  <tr key={v.id} className="border-t border-border/60 hover:bg-muted/20">
                    {FIELDS.map((f) => (
                      <td key={String(f.key)} className={`px-4 py-2 ${f.width ?? ""}`}>
                        <Input
                          type={f.numeric ? "number" : "text"}
                          value={(v[f.key] as string | number | null) ?? ""}
                          placeholder={f.numeric ? "—" : undefined}
                          onChange={(e) =>
                            setDraft(v.id, {
                              [f.key]: f.numeric
                                ? e.target.value === ""
                                  ? null
                                  : Number(e.target.value)
                                : e.target.value,
                            } as Partial<CompanyVendor>)
                          }
                          className={`h-9 border-transparent hover:border-input focus:border-input ${f.width ?? ""}`}
                        />
                      </td>
                    ))}
                    <td className="px-4 py-2 text-center">
                      <Switch
                        checked={!!v.is_active}
                        onCheckedChange={(c) => update(v.id, { is_active: c })}
                      />
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {drafts[v.id] && (
                        <Button size="sm" onClick={() => save(v.id)} className="mr-1">
                          Save
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => deleteVendor(v.id)}
                        className="text-muted-foreground hover:text-destructive"
                        aria-label="Remove vendor"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
                {!isLoading && merged.length === 0 && (
                  <tr>
                    <td colSpan={FIELDS.length + 2} className="px-4 py-14 text-center">
                      <p className="font-semibold">No vendors yet</p>
                      <p className="text-sm text-muted-foreground mt-1">
                        Add the subs and suppliers you work with — they'll show up when you assign work on an estimate or schedule.
                      </p>
                      <Button onClick={addVendor} className="mt-4 gap-1.5">
                        <Plus className="size-4" /> Add your first vendor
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
