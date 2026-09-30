import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Plus,
  Trash2,
  Truck,
  Search,
  Contact as ContactIcon,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Send,
  FileText,
  ExternalLink,
  Copy,
  Check,
  Calendar,
  Sparkles,
  Loader2,
  Eye,
  RefreshCw,
} from "lucide-react";
import { TopBar } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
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
  { key: "name", label: "Name", width: "w-52 min-w-[200px]" },
  { key: "category", label: "Trade / Category", width: "w-36" },
  { key: "contact_name", label: "Primary contact", width: "w-36" },
  { key: "phone", label: "Phone", width: "w-32" },
  { key: "email", label: "Email", width: "w-44" },
  { key: "city", label: "City", width: "w-28" },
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
              <Truck className="size-4" /> Vendors &amp; Compliance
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
  const { data: vendors = [], isLoading, refetch } = useCompanyVendors();
  const { create, update, remove } = useVendorActions();
  const [drafts, setDrafts] = useState<Record<string, Partial<CompanyVendor>>>({});
  const [q, setQ] = useState("");

  // Dialog states for S16 Self-Onboarding
  const [selectedVendorDocs, setSelectedVendorDocs] = useState<CompanyVendor | null>(null);
  const [inviteModalVendor, setInviteModalVendor] = useState<CompanyVendor | null>(null);
  const [inviteEmailInput, setInviteEmailInput] = useState("");
  const [isSendingInvite, setIsSendingInvite] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [activeInviteResult, setActiveInviteResult] = useState<{
    vendorName: string;
    email: string;
    inviteUrl: string;
    provider?: string;
  } | null>(null);

  const merged = useMemo(
    () =>
      vendors
        .map((v) => ({ ...v, ...drafts[v.id] }))
        .filter((v) =>
          q.trim()
            ? [v.name, v.category, v.contact_name, v.city, v.state, v.email]
                .filter(Boolean)
                .join(" ")
                .toLowerCase()
                .includes(q.trim().toLowerCase())
            : true,
        ),
    [vendors, drafts, q],
  );

  const [savingId, setSavingId] = useState<string | null>(null);

  const setDraft = (id: string, patch: Partial<CompanyVendor>) =>
    setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));

  const save = async (id: string) => {
    const patch = drafts[id];
    if (!patch) return;
    setSavingId(id);
    try {
      await update(id, patch);
      setDrafts((d) => {
        const { [id]: _drop, ...rest } = d;
        return rest;
      });
      await refetch();
      toast.success("Vendor saved successfully");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save vendor");
    } finally {
      setSavingId(null);
    }
  };

  const addVendor = async () => {
    try {
      await create({ name: "New vendor", category: "general" });
      toast.success("Vendor added. You can now send an onboarding invite.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add vendor");
    }
  };

  const deleteVendor = async (id: string) => {
    if (!(await confirm({ title: "Remove vendor?", confirmLabel: "Remove", destructive: true }))) return;
    try {
      await remove(id);
      toast.success("Vendor removed");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove vendor");
    }
  };

  // Trigger S16 Vendor Self-Onboarding Invite
  const triggerInvite = async (vendor: CompanyVendor, targetEmail?: string) => {
    const emailToUse = targetEmail || vendor.email;
    if (!emailToUse || !emailToUse.trim()) {
      setInviteModalVendor(vendor);
      setInviteEmailInput("");
      return;
    }

    setIsSendingInvite(true);
    try {
      const res = await fetch("/api/vendor-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendorId: vendor.id,
          vendorName: vendor.name,
          tradeCategory: vendor.category || "General Trade Partner",
          email: emailToUse.trim(),
          contactName: vendor.contact_name || undefined,
          phone: vendor.phone || undefined,
          companyId: vendor.company_id || undefined,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json();
        throw new Error(errJson.error || "Failed to dispatch vendor invite");
      }

      const data = await res.json();
      setActiveInviteResult({
        vendorName: vendor.name,
        email: emailToUse.trim(),
        inviteUrl: data.inviteUrl,
        provider: data.provider,
      });

      toast.success(
        `✉️ Onboarding invite created for ${emailToUse.trim()}! Portal link ready.`,
        {
          action: {
            label: "Copy Link",
            onClick: () => {
              void navigator.clipboard.writeText(data.inviteUrl);
              toast.info("Onboarding link copied to clipboard!");
            },
          },
        }
      );

      // If email was updated via modal, update the vendor record
      if (targetEmail && targetEmail !== vendor.email) {
        await update(vendor.id, { email: targetEmail });
      }

      setInviteModalVendor(null);
      refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send onboarding invite");
    } finally {
      setIsSendingInvite(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Truck className="size-5 text-amber-500" /> Vendor directory &amp; compliance
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Your company's subs, suppliers and trade partners. Self-onboard vendors to collect W-9, COI, and licenses.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="size-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search vendors or trades…"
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
          <table className="w-full min-w-[1280px] text-sm">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                {FIELDS.map((f) => (
                  <th key={String(f.key)} className={`text-left px-4 py-3 font-medium whitespace-nowrap ${f.width ?? ""}`}>
                    {f.label}
                  </th>
                ))}
                {/* S16: Compliance & Onboarding Column */}
                <th className="text-left px-4 py-3 font-medium min-w-[200px]">
                  Compliance &amp; Onboarding (DB16)
                </th>
                <th className="text-center px-4 py-3 font-medium">Active</th>
                <th className="px-4 py-3 text-right">Actions</th>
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
              {merged.map((v) => {
                const docCount = (v.documents?.length || 0) + (v.w9_url ? 1 : 0) + (v.coi_url ? 1 : 0) + (v.license_url ? 1 : 0);
                const isApproved = v.compliance_status === "approved" || v.onboarding_status === "approved";
                const isActionReq = v.compliance_status === "action_required";
                const isDocsSubmitted = v.onboarding_status === "docs_submitted";
                const isInvited = v.onboarding_status === "invited";

                return (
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
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void save(v.id);
                            }
                          }}
                          className={`h-9 border-transparent hover:border-input focus:border-input ${f.width ?? ""}`}
                        />
                      </td>
                    ))}

                    {/* S16 Compliance Badge & Actions Cell */}
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        {isApproved ? (
                          <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 gap-1 text-[11px] py-0.5 px-2">
                            <CheckCircle2 className="size-3" /> Approved
                          </Badge>
                        ) : isActionReq ? (
                          <Badge className="bg-destructive/15 text-destructive border-destructive/30 gap-1 text-[11px] py-0.5 px-2">
                            <AlertTriangle className="size-3" /> COI Expired
                          </Badge>
                        ) : isDocsSubmitted ? (
                          <Badge className="bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30 gap-1 text-[11px] py-0.5 px-2">
                            <FileText className="size-3" /> Docs Submitted
                          </Badge>
                        ) : isInvited ? (
                          <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 gap-1 text-[11px] py-0.5 px-2">
                            <Clock className="size-3" /> Invited
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-muted-foreground text-[11px] gap-1 py-0.5 px-2">
                            <ShieldCheck className="size-3" /> Pending Docs
                          </Badge>
                        )}

                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setSelectedVendorDocs(v)}
                          className="h-7 px-2 text-xs gap-1 text-muted-foreground hover:text-foreground hover:bg-muted"
                          title="View compliance documents"
                        >
                          <FileText className="size-3 text-primary" />
                          <span>Docs ({docCount})</span>
                        </Button>

                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void triggerInvite(v)}
                          className="h-7 px-2 text-xs gap-1 border-primary/30 text-primary hover:bg-primary/10"
                          title="Send or resend self-onboarding email invite"
                        >
                          <Send className="size-3" />
                          <span>{isInvited ? "Resend" : "Invite"}</span>
                        </Button>
                      </div>
                    </td>

                    <td className="px-4 py-2 text-center">
                      <Switch
                        checked={!!v.is_active}
                        onCheckedChange={(c) => update(v.id, { is_active: c })}
                      />
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {drafts[v.id] && (
                        <Button
                          size="sm"
                          onClick={() => save(v.id)}
                          disabled={savingId === v.id}
                          className="mr-1.5 shadow-sm font-semibold bg-primary hover:bg-primary/90 text-primary-foreground h-8 px-2.5 text-xs"
                        >
                          {savingId === v.id ? (
                            <>
                              <Loader2 className="size-3 animate-spin mr-1" /> Saving...
                            </>
                          ) : (
                            <>
                              <Check className="size-3 mr-1" /> Save
                            </>
                          )}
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
                );
              })}
              {!isLoading && merged.length === 0 && (
                <tr>
                  <td colSpan={FIELDS.length + 3} className="px-4 py-14 text-center">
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

      {/* S16: Compliance & Documents Inspector Dialog */}
      {selectedVendorDocs && (
        <Dialog open={!!selectedVendorDocs} onOpenChange={(open) => !open && setSelectedVendorDocs(null)}>
          <DialogContent className="max-w-2xl p-6 bg-card border border-border rounded-2xl shadow-xl max-h-[90vh] overflow-y-auto">
            <DialogHeader className="border-b border-border pb-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <DialogTitle className="text-lg font-bold flex items-center gap-2">
                    <ShieldCheck className="size-5 text-primary" />
                    <span>{selectedVendorDocs.name}</span>
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-1">
                    Compliance credentials &amp; vendor-supplied documents (DB16 Rules)
                  </DialogDescription>
                </div>
                <div className="flex items-center gap-2">
                  {selectedVendorDocs.compliance_status === "approved" ? (
                    <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 gap-1">
                      <CheckCircle2 className="size-3" /> Approved
                    </Badge>
                  ) : selectedVendorDocs.compliance_status === "action_required" ? (
                    <Badge className="bg-destructive/15 text-destructive border-destructive/30 gap-1">
                      <AlertTriangle className="size-3" /> Action Required
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-amber-600 dark:text-amber-400 border-amber-500/30 gap-1">
                      <Clock className="size-3" /> Pending Verification
                    </Badge>
                  )}
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-6 py-3">
              {/* Vendor Info Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-muted/30 border border-border text-xs">
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase font-bold">Trade</span>
                  <span className="font-semibold text-foreground">{selectedVendorDocs.category || "General"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase font-bold">Primary Contact</span>
                  <span className="font-semibold text-foreground">{selectedVendorDocs.contact_name || "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase font-bold">Email</span>
                  <span className="font-semibold text-foreground truncate block">{selectedVendorDocs.email || "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase font-bold">License #</span>
                  <span className="font-mono font-semibold text-foreground">{selectedVendorDocs.license_number || "—"}</span>
                </div>
              </div>

              {/* DB16 Mandatory Credentials Checklist */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  DB16 Mandatory Credentials
                </h4>

                <div className="space-y-2.5">
                  {/* Item 1: W-9 Form */}
                  <div className="flex items-center justify-between p-3.5 rounded-xl border border-border bg-card">
                    <div className="flex items-center gap-3">
                      <div className={`size-8 rounded-lg flex items-center justify-center ${
                        selectedVendorDocs.w9_url ? "bg-emerald-500/10 text-emerald-500" : "bg-muted text-muted-foreground"
                      }`}>
                        <FileText className="size-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">1. W-9 Tax Form</span>
                          {selectedVendorDocs.w9_url && (
                            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 font-bold border border-purple-500/20">
                              vendor-supplied
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {selectedVendorDocs.w9_url ? "Current signed IRS Form W-9" : "Not yet uploaded by vendor"}
                        </p>
                      </div>
                    </div>

                    <div>
                      {selectedVendorDocs.w9_url ? (
                        <Button
                          size="sm"
                          variant="outline"
                          asChild
                          className="h-7 text-xs gap-1"
                        >
                          <a href={selectedVendorDocs.w9_url} target="_blank" rel="noopener noreferrer">
                            <Eye className="size-3" /> View W-9
                          </a>
                        </Button>
                      ) : (
                        <Badge variant="outline" className="text-destructive border-destructive/30 text-[10px]">
                          Missing
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Item 2: Certificate of Insurance (COI) */}
                  <div className="flex items-center justify-between p-3.5 rounded-xl border border-border bg-card">
                    <div className="flex items-center gap-3">
                      <div className={`size-8 rounded-lg flex items-center justify-center ${
                        selectedVendorDocs.coi_url ? "bg-emerald-500/10 text-emerald-500" : "bg-muted text-muted-foreground"
                      }`}>
                        <ShieldCheck className="size-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">2. Certificate of Insurance (COI)</span>
                          {selectedVendorDocs.coi_url && (
                            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 font-bold border border-purple-500/20">
                              vendor-supplied
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {selectedVendorDocs.coi_expiration_date
                            ? `Expires on ${selectedVendorDocs.coi_expiration_date}`
                            : selectedVendorDocs.coi_url
                            ? "COI document on file"
                            : "General liability insurance not submitted"}
                        </p>
                      </div>
                    </div>

                    <div>
                      {selectedVendorDocs.coi_url ? (
                        <div className="flex items-center gap-2">
                          {selectedVendorDocs.coi_expiration_date && new Date(selectedVendorDocs.coi_expiration_date) < new Date() ? (
                            <Badge className="bg-destructive text-white text-[10px]">Expired</Badge>
                          ) : (
                            <Badge className="bg-emerald-500 text-white text-[10px]">Active</Badge>
                          )}
                          <Button size="sm" variant="outline" asChild className="h-7 text-xs gap-1">
                            <a href={selectedVendorDocs.coi_url} target="_blank" rel="noopener noreferrer">
                              <Eye className="size-3" /> View COI
                            </a>
                          </Button>
                        </div>
                      ) : (
                        <Badge variant="outline" className="text-destructive border-destructive/30 text-[10px]">
                          Missing
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Item 3: Contractor License */}
                  <div className="flex items-center justify-between p-3.5 rounded-xl border border-border bg-card">
                    <div className="flex items-center gap-3">
                      <div className={`size-8 rounded-lg flex items-center justify-center ${
                        selectedVendorDocs.license_url || selectedVendorDocs.license_number
                          ? "bg-emerald-500/10 text-emerald-500"
                          : "bg-muted text-muted-foreground"
                      }`}>
                        <FileText className="size-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">3. Trade License / Workers Comp</span>
                          {(selectedVendorDocs.license_url || selectedVendorDocs.license_number) && (
                            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 font-bold border border-purple-500/20">
                              vendor-supplied
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground font-mono">
                          {selectedVendorDocs.license_number
                            ? `License: ${selectedVendorDocs.license_number}`
                            : "License number not provided"}
                        </p>
                      </div>
                    </div>

                    <div>
                      {selectedVendorDocs.license_url ? (
                        <Button size="sm" variant="outline" asChild className="h-7 text-xs gap-1">
                          <a href={selectedVendorDocs.license_url} target="_blank" rel="noopener noreferrer">
                            <Eye className="size-3" /> View License
                          </a>
                        </Button>
                      ) : selectedVendorDocs.license_number ? (
                        <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-[10px]">
                          License # Valid
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-destructive border-destructive/30 text-[10px]">
                          Missing
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Additional Vendor-Supplied Documents */}
              {selectedVendorDocs.documents && selectedVendorDocs.documents.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    All Vendor-Supplied Records
                  </h4>
                  <div className="space-y-1.5">
                    {selectedVendorDocs.documents.map((d) => (
                      <div key={d.id} className="flex items-center justify-between p-2.5 rounded-lg border border-border bg-muted/20 text-xs">
                        <div className="flex items-center gap-2 truncate">
                          <FileText className="size-3.5 text-primary shrink-0" />
                          <span className="font-medium truncate">{d.name}</span>
                          <span className="text-[9px] px-1 py-0.5 rounded bg-purple-500/10 text-purple-600 font-bold shrink-0">
                            vendor-supplied
                          </span>
                        </div>
                        <Button size="sm" variant="ghost" asChild className="h-6 text-xs px-2">
                          <a href={d.file_url} target="_blank" rel="noopener noreferrer">
                            <ExternalLink className="size-3" />
                          </a>
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <DialogFooter className="border-t border-border pt-4 flex flex-col sm:flex-row items-center justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void triggerInvite(selectedVendorDocs);
                }}
                className="gap-1.5 text-xs w-full sm:w-auto"
              >
                <Send className="size-3.5" />
                <span>Resend Self-Onboarding Email</span>
              </Button>

              <Button
                size="sm"
                onClick={() => setSelectedVendorDocs(null)}
                className="w-full sm:w-auto"
              >
                Done
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* S16: Send Invite Modal (if vendor email was missing) */}
      {inviteModalVendor && (
        <Dialog open={!!inviteModalVendor} onOpenChange={(open) => !open && setInviteModalVendor(null)}>
          <DialogContent className="max-w-md p-6 bg-card border border-border rounded-2xl shadow-xl space-y-4">
            <DialogHeader>
              <DialogTitle className="text-lg font-bold flex items-center gap-2">
                <Send className="size-5 text-primary" />
                <span>Invite {inviteModalVendor.name}</span>
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Enter the vendor's email address. BuildOS will dispatch a branded self-onboarding link where they can submit their W-9, COI, and contractor license.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2">
              <div className="space-y-1.5">
                <Label htmlFor="vendor_invite_email" className="text-xs font-semibold">Vendor Email *</Label>
                <Input
                  id="vendor_invite_email"
                  type="email"
                  value={inviteEmailInput}
                  onChange={(e) => setInviteEmailInput(e.target.value)}
                  placeholder="contact@vendorcompany.com"
                  autoFocus
                />
              </div>
            </div>

            <DialogFooter className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="outline"
                onClick={() => setInviteModalVendor(null)}
                disabled={isSendingInvite}
              >
                Cancel
              </Button>
              <Button
                onClick={() => void triggerInvite(inviteModalVendor, inviteEmailInput)}
                disabled={isSendingInvite || !inviteEmailInput.trim()}
                className="gap-1.5"
              >
                {isSendingInvite ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Send className="size-4" />
                )}
                <span>Send Onboarding Invite</span>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* S16: Invite Sent & Portal Link Modal */}
      {activeInviteResult && (
        <Dialog open={!!activeInviteResult} onOpenChange={(open) => !open && setActiveInviteResult(null)}>
          <DialogContent className="max-w-lg p-6 bg-card border border-border rounded-2xl shadow-xl space-y-4">
            <DialogHeader>
              <div className="size-10 rounded-full bg-emerald-500/10 text-emerald-600 flex items-center justify-center mb-1">
                <CheckCircle2 className="size-6" />
              </div>
              <DialogTitle className="text-lg font-bold">
                Onboarding Invite Created!
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Self-onboarding token &amp; document portal are ready for <strong className="text-foreground">{activeInviteResult.vendorName}</strong> ({activeInviteResult.email}).
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-1">
              {activeInviteResult.email.toLowerCase() === "guptaronak243@gmail.com" ? (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-xs text-emerald-700 dark:text-emerald-300">
                  ✅ <strong>Live Email Sent!</strong> An onboarding email was dispatched to your inbox via Resend.
                </div>
              ) : (
                <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs text-amber-800 dark:text-amber-300 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Resend Sandbox Notice
                  </p>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    In development mode, Resend's free tier only delivers live inbox emails to the account owner (<code className="bg-muted px-1 rounded">guptaronak243@gmail.com</code>). For testing any other email, you can open or copy the direct portal link below!
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Vendor Self-Onboarding Portal URL</Label>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={activeInviteResult.inviteUrl}
                    className="text-xs font-mono bg-muted/50 select-all"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard.writeText(activeInviteResult.inviteUrl);
                      toast.info("Copied portal URL to clipboard!");
                    }}
                    className="shrink-0 gap-1 text-xs"
                  >
                    <Copy className="size-3.5" />
                    <span>Copy</span>
                  </Button>
                </div>
              </div>
            </div>

            <DialogFooter className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-2 border-t border-border">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setActiveInviteResult(null)}
                className="w-full sm:w-auto text-xs"
              >
                Close
              </Button>
              <Button
                asChild
                size="sm"
                className="w-full sm:w-auto gap-1.5 text-xs font-semibold"
              >
                <a
                  href={activeInviteResult.inviteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink className="size-3.5" />
                  <span>Open Onboarding Portal</span>
                </a>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
