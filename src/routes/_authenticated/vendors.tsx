import { VendorReports } from "@/components/vendor-reports";
import { VendorComplianceDashboard } from "@/components/vendor-compliance-dashboard";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState, useEffect } from "react";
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
  DollarSign,
  SlidersHorizontal,
  AlertCircle,
  CalendarDays,
  MoreHorizontal,
  Flag,
  Upload,
  Download,
  FileSpreadsheet,
  Edit3,
  ChevronDown,
} from "lucide-react";
import * as XLSX from "xlsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  getExpiryStatus,
  getVendorExpiryFlags,
  evaluateVendorCompliance,
  evaluateVendorEnforcement,
  type ExpiryStatus,
  type VendorEnforcementInfo,
} from "@/lib/vendor-onboarding";
import { BellRing, ShieldAlert, Mail } from "lucide-react";
import { TopBar } from "@/components/app-shell";
import { cn } from "@/lib/utils";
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
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { confirm } from "@/components/confirm-dialog";
import {
  useCompanyVendors,
  useVendorActions,
  type CompanyVendor,
} from "@/hooks/use-company-vendors";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ContactsTab } from "@/components/contacts-tab";
import { VendorDetailSheet } from "@/components/vendor-detail-sheet";
import { VendorImportDialog } from "@/components/vendors/vendor-import-dialog";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/vendors")({
  head: () => ({
    meta: [
      { title: "Builtraa — Directory" },
      {
        name: "description",
        content:
          "Your company's vendor directory — subs, suppliers and trade partners you assign to estimate line items and schedule tasks.",
      },
      { property: "og:title", content: "Builtraa — Directory" },
      {
        property: "og:description",
        content: "Manage the vendors your team assigns to estimates and schedules.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { vendorId?: string } => ({
    vendorId: typeof search.vendorId === "string" ? search.vendorId : undefined,
  }),
  component: DirectoryPage,
});

export const COMMON_TRADES = [
  "Concrete & Foundation",
  "Framing & Lumber",
  "Plumbing & Piping",
  "Electrical & Low Voltage",
  "HVAC & Mechanical",
  "Roofing & Waterproofing",
  "Drywall & Plaster",
  "Painting & Finishes",
  "Masonry & Stonework",
  "Tile & Flooring",
  "Cabinets & Millwork",
  "Doors, Windows & Glass",
  "Earthwork & Grading",
  "Paving & Flatwork",
  "Landscaping & Irrigation",
  "General Contractor",
  "Architectural & Engineering",
  "Supplier & Building Materials",
  "Demolition & Hauling",
  "Insulation",
  "Fire Protection",
  "General / Miscellaneous",
];

export function TradeSelector({
  value,
  onChange,
  className,
  placeholder = "Select trade / category...",
}: {
  value: string;
  onChange: (trade: string) => void;
  className?: string;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const displayLabel = useMemo(() => {
    if (!value) return "";
    if (value.toLowerCase() === "general") return "General / Miscellaneous";
    return value;
  }, [value]);

  const trimmedSearch = search.trim();
  const isCustom =
    trimmedSearch.length > 0 &&
    !COMMON_TRADES.some((t) => t.toLowerCase() === trimmedSearch.toLowerCase());

  const handleSelect = (trade: string) => {
    if (!value || value.trim() === "") {
      onChange(trade);
    } else {
      const existingList = value.split(/,\s*/).map((s) => s.trim()).filter(Boolean);
      const isAlready = existingList.some((s) => s.toLowerCase() === trade.toLowerCase());
      if (isAlready) {
        const filtered = existingList.filter((s) => s.toLowerCase() !== trade.toLowerCase());
        onChange(filtered.join(", ") || "");
      } else {
        onChange([...existingList, trade].join(", "));
      }
    }
    // Keep open so user can easily choose multiple trades!
    setSearch("");
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((prev) => !prev);
          }}
          className={cn(
            "h-8 text-xs px-2.5 py-1 rounded-md w-full shadow-2xs transition-all font-normal flex items-center justify-between gap-1.5 text-left cursor-pointer",
            "bg-background/80 hover:bg-background focus:bg-background",
            "border border-input hover:border-ring focus:border-primary focus-visible:ring-1 focus-visible:ring-primary/30",
            !value &&
            "border-dashed border-muted-foreground/40 hover:border-muted-foreground/70 bg-muted/15 text-muted-foreground/60",
            className,
          )}
        >
          <span className="truncate">{displayLabel || placeholder}</span>
          <ChevronDown className="size-3.5 text-muted-foreground shrink-0 opacity-70" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-72 p-0 z-[9999] shadow-xl border border-border bg-popover rounded-xl"
        align="start"
        sideOffset={4}
        style={{ pointerEvents: "auto" }}
        onPointerDownOutside={(e) => {
          e.stopPropagation();
          setOpen(false);
        }}
        onEscapeKeyDown={(e) => {
          e.stopPropagation();
          setOpen(false);
        }}
      >
        <Command>
          <CommandInput
            placeholder="Search trade or type custom..."
            value={search}
            onValueChange={setSearch}
            className="h-9 text-xs"
          />
          <CommandList
            className="max-h-60 overflow-y-auto p-1 overscroll-contain"
            style={{
              WebkitOverflowScrolling: "touch",
              touchAction: "pan-y",
              pointerEvents: "auto",
            }}
          >
            <CommandEmpty className="py-2.5 text-center text-xs text-muted-foreground">
              No matching trades
            </CommandEmpty>
            <CommandGroup>
              {isCustom && (
                <CommandItem
                  value={trimmedSearch}
                  onSelect={() => handleSelect(trimmedSearch)}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSelect(trimmedSearch);
                  }}
                  className="text-xs text-primary font-medium cursor-pointer flex items-center justify-between"
                >
                  <span className="truncate">Add custom: &ldquo;{trimmedSearch}&rdquo;</span>
                  <Plus className="size-3.5 shrink-0" />
                </CommandItem>
              )}
              {COMMON_TRADES.map((trade) => {
                const valLower = (value || "").toLowerCase();
                const isSelected =
                  valLower.split(/,\s*/).some((v) => v.trim() === trade.toLowerCase()) ||
                  (valLower === "general" && trade === "General / Miscellaneous");
                return (
                  <CommandItem
                    key={trade}
                    value={trade}
                    onSelect={() => handleSelect(trade)}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelect(trade);
                    }}
                    className="text-xs cursor-pointer flex items-center justify-between"
                  >
                    <span className="truncate">{trade}</span>
                    {isSelected && <Check className="size-3.5 text-primary shrink-0" />}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

const FIELDS: {
  key: keyof CompanyVendor;
  label: string;
  placeholder: string;
  width?: string;
  numeric?: boolean;
}[] = [
    { key: "name", label: "Vendor Name", placeholder: "Vendor name *", width: "w-72 min-w-[280px]" },
    {
      key: "category",
      label: "Trade / Category",
      placeholder: "Trade / Category",
      width: "w-44 min-w-[170px]",
    },
    {
      key: "contact_name",
      label: "Primary contact",
      placeholder: "Contact person",
      width: "w-40 min-w-[150px]",
    },
    { key: "phone", label: "Phone", placeholder: "(555) 000-0000", width: "w-36 min-w-[135px]" },
    { key: "email", label: "Email", placeholder: "name@company.com", width: "w-48 min-w-[190px]" },
    { key: "city", label: "City", placeholder: "City", width: "w-36 min-w-[135px]" },
    { key: "state", label: "State", placeholder: "State", width: "w-28 min-w-[110px]" },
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
            <TabsTrigger value="compliance">Compliance</TabsTrigger>
            <TabsTrigger value="reports">Reports</TabsTrigger>
            <TabsTrigger value="contacts" className="gap-1.5">
              <ContactIcon className="size-4" /> Contacts
            </TabsTrigger>
          </TabsList>
          <TabsContent value="vendors">
            <VendorsPanel />
          </TabsContent>
          <TabsContent value="compliance">
            <VendorComplianceDashboard />
          </TabsContent>
          <TabsContent value="reports"><VendorReports /></TabsContent>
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
  const { create, update, remove, removeMany } = useVendorActions();
  const [drafts, setDrafts] = useState<Record<string, Partial<CompanyVendor>>>({});
  const [q, setQ] = useState("");
  const [selectedTradeFilter, setSelectedTradeFilter] = useState<string>("all");

  // VM-04 / VM-05: Extract unique trades for dedicated filter dropdown
  // Canonicalize and deduplicate trades so odd variations (e.g. casing/overlap) do not appear
  const availableTrades = useMemo(() => {
    const tradeMap = new Map<string, string>(); // lowercase key -> canonical display
    COMMON_TRADES.forEach((t) => {
      tradeMap.set(t.trim().toLowerCase(), t.trim());
    });
    vendors.forEach((v) => {
      if (v.category) {
        // Support comma/semicolon/slash-separated multi-trades
        v.category.split(/[,;/]/).forEach((t) => {
          const trimmed = t.trim();
          if (trimmed) {
            const key = trimmed.toLowerCase();
            if (!tradeMap.has(key)) {
              // Capitalize first letter of each word if not in COMMON_TRADES
              const formatted = trimmed
                .split(/\s+/)
                .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                .join(" ");
              tradeMap.set(key, formatted);
            }
          }
        });
      }
    });
    return Array.from(tradeMap.values()).sort((a, b) => a.localeCompare(b));
  }, [vendors]);

  // TanStack Router deep-linking search query & Vendor Detail Sheet state
  const search = Route.useSearch();
  const navigate = useNavigate();
  const detailVendorId = search.vendorId || null;

  const openVendorDetail = (id: string) => {
    void navigate({
      to: "/vendors",
      search: { vendorId: id },
      replace: true,
    });
  };

  const closeVendorDetail = () => {
    void navigate({
      to: "/vendors",
      search: {},
      replace: true,
    });
  };

  // Dialog states for S16 Self-Onboarding & S8 Terms
  const [selectedVendorDocs, setSelectedVendorDocs] = useState<CompanyVendor | null>(null);
  const [inviteModalVendor, setInviteModalVendor] = useState<CompanyVendor | null>(null);
  const [inviteEmailInput, setInviteEmailInput] = useState("");
  const [isSendingInvite, setIsSendingInvite] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [inviteSuccessDialog, setInviteSuccessDialog] = useState<{
    vendorName: string;
    email: string;
    inviteUrl: string;
    emailSent: boolean;
    emailError?: string;
  } | null>(null);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);

  // Interactive Vendor Excel Import Dialog State
  const [importFile, setImportFile] = useState<File | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // Multi-select bulk vendor deletion state
  const [selectedVendorIds, setSelectedVendorIds] = useState<Set<string>>(new Set());
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  // S8, VM-05 & Expiry: Filter Tabs & Edit Terms Dialog State
  const [activeTabFilter, setActiveTabFilter] = useState<
    "all" | "active" | "invited" | "pending_docs" | "expired" | "expiring" | "missing_terms" | "duplicates"
  >("all");
  const [editingTermsVendor, setEditingTermsVendor] = useState<CompanyVendor | null>(null);
  const [formTermsNetDays, setFormTermsNetDays] = useState<number>(14);
  const [formTermsDepositPct, setFormTermsDepositPct] = useState<number>(0);
  const [formTermsDepositNote, setFormTermsDepositNote] = useState<string>("");
  // 5.59 Comprehensive Payment Rules State
  const [formTermsRetainagePct, setFormTermsRetainagePct] = useState<number>(0);
  const [formTermsRetainageTrigger, setFormTermsRetainageTrigger] = useState<string>("final_inspection");
  const [formTermsBillingCadence, setFormTermsBillingCadence] = useState<string>("milestone");
  const [formTermsInvoiceCutoffDay, setFormTermsInvoiceCutoffDay] = useState<number | "">("");
  const [formTermsLienWaiverRequired, setFormTermsLienWaiverRequired] = useState<boolean>(true);
  const [formTermsPriorUnconditional, setFormTermsPriorUnconditional] = useState<boolean>(true);
  const [formTermsSuperintendentSignoff, setFormTermsSuperintendentSignoff] = useState<boolean>(true);
  const [formTermsRequirePhotos, setFormTermsRequirePhotos] = useState<boolean>(false);
  const [formTermsPaymentMethod, setFormTermsPaymentMethod] = useState<string>("ach");
  const [formTermsEarlyDiscountPct, setFormTermsEarlyDiscountPct] = useState<number | "">("");
  const [formTermsEarlyDiscountDays, setFormTermsEarlyDiscountDays] = useState<number | "">("");
  const [formTermsCoiExpiry, setFormTermsCoiExpiry] = useState<string>("");
  const [formTermsLicExpiry, setFormTermsLicExpiry] = useState<string>("");
  const [formTermsLicNumber, setFormTermsLicNumber] = useState<string>("");
  // 5.24 Renewals & Reminder Settings State
  const [formTermsAutoReminders, setFormTermsAutoReminders] = useState<boolean>(true);
  const [formTermsReminderCadence, setFormTermsReminderCadence] = useState<number[]>([60, 30, 15, 7, 0]);
  const [formTermsReminderRecipient, setFormTermsReminderRecipient] = useState<string>("vendor_and_company");
  const [formTermsRenewalStatus, setFormTermsRenewalStatus] = useState<string>("current");
  const [isSendingRenewalNow, setIsSendingRenewalNow] = useState(false);
  // 5.25 Non-Compliance Enforcement Settings State
  const [formTermsBlockPayments, setFormTermsBlockPayments] = useState<boolean>(true);
  const [formTermsBlockTaskAssignment, setFormTermsBlockTaskAssignment] = useState<boolean>(false);
  const [formTermsComplianceMode, setFormTermsComplianceMode] = useState<string>("hard_stop");
  const [formTermsGracePeriodDays, setFormTermsGracePeriodDays] = useState<number>(0);
  const [formTermsOverrideReason, setFormTermsOverrideReason] = useState<string>("");
  const [isSavingTerms, setIsSavingTerms] = useState(false);

  // Track existing duplicates in directory by contact phone and email
  const duplicateVendorIdSet = useMemo(() => {
    const phoneMap = new Map<string, string[]>();
    const emailMap = new Map<string, string[]>();
    const duplicateIds = new Set<string>();

    for (const v of vendors) {
      const rawPhone = (v.phone || "").replace(/\D/g, "");
      const cleanPhone = rawPhone.length >= 10 ? rawPhone.slice(-10) : "";
      if (cleanPhone) {
        const list = phoneMap.get(cleanPhone) || [];
        list.push(v.id);
        phoneMap.set(cleanPhone, list);
      }
      const cleanEmail = (v.email || "").trim().toLowerCase();
      if (cleanEmail) {
        const list = emailMap.get(cleanEmail) || [];
        list.push(v.id);
        emailMap.set(cleanEmail, list);
      }
    }

    for (const ids of phoneMap.values()) {
      if (ids.length > 1) {
        ids.forEach((id) => duplicateIds.add(id));
      }
    }
    for (const ids of emailMap.values()) {
      if (ids.length > 1) {
        ids.forEach((id) => duplicateIds.add(id));
      }
    }
    return duplicateIds;
  }, [vendors]);

  const { expiredCount, expiringSoonCount, missingTermsCount, activeCount, invitedCount, pendingDocsCount } = useMemo(() => {
    let expired = 0;
    let expiring = 0;
    let missingTerms = 0;
    let active = 0;
    let invited = 0;
    let pendingDocs = 0;

    for (const v of vendors) {
      const isInvited = v.onboarding_status === "invited";
      const isDocsSubmitted = v.onboarding_status === "docs_submitted";

      if (isInvited) {
        invited++;
      } else if (isDocsSubmitted) {
        pendingDocs++;
      } else if (v.is_active) {
        // VM-05: 'Active' tab separates approved/active vendors from invited and pending docs
        active++;
      }

      const flagInfo = getVendorExpiryFlags(v);
      if (flagInfo.isExpired) {
        expired++;
      } else if (flagInfo.isExpiringSoon) {
        expiring++;
      }
      if (v.deposit_pct == null && v.net_days == null && !v.payment_terms) {
        missingTerms++;
      }
    }
    return {
      expiredCount: expired,
      expiringSoonCount: expiring,
      missingTermsCount: missingTerms,
      activeCount: active,
      invitedCount: invited,
      pendingDocsCount: pendingDocs,
    };
  }, [vendors]);

  const merged = useMemo(
    () =>
      vendors
        .map((v) => ({ ...v, ...drafts[v.id] }))
        .filter((v) => {
          // VM-05: Status filter separating Active, Invited, and Pending Docs
          if (activeTabFilter === "active") {
            if (!v.is_active || v.onboarding_status === "invited" || v.onboarding_status === "docs_submitted") {
              return false;
            }
          }
          if (activeTabFilter === "invited") {
            if (v.onboarding_status !== "invited") return false;
          }
          if (activeTabFilter === "pending_docs") {
            if (v.onboarding_status !== "docs_submitted") return false;
          }
          if (activeTabFilter === "expired") {
            const flagInfo = getVendorExpiryFlags(v);
            if (!flagInfo.isExpired) return false;
          }
          if (activeTabFilter === "expiring") {
            const flagInfo = getVendorExpiryFlags(v);
            if (!flagInfo.isExpiringSoon) return false;
          }
          if (activeTabFilter === "missing_terms") {
            if (v.deposit_pct != null || v.net_days != null || v.payment_terms) return false;
          }
          if (activeTabFilter === "duplicates") {
            if (!duplicateVendorIdSet.has(v.id)) return false;
          }
          if (selectedTradeFilter !== "all") {
            const vCat = (v.category || "").toLowerCase();
            const targetTrade = selectedTradeFilter.toLowerCase();
            if (!vCat.includes(targetTrade) && targetTrade !== "all") {
              return false;
            }
          }
          if (q.trim()) {
            return [
              v.name,
              v.category,
              v.contact_name,
              v.city,
              v.state,
              v.email,
              v.payment_terms,
              v.license_number,
            ]
              .filter(Boolean)
              .join(" ")
              .toLowerCase()
              .includes(q.trim().toLowerCase());
          }
          return true;
        }),
    [vendors, drafts, q, activeTabFilter, selectedTradeFilter],
  );

  const [savingId, setSavingId] = useState<string | null>(null);

  const setDraft = (id: string, patch: Partial<CompanyVendor>) =>
    setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));

  const openEditTerms = (vendor: CompanyVendor) => {
    setEditingTermsVendor(vendor);
    const existingDays =
      vendor.net_days ??
      (vendor.payment_terms?.includes("30")
        ? 30
        : vendor.payment_terms?.includes("21")
          ? 21
          : vendor.payment_terms?.includes("0") ||
            vendor.payment_terms?.toLowerCase().includes("receipt")
            ? 0
            : 14);
    setFormTermsNetDays(existingDays);
    setFormTermsDepositPct(vendor.deposit_pct ?? 0);
    setFormTermsDepositNote(vendor.deposit_policy_note || "");
    setFormTermsRetainagePct(vendor.retainage_pct ?? 0);
    setFormTermsRetainageTrigger(vendor.retainage_release_trigger || "final_inspection");
    setFormTermsBillingCadence(vendor.billing_cadence || "milestone");
    setFormTermsInvoiceCutoffDay(vendor.invoice_cutoff_day ?? "");
    setFormTermsLienWaiverRequired(vendor.lien_waiver_required ?? true);
    setFormTermsPriorUnconditional(vendor.prior_unconditional_required ?? true);
    setFormTermsSuperintendentSignoff(vendor.require_superintendent_signoff ?? true);
    setFormTermsRequirePhotos(vendor.require_photos ?? false);
    setFormTermsPaymentMethod(vendor.preferred_payment_method || "ach");
    setFormTermsEarlyDiscountPct(vendor.early_pay_discount_pct ?? "");
    setFormTermsEarlyDiscountDays(vendor.early_pay_discount_days ?? "");
    setFormTermsCoiExpiry(vendor.coi_expiration_date || "");
    setFormTermsLicExpiry(vendor.license_expiration_date || "");
    setFormTermsLicNumber(vendor.license_number || "");
    // 5.24 Renewals & Reminders State Init
    setFormTermsAutoReminders(vendor.auto_reminders_enabled ?? true);
    setFormTermsReminderCadence(Array.isArray(vendor.reminder_cadence_days) && vendor.reminder_cadence_days.length > 0 ? vendor.reminder_cadence_days : [60, 30, 15, 7, 0]);
    setFormTermsReminderRecipient(vendor.reminder_recipient_type || "vendor_and_company");
    setFormTermsRenewalStatus(vendor.renewal_status || "current");
    // 5.25 Non-Compliance Enforcement State Init
    setFormTermsBlockPayments(vendor.block_payments_on_expiry ?? true);
    setFormTermsBlockTaskAssignment(vendor.block_task_assignment ?? false);
    setFormTermsComplianceMode(vendor.compliance_enforcement_mode || "hard_stop");
    setFormTermsGracePeriodDays(vendor.grace_period_days ?? 0);
    setFormTermsOverrideReason(vendor.non_compliance_override_reason || "");
  };

  const handleSaveTerms = async () => {
    if (!editingTermsVendor) return;
    setIsSavingTerms(true);
    try {
      const paymentTermsLabel =
        formTermsNetDays === 0 ? "Due on Receipt" : `Net ${formTermsNetDays}`;

      const patch: Partial<CompanyVendor> = {
        net_days: formTermsNetDays,
        deposit_pct: formTermsDepositPct,
        payment_terms: paymentTermsLabel,
        deposit_policy_note: formTermsDepositNote.trim() || null,
        retainage_pct: formTermsRetainagePct,
        retainage_release_trigger: formTermsRetainageTrigger,
        billing_cadence: formTermsBillingCadence,
        invoice_cutoff_day: formTermsInvoiceCutoffDay === "" ? null : Number(formTermsInvoiceCutoffDay),
        lien_waiver_required: formTermsLienWaiverRequired,
        prior_unconditional_required: formTermsPriorUnconditional,
        require_superintendent_signoff: formTermsSuperintendentSignoff,
        require_photos: formTermsRequirePhotos,
        preferred_payment_method: formTermsPaymentMethod,
        early_pay_discount_pct: formTermsEarlyDiscountPct === "" ? null : Number(formTermsEarlyDiscountPct),
        early_pay_discount_days: formTermsEarlyDiscountDays === "" ? null : Number(formTermsEarlyDiscountDays),
        coi_expiration_date: formTermsCoiExpiry.trim() || null,
        license_expiration_date: formTermsLicExpiry.trim() || null,
        license_number: formTermsLicNumber.trim() || null,
        // 5.24 Renewals & Reminder Settings Patch
        auto_reminders_enabled: formTermsAutoReminders,
        reminder_cadence_days: formTermsReminderCadence,
        reminder_recipient_type: formTermsReminderRecipient,
        renewal_status: formTermsRenewalStatus,
        // 5.25 Non-Compliance Enforcement Patch
        block_payments_on_expiry: formTermsBlockPayments,
        block_task_assignment: formTermsBlockTaskAssignment,
        compliance_enforcement_mode: formTermsComplianceMode,
        grace_period_days: formTermsGracePeriodDays,
        non_compliance_override_reason: formTermsOverrideReason.trim() || null,
      };

      await update(editingTermsVendor.id, patch);
      toast.success(`Terms and compliance updated for ${editingTermsVendor.name}`);
      setEditingTermsVendor(null);
      await refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update vendor terms");
    } finally {
      setIsSavingTerms(false);
    }
  };

  const handleDispatchRenewalNow = async (targetVendor: CompanyVendor) => {
    if (!targetVendor.email) {
      toast.error("Vendor must have an email address to receive renewal notifications.");
      return;
    }
    setIsSendingRenewalNow(true);
    try {
      const res = await fetch("/api/vendor-expiry-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendorId: targetVendor.id,
          daysThreshold: 999, // Force dispatch regardless of remaining days
          reminderSentBy: "Admin",
          reminderSentByName: "Compliance Manager",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to dispatch renewal notice");
      toast.success(`✉️ Compliance renewal notice sent to ${targetVendor.email}!`);
      setFormTermsRenewalStatus("renewal_requested");
      if (data.lastRenewalSentAt) {
        setEditingTermsVendor((prev) => prev ? { ...prev, last_renewal_notice_sent_at: data.lastRenewalSentAt, reminder_sent_at: data.lastRenewalSentAt, renewal_reminder_count: (prev.renewal_reminder_count || 0) + 1 } : null);
      }
      await refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to dispatch renewal notice");
    } finally {
      setIsSendingRenewalNow(false);
    }
  };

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
      toast.success("Vendor added. You can now set payment terms or send an invite.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add vendor");
    }
  };

  const deleteVendor = async (id: string, vendorName?: string) => {
    const title = vendorName ? `Remove "${vendorName}"?` : "Remove vendor?";
    const description = `Are you sure you want to remove ${vendorName || "this vendor"} from your directory? This action cannot be undone.`;
    if (
      !(await confirm({
        title,
        description,
        confirmLabel: "Remove Vendor",
        destructive: true,
      }))
    )
      return;
    try {
      await remove(id);
      toast.success(vendorName ? `Vendor "${vendorName}" removed` : "Vendor removed");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove vendor");
    }
  };

  const toggleSelectVendor = (id: string) => {
    setSelectedVendorIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedVendorIds(new Set(merged.map((v) => v.id)));
  };

  const deselectAll = () => {
    setSelectedVendorIds(new Set());
  };

  const selectAllDuplicates = () => {
    setSelectedVendorIds(new Set(duplicateVendorIdSet));
  };

  const handleBulkDelete = async () => {
    const count = selectedVendorIds.size;
    if (count === 0) return;

    const confirmed = await confirm({
      title: `Delete ${count} selected vendor(s)?`,
      description: `Are you sure you want to permanently remove these ${count} vendors from your directory? This action cannot be undone.`,
      confirmLabel: `Delete ${count} Vendors`,
      destructive: true,
    });

    if (!confirmed) return;

    setIsBulkDeleting(true);
    try {
      const idsToDelete = Array.from(selectedVendorIds);
      setSelectedVendorIds(new Set());
      await removeMany(idsToDelete);
      toast.success(`Successfully removed ${count} vendor(s) from directory!`);
    } catch (err: any) {
      toast.error(err.message || "Failed to delete vendors");
    } finally {
      setIsBulkDeleting(false);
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
      const { data: { user } } = await supabase.auth.getUser();
      const { data: { session } } = await supabase.auth.getSession();
      const senderName = user?.user_metadata?.full_name || user?.email || "Team Member";

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (session?.access_token) {
        headers["Authorization"] = `Bearer ${session.access_token}`;
      }

      const res = await fetch("/api/vendor-invite", {
        method: "POST",
        headers,
        body: JSON.stringify({
          vendorId: vendor.id,
          vendorName: vendor.name,
          tradeCategory: vendor.category || "General Trade Partner",
          email: emailToUse.trim(),
          contactName: vendor.contact_name || undefined,
          phone: vendor.phone || undefined,
          companyId: vendor.company_id || undefined,
          invitedBy: user?.id || null,
          invitedByName: senderName,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json();
        throw new Error(errJson.error || "Failed to dispatch vendor invite");
      }

      const data = await res.json();

      if (data.emailSent) {
        toast.success(`✉️ Onboarding invite email sent directly to ${emailToUse.trim()}!`);
      } else {
        toast.warning(
          `Invite link created, but email dispatch failed: ${data.emailError || "Check SMTP settings"}`,
        );
      }

      // If email was updated via modal, update the vendor record
      if (targetEmail && targetEmail !== vendor.email) {
        await update(vendor.id, { email: targetEmail });
      }

      setInviteModalVendor(null);
      if (data.inviteUrl) {
        setInviteSuccessDialog({
          vendorName: vendor.name,
          email: emailToUse.trim(),
          inviteUrl: data.inviteUrl,
          emailSent: !!data.emailSent,
          emailError: data.emailError,
        });
      }
      refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send onboarding invite");
    } finally {
      setIsSendingInvite(false);
    }
  };

  // Trigger Compliance Document Expiry Renewal Notice
  const handleSendExpiryNotice = async (vendor: CompanyVendor) => {
    if (!vendor.email) {
      toast.error("Vendor must have an email address to send a renewal reminder.");
      return;
    }

    try {
      const { data: { user } } = await supabase.auth.getUser();
      const senderName = user?.user_metadata?.full_name || user?.email || "Team Member";

      const res = await fetch("/api/vendor-expiry-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendorId: vendor.id,
          daysThreshold: 999,
          reminderSentBy: user?.id || null,
          reminderSentByName: senderName,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json();
        throw new Error(errJson.error || "Failed to dispatch expiry notice");
      }

      const data = await res.json();
      if (data.totalNotified > 0) {
        toast.success(`✉️ Compliance renewal reminder sent to ${vendor.email}!`);
        refetch();
      } else {
        toast.info(`No active expired/expiring documents flagged for ${vendor.name}.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send expiry reminder");
    }
  };

  const downloadVendorTemplate = () => {
    const headers = [
      "Vendor Name",
      "EIN / Tax ID",
      "Trade / Category",
      "Primary Contact",
      "Phone",
      "Email",
      "City",
      "State",
      "Contractor License #",
      "License Expiration (YYYY-MM-DD)",
      "COI Expiration (YYYY-MM-DD)",
      "Deposit %",
      "Net Days",
      "Payment Terms",
    ];

    const sampleRow1 = [
      "Apex Framing & Lumber LLC",
      "12-3456789",
      "Framing",
      "David Miller",
      "(206) 555-0142",
      "david@apexframing.com",
      "Seattle",
      "WA",
      "APEXFL*891K2",
      "2026-12-31",
      "2026-11-15",
      10,
      14,
      "Net 14",
    ];

    const sampleRow2 = [
      "Precision Concrete Works",
      "98-7654321",
      "Concrete",
      "Maria Garcia",
      "(253) 555-0199",
      "maria@precisionconcrete.com",
      "Tacoma",
      "WA",
      "PRECIW*102J9",
      "2027-04-30",
      "2026-09-30",
      25,
      30,
      "Net 30",
    ];

    const ws = XLSX.utils.aoa_to_sheet([headers, sampleRow1, sampleRow2]);
    ws["!cols"] = [
      { wch: 28 }, // Vendor Name
      { wch: 16 }, // EIN / Tax ID
      { wch: 18 }, // Trade
      { wch: 18 }, // Contact
      { wch: 16 }, // Phone
      { wch: 26 }, // Email
      { wch: 14 }, // City
      { wch: 8 },  // State
      { wch: 22 }, // License #
      { wch: 26 }, // Lic Exp
      { wch: 26 }, // COI Exp
      { wch: 12 }, // Dep %
      { wch: 12 }, // Net Days
      { wch: 16 }, // Payment Terms
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Vendors Template");
    XLSX.writeFile(wb, "vendor_directory_import_template.xlsx");
    toast.success("Excel vendor template downloaded");
  };

  const handleOpenImport = (file: File) => {
    setImportFile(file);
    setIsImportModalOpen(true);
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Truck className="size-5 text-amber-500" /> Vendor directory &amp; terms
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Company-scoped trade partners carrying payment terms, W-9, insurance, and licence
            expiry. Assigned terms flow into cash-flow.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
          <div className="relative">
            <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search vendors or trades…"
              className="h-10 pl-9 pr-3 rounded-full border-border bg-card w-full sm:w-48 lg:w-56 text-sm shadow-xs focus-visible:ring-primary/20"
            />
          </div>

          {/* VM-04 & VM-05: Dedicated Trade Filter Dropdown */}
          <div className="relative shrink-0">
            <select
              aria-label="Filter by Trade"
              value={selectedTradeFilter}
              onChange={(e) => setSelectedTradeFilter(e.target.value)}
              className="h-10 px-3.5 pr-8 rounded-full border border-border bg-card hover:bg-muted text-foreground text-sm font-medium shadow-xs cursor-pointer focus-visible:ring-1 focus-visible:ring-primary/20 transition-colors"
            >
              <option value="all">All Trades ({vendors.length})</option>
              {availableTrades.map((trade) => {
                const count = vendors.filter((v) => (v.category || "").toLowerCase().includes(trade.toLowerCase())).length;
                return (
                  <option key={trade} value={trade}>
                    {trade} {count > 0 ? `(${count})` : ""}
                  </option>
                );
              })}
            </select>
            {selectedTradeFilter !== "all" && (
              <button
                type="button"
                onClick={() => setSelectedTradeFilter("all")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-foreground font-bold p-0.5"
                title="Clear trade filter"
              >
                ✕
              </button>
            )}
          </div>

          <Button
            variant="outline"
            onClick={downloadVendorTemplate}
            className="gap-1.5 h-10 px-3.5 rounded-full border-border bg-card hover:bg-muted text-sm font-medium shrink-0 shadow-xs"
            title="Download an Excel template to fill in vendor information"
          >
            <Download className="size-4 text-emerald-600 dark:text-emerald-400" />
            <span className="whitespace-nowrap">Excel Template</span>
          </Button>

          <label className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full border border-border bg-card hover:bg-muted text-foreground font-medium text-sm cursor-pointer shadow-xs transition-colors shrink-0 whitespace-nowrap">
            <FileSpreadsheet className="size-4 text-primary" />
            <span>Import Excel</span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleOpenImport(f);
                e.currentTarget.value = "";
              }}
            />
          </label>

          <Button
            onClick={() => setIsCreateDialogOpen(true)}
            className="gap-1.5 h-10 px-4 rounded-full shrink-0 whitespace-nowrap shadow-xs cursor-pointer font-medium"
          >
            <Plus className="size-4" /> Add vendor
          </Button>
        </div>
      </header>

      {/* S8: Quick Filter Tabs with Live Status Badges */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
        <button
          onClick={() => setActiveTabFilter("all")}
          className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 ${activeTabFilter === "all"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
        >
          <span>All Vendors</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded bg-black/10 dark:bg-white/10">
            {vendors.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTabFilter("active")}
          className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 ${activeTabFilter === "active"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
        >
          <span>Active</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded bg-black/10 dark:bg-white/10">
            {activeCount}
          </span>
        </button>

        {/* VM-05: Dedicated Invited Status Filter Tab */}
        <button
          onClick={() => setActiveTabFilter("invited")}
          className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 ${activeTabFilter === "invited"
              ? "bg-amber-600 text-white shadow-sm"
              : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
        >
          <Clock className="size-3.5" />
          <span>Invited</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded bg-black/10 dark:bg-white/10">
            {invitedCount}
          </span>
        </button>

        {/* VM-05: Dedicated Pending Docs Status Filter Tab */}
        <button
          onClick={() => setActiveTabFilter("pending_docs")}
          className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 ${activeTabFilter === "pending_docs"
              ? "bg-blue-600 text-white shadow-sm"
              : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
        >
          <FileText className="size-3.5" />
          <span>Pending Docs</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded bg-black/10 dark:bg-white/10">
            {pendingDocsCount}
          </span>
        </button>

        {/* 🚩 Dedicated Red Flag (Expired) Filter Tab */}
        <button
          onClick={() => setActiveTabFilter("expired")}
          className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 ${activeTabFilter === "expired"
              ? "bg-rose-600 text-white shadow-sm"
              : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
        >
          <Flag className={`size-3.5 ${expiredCount > 0 ? "text-rose-500 fill-rose-500/30" : ""}`} />
          <span>Expired (Red Flag)</span>
          {expiredCount > 0 && (
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-rose-500 text-white font-bold animate-pulse">
              {expiredCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTabFilter("expiring")}
          className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 ${activeTabFilter === "expiring"
              ? "bg-amber-600 text-white shadow-sm"
              : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
        >
          <AlertTriangle className={`size-3.5 ${expiringSoonCount > 0 ? "text-amber-500" : ""}`} />
          <span>Expiring Soon</span>
          {expiringSoonCount > 0 && (
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-600 dark:text-amber-400 font-bold border border-amber-500/30">
              {expiringSoonCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTabFilter("missing_terms")}
          className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 ${activeTabFilter === "missing_terms"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
        >
          <DollarSign className="size-3.5" />
          <span>Missing Terms</span>
          {missingTermsCount > 0 && (
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-black/10 dark:bg-white/10">
              {missingTermsCount}
            </span>
          )}
        </button>

        {/* ⚠️ Duplicates Filter Tab */}
        {duplicateVendorIdSet.size > 0 && (
          <button
            onClick={() => setActiveTabFilter("duplicates")}
            className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 ${activeTabFilter === "duplicates"
                ? "bg-amber-600 text-white shadow-sm"
                : "bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
              }`}
          >
            <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400" />
            <span>Duplicates</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500 text-white font-bold">
              {duplicateVendorIdSet.size}
            </span>
          </button>
        )}
      </div>

      {/* S8: Bulk Actions Floating Bar */}
      {selectedVendorIds.size > 0 && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-destructive/10 border border-destructive/30 text-foreground shadow-sm animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="flex size-6 items-center justify-center rounded-full bg-destructive text-destructive-foreground text-xs font-bold shadow-xs">
                {selectedVendorIds.size}
              </span>
              <span className="text-sm font-bold text-foreground">
                {selectedVendorIds.size} vendor(s) selected
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs font-medium">
              <button
                type="button"
                onClick={selectAllVisible}
                className="text-primary hover:underline font-semibold cursor-pointer"
              >
                Select All Visible ({merged.length})
              </button>
              <span className="text-muted-foreground">·</span>
              <button
                type="button"
                onClick={deselectAll}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Deselect All
              </button>
              {duplicateVendorIdSet.size > 0 && (
                <>
                  <span className="text-muted-foreground">·</span>
                  <button
                    type="button"
                    onClick={selectAllDuplicates}
                    className="text-amber-700 dark:text-amber-400 font-bold hover:underline flex items-center gap-1 cursor-pointer bg-amber-500/10 px-2 py-0.5 rounded-md"
                    title="Select all vendors flagged with duplicate phone/email"
                  >
                    <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400" />
                    <span>Select All Duplicates ({duplicateVendorIdSet.size})</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <Button
            variant="destructive"
            size="sm"
            onClick={handleBulkDelete}
            disabled={isBulkDeleting}
            className="gap-1.5 h-8 px-4 rounded-lg font-bold shadow-xs cursor-pointer shrink-0"
          >
            {isBulkDeleting ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Trash2 className="size-3.5" />
            )}
            <span>Delete Selected ({selectedVendorIds.size})</span>
          </Button>
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1720px] text-sm">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground border-b border-border">
              <tr>
                {FIELDS.map((f, idx) => {
                  const isFirstCol = idx === 0;
                  return (
                    <th
                      key={String(f.key)}
                      className={cn(
                        "text-left px-2 py-3 font-semibold whitespace-nowrap",
                        f.width ?? "",
                        isFirstCol &&
                        "sticky left-0 z-20 bg-muted/95 backdrop-blur-xs shadow-[6px_0_10px_-4px_rgba(0,0,0,0.06)] border-r border-border/40",
                      )}
                    >
                      {isFirstCol ? (
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={
                              merged.length > 0 &&
                              merged.every((v) => selectedVendorIds.has(v.id))
                            }
                            onChange={(e) => {
                              if (e.target.checked) selectAllVisible();
                              else deselectAll();
                            }}
                            className="rounded border-input text-primary cursor-pointer size-4 shrink-0"
                            title="Select all visible vendors"
                          />
                          <span>{f.label}</span>
                        </div>
                      ) : (
                        f.label
                      )}
                    </th>
                  );
                })}
                {/* 5.59: Comprehensive Payment Rules Column */}
                <th className="text-left px-2 py-3 font-semibold whitespace-nowrap w-56 min-w-[210px]">
                  Payment Rules
                </th>
                {/* S16 & S8: Compliance & Expiry Column */}
                <th className="text-left px-2.5 py-3 font-semibold whitespace-nowrap w-[340px] min-w-[340px]">
                  Compliance &amp; Documents
                </th>
                <th className="text-center px-2 py-3 font-semibold whitespace-nowrap w-24 min-w-[90px]">
                  Active
                </th>
                {/* 📌 Pinned Sticky Actions Column: Always visible on right without scrolling */}
                <th className="sticky right-0 z-20 bg-muted/95 backdrop-blur-xs text-right px-3 py-3 font-semibold whitespace-nowrap w-28 min-w-[110px] shadow-[-6px_0_10px_-4px_rgba(0,0,0,0.06)] border-l border-border/40">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading &&
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i} className="border-t border-border/60">
                    <td colSpan={FIELDS.length + 4} className="px-3 py-3">
                      <Skeleton className="h-6 w-full" />
                    </td>
                  </tr>
                ))}
              {merged.map((v) => {
                const uniqueDocTypes = new Set([
                  ...(v.documents || []).map((d) => d.doc_type || d.name),
                  ...(v.w9_url ? ["w9"] : []),
                  ...(v.coi_url ? ["coi"] : []),
                  ...(v.license_url ? ["license"] : []),
                ]);
                const docCount = uniqueDocTypes.size;
                const coiDoc = v.documents?.find((d) => d.doc_type === "coi");
                const licDoc = v.documents?.find((d) => d.doc_type === "license");
                const effectiveCoiDate = v.coi_expiration_date || coiDoc?.expiration_date;
                const effectiveLicDate = v.license_expiration_date || licDoc?.expiration_date;

                const flagInfo = getVendorExpiryFlags({
                  ...v,
                  coi_expiration_date: effectiveCoiDate,
                  license_expiration_date: effectiveLicDate,
                });
                const enforcement = evaluateVendorEnforcement({
                  ...v,
                  coi_expiration_date: effectiveCoiDate,
                  license_expiration_date: effectiveLicDate,
                });
                const coiStatus = getExpiryStatus(effectiveCoiDate);
                const licStatus = getExpiryStatus(effectiveLicDate);
                const hasExpiredDoc = flagInfo.isExpired;
                const hasExpiringSoonDoc = flagInfo.isExpiringSoon;
                const compEval = evaluateVendorCompliance({
                  w9_url: v.w9_url,
                  coi_url: v.coi_url,
                  coi_expiration_date: effectiveCoiDate,
                  license_url: v.license_url,
                  license_number: v.license_number,
                  license_expiration_date: effectiveLicDate,
                  documents: v.documents || [],
                });
                const isApproved = !hasExpiredDoc && compEval.isApproved;
                const isDocsSubmitted = v.onboarding_status === "docs_submitted";
                const isInvited = v.onboarding_status === "invited";

                const hasTerms = v.deposit_pct != null || v.net_days != null || v.payment_terms || v.retainage_pct != null || v.billing_cadence;

                return (
                  <tr
                    key={v.id}
                    className={cn(
                      "border-t border-border/60 transition-colors",
                      selectedVendorIds.has(v.id)
                        ? "bg-primary/5 hover:bg-primary/10 border-l-4 border-l-primary"
                        : hasExpiredDoc
                          ? "bg-rose-500/5 hover:bg-rose-500/10 border-l-4 border-l-rose-500"
                          : hasExpiringSoonDoc
                            ? "bg-amber-500/5 hover:bg-amber-500/10 border-l-4 border-l-amber-500"
                            : "hover:bg-muted/20",
                    )}
                  >
                    {FIELDS.map((f) => {
                      const val = (v[f.key] as string | number | null) ?? "";
                      const isEmpty = val === "" || val === null || val === undefined;
                      const isNameCol = f.key === "name";
                      const isCategoryCol = f.key === "category";

                      if (isCategoryCol) {
                        return (
                          <td
                            key={String(f.key)}
                            className={`px-2 py-1.5 align-middle ${f.width ?? ""}`}
                          >
                            <TradeSelector
                              value={String(val)}
                              onChange={async (newTrade) => {
                                setDraft(v.id, { category: newTrade });
                                try {
                                  await update(v.id, { category: newTrade });
                                  toast.success(`Trade updated to "${newTrade}"`);
                                  await refetch();
                                } catch (err: any) {
                                  toast.error(err.message || "Failed to update trade");
                                }
                              }}
                            />
                          </td>
                        );
                      }

                      return (
                        <td
                          key={String(f.key)}
                          className={cn(
                            "px-2 py-1.5 align-middle",
                            f.width ?? "",
                            isNameCol &&
                            "sticky left-0 z-10 bg-card/95 backdrop-blur-xs shadow-[6px_0_10px_-4px_rgba(0,0,0,0.06)] border-r border-border/40",
                          )}
                        >
                          <div className="flex items-center gap-1.5">
                            {isNameCol && (
                              <div className="flex items-center gap-1 shrink-0">
                                <input
                                  type="checkbox"
                                  checked={selectedVendorIds.has(v.id)}
                                  onChange={() => toggleSelectVendor(v.id)}
                                  className="rounded border-input text-primary cursor-pointer size-4 shrink-0"
                                  title={`Select ${v.name}`}
                                />
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  onClick={() => deleteVendor(v.id, v.name)}
                                  className="size-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer shrink-0"
                                  title={`Delete "${v.name}" (no scroll required)`}
                                >
                                  <Trash2 className="size-3.5" />
                                  <span className="sr-only">Delete {v.name}</span>
                                </Button>
                              </div>
                            )}
                            <div className="relative flex items-center flex-1 min-w-0">
                              <Input
                                type={f.numeric ? "number" : "text"}
                                value={val}
                                placeholder={f.numeric ? "—" : f.placeholder}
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
                                className={cn(
                                  "h-8 text-xs px-2.5 py-1 rounded-md w-full shadow-2xs transition-all font-normal",
                                  isNameCol && (hasExpiredDoc || hasExpiringSoonDoc || duplicateVendorIdSet.has(v.id)) && "pr-8 font-medium",
                                  (f.key === "phone" || f.key === "email") && duplicateVendorIdSet.has(v.id) && "border-amber-500/50 bg-amber-500/5",
                                  "bg-background/80 hover:bg-background focus:bg-background",
                                  "border border-input hover:border-ring focus:border-primary focus-visible:ring-1 focus-visible:ring-primary/30",
                                  "placeholder:text-muted-foreground/60 placeholder:font-normal",
                                  isEmpty &&
                                  "border-dashed border-muted-foreground/40 hover:border-muted-foreground/70 bg-muted/15",
                                )}
                              />
                              {/* 🚩 Visual Red Flag / Warning Indicator in Name field */}
                              {isNameCol && hasExpiredDoc && (
                                <button
                                  type="button"
                                  onClick={() => openVendorDetail(v.id)}
                                  title={`CRITICAL: Document Expired! Click to review (${flagInfo.items.map((i) => i.label).join(", ")})`}
                                  className="absolute right-2.5 z-10 flex items-center justify-center text-rose-600 hover:text-rose-700 dark:text-rose-400 p-0.5 rounded cursor-pointer animate-pulse"
                                >
                                  <Flag className="size-4 fill-rose-500 text-rose-600 drop-shadow-xs" />
                                </button>
                              )}
                              {isNameCol && !hasExpiredDoc && hasExpiringSoonDoc && (
                                <button
                                  type="button"
                                  onClick={() => openVendorDetail(v.id)}
                                  title={`Warning: Document expiring soon! (${flagInfo.items.map((i) => i.label).join(", ")})`}
                                  className="absolute right-2.5 z-10 flex items-center justify-center text-amber-600 hover:text-amber-700 dark:text-amber-400 p-0.5 rounded cursor-pointer"
                                >
                                  <AlertTriangle className="size-4 text-amber-500 fill-amber-500/20 drop-shadow-xs" />
                                </button>
                              )}
                              {isNameCol && !hasExpiredDoc && !hasExpiringSoonDoc && duplicateVendorIdSet.has(v.id) && (
                                <div
                                  title="Duplicate contact: shares phone number or email with another vendor"
                                  className="absolute right-2.5 z-10 flex items-center justify-center text-amber-600 dark:text-amber-400 pointer-events-none"
                                >
                                  <AlertTriangle className="size-3.5 text-amber-500" />
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      );
                    })}

                    {/* 5.59: Comprehensive Payment Rules Cell */}
                    <td className="px-2 py-1.5 align-middle w-56 min-w-[210px]">
                      {hasTerms ? (
                        <button
                          type="button"
                          onClick={() => openEditTerms(v)}
                          title="Click to configure complete payment rules"
                          className="group flex flex-col items-start gap-1 p-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-foreground border border-amber-500/20 text-xs transition-colors text-left w-full"
                        >
                          <div className="flex items-center gap-1.5 w-full">
                            <DollarSign className="size-3.5 text-amber-500 shrink-0" />
                            <span className="font-semibold text-amber-900 dark:text-amber-200">
                              {v.deposit_pct != null ? `${v.deposit_pct}% dep` : "0% dep"}
                            </span>
                            <span className="text-muted-foreground">·</span>
                            <span className="font-medium text-amber-700 dark:text-amber-400">
                              {v.net_days != null
                                ? `Net ${v.net_days}`
                                : v.payment_terms || "Due on Receipt"}
                            </span>
                            <SlidersHorizontal className="size-3 text-muted-foreground opacity-60 group-hover:opacity-100 ml-auto shrink-0" />
                          </div>
                          {(v.retainage_pct != null && v.retainage_pct > 0 || v.billing_cadence || v.lien_waiver_required || (v.early_pay_discount_pct != null && v.early_pay_discount_pct > 0) || v.preferred_payment_method) && (
                            <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground font-mono">
                              {v.retainage_pct != null && v.retainage_pct > 0 && (
                                <span className="text-purple-600 dark:text-purple-400 font-semibold">{v.retainage_pct}% ret</span>
                              )}
                              {v.retainage_pct != null && v.retainage_pct > 0 && (v.billing_cadence || v.preferred_payment_method) && <span>·</span>}
                              {v.preferred_payment_method && (
                                <span className="uppercase text-[9px] px-1 py-0.2 rounded bg-muted font-bold text-foreground/80">{v.preferred_payment_method}</span>
                              )}
                              {v.early_pay_discount_pct != null && v.early_pay_discount_pct > 0 && (
                                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                  {v.early_pay_discount_pct}%/{v.early_pay_discount_days || 10}d
                                </span>
                              )}
                              {v.billing_cadence && (
                                <span className="capitalize">{v.billing_cadence.replace("_", " ")}</span>
                              )}
                              {v.lien_waiver_required && (
                                <span className="text-emerald-600 dark:text-emerald-400 ml-auto font-medium">✓ Lien Waiver</span>
                              )}
                            </div>
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openEditTerms(v)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 border border-dashed border-amber-500/40 transition-colors"
                        >
                          <Plus className="size-3" /> Set Payment Rules
                        </button>
                      )}
                    </td>

                    {/* S16 & S8 Compliance Badge & Actions Cell */}
                    <td className="px-3.5 py-2.5 align-middle w-[340px] min-w-[340px] whitespace-nowrap">
                      <div className="grid grid-cols-[124px_88px_88px] items-center gap-2">
                        {/* 1. Status & Expiry Badges */}
                        <div className="w-[124px] shrink-0">
                          {enforcement.isPaymentBlocked ? (
                            <Badge
                              className="w-full justify-center bg-rose-600 hover:bg-rose-700 text-white gap-1 text-[11px] py-0.5 px-1 font-bold animate-pulse shadow-2xs"
                              title={enforcement.primaryIssue || "Disbursement Hold: Payments frozen due to non-compliance"}
                            >
                              <Flag className="size-3 shrink-0 fill-white text-white" />
                              <span className="truncate">🛑 Hold Bills</span>
                            </Badge>
                          ) : enforcement.inGracePeriod ? (
                            <Badge
                              className="w-full justify-center bg-amber-600 hover:bg-amber-700 text-white gap-1 text-[11px] py-0.5 px-1 font-semibold shadow-2xs"
                              title={enforcement.primaryIssue || "Grace period active before enforcement"}
                            >
                              <Clock className="size-3 shrink-0 text-white" />
                              <span className="truncate">⏳ Grace {enforcement.graceDaysRemaining}d</span>
                            </Badge>
                          ) : enforcement.isTaskBlocked ? (
                            <Badge
                              className="w-full justify-center bg-orange-600 hover:bg-orange-700 text-white gap-1 text-[11px] py-0.5 px-1 font-semibold shadow-2xs"
                              title={enforcement.primaryIssue || "Task assignment locked"}
                            >
                              <AlertTriangle className="size-3 shrink-0 text-white" />
                              <span className="truncate">🚫 Task Lock</span>
                            </Badge>
                          ) : isApproved ? (
                            <Badge className="w-full justify-center bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 gap-1 text-[11px] py-0.5 px-1 font-medium">
                              <CheckCircle2 className="size-3 shrink-0" />
                              <span className="truncate">Compliant</span>
                            </Badge>
                          ) : coiStatus.isExpired ? (
                            <Badge className="w-full justify-center bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30 gap-1 text-[11px] py-0.5 px-1 font-bold animate-pulse">
                              <Flag className="size-3 shrink-0 fill-rose-500" />
                              <span className="truncate">COI Expired</span>
                            </Badge>
                          ) : licStatus.isExpired ? (
                            <Badge className="w-full justify-center bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30 gap-1 text-[11px] py-0.5 px-1 font-bold animate-pulse">
                              <Flag className="size-3 shrink-0 fill-rose-500" />
                              <span className="truncate">Lic Expired</span>
                            </Badge>
                          ) : coiStatus.isExpiringSoon ? (
                            <Badge className="w-full justify-center bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30 gap-1 text-[11px] py-0.5 px-1 font-medium">
                              <AlertTriangle className="size-3 text-amber-500 shrink-0" />
                              <span className="truncate">COI in {coiStatus.daysRemaining}d</span>
                            </Badge>
                          ) : licStatus.isExpiringSoon ? (
                            <Badge className="w-full justify-center bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30 gap-1 text-[11px] py-0.5 px-1 font-medium">
                              <AlertTriangle className="size-3 text-amber-500 shrink-0" />
                              <span className="truncate">Lic in {licStatus.daysRemaining}d</span>
                            </Badge>
                          ) : isDocsSubmitted ? (
                            <Badge className="w-full justify-center bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30 gap-1 text-[11px] py-0.5 px-1 font-medium">
                              <FileText className="size-3 shrink-0" />
                              <span className="truncate">Docs In</span>
                            </Badge>
                          ) : isInvited ? (
                            <Badge className="w-full justify-center bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30 gap-1 text-[11px] py-0.5 px-1 font-medium">
                              <Clock className="size-3 shrink-0" />
                              <span className="truncate">Invited</span>
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="w-full justify-center text-muted-foreground text-[11px] gap-1 py-0.5 px-1 font-medium"
                            >
                              <ShieldCheck className="size-3 shrink-0" />
                              <span className="truncate">Pending Docs</span>
                            </Badge>
                          )}
                          {v.renewal_status === "renewal_requested" ? (
                            <p className="text-[10px] text-blue-600 dark:text-blue-400 font-semibold truncate max-w-[120px] text-center mt-0.5 flex items-center justify-center gap-1">
                              <Mail className="size-2.5" /> Renewal Sent
                            </p>
                          ) : (v.reminder_sent_by_name || v.invited_by_name) ? (
                            <p className="text-[10px] text-muted-foreground truncate max-w-[120px] text-center mt-0.5" title={v.reminder_sent_by_name ? `Reminder sent by ${v.reminder_sent_by_name}` : `Invited by ${v.invited_by_name}`}>
                              {v.reminder_sent_by_name ? `Reminded by ${v.reminder_sent_by_name}` : `Invited by ${v.invited_by_name}`}
                            </p>
                          ) : null}
                        </div>

                        {/* 2. Action Buttons */}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openVendorDetail(v.id)}
                          className={cn(
                            "w-[88px] h-7 px-1.5 text-xs gap-1.5 justify-center font-medium shrink-0",
                            hasExpiredDoc
                              ? "text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 font-semibold"
                              : "text-muted-foreground hover:text-foreground hover:bg-muted",
                          )}
                          title="Open Vendor Detail Hub"
                        >
                          <FileText className="size-3.5 text-primary shrink-0" />
                          <span>Docs ({docCount})</span>
                        </Button>

                        {/* If Expired or Expiring, give direct Notice action, otherwise Invite */}
                        {hasExpiredDoc || hasExpiringSoonDoc ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleSendExpiryNotice(v)}
                            className={cn(
                              "w-[88px] h-7 px-1 text-xs gap-1 justify-center font-semibold transition-colors shrink-0",
                              hasExpiredDoc
                                ? "border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
                                : "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20",
                            )}
                            title="Send compliance renewal notice to vendor"
                          >
                            <Flag className="size-3 shrink-0" />
                            <span>Remind</span>
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void triggerInvite(v)}
                            className={cn(
                              "w-[88px] h-7 px-1.5 text-xs gap-1.5 justify-center font-medium transition-colors shrink-0",
                              isInvited
                                ? "border-amber-500/40 text-amber-700 dark:text-amber-400 hover:bg-amber-500/10"
                                : "border-primary/30 text-primary hover:bg-primary/10",
                            )}
                            title="Send or resend self-onboarding email invite"
                          >
                            <Send className="size-3 shrink-0" />
                            <span>{isInvited ? "Resend" : "Invite"}</span>
                          </Button>
                        )}
                      </div>
                    </td>

                    {/* Active Switch Cell */}
                    <td className="px-2 py-1.5 align-middle text-center w-24 min-w-[90px]">
                      <div className="flex justify-center">
                        <Switch
                          checked={!!v.is_active}
                          onCheckedChange={async (checked) => {
                            try {
                              await update(v.id, { is_active: checked });
                              toast.success(
                                checked ? `✅ ${v.name} marked active` : `⏸️ ${v.name} deactivated`,
                              );
                              await refetch();
                            } catch {
                              toast.error("Failed to update vendor active status");
                            }
                          }}
                        />
                      </div>
                    </td>

                    {/* 📌 Actions Cell: Pinned Sticky right-0 with Quick Delete & 3-Dots Menu */}
                    <td className="sticky right-0 z-10 bg-card/95 backdrop-blur-xs px-2.5 py-1.5 align-middle text-right whitespace-nowrap w-28 min-w-[110px] shadow-[-6px_0_10px_-4px_rgba(0,0,0,0.06)] border-l border-border/40">
                      <div className="flex items-center justify-end gap-1">
                        {drafts[v.id] && (
                          <Button
                            size="sm"
                            onClick={() => save(v.id)}
                            disabled={savingId === v.id}
                            className="shadow-xs font-semibold bg-primary hover:bg-primary/90 text-primary-foreground h-7 px-2 text-xs gap-1 mr-0.5"
                          >
                            {savingId === v.id ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : (
                              <Check className="size-3" />
                            )}
                            <span>Save</span>
                          </Button>
                        )}

                        {/* Direct Quick Delete button on every row without scrolling */}
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => deleteVendor(v.id, v.name)}
                          className="size-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                          title={`Delete "${v.name}"`}
                        >
                          <Trash2 className="size-3.5" />
                          <span className="sr-only">Delete {v.name}</span>
                        </Button>

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="size-7 text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                              title="Vendor actions"
                            >
                              <MoreHorizontal className="size-3.5" />
                              <span className="sr-only">Open options</span>
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48 shadow-lg">
                            <DropdownMenuItem
                              onClick={() => openVendorDetail(v.id)}
                              className="gap-2 cursor-pointer font-medium"
                            >
                              <Eye className="size-4 text-primary" />
                              <span>View Details</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => openEditTerms(v)}
                              className="gap-2 cursor-pointer"
                            >
                              <Edit3 className="size-4" />
                              <span>Edit Terms</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => void triggerInvite(v)}
                              className="gap-2 cursor-pointer"
                            >
                              <Send className="size-4" />
                              <span>{isInvited ? "Resend Invite" : "Send Invite"}</span>
                            </DropdownMenuItem>
                            {(v.coi_expiration_date || v.license_expiration_date) && (
                              <DropdownMenuItem
                                onClick={() => void handleSendExpiryNotice(v)}
                                className="gap-2 cursor-pointer text-amber-700 dark:text-amber-400 focus:text-amber-700 font-medium"
                              >
                                <AlertTriangle className="size-4 text-amber-500" />
                                <span>Send Expiry Reminder</span>
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => deleteVendor(v.id, v.name)}
                              className="gap-2 text-destructive focus:text-destructive cursor-pointer"
                            >
                              <Trash2 className="size-4" />
                              <span>Remove {v.name}</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!isLoading && merged.length === 0 && (
                <tr>
                  <td colSpan={FIELDS.length + 4} className="px-4 py-14 text-center">
                    <p className="font-semibold">No vendors matched</p>
                    <p className="text-sm text-muted-foreground mt-1">
                      {activeTabFilter === "expiring"
                        ? "Great news — no vendor certificates or licenses are currently expiring or lapsed."
                        : activeTabFilter === "missing_terms"
                          ? "All vendors have payment terms configured."
                          : "Add the subs and suppliers you work with — they'll show up when you assign work on an estimate or schedule."}
                    </p>
                    {activeTabFilter === "all" && (
                      <Button onClick={() => setIsCreateDialogOpen(true)} className="mt-4 gap-1.5 cursor-pointer">
                        <Plus className="size-4" /> Add your first vendor
                      </Button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* S16: Compliance & Documents Inspector Dialog */}
      {selectedVendorDocs && (
        <Dialog
          open={!!selectedVendorDocs}
          onOpenChange={(open) => !open && setSelectedVendorDocs(null)}
        >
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
                  {(() => {
                    const modalCompEval = evaluateVendorCompliance({
                      w9_url: selectedVendorDocs.w9_url || (selectedVendorDocs.documents || []).find((d) => (d.doc_type === "w9" || /(?:^|[_\-\s])w[-_]?9(?:[_\-\s\.]|$)|taxpayer/i.test(d.name || "")) && !d.is_archived)?.file_url,
                      coi_url: selectedVendorDocs.coi_url,
                      coi_expiration_date: selectedVendorDocs.coi_expiration_date,
                      license_url: selectedVendorDocs.license_url,
                      license_number: selectedVendorDocs.license_number,
                      license_expiration_date: selectedVendorDocs.license_expiration_date,
                      documents: selectedVendorDocs.documents || [],
                    });

                    if (modalCompEval.isApproved) {
                      return (
                        <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 gap-1">
                          <CheckCircle2 className="size-3" /> Approved DB16
                        </Badge>
                      );
                    }
                    if (modalCompEval.complianceStatus === "action_required") {
                      return (
                        <Badge className="bg-destructive/15 text-destructive border-destructive/30 gap-1">
                          <AlertTriangle className="size-3" /> Action Required (Expired)
                        </Badge>
                      );
                    }
                    return (
                      <Badge
                        variant="outline"
                        className="text-amber-600 dark:text-amber-400 border-amber-500/30 gap-1"
                      >
                        <Clock className="size-3" /> Pending Verification ({3 - modalCompEval.missing.length}/3)
                      </Badge>
                    );
                  })()}
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-6 py-3">
              {/* Vendor Info Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-muted/30 border border-border text-xs">
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase font-bold">
                    Trade
                  </span>
                  <span className="font-semibold text-foreground">
                    {selectedVendorDocs.category || "General"}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase font-bold">
                    Primary Contact
                  </span>
                  <span className="font-semibold text-foreground">
                    {selectedVendorDocs.contact_name || "—"}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase font-bold">
                    Email
                  </span>
                  <span className="font-semibold text-foreground truncate block">
                    {selectedVendorDocs.email || "—"}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase font-bold">
                    License #
                  </span>
                  <span className="font-mono font-semibold text-foreground">
                    {selectedVendorDocs.license_number || "—"}
                  </span>
                </div>
              </div>

              {/* DB16 Mandatory Credentials Checklist */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  DB16 Mandatory Credentials
                </h4>

                <div className="space-y-2.5">
                  {/* Item 1: W-9 Form */}
                  {(() => {
                    const effectiveW9Url = selectedVendorDocs.w9_url || (selectedVendorDocs.documents || []).find((d) => (d.doc_type === "w9" || /(?:^|[_\-\s])w[-_]?9(?:[_\-\s\.]|$)|taxpayer/i.test(d.name || "")) && !d.is_archived)?.file_url;
                    return (
                      <div className="flex items-center justify-between p-3.5 rounded-xl border border-border bg-card">
                        <div className="flex items-center gap-3">
                          <div
                            className={`size-8 rounded-lg flex items-center justify-center ${effectiveW9Url
                                ? "bg-emerald-500/10 text-emerald-500"
                                : "bg-muted text-muted-foreground"
                              }`}
                          >
                            <FileText className="size-4" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm">1. W-9 Tax Form</span>
                              {effectiveW9Url && (
                                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 font-bold border border-purple-500/20">
                                  vendor-supplied
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {effectiveW9Url
                                ? "Current signed IRS Form W-9"
                                : "Not yet uploaded by vendor"}
                            </p>
                          </div>
                        </div>

                        <div>
                          {effectiveW9Url ? (
                            <Button size="sm" variant="outline" asChild className="h-7 text-xs gap-1">
                              <a
                                href={effectiveW9Url}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <Eye className="size-3" /> View W-9
                              </a>
                            </Button>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-destructive border-destructive/30 text-[10px]"
                            >
                              Missing
                            </Badge>
                          )}
                        </div>
                      </div>

                    );
                  })()}

                  {/* Item 2: Certificate of Insurance (COI) */}
                  <div className="flex items-center justify-between p-3.5 rounded-xl border border-border bg-card">
                    <div className="flex items-center gap-3">
                      <div
                        className={`size-8 rounded-lg flex items-center justify-center ${selectedVendorDocs.coi_url
                            ? "bg-emerald-500/10 text-emerald-500"
                            : "bg-muted text-muted-foreground"
                          }`}
                      >
                        <ShieldCheck className="size-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">
                            2. Certificate of Insurance (COI)
                          </span>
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
                          {(() => {
                            const st = getExpiryStatus(selectedVendorDocs.coi_expiration_date);
                            if (st.isExpired) {
                              return (
                                <Badge className="bg-destructive text-white text-[10px]">
                                  Expired
                                </Badge>
                              );
                            }
                            if (st.isExpiringSoon) {
                              return (
                                <Badge className="bg-amber-500 text-white text-[10px] animate-pulse">
                                  ⚠️ {st.daysRemaining}d left
                                </Badge>
                              );
                            }
                            return (
                              <Badge className="bg-emerald-500 text-white text-[10px]">
                                Active
                              </Badge>
                            );
                          })()}
                          <Button size="sm" variant="outline" asChild className="h-7 text-xs gap-1">
                            <a
                              href={selectedVendorDocs.coi_url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <Eye className="size-3" /> View COI
                            </a>
                          </Button>
                        </div>
                      ) : (
                        <Badge
                          variant="outline"
                          className="text-destructive border-destructive/30 text-[10px]"
                        >
                          Missing
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Item 3: Contractor License */}
                  <div className="flex items-center justify-between p-3.5 rounded-xl border border-border bg-card">
                    <div className="flex items-center gap-3">
                      <div
                        className={`size-8 rounded-lg flex items-center justify-center ${selectedVendorDocs.license_url || selectedVendorDocs.license_number
                            ? "bg-emerald-500/10 text-emerald-500"
                            : "bg-muted text-muted-foreground"
                          }`}
                      >
                        <FileText className="size-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">3. Trade License / Workers Comp</span>
                          {(selectedVendorDocs.license_url ||
                            selectedVendorDocs.license_number) && (
                              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 font-bold border border-purple-500/20">
                                vendor-supplied
                              </span>
                            )}
                        </div>
                        <p className="text-xs text-muted-foreground font-mono">
                          {selectedVendorDocs.license_number
                            ? `License: ${selectedVendorDocs.license_number}`
                            : "License number not provided"}
                          {selectedVendorDocs.license_expiration_date &&
                            ` · Exp: ${selectedVendorDocs.license_expiration_date}`}
                        </p>
                      </div>
                    </div>

                    <div>
                      {selectedVendorDocs.license_url ? (
                        <div className="flex items-center gap-2">
                          {(() => {
                            const st = getExpiryStatus(selectedVendorDocs.license_expiration_date);
                            if (st.isExpired) {
                              return (
                                <Badge className="bg-destructive text-white text-[10px]">
                                  Expired
                                </Badge>
                              );
                            }
                            if (st.isExpiringSoon) {
                              return (
                                <Badge className="bg-amber-500 text-white text-[10px] animate-pulse">
                                  ⚠️ {st.daysRemaining}d left
                                </Badge>
                              );
                            }
                            return (
                              <Badge className="bg-emerald-500 text-white text-[10px]">
                                Active
                              </Badge>
                            );
                          })()}
                          <Button size="sm" variant="outline" asChild className="h-7 text-xs gap-1">
                            <a
                              href={selectedVendorDocs.license_url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <Eye className="size-3" /> View License
                            </a>
                          </Button>
                        </div>
                      ) : selectedVendorDocs.license_number ? (
                        <div className="flex items-center gap-2">
                          {(() => {
                            const st = getExpiryStatus(selectedVendorDocs.license_expiration_date);
                            if (st.isExpired) {
                              return (
                                <Badge className="bg-destructive text-white text-[10px]">
                                  Expired
                                </Badge>
                              );
                            }
                            if (st.isExpiringSoon) {
                              return (
                                <Badge className="bg-amber-500 text-white text-[10px] animate-pulse">
                                  ⚠️ {st.daysRemaining}d left
                                </Badge>
                              );
                            }
                            return (
                              <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-[10px]">
                                License # Valid
                              </Badge>
                            );
                          })()}
                        </div>
                      ) : (
                        <Badge
                          variant="outline"
                          className="text-destructive border-destructive/30 text-[10px]"
                        >
                          Missing
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Item 4: 5.59 Comprehensive Payment Rules */}
                  <div className="flex items-center justify-between p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/5">
                    <div className="flex items-center gap-3">
                      <div className="size-8 rounded-lg flex items-center justify-center bg-amber-500/10 text-amber-500">
                        <DollarSign className="size-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">
                            4. Vendor Payment Rules &amp; Billing Policy
                          </span>
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-400 font-bold border border-amber-500/30">
                            5.59 Engine
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {selectedVendorDocs.deposit_pct != null ||
                            selectedVendorDocs.net_days != null ||
                            selectedVendorDocs.payment_terms ||
                            selectedVendorDocs.retainage_pct != null
                            ? [
                              selectedVendorDocs.deposit_pct != null ? `${selectedVendorDocs.deposit_pct}% Deposit` : null,
                              selectedVendorDocs.retainage_pct != null && selectedVendorDocs.retainage_pct > 0 ? `${selectedVendorDocs.retainage_pct}% Retainage` : null,
                              selectedVendorDocs.net_days != null ? `Net ${selectedVendorDocs.net_days} days` : selectedVendorDocs.payment_terms || "Due on Receipt",
                              selectedVendorDocs.billing_cadence ? `${selectedVendorDocs.billing_cadence.replace("_", " ")} cadence` : null,
                            ].filter(Boolean).join(" · ")
                            : "No rules configured (defaults to Due on Receipt / needs rules)"}
                        </p>
                      </div>
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const target = selectedVendorDocs;
                        setSelectedVendorDocs(null);
                        openEditTerms(target);
                      }}
                      className="h-7 text-xs gap-1 border-amber-500/30 text-amber-700 dark:text-amber-400 hover:bg-amber-500/10"
                    >
                      <SlidersHorizontal className="size-3" />
                      <span>Edit Rules</span>
                    </Button>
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
                      <div
                        key={d.id}
                        className="flex items-center justify-between p-2.5 rounded-lg border border-border bg-muted/20 text-xs"
                      >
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

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const target = selectedVendorDocs;
                    setSelectedVendorDocs(null);
                    openEditTerms(target);
                  }}
                  className="gap-1 text-xs"
                >
                  <DollarSign className="size-3" />
                  <span>Configure Terms</span>
                </Button>
                <Button
                  size="sm"
                  onClick={() => setSelectedVendorDocs(null)}
                  className="w-full sm:w-auto"
                >
                  Done
                </Button>
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* 5.59: Complete Vendor Payment Rules & Compliance Modal */}
      {editingTermsVendor && (
        <Dialog
          open={!!editingTermsVendor}
          onOpenChange={(open) => !open && setEditingTermsVendor(null)}
        >
          <DialogContent className="max-w-2xl w-[calc(100vw-2rem)] max-h-[90vh] flex flex-col p-0 gap-0 bg-card border border-border rounded-2xl shadow-2xl overflow-hidden">
            <DialogHeader className="p-4 sm:p-5 pb-3 border-b border-border bg-card shrink-0 pr-12 text-left">
              <div className="flex items-center gap-2">
                <div className="size-8 rounded-lg bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
                  <DollarSign className="size-5" />
                </div>
                <div className="min-w-0">
                  <DialogTitle className="text-base sm:text-lg font-bold truncate text-foreground">
                    Payment Rules &amp; Compliance — {editingTermsVendor.name}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    Configure complete payment terms, retainage holdbacks, draw cadence, and approval gates.
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <Tabs defaultValue="terms" className="flex-1 flex flex-col overflow-hidden">
              <TabsList className="grid grid-cols-4 mx-4 sm:mx-5 mt-3 shrink-0 h-9 bg-muted/60 p-1">
                <TabsTrigger value="terms" className="text-xs font-medium">Terms &amp; Method</TabsTrigger>
                <TabsTrigger value="deposit_retainage" className="text-xs font-medium">Deposit &amp; Retainage</TabsTrigger>
                <TabsTrigger value="cadence_gates" className="text-xs font-medium">Cadence &amp; Gates</TabsTrigger>
                <TabsTrigger value="compliance" className="text-xs font-medium">Compliance &amp; Renewals</TabsTrigger>
              </TabsList>

              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
                {/* TAB 1: TERMS & METHOD */}
                <TabsContent value="terms" className="mt-0 space-y-4">
                  {/* Payment Terms (Net Days) */}
                  <div className="space-y-2.5 p-4 rounded-xl border border-border bg-muted/20">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                      <span>1. Invoicing Terms (Net Days)</span>
                      <span className="font-mono text-primary font-semibold">
                        {formTermsNetDays === 0 ? "Due on Receipt" : `Net ${formTermsNetDays} days`}
                      </span>
                    </Label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {[
                        { label: "Due on Receipt", days: 0 },
                        { label: "Net 14", days: 14 },
                        { label: "Net 21", days: 21 },
                        { label: "Net 30", days: 30 },
                      ].map((p) => (
                        <button
                          key={p.days}
                          type="button"
                          onClick={() => setFormTermsNetDays(p.days)}
                          className={`py-2 px-2 rounded-lg font-semibold text-xs border transition-all ${formTermsNetDays === p.days
                              ? "bg-primary text-primary-foreground border-primary shadow-sm"
                              : "bg-card text-foreground border-border hover:bg-muted"
                            }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                        Or custom net window:
                      </span>
                      <Input
                        type="number"
                        min={0}
                        max={180}
                        value={formTermsNetDays}
                        onChange={(e) => setFormTermsNetDays(Number(e.target.value) || 0)}
                        className="h-8 w-20 text-xs text-right font-mono"
                      />
                      <span className="text-[11px] text-muted-foreground">days</span>
                    </div>
                  </div>

                  {/* Early Payment Discount */}
                  <div className="space-y-2.5 p-4 rounded-xl border border-border bg-muted/20">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                      <span>2. Early Payment Discount (Optional)</span>
                      <span className="text-[11px] text-muted-foreground font-normal">e.g. 2/10 Net 30</span>
                    </Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground whitespace-nowrap">Discount %:</span>
                        <Input
                          type="number"
                          min={0}
                          max={20}
                          step={0.5}
                          placeholder="e.g. 2"
                          value={formTermsEarlyDiscountPct}
                          onChange={(e) => setFormTermsEarlyDiscountPct(e.target.value === "" ? "" : Number(e.target.value))}
                          className="h-8 text-xs font-mono"
                        />
                        <span className="text-xs text-muted-foreground">%</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground whitespace-nowrap">If paid within:</span>
                        <Input
                          type="number"
                          min={1}
                          max={60}
                          placeholder="e.g. 10"
                          value={formTermsEarlyDiscountDays}
                          onChange={(e) => setFormTermsEarlyDiscountDays(e.target.value === "" ? "" : Number(e.target.value))}
                          className="h-8 text-xs font-mono"
                        />
                        <span className="text-xs text-muted-foreground">days</span>
                      </div>
                    </div>
                  </div>

                  {/* Preferred Payment Method */}
                  <div className="space-y-2 p-4 rounded-xl border border-border bg-muted/20">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      3. Preferred Payment Method
                    </Label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { id: "ach", label: "Direct ACH" },
                        { id: "wire", label: "Bank Wire" },
                        { id: "check", label: "Paper Check" },
                        { id: "credit_card", label: "Credit Card" },
                      ].map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setFormTermsPaymentMethod(m.id)}
                          className={`py-2 px-2.5 rounded-lg font-medium text-xs border text-center transition-all ${formTermsPaymentMethod === m.id
                              ? "bg-amber-600/10 text-amber-700 dark:text-amber-400 border-amber-500 font-semibold shadow-xs"
                              : "bg-card text-foreground border-border hover:bg-muted"
                            }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </TabsContent>

                {/* TAB 2: DEPOSIT & RETAINAGE */}
                <TabsContent value="deposit_retainage" className="mt-0 space-y-4">
                  {/* Deposit Policy */}
                  <div className="space-y-2.5 p-4 rounded-xl border border-border bg-muted/20">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                      <span>1. Deposit Policy (% Upfront)</span>
                      <span className="font-mono text-amber-600 dark:text-amber-400 font-semibold">
                        {formTermsDepositPct}% Deposit
                      </span>
                    </Label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {[
                        { label: "0% (None)", pct: 0 },
                        { label: "10%", pct: 10 },
                        { label: "25%", pct: 25 },
                        { label: "50%", pct: 50 },
                      ].map((p) => (
                        <button
                          key={p.pct}
                          type="button"
                          onClick={() => setFormTermsDepositPct(p.pct)}
                          className={`py-2 px-2 rounded-lg font-semibold text-xs border transition-all ${formTermsDepositPct === p.pct
                              ? "bg-amber-600 text-white border-amber-600 shadow-sm"
                              : "bg-card text-foreground border-border hover:bg-muted"
                            }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                        Custom deposit %:
                      </span>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={formTermsDepositPct}
                        onChange={(e) =>
                          setFormTermsDepositPct(
                            Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                          )
                        }
                        className="h-8 w-20 text-xs text-right font-mono"
                      />
                      <span className="text-[11px] text-muted-foreground">%</span>
                    </div>
                    <div className="space-y-1 pt-1">
                      <span className="text-[11px] text-muted-foreground">
                        Deposit trigger / release notes:
                      </span>
                      <Input
                        placeholder="e.g. Due upon contract signing / material order confirmation"
                        value={formTermsDepositNote}
                        onChange={(e) => setFormTermsDepositNote(e.target.value)}
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  {/* Retainage / Holdback Policy */}
                  <div className="space-y-2.5 p-4 rounded-xl border border-border bg-muted/20">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                      <span>2. Retainage / Holdback Policy</span>
                      <span className="font-mono text-purple-600 dark:text-purple-400 font-semibold">
                        {formTermsRetainagePct}% Withheld
                      </span>
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      Standard construction holdback deducted from progress invoices until project milestones are completed.
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {[
                        { label: "0% (None)", pct: 0 },
                        { label: "5% Standard", pct: 5 },
                        { label: "10% Industry", pct: 10 },
                        { label: "15% Special", pct: 15 },
                      ].map((p) => (
                        <button
                          key={p.pct}
                          type="button"
                          onClick={() => setFormTermsRetainagePct(p.pct)}
                          className={`py-2 px-2 rounded-lg font-semibold text-xs border transition-all ${formTermsRetainagePct === p.pct
                              ? "bg-purple-600 text-white border-purple-600 shadow-sm"
                              : "bg-card text-foreground border-border hover:bg-muted"
                            }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                          Custom holdback:
                        </span>
                        <Input
                          type="number"
                          min={0}
                          max={30}
                          value={formTermsRetainagePct}
                          onChange={(e) => setFormTermsRetainagePct(Math.min(30, Math.max(0, Number(e.target.value) || 0)))}
                          className="h-8 w-20 text-xs text-right font-mono"
                        />
                        <span className="text-[11px] text-muted-foreground">%</span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[11px] text-muted-foreground block">
                          Retainage Release Trigger:
                        </span>
                        <select
                          value={formTermsRetainageTrigger}
                          onChange={(e) => setFormTermsRetainageTrigger(e.target.value)}
                          className="w-full h-8 text-xs bg-background border border-input rounded-md px-2"
                        >
                          <option value="final_inspection">Final Inspection Passed &amp; Punch List</option>
                          <option value="certificate_occupancy">Certificate of Occupancy (CO) Issued</option>
                          <option value="30_days_post">30 Days Post-Substantial Completion</option>
                          <option value="lien_waiver_closeout">Lien Waivers &amp; Closeout Audit</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </TabsContent>

                {/* TAB 3: CADENCE & GATES */}
                <TabsContent value="cadence_gates" className="mt-0 space-y-4">
                  {/* Billing Cadence */}
                  <div className="space-y-2.5 p-4 rounded-xl border border-border bg-muted/20">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      1. Billing Cadence &amp; Draw Format
                    </Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {[
                        { id: "milestone", label: "Milestone-Based", desc: "Invoiced upon schedule milestone completion" },
                        { id: "progress_draw", label: "Monthly Progress Draw", desc: "AIA % of work in place submittal" },
                        { id: "lump_sum", label: "Lump Sum Closeout", desc: "100% upon final acceptance" },
                        { id: "time_materials", label: "Time & Materials", desc: "Weekly/bi-weekly hourly + receipts" },
                      ].map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setFormTermsBillingCadence(c.id)}
                          className={`p-2.5 rounded-lg border text-left transition-all ${formTermsBillingCadence === c.id
                              ? "bg-primary/10 border-primary text-foreground shadow-2xs"
                              : "bg-card border-border hover:bg-muted text-foreground"
                            }`}
                        >
                          <div className="font-semibold text-xs flex items-center justify-between">
                            <span>{c.label}</span>
                            {formTermsBillingCadence === c.id && <Check className="size-3.5 text-primary" />}
                          </div>
                          <p className="text-[10px] text-muted-foreground mt-0.5">{c.desc}</p>
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                        Monthly bill submission cutoff day:
                      </span>
                      <Input
                        type="number"
                        min={1}
                        max={31}
                        placeholder="e.g. 25"
                        value={formTermsInvoiceCutoffDay}
                        onChange={(e) => setFormTermsInvoiceCutoffDay(e.target.value === "" ? "" : Number(e.target.value))}
                        className="h-8 w-20 text-xs text-right font-mono"
                      />
                      <span className="text-[11px] text-muted-foreground">th of month</span>
                    </div>
                  </div>

                  {/* Verification & Approval Gates */}
                  <div className="space-y-2.5 p-4 rounded-xl border border-border bg-muted/20">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      2. Payment Approval Gates &amp; Lien Waivers
                    </Label>
                    <div className="space-y-2.5 pt-1">
                      <div className="flex items-center justify-between p-2.5 rounded-lg bg-card border border-border">
                        <div className="space-y-0.5 pr-2">
                          <span className="font-semibold text-foreground text-xs block">
                            Require Conditional Lien Waiver
                          </span>
                          <span className="text-[10px] text-muted-foreground block">
                            Subcontractor must submit signed conditional lien waiver with each pay application.
                          </span>
                        </div>
                        <Switch
                          checked={formTermsLienWaiverRequired}
                          onCheckedChange={setFormTermsLienWaiverRequired}
                        />
                      </div>

                      <div className="flex items-center justify-between p-2.5 rounded-lg bg-card border border-border">
                        <div className="space-y-0.5 pr-2">
                          <span className="font-semibold text-foreground text-xs block">
                            Require Prior Unconditional Lien Waiver
                          </span>
                          <span className="text-[10px] text-muted-foreground block">
                            Prior check/wire must have signed unconditional release before next draw funds release.
                          </span>
                        </div>
                        <Switch
                          checked={formTermsPriorUnconditional}
                          onCheckedChange={setFormTermsPriorUnconditional}
                        />
                      </div>

                      <div className="flex items-center justify-between p-2.5 rounded-lg bg-card border border-border">
                        <div className="space-y-0.5 pr-2">
                          <span className="font-semibold text-foreground text-xs block">
                            Superintendent Field Verification Gate
                          </span>
                          <span className="text-[10px] text-muted-foreground block">
                            Site PM / Superintendent must physically verify work in place before bill approval.
                          </span>
                        </div>
                        <Switch
                          checked={formTermsSuperintendentSignoff}
                          onCheckedChange={setFormTermsSuperintendentSignoff}
                        />
                      </div>

                      <div className="flex items-center justify-between p-2.5 rounded-lg bg-card border border-border">
                        <div className="space-y-0.5 pr-2">
                          <span className="font-semibold text-foreground text-xs block">
                            Require Progress Photos &amp; Delivery Receipts
                          </span>
                          <span className="text-[10px] text-muted-foreground block">
                            Mandatory progress photos or signed delivery receipts attached to bill.
                          </span>
                        </div>
                        <Switch
                          checked={formTermsRequirePhotos}
                          onCheckedChange={setFormTermsRequirePhotos}
                        />
                      </div>
                    </div>
                  </div>
                </TabsContent>

                {/* TAB 4: COMPLIANCE, RENEWALS & NON-COMPLIANCE */}
                <TabsContent value="compliance" className="mt-0 space-y-4">
                  {/* Part 1: Expiration Dates & Contractor License # */}
                  <div className="space-y-3 p-4 rounded-xl border border-border bg-muted/20">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                      1. Expiration Dates &amp; Licensure
                    </Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-foreground">
                            COI Expiration
                          </span>
                          {formTermsCoiExpiry &&
                            (() => {
                              const st = getExpiryStatus(formTermsCoiExpiry);
                              return st.isExpired ? (
                                <Badge className="bg-destructive text-white text-[9px] py-0 px-1">
                                  Expired
                                </Badge>
                              ) : st.isExpiringSoon ? (
                                <Badge className="bg-amber-500 text-white text-[9px] py-0 px-1 font-bold">
                                  ⚠️ {st.daysRemaining}d left
                                </Badge>
                              ) : (
                                <Badge className="bg-emerald-600 text-white text-[9px] py-0 px-1">
                                  Valid
                                </Badge>
                              );
                            })()}
                        </div>
                        <Input
                          type="date"
                          value={formTermsCoiExpiry}
                          onChange={(e) => setFormTermsCoiExpiry(e.target.value)}
                          className="h-9 text-xs"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-foreground">
                            License Expiration
                          </span>
                          {formTermsLicExpiry &&
                            (() => {
                              const st = getExpiryStatus(formTermsLicExpiry);
                              return st.isExpired ? (
                                <Badge className="bg-destructive text-white text-[9px] py-0 px-1">
                                  Expired
                                </Badge>
                              ) : st.isExpiringSoon ? (
                                <Badge className="bg-amber-500 text-white text-[9px] py-0 px-1 font-bold">
                                  ⚠️ {st.daysRemaining}d left
                                </Badge>
                              ) : (
                                <Badge className="bg-emerald-600 text-white text-[9px] py-0 px-1">
                                  Valid
                                </Badge>
                              );
                            })()}
                        </div>
                        <Input
                          type="date"
                          value={formTermsLicExpiry}
                          onChange={(e) => setFormTermsLicExpiry(e.target.value)}
                          className="h-9 text-xs"
                        />
                      </div>
                    </div>

                    <div className="space-y-1 pt-1">
                      <span className="text-[11px] font-semibold text-foreground">
                        Contractor License #
                      </span>
                      <Input
                        placeholder="e.g. CGC1524332 or CBC1259871"
                        value={formTermsLicNumber}
                        onChange={(e) => setFormTermsLicNumber(e.target.value)}
                        className="h-9 text-xs font-mono"
                      />
                    </div>
                  </div>

                  {/* Part 2: 5.24 Renewals & Reminder Settings */}
                  <div className="space-y-3 p-4 rounded-xl border border-blue-500/20 bg-blue-500/5">
                    <div className="flex items-center justify-between border-b border-blue-500/15 pb-2">
                      <div className="flex items-center gap-2">
                        <BellRing className="size-4 text-blue-600 dark:text-blue-400" />
                        <span className="text-xs font-bold uppercase tracking-wider text-blue-900 dark:text-blue-300">
                          2. Renewal Cadence &amp; Reminders (5.24)
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-muted-foreground">Auto-Reminders:</span>
                        <Switch
                          checked={formTermsAutoReminders}
                          onCheckedChange={setFormTermsAutoReminders}
                        />
                      </div>
                    </div>

                    {/* Cadence Pills */}
                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-semibold text-foreground">
                        Notification Trigger Intervals (Days Before Lapse)
                      </Label>
                      <div className="grid grid-cols-5 gap-1.5">
                        {[
                          { days: 60, label: "60d Prior" },
                          { days: 30, label: "30d Prior" },
                          { days: 15, label: "15d Prior" },
                          { days: 7, label: "7d Urgent" },
                          { days: 0, label: "Day 0 (Lapse)" },
                        ].map((cad) => {
                          const isSelected = formTermsReminderCadence.includes(cad.days);
                          return (
                            <button
                              key={cad.days}
                              type="button"
                              onClick={() => {
                                setFormTermsReminderCadence((prev) =>
                                  isSelected
                                    ? prev.filter((d) => d !== cad.days)
                                    : [...prev, cad.days].sort((a, b) => b - a)
                                );
                              }}
                              className={`py-1.5 px-1 rounded-md text-[11px] font-semibold border text-center transition-all ${isSelected
                                  ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                                  : "bg-card text-muted-foreground border-border hover:bg-muted"
                                }`}
                            >
                              {cad.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Recipient Routing & Renewal Status */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div className="space-y-1">
                        <span className="text-[11px] font-semibold text-foreground">
                          Reminder Recipient Routing
                        </span>
                        <select
                          value={formTermsReminderRecipient}
                          onChange={(e) => setFormTermsReminderRecipient(e.target.value)}
                          className="w-full h-8 text-xs bg-background border border-input rounded-md px-2"
                        >
                          <option value="vendor_and_company">Vendor Email + CC Compliance Officer</option>
                          <option value="vendor_only">Vendor Contact Email Only</option>
                          <option value="company_only">Company Internal Risk Review Only</option>
                        </select>
                      </div>

                      <div className="space-y-1">
                        <span className="text-[11px] font-semibold text-foreground">
                          Renewal Workflow Status
                        </span>
                        <select
                          value={formTermsRenewalStatus}
                          onChange={(e) => setFormTermsRenewalStatus(e.target.value)}
                          className="w-full h-8 text-xs bg-background border border-input rounded-md px-2 font-medium"
                        >
                          <option value="current">Current / Up to Date</option>
                          <option value="renewal_requested">Renewal Notice Dispatched</option>
                          <option value="in_review">Documents Under Review</option>
                          <option value="renewed">Renewed &amp; Approved</option>
                          <option value="expired">Expired / Non-Compliant</option>
                        </select>
                      </div>
                    </div>

                    {/* On-demand Trigger Action & Audit */}
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-xs mt-2">
                      <div className="text-[11px] text-blue-900 dark:text-blue-200">
                        <span>Audit: </span>
                        {editingTermsVendor.last_renewal_notice_sent_at || editingTermsVendor.reminder_sent_at ? (
                          <span className="font-medium">
                            Last notice sent on {new Date(editingTermsVendor.last_renewal_notice_sent_at || editingTermsVendor.reminder_sent_at!).toLocaleDateString()} (Total: {editingTermsVendor.renewal_reminder_count || 1} notices)
                          </span>
                        ) : (
                          <span className="text-muted-foreground">No renewal notices sent yet</span>
                        )}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleDispatchRenewalNow(editingTermsVendor)}
                        disabled={isSendingRenewalNow}
                        className="h-7 px-2.5 text-xs font-semibold gap-1.5 border-blue-500/40 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 bg-background/80"
                      >
                        {isSendingRenewalNow ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <Mail className="size-3" />
                        )}
                        <span>Dispatch Renewal Notice Now</span>
                      </Button>
                    </div>
                  </div>

                  {/* Part 3: 5.25 Non-Compliance Enforcement Settings */}
                  <div className="space-y-3 p-4 rounded-xl border border-rose-500/20 bg-rose-500/5">
                    <div className="flex items-center gap-2 border-b border-rose-500/15 pb-2">
                      <ShieldAlert className="size-4 text-rose-600 dark:text-rose-400" />
                      <span className="text-xs font-bold uppercase tracking-wider text-rose-900 dark:text-rose-300">
                        3. Non-Compliance Enforcement Rules (5.25)
                      </span>
                    </div>

                    {/* 1. Payment Hold Gate */}
                    <div className="flex items-center justify-between p-2.5 rounded-lg bg-card border border-border">
                      <div className="space-y-0.5 pr-2">
                        <span className="font-semibold text-foreground text-xs block">
                          🛑 Hold Bill Disbursements &amp; Payments on Expiry
                        </span>
                        <span className="text-[10px] text-muted-foreground block">
                          Automatically freeze bill approvals and draw payouts if COI or License expires.
                        </span>
                      </div>
                      <Switch
                        checked={formTermsBlockPayments}
                        onCheckedChange={setFormTermsBlockPayments}
                      />
                    </div>

                    {/* 2. Schedule Task Lock Gate */}
                    <div className="flex items-center justify-between p-2.5 rounded-lg bg-card border border-border">
                      <div className="space-y-0.5 pr-2">
                        <span className="font-semibold text-foreground text-xs block">
                          🚫 Lock Project Schedule Task Assignments
                        </span>
                        <span className="text-[10px] text-muted-foreground block">
                          Prevent or warn when assigning this trade partner to active project schedules while non-compliant.
                        </span>
                      </div>
                      <Switch
                        checked={formTermsBlockTaskAssignment}
                        onCheckedChange={setFormTermsBlockTaskAssignment}
                      />
                    </div>

                    {/* Enforcement Level Mode & Grace Period */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div className="space-y-1">
                        <span className="text-[11px] font-semibold text-foreground">
                          Enforcement Level
                        </span>
                        <div className="grid grid-cols-2 gap-1">
                          {[
                            { id: "hard_stop", label: "Hard Stop (Strict)" },
                            { id: "warning_only", label: "Warning Only" },
                          ].map((mode) => (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() => setFormTermsComplianceMode(mode.id)}
                              className={`py-1.5 px-1.5 rounded-md text-[11px] font-medium border text-center transition-all ${formTermsComplianceMode === mode.id
                                  ? "bg-rose-600 text-white border-rose-600 font-semibold shadow-xs"
                                  : "bg-card text-foreground border-border hover:bg-muted"
                                }`}
                            >
                              {mode.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <span className="text-[11px] font-semibold text-foreground">
                          Post-Expiry Grace Period (Days)
                        </span>
                        <div className="grid grid-cols-4 gap-1">
                          {[
                            { days: 0, label: "0d (None)" },
                            { days: 7, label: "7 Days" },
                            { days: 14, label: "14 Days" },
                            { days: 30, label: "30 Days" },
                          ].map((g) => (
                            <button
                              key={g.days}
                              type="button"
                              onClick={() => setFormTermsGracePeriodDays(g.days)}
                              className={`py-1.5 px-1 rounded-md text-[11px] font-medium border text-center transition-all ${formTermsGracePeriodDays === g.days
                                  ? "bg-amber-600 text-white border-amber-600 font-semibold shadow-xs"
                                  : "bg-card text-foreground border-border hover:bg-muted"
                                }`}
                            >
                              {g.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Override Reason */}
                    <div className="space-y-1 pt-1">
                      <span className="text-[11px] font-semibold text-foreground">
                        Compliance Override / Exception Notes (Optional)
                      </span>
                      <Input
                        placeholder="e.g. Binder issued by broker; awaiting formal COI certificate."
                        value={formTermsOverrideReason}
                        onChange={(e) => setFormTermsOverrideReason(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                </TabsContent>
              </div>
            </Tabs>

            <DialogFooter className="p-3.5 sm:p-4 px-5 border-t border-border bg-muted/20 shrink-0 flex items-center justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEditingTermsVendor(null)}
                disabled={isSavingTerms}
                className="h-9 px-4 text-xs"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleSaveTerms}
                disabled={isSavingTerms}
                className="h-9 px-4 gap-1.5 brand-gradient text-white text-xs font-semibold shadow-sm hover:opacity-95"
              >
                {isSavingTerms ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Check className="size-3.5" />
                )}
                <span>Save Payment Rules</span>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* S16: Send Invite Modal (if vendor email was missing) */}
      {inviteModalVendor && (
        <Dialog
          open={!!inviteModalVendor}
          onOpenChange={(open) => !open && setInviteModalVendor(null)}
        >
          <DialogContent className="max-w-md w-[calc(100vw-2rem)] max-h-[85vh] overflow-y-auto p-6 bg-card border border-border rounded-2xl shadow-xl space-y-4">
            <DialogHeader>
              <DialogTitle className="text-lg font-bold flex items-center gap-2">
                <Send className="size-5 text-primary" />
                <span>Invite {inviteModalVendor.name}</span>
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Enter the vendor's email address. Builtraa will dispatch a branded self-onboarding
                link where they can submit their W-9, COI, and contractor license.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2">
              <div className="space-y-1.5">
                <Label htmlFor="vendor_invite_email" className="text-xs font-semibold">
                  Vendor Email *
                </Label>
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

      {/* S16: Vendor Invite Success & Copy Link Dialog */}
      {inviteSuccessDialog && (
        <Dialog
          open={!!inviteSuccessDialog}
          onOpenChange={(open) => !open && setInviteSuccessDialog(null)}
        >
          <DialogContent className="max-w-md w-[calc(100vw-2rem)] p-6 bg-card border border-border rounded-2xl shadow-xl space-y-4">
            <DialogHeader>
              <div className="flex items-center gap-2 mb-1">
                <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="size-5" />
                </div>
                <div>
                  <DialogTitle className="text-base font-bold">
                    Vendor Onboarding Invitation
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground">
                    Invitation generated for {inviteSuccessDialog.vendorName}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-3 py-1 text-xs">
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-muted/40 border border-border">
                <span className="text-muted-foreground">Recipient Email:</span>
                <span className="font-semibold text-foreground">{inviteSuccessDialog.email}</span>
              </div>

              <div className="flex items-center justify-between p-2.5 rounded-lg bg-muted/40 border border-border">
                <span className="text-muted-foreground">Email Status:</span>
                {inviteSuccessDialog.emailSent ? (
                  <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 text-[11px] font-semibold">
                    Email Dispatched Directly
                  </Badge>
                ) : (
                  <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30 text-[11px] font-semibold">
                    Link Ready (Manual Share)
                  </Badge>
                )}
              </div>

              <div className="space-y-1.5 pt-1">
                <Label className="text-xs font-semibold text-foreground">
                  Direct Onboarding Link:
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={inviteSuccessDialog.inviteUrl}
                    className="text-xs font-mono select-all bg-background"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    className="shrink-0 gap-1.5 h-9 px-3"
                    onClick={() => {
                      navigator.clipboard.writeText(inviteSuccessDialog.inviteUrl);
                      toast.success("Invite link copied to clipboard!");
                    }}
                  >
                    <Copy className="size-3.5" />
                    <span>Copy</span>
                  </Button>
                </div>
              </div>
            </div>

            <DialogFooter className="flex items-center justify-between gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={() => window.open(inviteSuccessDialog.inviteUrl, "_blank", "noopener,noreferrer")}
              >
                <ExternalLink className="size-3.5" />
                <span>Open Portal Preview</span>
              </Button>
              <Button
                size="sm"
                onClick={() => setInviteSuccessDialog(null)}
              >
                Done
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* State-of-the-art Create New Vendor Modal Form */}
      <CreateVendorDialog
        open={isCreateDialogOpen}
        onOpenChange={setIsCreateDialogOpen}
        existingVendors={vendors}
        onDownloadTemplate={downloadVendorTemplate}
        onImportExcel={(file) => {
          handleOpenImport(file);
          setIsCreateDialogOpen(false);
        }}
        onSubmit={async (vendorData, shouldStayOpen) => {
          try {
            const created = await create(vendorData);
            toast.success(`Vendor "${vendorData.name}" created successfully!`);
            
            // S16 Audit requirement: "Adding a vendor sends the email"
            if (vendorData.email && vendorData.email.trim()) {
              const targetVendor = created && created.id ? created : { ...vendorData, id: (created as any)?.id };
              if (targetVendor.id) {
                void triggerInvite(targetVendor as CompanyVendor, vendorData.email.trim());
              }
            }

            await refetch();
            if (!shouldStayOpen) {
              setIsCreateDialogOpen(false);
            }
          } catch (err: any) {
            toast.error(err.message || "Failed to create vendor");
          }
        }}
      />

      {/* State-of-the-art Vendor Detail Slide-Over Sheet */}
      <VendorDetailSheet
        vendorId={detailVendorId}
        open={!!detailVendorId}
        onOpenChange={(isOpen) => {
          if (!isOpen) closeVendorDetail();
        }}
        onVendorUpdated={() => void refetch()}
        onOpenInviteModal={(vendorToInvite) => triggerInvite(vendorToInvite)}
      />

      {/* Interactive Vendor Bulk Import & Deduplication Dialog */}
      <VendorImportDialog
        open={isImportModalOpen}
        onOpenChange={setIsImportModalOpen}
        file={importFile}
        existingVendors={vendors}
        onSuccess={async () => {
          await refetch();
        }}
        onCreateVendor={create}
        onUpdateVendor={update}
      />
    </div>
  );
}

function CreateVendorDialog({
  open,
  onOpenChange,
  existingVendors = [],
  onDownloadTemplate,
  onImportExcel,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingVendors?: CompanyVendor[];
  onDownloadTemplate?: () => void;
  onImportExcel?: (file: File) => void;
  onSubmit: (data: Partial<CompanyVendor> & { name: string }, shouldStayOpen: boolean) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [legalName, setLegalName] = useState("");
  const [dba, setDba] = useState("");
  const [ein, setEin] = useState("");
  const [serviceArea, setServiceArea] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [zip, setZip] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [netDays, setNetDays] = useState<number>(14);
  const [coiExpirationDate, setCoiExpirationDate] = useState("");
  const [licenseExpirationDate, setLicenseExpirationDate] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const resetForm = () => {
    setName("");
    setCategory("");
    setLegalName("");
    setDba("");
    setEin("");
    setServiceArea("");
    setContactName("");
    setPhone("");
    setEmail("");
    setWebsite("");
    setAddress("");
    setCity("");
    setState("");
    setZip("");
    setLicenseNumber("");
    setNetDays(14);
    setCoiExpirationDate("");
    setLicenseExpirationDate("");
    setShowAdvanced(false);
  };

  // VM-01: Automatically clear form whenever dialog opens/reopens
  useEffect(() => {
    if (open) {
      resetForm();
    }
  }, [open]);

  // Duplicate EIN Detection
  const cleanEin = ein.trim().replace(/[^0-9]/g, "");
  const duplicateVendorWithEin = useMemo(() => {
    if (!cleanEin || cleanEin.length < 5) return null;
    return existingVendors.find((v) => {
      const vEin = (v.ein || "").replace(/[^0-9]/g, "");
      return vEin && vEin === cleanEin;
    });
  }, [cleanEin, existingVendors]);

  const handleSubmit = async (addAnother = false) => {
    if (!name.trim()) {
      toast.error("Vendor / Company Name is required");
      return;
    }
    if (!category.trim()) {
      toast.error("Trade / Category is required");
      return;
    }

    if (duplicateVendorWithEin) {
      toast.warning(`Warning: Duplicate EIN detected! EIN is already registered to "${duplicateVendorWithEin.name}".`);
    }

    setIsSubmitting(true);
    try {
      const paymentTermsLabel = netDays === 0 ? "Due on Receipt" : `Net ${netDays}`;
      await onSubmit(
        {
          name: name.trim(),
          category: category.trim(),
          legal_name: legalName.trim() || null,
          dba: dba.trim() || null,
          ein: ein.trim() || null,
          service_area: serviceArea.trim() || null,
          contact_name: contactName.trim() || null,
          phone: phone.trim() || null,
          email: email.trim() || null,
          website: website.trim() || null,
          address: address.trim() || null,
          city: city.trim() || null,
          state: state.trim() || null,
          zip: zip.trim() || null,
          license_number: licenseNumber.trim() || null,
          net_days: netDays,
          payment_terms: paymentTermsLabel,
          coi_expiration_date: coiExpirationDate.trim() || null,
          license_expiration_date: licenseExpirationDate.trim() || null,
          is_active: true,
        },
        addAnother,
      );

      if (addAnother) {
        resetForm();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) resetForm();
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-xl p-6 max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="size-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
              <Truck className="size-4.5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-display font-bold text-foreground">
                Create New Vendor
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Add a trade partner, supplier, or contractor with contact details and terms in a single view.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Bulk Upload Excel Option Banner */}
        <div className="rounded-xl border border-border/80 bg-muted/40 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <div className="size-7 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="size-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-foreground">Have multiple vendors to add?</div>
              <div className="text-[11px] text-muted-foreground">Import all your vendors in bulk using Excel (.xlsx, .csv).</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onDownloadTemplate && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onDownloadTemplate}
                className="h-7 px-2 text-[11px] font-mono gap-1 text-muted-foreground hover:text-foreground"
                title="Download standard Excel template"
              >
                <Download className="size-3 text-emerald-600 dark:text-emerald-400" />
                Template
              </Button>
            )}
            {onImportExcel && (
              <label className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-border bg-card hover:bg-muted text-foreground text-xs font-medium cursor-pointer transition shadow-2xs">
                <Upload className="size-3 text-primary" />
                <span>Upload Excel</span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onImportExcel(f);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
            )}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit(false);
          }}
          className="space-y-4 py-2"
        >
          {/* Section 1: Company & Trade Info */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground flex items-center gap-1">
                  <span>Vendor / Display Name</span>
                  <span className="text-destructive">*</span>
                </Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Apex Framing & Lumber LLC"
                  required
                  autoFocus
                  className="h-9 text-xs bg-muted/30"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground flex items-center gap-1">
                  <span>Trade / Category</span>
                  <span className="text-destructive">*</span>
                </Label>
                <TradeSelector
                  value={category}
                  onChange={setCategory}
                  className="h-9 text-xs bg-muted/30"
                  placeholder="Select trade (e.g. Concrete, Framing, Plumbing...)"
                />
              </div>
            </div>

            {/* VM-01: Legal Name & DBA */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Legal Entity Name</Label>
                <Input
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  placeholder="e.g. Apex Construction Group Inc."
                  className="h-9 text-xs bg-muted/30"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">DBA (Doing Business As)</Label>
                <Input
                  value={dba}
                  onChange={(e) => setDba(e.target.value)}
                  placeholder="e.g. Apex Framing"
                  className="h-9 text-xs bg-muted/30"
                />
              </div>
            </div>

            {/* VM-01: EIN & Service Area */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium text-foreground">Federal EIN (Tax ID)</Label>
                  {duplicateVendorWithEin && (
                    <span className="text-[10px] text-amber-600 font-semibold">⚠️ Duplicate EIN</span>
                  )}
                </div>
                <Input
                  value={ein}
                  onChange={(e) => setEin(e.target.value)}
                  placeholder="e.g. 12-3456789"
                  className={`h-9 text-xs bg-muted/30 font-mono ${duplicateVendorWithEin ? "border-amber-500 focus-visible:ring-amber-500" : ""}`}
                />
                {duplicateVendorWithEin && (
                  <p className="text-[10px] text-amber-600 leading-tight">
                    Already assigned to <strong>{duplicateVendorWithEin.name}</strong>.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Service Area / Territories</Label>
                <Input
                  value={serviceArea}
                  onChange={(e) => setServiceArea(e.target.value)}
                  placeholder="e.g. Austin Metro, Travis County, Williamson"
                  className="h-9 text-xs bg-muted/30"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Contact Information */}
          <div className="space-y-3 pt-2 border-t border-border/60">
            <div className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <ContactIcon className="size-3 text-primary" />
              <span>Contact Information</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Primary Contact Person</Label>
                <Input
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="e.g. John Miller"
                  className="h-9 text-xs bg-muted/30"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Phone Number</Label>
                <Input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. (813) 555-0192"
                  className="h-9 text-xs bg-muted/30 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Email Address</Label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. invoices@apexlumber.com"
                  className="h-9 text-xs bg-muted/30"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Website / Portal</Label>
                <Input
                  type="url"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="e.g. https://apexlumber.com"
                  className="h-9 text-xs bg-muted/30"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Location / Address */}
          <div className="space-y-3 pt-2 border-t border-border/60">
            <div className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <span>Location / Headquarters</span>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-foreground">Street Address</Label>
              <Input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="e.g. 1420 Commerce Park Blvd, Suite 200"
                className="h-9 text-xs bg-muted/30"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">City</Label>
                <Input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Tampa"
                  className="h-9 text-xs bg-muted/30"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">State</Label>
                <Input
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  placeholder="e.g. FL"
                  maxLength={2}
                  className="h-9 text-xs bg-muted/30 uppercase font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">ZIP Code</Label>
                <Input
                  value={zip}
                  onChange={(e) => setZip(e.target.value)}
                  placeholder="e.g. 33602"
                  className="h-9 text-xs bg-muted/30 font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Payment Terms</Label>
                <select
                  value={netDays}
                  onChange={(e) => setNetDays(Number(e.target.value))}
                  className="w-full h-9 px-2.5 rounded-md border border-input bg-muted/30 text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value={0}>Due on Receipt</option>
                  <option value={7}>Net 7</option>
                  <option value={14}>Net 14 (Standard)</option>
                  <option value={21}>Net 21</option>
                  <option value={30}>Net 30</option>
                  <option value={45}>Net 45</option>
                  <option value={60}>Net 60</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 4: Collapsible Compliance & License */}
          <div className="pt-2 border-t border-border/60">
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              className="flex items-center justify-between w-full text-xs font-semibold text-primary hover:text-primary/80 transition py-1"
            >
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="size-3.5 text-primary" />
                <span>Compliance &amp; License Details (Optional)</span>
              </span>
              <span className="text-[11px] font-mono text-muted-foreground">
                {showAdvanced ? "▲ Hide" : "▼ Expand"}
              </span>
            </button>

            {showAdvanced && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Contractor License #</Label>
                  <Input
                    value={licenseNumber}
                    onChange={(e) => setLicenseNumber(e.target.value)}
                    placeholder="e.g. CGC-152431"
                    className="h-9 text-xs bg-muted/30 font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">License Expiration</Label>
                  <Input
                    type="date"
                    value={licenseExpirationDate}
                    onChange={(e) => setLicenseExpirationDate(e.target.value)}
                    className="h-9 text-xs bg-muted/30 font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">COI Insurance Expiry</Label>
                  <Input
                    type="date"
                    value={coiExpirationDate}
                    onChange={(e) => setCoiExpirationDate(e.target.value)}
                    className="h-9 text-xs bg-muted/30 font-mono"
                  />
                </div>
              </div>
            )}

            {email.trim() && (
              <div className="p-2.5 rounded-lg border border-primary/20 bg-primary/5 flex items-center gap-2 text-xs text-primary">
                <Send className="size-3.5 shrink-0" />
                <span>Onboarding invite email will be dispatched automatically to <strong>{email.trim()}</strong> upon creation.</span>
              </div>
            )}
          </div>

          <DialogFooter className="flex flex-wrap items-center justify-end gap-2 pt-4 border-t border-border">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                resetForm();
                onOpenChange(false);
              }}
              disabled={isSubmitting}
              className="h-9 px-4 text-xs font-medium"
            >
              Cancel
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void handleSubmit(true)}
              disabled={isSubmitting || !name.trim() || !category.trim()}
              className="h-9 px-4 text-xs font-semibold gap-1.5 cursor-pointer"
            >
              {isSubmitting ? <Loader2 className="size-3 animate-spin" /> : <Plus className="size-3" />}
              <span>Save &amp; Add Another</span>
            </Button>

            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting || !name.trim() || !category.trim()}
              className="h-9 px-5 text-xs font-semibold gap-1.5 shadow-sm cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="size-3 animate-spin" />
                  <span>Saving…</span>
                </>
              ) : (
                <>
                  <Check className="size-3.5" />
                  <span>Create Vendor</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
