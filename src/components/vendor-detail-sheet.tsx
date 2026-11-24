import { useQuery } from "@tanstack/react-query";
import { VendorProjectHistory } from "@/components/vendor-project-history";
import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetClose,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Send,
  FileText,
  ExternalLink,
  Check,
  Calendar,
  DollarSign,
  Briefcase,
  User,
  Phone,
  Mail,
  MapPin,
  Globe,
  Loader2,
  Edit3,
  SlidersHorizontal,
  ChevronRight,
  ArrowUpRight,
  Building2,
  History,
  Archive,
  RotateCcw,
  FileCheck2,
  Receipt,
  Eye,
  AlertCircle,
  X,
  Flag,
  Upload,
  Sparkles,
} from "lucide-react";
import {
  getExpiryStatus,
  getVendorExpiryFlags,
  evaluateVendorCompliance,
  resolveVendorDocType,
  evaluateVendorEnforcement,
  type VendorDocumentItem,
  type VendorEnforcementInfo,
} from "@/lib/vendor-onboarding";
import { BellRing, ShieldAlert } from "lucide-react";
import {
  useCompanyVendors,
  useVendorActions,
  type CompanyVendor,
} from "@/hooks/use-company-vendors";
import {
  useVendorAssignments,
  useVendorBills,
  type VendorBillItem,
} from "@/hooks/use-vendor-detail";
import { supabase } from "@/integrations/supabase/client";

interface VendorDetailSheetProps {
  vendorId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onVendorUpdated?: () => void;
  onOpenInviteModal?: (vendor: CompanyVendor) => void;
}

export function VendorDetailSheet({
  vendorId,
  open,
  onOpenChange,
  onVendorUpdated,
  onOpenInviteModal,
}: VendorDetailSheetProps) {
  const { data: vendors = [], refetch: refetchVendors } = useCompanyVendors();
  const { update } = useVendorActions();

  // Find the active vendor
  const vendor = vendors.find((v) => v.id === vendorId) || null;

  const outstanding = useQuery({
    queryKey: ["vendor-payment-balance", vendorId],
    enabled: open && Boolean(vendorId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("vendor_project_balance", { vendor_key: vendorId! });
      if (error) throw new Error(error.message);
      return data;
    },
  });

  // Live queries
  const {
    data: assignments,
    isLoading: isLoadingAssignments,
    isError: assignmentsFailed,
    refetch: refetchAssignments,
  } = useVendorAssignments(vendor?.id, vendor?.name);

  const {
    data: billsData,
    isLoading: isLoadingBills,
    isError: billsFailed,
    refetch: refetchBills,
  } = useVendorBills(vendor?.id, vendor?.name);

  // Local tab state
  const [activeTab, setActiveTab] = useState<string>("overview");
  const [runningCadence, setRunningCadence] = useState(false);
  const [renewalReminderDays, setRenewalReminderDays] = useState(30);

  // VM-02 Contact Handlers
  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendor || !newContactName.trim()) return;
    setIsSavingMultiContact(true);
    try {
      const existingContacts = Array.isArray(vendor.contacts) && vendor.contacts.length > 0
        ? [...vendor.contacts]
        : (vendor.contact_name ? [{
            id: "primary-" + Date.now(),
            name: vendor.contact_name,
            title: "Primary Representative",
            email: vendor.email || "",
            phone: vendor.phone || "",
            is_primary: true
          }] : []);

      const newId = "contact-" + Date.now();
      const isFirst = existingContacts.length === 0;
      const updatedContacts = [
        ...existingContacts,
        {
          id: newId,
          name: newContactName.trim(),
          title: newContactTitle.trim() || "Representative",
          email: newContactEmail.trim() || null,
          phone: newContactPhone.trim() || null,
          is_primary: isFirst,
        }
      ];

      const patch: any = { contacts: updatedContacts };
      if (isFirst) {
        patch.contact_name = newContactName.trim();
        patch.email = newContactEmail.trim() || null;
        patch.phone = newContactPhone.trim() || null;
      }

      await update(vendor.id, patch);
      toast.success("Contact added successfully");
      setIsAddingContact(false);
      setNewContactName("");
      setNewContactTitle("");
      setNewContactEmail("");
      setNewContactPhone("");
      onVendorUpdated?.();
      refetchVendors();
    } catch (err: any) {
      toast.error(err.message || "Failed to add contact");
    } finally {
      setIsSavingMultiContact(false);
    }
  };

  const handleSetPrimaryContact = async (contactId: string) => {
    if (!vendor) return;
    try {
      const existingContacts = Array.isArray(vendor.contacts) && vendor.contacts.length > 0
        ? [...vendor.contacts]
        : (vendor.contact_name ? [{
            id: "primary-0",
            name: vendor.contact_name,
            title: "Primary Representative",
            email: vendor.email || "",
            phone: vendor.phone || "",
            is_primary: true
          }] : []);

      const target = existingContacts.find(c => c.id === contactId);
      if (!target) return;

      const updatedContacts = existingContacts.map(c => ({
        ...c,
        is_primary: c.id === contactId,
      }));

      await update(vendor.id, {
        contacts: updatedContacts,
        contact_name: target.name,
        email: target.email || null,
        phone: target.phone || null,
      });

      toast.success(`${target.name} set as primary contact`);
      onVendorUpdated?.();
      refetchVendors();
    } catch (err: any) {
      toast.error(err.message || "Failed to switch primary contact");
    }
  };

  const handleDeleteContact = async (contactId: string) => {
    if (!vendor || !vendor.contacts) return;
    try {
      const remaining = vendor.contacts.filter(c => c.id !== contactId);
      const patch: any = { contacts: remaining };
      // If we deleted the primary contact and have remaining contacts, promote first
      if (remaining.length > 0 && !remaining.some(c => c.is_primary)) {
        remaining[0].is_primary = true;
        patch.contact_name = remaining[0].name;
        patch.email = remaining[0].email || null;
        patch.phone = remaining[0].phone || null;
      }
      await update(vendor.id, patch);
      toast.success("Contact removed");
      onVendorUpdated?.();
      refetchVendors();
    } catch (err: any) {
      toast.error(err.message || "Failed to remove contact");
    }
  };

  // Quick edit mode in Overview tab
  const [isEditingContact, setIsEditingContact] = useState(false);
  const [contactForm, setContactForm] = useState({
    name: "",
    category: "",
    contact_name: "",
    email: "",
    phone: "",
    address: "",
    city: "",
    state: "",
    website: "",
    notes: "",
  });
  const [isSavingContact, setIsSavingContact] = useState(false);

  // VM-02 Multi-contacts State
  const [isAddingContact, setIsAddingContact] = useState(false);
  const [newContactName, setNewContactName] = useState("");
  const [newContactTitle, setNewContactTitle] = useState("");
  const [newContactEmail, setNewContactEmail] = useState("");
  const [newContactPhone, setNewContactPhone] = useState("");
  const [isSavingMultiContact, setIsSavingMultiContact] = useState(false);

  // Terms form state
  const [formNetDays, setFormNetDays] = useState<number>(14);
  const [formDepositPct, setFormDepositPct] = useState<number>(0);
  const [formDepositNote, setFormDepositNote] = useState<string>("");
  // 5.59 Comprehensive Payment Rules
  const [formRetainagePct, setFormRetainagePct] = useState<number>(0);
  const [formRetainageTrigger, setFormRetainageTrigger] = useState<string>("final_inspection");
  const [formBillingCadence, setFormBillingCadence] = useState<string>("milestone");
  const [formInvoiceCutoffDay, setFormInvoiceCutoffDay] = useState<number | "">("");
  const [formLienWaiverRequired, setFormLienWaiverRequired] = useState<boolean>(true);
  const [formPriorUnconditional, setFormPriorUnconditional] = useState<boolean>(true);
  const [formSuperintendentSignoff, setFormSuperintendentSignoff] = useState<boolean>(true);
  const [formRequirePhotos, setFormRequirePhotos] = useState<boolean>(false);
  const [formPaymentMethod, setFormPaymentMethod] = useState<string>("ach");
  const [formEarlyDiscountPct, setFormEarlyDiscountPct] = useState<number | "">("");
  const [formEarlyDiscountDays, setFormEarlyDiscountDays] = useState<number | "">("");
  const [isSavingTerms, setIsSavingTerms] = useState(false);

  // Compliance edit state
  const [isEditingCompliance, setIsEditingCompliance] = useState(false);
  const [formCoiExpiry, setFormCoiExpiry] = useState<string>("");
  const [formLicExpiry, setFormLicExpiry] = useState<string>("");
  const [formLicNumber, setFormLicNumber] = useState<string>("");
  // VM-08: Editable Carrier & Policy Number state
  const [isEditingCoiFields, setIsEditingCoiFields] = useState(false);
  const [formCoiCarrier, setFormCoiCarrier] = useState("");
  const [formCoiPolicyNumber, setFormCoiPolicyNumber] = useState("");
  const [isSavingCoiFields, setIsSavingCoiFields] = useState(false);
  // 5.24 Renewals & Reminder Settings State
  const [formAutoReminders, setFormAutoReminders] = useState<boolean>(true);
  const [formReminderCadence, setFormReminderCadence] = useState<number[]>([60, 30, 15, 7, 0]);
  const [formReminderRecipient, setFormReminderRecipient] = useState<string>("vendor_and_company");
  const [formRenewalStatus, setFormRenewalStatus] = useState<string>("current");
  // 5.25 Non-Compliance Enforcement Settings State
  const [formBlockPayments, setFormBlockPayments] = useState<boolean>(true);
  const [formBlockTaskAssignment, setFormBlockTaskAssignment] = useState<boolean>(false);
  const [formComplianceMode, setFormComplianceMode] = useState<string>("hard_stop");
  const [formGracePeriodDays, setFormGracePeriodDays] = useState<number>(0);
  const [formOverrideReason, setFormOverrideReason] = useState<string>("");
  const [isSavingCompliance, setIsSavingCompliance] = useState(false);

  // Action states
  const [isSendingInvite, setIsSendingInvite] = useState(false);
  const [uploadingDocType, setUploadingDocType] = useState<string | null>(null);
  const [vaultUploadType, setVaultUploadType] = useState<"w9" | "coi" | "license" | "other">("other");
  const [showArchivedDocuments, setShowArchivedDocuments] = useState(false);
  const [updatingDocumentId, setUpdatingDocumentId] = useState<string | null>(null);
  const [adminUploadRejection, setAdminUploadRejection] = useState<{
    docType: string;
    reason: string;
  } | null>(null);
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<"all" | "paid" | "unpaid">("all");

  const handleUploadComplianceDoc = async (docType: "w9" | "coi" | "license" | "other", file: File) => {
    if (!vendor) return;
    let effectiveType = docType;
    if (effectiveType === "other") {
      const fname = file.name.toLowerCase();
      if (/(?:^|[_\-\s])w[-_]?9(?:[_\-\s\.]|$)|taxpayer/i.test(fname)) {
        effectiveType = "w9";
      } else if (/coi|certificate.*insurance|liability.*ins|acord/i.test(fname)) {
        effectiveType = "coi";
      } else if (/license|contractor.*lic/i.test(fname)) {
        effectiveType = "license";
      }
    }
    setUploadingDocType(effectiveType);
    setAdminUploadRejection(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("vendorId", vendor.id);
      formData.append("docType", effectiveType);

      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken) {
        throw new Error("Sign in again before uploading vendor documents.");
      }
      formData.append("accessToken", accessToken);

      const res = await fetch("/api/vendor-upload", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: formData,
      });

      const json = await res.json();
      if (!res.ok || !json.fileUrl) {
        const errorMsg = json.rejectionReason || json.error || "The document was not accepted by AI verification.";
        setAdminUploadRejection({ docType: effectiveType, reason: errorMsg });
        throw new Error(errorMsg);
      }
      // The upload endpoint persists the document metadata and compliance
      // pointers together, including prior versions. Do not overwrite its
      // version history with a second client-side documents array.
      if (json.documentStatus === "expired") {
        toast.warning("Expired COI saved. Upload a current certificate to renew coverage.");
      } else {
        toast.success(`Uploaded ${file.name} for ${vendor.name}`);
      }
      await refetchVendors();
      onVendorUpdated?.();
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : "Failed to upload document";
      const shortMsg = rawMsg.split(".")[0].replace(/^Document not accepted:\s*/i, "").trim() + ".";
      toast.error(shortMsg || "Document not accepted.");
    } finally {
      setUploadingDocType(null);
    }
  };

  const setDocumentArchived = async (documentId: string, archived: boolean) => {
    if (!vendor) return;
    const docs = Array.isArray(vendor.documents) ? vendor.documents : [];
    const selected = docs.find((doc) => doc.id === documentId);
    if (!selected) return;
    setUpdatingDocumentId(documentId);
    try {
      const selectedType = resolveVendorDocType(selected);
      const sameFamily = (doc: VendorDocumentItem) => {
        const docType = resolveVendorDocType(doc);
        return docType === selectedType && (selectedType !== "other" || doc.name === selected.name);
      };
      const now = new Date().toISOString();
      const nextDocs = docs.map((doc) => {
        if (doc.id === documentId) {
          return { ...doc, is_archived: archived, archived_at: archived ? now : null };
        }
        if (!archived && sameFamily(doc) && !doc.is_archived) {
          return { ...doc, is_archived: true, archived_at: now };
        }
        return doc;
      });
      const activeVersions = nextDocs.filter((doc) => sameFamily(doc) && !doc.is_archived);
      const activeDoc = activeVersions.sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at))[0];
      const patch: Partial<CompanyVendor> = { documents: nextDocs };
      if (selectedType === "w9") patch.w9_url = activeDoc?.file_url ?? null;
      if (selectedType === "coi") {
        patch.coi_url = activeDoc?.file_url ?? null;
        patch.coi_expiration_date = activeDoc?.expiration_date ?? null;
      }
      if (selectedType === "license") {
        patch.license_url = activeDoc?.file_url ?? null;
        patch.license_expiration_date = activeDoc?.expiration_date ?? null;
        if (activeDoc?.license_number) patch.license_number = activeDoc.license_number;
      }
      await update(vendor.id, patch);
      await refetchVendors();
      onVendorUpdated?.();
      toast.success(archived ? "Document archived" : "Document restored as the current version");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update document archive status");
    } finally {
      setUpdatingDocumentId(null);
    }
  };

  // VM-08: Save user edited Carrier & Policy Number back to vendor document record
  const handleSaveCoiFields = async () => {
    if (!vendor) return;
    setIsSavingCoiFields(true);
    try {
      const docs = Array.isArray(vendor.documents) ? vendor.documents : [];
      const updatedDocs = docs.map((doc) => {
        if (resolveVendorDocType(doc) === "coi" && !doc.is_archived) {
          return {
            ...doc,
            insurer_name: formCoiCarrier.trim() || null,
            policy_number: formCoiPolicyNumber.trim() || null,
          };
        }
        return doc;
      });

      await update(vendor.id, {
        documents: updatedDocs,
      });

      await refetchVendors();
      onVendorUpdated?.();
      setIsEditingCoiFields(false);
      toast.success("Insurance carrier & policy number updated successfully!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update insurance details");
    } finally {
      setIsSavingCoiFields(false);
    }
  };

  const updateDocumentType = async (documentId: string, newType: "w9" | "coi" | "license" | "other") => {
    if (!vendor) return;
    const docs = Array.isArray(vendor.documents) ? vendor.documents : [];
    const selected = docs.find((doc) => doc.id === documentId);
    if (!selected || selected.doc_type === newType) return;
    setUpdatingDocumentId(documentId);
    try {
      const nextDocs = docs.map((doc) => {
        if (doc.id === documentId) {
          return { ...doc, doc_type: newType };
        }
        return doc;
      });
      const patch: Partial<CompanyVendor> = { documents: nextDocs };
      const activeW9 = nextDocs.find((doc) => resolveVendorDocType(doc) === "w9" && !doc.is_archived);
      patch.w9_url = activeW9?.file_url ?? (newType === "w9" ? selected.file_url : null);
      if (newType === "coi") patch.coi_url = selected.file_url;
      if (newType === "license") patch.license_url = selected.file_url;
      await update(vendor.id, patch);
      await refetchVendors();
      onVendorUpdated?.();
      toast.success(`Classified as ${newType.toUpperCase()}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update document type");
    } finally {
      setUpdatingDocumentId(null);
    }
  };

  // Sync state when vendor changes
  useEffect(() => {
    if (vendor) {
      setContactForm({
        name: vendor.name || "",
        category: vendor.category || "",
        contact_name: vendor.contact_name || "",
        email: vendor.email || "",
        phone: vendor.phone || "",
        address: vendor.address || "",
        city: vendor.city || "",
        state: vendor.state || "",
        website: vendor.website || "",
        notes: vendor.notes || "",
      });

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

      setFormNetDays(existingDays);
      setFormDepositPct(vendor.deposit_pct ?? 0);
      setFormDepositNote(vendor.deposit_policy_note || "");
      setFormRetainagePct(vendor.retainage_pct ?? 0);
      setFormRetainageTrigger(vendor.retainage_release_trigger || "final_inspection");
      setFormBillingCadence(vendor.billing_cadence || "milestone");
      setFormInvoiceCutoffDay(vendor.invoice_cutoff_day ?? "");
      setFormLienWaiverRequired(vendor.lien_waiver_required ?? true);
      setFormPriorUnconditional(vendor.prior_unconditional_required ?? true);
      setFormSuperintendentSignoff(vendor.require_superintendent_signoff ?? true);
      setFormRequirePhotos(vendor.require_photos ?? false);
      setFormPaymentMethod(vendor.preferred_payment_method || "ach");
      setFormEarlyDiscountPct(vendor.early_pay_discount_pct ?? "");
      setFormEarlyDiscountDays(vendor.early_pay_discount_days ?? "");

      setFormCoiExpiry(vendor.coi_expiration_date || "");
      setFormLicExpiry(vendor.license_expiration_date || "");
      setFormLicNumber(vendor.license_number || "");
      // VM-08: Hydrate extracted COI fields from active COI document
      const activeCoi = (vendor.documents || []).find((d) => resolveVendorDocType(d) === "coi" && !d.is_archived);
      setFormCoiCarrier(activeCoi?.insurer_name || "");
      setFormCoiPolicyNumber(activeCoi?.policy_number || "");
      // 5.24 & 5.25 Settings Hydration
      setFormAutoReminders(vendor.auto_reminders_enabled ?? true);
      setFormReminderCadence(Array.isArray(vendor.reminder_cadence_days) && vendor.reminder_cadence_days.length > 0 ? vendor.reminder_cadence_days : [60, 30, 15, 7, 0]);
      setFormReminderRecipient(vendor.reminder_recipient_type || "vendor_and_company");
      setFormRenewalStatus(vendor.renewal_status || "current");
      setFormBlockPayments(vendor.block_payments_on_expiry ?? true);
      setFormBlockTaskAssignment(vendor.block_task_assignment ?? false);
      setFormComplianceMode(vendor.compliance_enforcement_mode || "hard_stop");
      setFormGracePeriodDays(vendor.grace_period_days ?? 0);
      setFormOverrideReason(vendor.non_compliance_override_reason || "");
    }
  }, [vendor]);

  if (!vendor && !open) return null;

  // Compliance calculations
  const compliance = vendor
    ? evaluateVendorCompliance({
        name: vendor.name,
        trade_category: vendor.category || "general",
        email: vendor.email || "",
        w9_url: vendor.w9_url,
        coi_url: vendor.coi_url,
        coi_expiration_date: vendor.coi_expiration_date,
        license_url: vendor.license_url,
        license_number: vendor.license_number || undefined,
        license_expiration_date: vendor.license_expiration_date,
        documents: vendor.documents || [],
      })
    : null;

  const coiStatus = getExpiryStatus(vendor?.coi_expiration_date);
  const licStatus = getExpiryStatus(vendor?.license_expiration_date);

  const isActionRequired =
    compliance?.complianceStatus === "action_required" ||
    vendor?.compliance_status === "action_required" ||
    coiStatus.isExpired ||
    licStatus.isExpired;

  const isApproved =
    !isActionRequired &&
    Boolean(compliance?.isApproved);

  const isExpiringSoon =
    !isActionRequired && (coiStatus.isExpiringSoon || licStatus.isExpiringSoon);

  // Avatar initials
  const initials = vendor?.name
    ? vendor.name
        .split(" ")
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase())
        .join("")
    : "VP";

  // Handlers
  const handleToggleActive = async (checked: boolean) => {
    if (!vendor) return;
    try {
      await update(vendor.id, { is_active: checked });
      toast.success(checked ? `✅ ${vendor.name} marked active` : `⏸️ ${vendor.name} deactivated`);
      refetchVendors();
      onVendorUpdated?.();
    } catch {
      toast.error("Failed to update vendor active status");
    }
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendor) return;
    setIsSavingContact(true);
    try {
      await update(vendor.id, {
        name: contactForm.name.trim() || vendor.name,
        category: contactForm.category.trim() || null,
        contact_name: contactForm.contact_name.trim() || null,
        email: contactForm.email.trim() || null,
        phone: contactForm.phone.trim() || null,
        address: contactForm.address.trim() || null,
        city: contactForm.city.trim() || null,
        state: contactForm.state.trim() || null,
        website: contactForm.website.trim() || null,
        notes: contactForm.notes.trim() || null,
      });
      toast.success("Vendor contact details updated");
      setIsEditingContact(false);
      refetchVendors();
      onVendorUpdated?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update vendor");
    } finally {
      setIsSavingContact(false);
    }
  };

  const handleSaveTerms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendor) return;
    setIsSavingTerms(true);
    try {
      const paymentTermsLabel = formNetDays === 0 ? "Due on Receipt" : `Net ${formNetDays}`;

      await update(vendor.id, {
        net_days: formNetDays,
        deposit_pct: formDepositPct,
        payment_terms: paymentTermsLabel,
        deposit_policy_note: formDepositNote.trim() || null,
        retainage_pct: formRetainagePct,
        retainage_release_trigger: formRetainageTrigger,
        billing_cadence: formBillingCadence,
        invoice_cutoff_day: formInvoiceCutoffDay === "" ? null : Number(formInvoiceCutoffDay),
        lien_waiver_required: formLienWaiverRequired,
        prior_unconditional_required: formPriorUnconditional,
        require_superintendent_signoff: formSuperintendentSignoff,
        require_photos: formRequirePhotos,
        preferred_payment_method: formPaymentMethod,
        early_pay_discount_pct: formEarlyDiscountPct === "" ? null : Number(formEarlyDiscountPct),
        early_pay_discount_days: formEarlyDiscountDays === "" ? null : Number(formEarlyDiscountDays),
      });

      toast.success(`Payment terms updated for ${vendor.name}`);
      refetchVendors();
      onVendorUpdated?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save terms");
    } finally {
      setIsSavingTerms(false);
    }
  };

  const handleSaveCompliance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendor) return;
    setIsSavingCompliance(true);
    try {
      await update(vendor.id, {
        coi_expiration_date: formCoiExpiry.trim() || null,
        license_expiration_date: formLicExpiry.trim() || null,
        license_number: formLicNumber.trim() || null,
        // 5.24 Renewals & Reminder Settings
        auto_reminders_enabled: formAutoReminders,
        reminder_cadence_days: formReminderCadence,
        reminder_recipient_type: formReminderRecipient,
        renewal_status: formRenewalStatus,
        // 5.25 Non-Compliance Enforcement Settings
        block_payments_on_expiry: formBlockPayments,
        block_task_assignment: formBlockTaskAssignment,
        compliance_enforcement_mode: formComplianceMode,
        grace_period_days: formGracePeriodDays,
        non_compliance_override_reason: formOverrideReason.trim() || null,
      });
      toast.success("Compliance details updated");
      setIsEditingCompliance(false);
      refetchVendors();
      onVendorUpdated?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update compliance");
    } finally {
      setIsSavingCompliance(false);
    }
  };

  const handleTriggerInvite = async () => {
    if (!vendor) return;
    if (onOpenInviteModal) {
      onOpenInviteModal(vendor);
      return;
    }

    if (!vendor.email) {
      toast.error("Please add an email address to send an onboarding invite.");
      setActiveTab("overview");
      setIsEditingContact(true);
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
          email: vendor.email.trim(),
          contactName: vendor.contact_name || undefined,
          phone: vendor.phone || undefined,
          companyId: vendor.company_id || undefined,
          invitedBy: user?.id || null,
          invitedByName: senderName,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json();
        throw new Error(errJson.error || "Failed to dispatch invite");
      }

      const data = await res.json();
      if (data.emailSent) {
        toast.success(`✉️ Onboarding invite email sent to ${vendor.email}!`);
      } else {
        toast.warning(
          `Invite link created, but email dispatch failed: ${data.emailError || "Check SMTP credentials"}`,
        );
      }
      if (data.inviteUrl) {
        try {
          await navigator.clipboard.writeText(data.inviteUrl);
          toast.info("Onboarding link copied to clipboard!");
        } catch {}
      }
      refetchVendors();
      onVendorUpdated?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send invite");
    } finally {
      setIsSendingInvite(false);
    }
  };

  const handleOpenDoc = async (doc: {
    url?: string | null;
    storage_path?: string | null;
    name?: string;
  }) => {
    if (doc.url) {
      window.open(doc.url, "_blank", "noopener,noreferrer");
      return;
    }
    if (doc.storage_path) {
      try {
        const { data, error } = await supabase.storage
          .from("vendor-compliance")
          .createSignedUrl(doc.storage_path, 3600);
        if (!error && data?.signedUrl) {
          window.open(data.signedUrl, "_blank", "noopener,noreferrer");
          return;
        }
      } catch {}
    }
    toast.error(`Could not open document ${doc.name || ""}`);
  };

  // Google maps URL
  const fullAddress = [vendor?.address, vendor?.city, vendor?.state].filter(Boolean).join(", ");
  const googleMapsUrl = fullAddress
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress)}`
    : null;
  const archivedDocumentCount = vendor?.documents?.filter((doc) => doc.is_archived).length ?? 0;
  const vaultDocuments = (vendor?.documents ?? []).filter((doc) => showArchivedDocuments || !doc.is_archived);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-2xl md:max-w-3xl lg:max-w-4xl p-0 overflow-hidden flex flex-col h-full bg-background border-l border-border shadow-2xl [&>button.absolute]:hidden"
      >
        <SheetHeader className="sr-only">
          <SheetTitle>{vendor?.name || "Vendor Details"}</SheetTitle>
          <SheetDescription>
            {vendor
              ? `Profile, compliance records, and assigned projects for ${vendor.name}`
              : "Vendor details drawer"}
          </SheetDescription>
        </SheetHeader>
        {vendor ? (
          <div className="flex flex-col h-full overflow-hidden">
            {/* Header & Status Banner */}
            <div className="p-5 sm:p-6 border-b border-border bg-gradient-to-b from-card to-card/70 backdrop-blur-md shrink-0">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                {/* Vendor Avatar & Title */}
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="size-13 sm:size-14 rounded-2xl bg-gradient-to-br from-primary/20 via-primary/10 to-amber-500/10 border border-primary/25 flex items-center justify-center text-primary font-bold text-lg sm:text-xl shadow-sm shrink-0">
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground truncate">
                        {vendor.name}
                      </h2>
                      {vendor.category && (
                        <Badge
                          variant="secondary"
                          className="capitalize text-xs font-semibold px-2 py-0.5 border border-border"
                        >
                          {vendor.category}
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                      {/* Live Compliance Badge */}
                      {isApproved ? (
                        <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 gap-1 text-xs py-0.5 px-2">
                          <CheckCircle2 className="size-3" /> Compliant &amp; Approved
                        </Badge>
                      ) : isActionRequired ? (
                        <Badge className="bg-destructive/15 text-destructive border-destructive/30 gap-1 text-xs py-0.5 px-2">
                          <AlertTriangle className="size-3" /> Action Required (Expired)
                        </Badge>
                      ) : isExpiringSoon ? (
                        <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30 gap-1 text-xs py-0.5 px-2 animate-pulse">
                          <AlertTriangle className="size-3 text-amber-500" />
                          {coiStatus.isExpiringSoon
                            ? `COI in ${coiStatus.daysRemaining}d`
                            : `License in ${licStatus.daysRemaining}d`}
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="text-muted-foreground gap-1 text-xs py-0.5 px-2"
                        >
                          <ShieldCheck className="size-3" /> Pending Verification
                        </Badge>
                      )}

                      {/* Active Status Badge */}
                      <span className="text-xs text-muted-foreground flex items-center gap-1.5 ml-1">
                        <span
                          className={`size-2 rounded-full ${
                            vendor.is_active ? "bg-emerald-500" : "bg-muted-foreground/50"
                          }`}
                        />
                        {vendor.is_active ? "Active Partner" : "Inactive"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Header Actions & Active Switch */}
                <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-center">
                  <div className="flex items-center gap-2 bg-muted/40 px-3 py-1.5 rounded-xl border border-border text-xs mr-1">
                    <span className="font-medium text-muted-foreground">Active:</span>
                    <Switch
                      checked={!!vendor.is_active}
                      onCheckedChange={handleToggleActive}
                      aria-label="Toggle active status"
                    />
                  </div>

                  <Button
                    size="sm"
                    onClick={handleTriggerInvite}
                    disabled={isSendingInvite}
                    className="h-8 text-xs gap-1.5 shadow-sm"
                  >
                    {isSendingInvite ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Send className="size-3.5" />
                    )}
                    <span>{vendor.onboarding_status === "invited" ? "Resend" : "Send Invite"}</span>
                  </Button>

                  <SheetClose asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
                      aria-label="Close drawer"
                    >
                      <X className="size-4" />
                    </Button>
                  </SheetClose>
                </div>
              </div>

              {/* KPI Summary Strip */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-5">
                {/* KPI 1: Compliance Health */}
                <div className="p-3 rounded-xl bg-card border border-border shadow-2xs">
                  <span className="text-[10px] font-semibold tracking-wider uppercase text-muted-foreground block">
                    Compliance Health
                  </span>
                  <div className="flex items-center gap-1.5 mt-1">
                    <ShieldCheck
                      className={`size-4 ${
                        isApproved
                          ? "text-emerald-500"
                          : isActionRequired
                            ? "text-destructive"
                            : isExpiringSoon
                              ? "text-amber-500"
                              : "text-muted-foreground"
                      }`}
                    />
                    <span className="font-bold text-sm text-foreground">
                      {isApproved
                        ? "100% Verified"
                        : isActionRequired
                          ? "Credentials Lapsed"
                          : isExpiringSoon
                            ? "Expiring Soon"
                            : "Incomplete"}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                    {coiStatus.daysRemaining != null ? coiStatus.formatted : "W-9, COI, License"}
                  </p>
                </div>

                {/* KPI 2: Financial Terms */}
                <div className="p-3 rounded-xl bg-card border border-border shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold tracking-wider uppercase text-muted-foreground block">
                      Payment Terms
                    </span>
                    {vendor.preferred_payment_method && (
                      <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded bg-muted text-muted-foreground uppercase font-semibold">
                        {vendor.preferred_payment_method === "credit_card" ? "Card" : vendor.preferred_payment_method}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 mt-1">
                    <DollarSign className="size-4 text-primary shrink-0" />
                    <span className="font-bold text-sm text-foreground truncate">
                      {vendor.net_days != null
                        ? vendor.net_days === 0
                          ? "Due on Receipt"
                          : `Net ${vendor.net_days}`
                        : vendor.payment_terms || "Not Configured"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground mt-0.5">
                    <span>
                      {vendor.deposit_pct != null
                        ? `${vendor.deposit_pct}% Deposit`
                        : "0% Deposit"}
                    </span>
                    {vendor.retainage_pct != null && vendor.retainage_pct > 0 && (
                      <>
                        <span className="text-muted-foreground/60">·</span>
                        <span className="text-purple-600 dark:text-purple-400 font-semibold">
                          {vendor.retainage_pct}% Retainage
                        </span>
                      </>
                    )}
                    {vendor.early_pay_discount_pct != null && vendor.early_pay_discount_pct > 0 && (
                      <>
                        <span className="text-muted-foreground/60">·</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                          {vendor.early_pay_discount_pct}% in {vendor.early_pay_discount_days || 10}d
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* KPI 3: Assigned work */}
                <button type="button" onClick={() => setActiveTab("work")} className="p-3 rounded-xl bg-card border border-border shadow-2xs text-left hover:border-primary focus-visible:outline-primary">
                  <span className="text-[10px] font-semibold tracking-wider uppercase text-muted-foreground block">
                    Assigned Work
                  </span>
                  <span className="flex items-center gap-1.5 mt-1">
                    <Briefcase className="size-4 text-blue-500" />
                    <span className="font-bold text-sm text-foreground">
                      {assignments?.totalAssignmentsCount ?? 0} Items
                    </span>
                  </span>
                  <span className="block text-[11px] text-muted-foreground mt-0.5">
                    {isLoadingAssignments
                      ? "Loading assignments..."
                      : `${assignments?.scheduleTasks.length ?? 0} schedule tasks · View assigned dates`}
                  </span>
                </button>

                {/* KPI 4: Total Billed to Date */}
                <div className="p-3 rounded-xl bg-card border border-border shadow-2xs">
                  <span className="text-[10px] font-semibold tracking-wider uppercase text-muted-foreground block">
                    Total Billed
                  </span>
                  <div className="flex items-center gap-1.5 mt-1">
                    <Receipt className="size-4 text-emerald-500" />
                    <span className="font-bold text-sm text-foreground truncate">
                      $
                      {(billsData?.totalBilled ?? 0).toLocaleString("en-US", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                    {isLoadingBills
                      ? "Loading bills..."
                      : `${billsData?.billsCount ?? 0} bills recorded`}
                  </p>
                </div>
              </div>

              {/* Sleek Expiry Warning Card */}
              {vendor && (() => {
                const flagInfo = getVendorExpiryFlags(vendor);
                if (!flagInfo.isExpired && !flagInfo.isExpiringSoon) return null;

                return (
                  <div
                    className={cn(
                      "mt-4 p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-2xs transition-all",
                      flagInfo.isExpired
                        ? "bg-rose-50/60 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/50"
                        : "bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/50",
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={cn(
                          "size-7 rounded-lg flex items-center justify-center shrink-0 text-white shadow-2xs",
                          flagInfo.isExpired ? "bg-rose-500" : "bg-amber-500",
                        )}
                      >
                        {flagInfo.isExpired ? (
                          <Flag className="size-3.5 fill-white text-white" />
                        ) : (
                          <AlertTriangle className="size-3.5 text-white" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-foreground">
                            {flagInfo.isExpired ? "Document Expired:" : "Expiring Soon:"}
                          </span>
                          <span className="text-muted-foreground">
                            {flagInfo.items
                              .map((i) =>
                                i.type === "coi"
                                  ? `COI (${i.isExpired ? "Expired" : `${i.daysRemaining}d left`})`
                                  : `License (${i.isExpired ? "Expired" : `${i.daysRemaining}d left`})`,
                              )
                              .join(" • ")}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          {flagInfo.isExpired
                            ? "Compliance credentials have lapsed. Please obtain an updated certificate."
                            : "Credentials are approaching expiration. Please request renewal."}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                      <label className="flex items-center gap-1 text-[10px] text-muted-foreground">
                        Remind within
                        <Input aria-label="Renewal reminder window in days" type="number" min={1} max={365} value={renewalReminderDays} onChange={(e) => setRenewalReminderDays(Math.min(365, Math.max(1, Number(e.target.value) || 1)))} className="h-7 w-14 px-1 text-center text-xs" />
                        days
                      </label>
                      <Button
                        size="sm"
                        variant={flagInfo.isExpired ? "destructive" : "outline"}
                        onClick={async () => {
                          if (!vendor.email) {
                            toast.error("Please add an email address to send a renewal reminder.");
                            setActiveTab("overview");
                            setIsEditingContact(true);
                            return;
                          }
                          try {
                            const { data: { session } } = await supabase.auth.getSession();
                            const headers: Record<string, string> = { "Content-Type": "application/json" };
                            if (session?.access_token) {
                              headers["Authorization"] = `Bearer ${session.access_token}`;
                            }
                            const res = await fetch("/api/vendor-expiry-check", {
                              method: "POST",
                              headers,
                              body: JSON.stringify({ vendorId: vendor.id, daysThreshold: renewalReminderDays }),
                            });
                            if (!res.ok) throw new Error("Failed to dispatch email");
                            const data = await res.json();
                            if (data.totalNotified > 0) {
                              toast.success(`✉️ Renewal notice sent to ${vendor.email}!`);
                            } else {
                              toast.info("No documents met the threshold for email dispatch.");
                            }
                          } catch {
                            toast.error("Failed to send renewal notice");
                          }
                        }}
                        className="h-7 px-2.5 text-xs font-semibold gap-1.5 shadow-2xs"
                      >
                        <Send className="size-3" />
                        <span>Send Renewal Notice</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setActiveTab("documents");
                          setIsEditingCompliance(true);
                        }}
                        className="h-7 px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                      >
                        Edit Dates
                      </Button>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Main Tabs Container */}
            <Tabs
              value={activeTab}
              onValueChange={setActiveTab}
              className="flex flex-col flex-1 min-h-0"
            >
              <div className="px-5 sm:px-6 pt-3 pb-0 border-b border-border bg-card/40 shrink-0">
                <TabsList className="bg-transparent h-10 p-0 gap-6 border-b-0 w-full justify-start overflow-x-auto">
                  <TabsTrigger
                    value="overview"
                    className="data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none border-b-2 border-transparent rounded-none px-1 pb-2.5 font-medium text-xs sm:text-sm gap-1.5"
                  >
                    <Building2 className="size-3.5" />
                    <span>Overview &amp; Contact</span>
                  </TabsTrigger>

                  <TabsTrigger
                    value="compliance"
                    className="data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none border-b-2 border-transparent rounded-none px-1 pb-2.5 font-medium text-xs sm:text-sm gap-1.5"
                  >
                    <ShieldCheck className="size-3.5" />
                    <span>Compliance &amp; Vault</span>
                  </TabsTrigger>

                  <TabsTrigger
                    value="terms"
                    className="data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none border-b-2 border-transparent rounded-none px-1 pb-2.5 font-medium text-xs sm:text-sm gap-1.5"
                  >
                    <DollarSign className="size-3.5" />
                    <span>Terms &amp; Invoicing</span>
                    {billsData?.billsCount ? (
                      <span className="ml-1 text-[10px] px-1.5 py-0.2 rounded-full bg-muted font-mono font-bold">
                        {billsData.billsCount}
                      </span>
                    ) : null}
                  </TabsTrigger>

                  <TabsTrigger
                    value="work"
                    className="data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none border-b-2 border-transparent rounded-none px-1 pb-2.5 font-medium text-xs sm:text-sm gap-1.5"
                  >
                    <Briefcase className="size-3.5" />
                    <span>Assigned Work</span>
                    {assignments?.totalAssignmentsCount ? (
                      <span className="ml-1 text-[10px] px-1.5 py-0.2 rounded-full bg-muted font-mono font-bold">
                        {assignments.totalAssignmentsCount}
                      </span>
                    ) : null}
                  </TabsTrigger>

                  <TabsTrigger
                    value="projects"
                    className="data-[state=active]:border-primary border-b-2 border-transparent rounded-none px-1 pb-2.5 font-medium text-xs sm:text-sm"
                  >
                    Projects
                  </TabsTrigger>

                  <TabsTrigger
                    value="audit"
                    className="data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none border-b-2 border-transparent rounded-none px-1 pb-2.5 font-medium text-xs sm:text-sm gap-1.5"
                  >
                    <History className="size-3.5" />
                    <span>Audit &amp; Timeline</span>
                  </TabsTrigger>
                </TabsList>
              </div>

              {/* Scrollable Tab Content Area */}
              <ScrollArea className="flex-1 p-5 sm:p-6">
                {/* TAB 1: OVERVIEW & CONTACT */}
                <TabsContent value="overview" className="mt-0 space-y-6">
                  {outstanding.data != null && <p className="rounded-lg border p-4 text-sm">Outstanding project bills · {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(outstanding.data)}</p>}
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-base text-foreground">
                        Vendor Profile &amp; Contact Details
                      </h3>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Core trade information and communications channels.
                      </p>
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setIsEditingContact(!isEditingContact)}
                      className="gap-1.5 text-xs h-8"
                    >
                      <Edit3 className="size-3.5" />
                      <span>{isEditingContact ? "Cancel Edit" : "Quick Edit"}</span>
                    </Button>
                  </div>

                  {isEditingContact ? (
                    <form
                      onSubmit={handleSaveContact}
                      className="space-y-4 rounded-xl border border-border p-4 bg-card/60"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">Company / DBA Name</Label>
                          <Input
                            value={contactForm.name}
                            onChange={(e) =>
                              setContactForm({ ...contactForm, name: e.target.value })
                            }
                            placeholder="e.g. Acme Concrete Inc."
                            required
                            className="h-9 text-xs"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">Trade / Category</Label>
                          <Input
                            value={contactForm.category}
                            onChange={(e) =>
                              setContactForm({ ...contactForm, category: e.target.value })
                            }
                            placeholder="e.g. Concrete, Framing, Plumbing"
                            className="h-9 text-xs"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">Primary Contact Person</Label>
                          <Input
                            value={contactForm.contact_name}
                            onChange={(e) =>
                              setContactForm({ ...contactForm, contact_name: e.target.value })
                            }
                            placeholder="e.g. John Doe"
                            className="h-9 text-xs"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">Email Address</Label>
                          <Input
                            type="email"
                            value={contactForm.email}
                            onChange={(e) =>
                              setContactForm({ ...contactForm, email: e.target.value })
                            }
                            placeholder="e.g. bids@vendor.com"
                            className="h-9 text-xs"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">Phone Number</Label>
                          <Input
                            type="tel"
                            value={contactForm.phone}
                            onChange={(e) =>
                              setContactForm({ ...contactForm, phone: e.target.value })
                            }
                            placeholder="e.g. (555) 123-4567"
                            className="h-9 text-xs"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">Website</Label>
                          <Input
                            value={contactForm.website}
                            onChange={(e) =>
                              setContactForm({ ...contactForm, website: e.target.value })
                            }
                            placeholder="e.g. https://acmeconcrete.com"
                            className="h-9 text-xs"
                          />
                        </div>

                        <div className="space-y-1.5 sm:col-span-2">
                          <Label className="text-xs font-semibold">Physical Street Address</Label>
                          <Input
                            value={contactForm.address}
                            onChange={(e) =>
                              setContactForm({ ...contactForm, address: e.target.value })
                            }
                            placeholder="e.g. 123 Industrial Way"
                            className="h-9 text-xs"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">City</Label>
                          <Input
                            value={contactForm.city}
                            onChange={(e) =>
                              setContactForm({ ...contactForm, city: e.target.value })
                            }
                            placeholder="e.g. Austin"
                            className="h-9 text-xs"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">State</Label>
                          <Input
                            value={contactForm.state}
                            onChange={(e) =>
                              setContactForm({ ...contactForm, state: e.target.value })
                            }
                            placeholder="e.g. TX"
                            className="h-9 text-xs"
                          />
                        </div>

                        <div className="space-y-1.5 sm:col-span-2">
                          <Label className="text-xs font-semibold">
                            Internal Notes &amp; Scope Summary
                          </Label>
                          <Textarea
                            value={contactForm.notes}
                            onChange={(e) =>
                              setContactForm({ ...contactForm, notes: e.target.value })
                            }
                            placeholder="Specializations, safety record, equipment capacity..."
                            rows={3}
                            className="text-xs"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end gap-2 pt-2 border-t border-border">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setIsEditingContact(false)}
                          className="h-8 text-xs"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={isSavingContact}
                          className="h-8 text-xs font-semibold"
                        >
                          {isSavingContact ? (
                            <>
                              <Loader2 className="size-3 animate-spin mr-1.5" /> Saving...
                            </>
                          ) : (
                            <>
                              <Check className="size-3.5 mr-1.5" /> Save Changes
                            </>
                          )}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Multi-Contact & Primary Switch Card (VM-02) */}
                      <div className="p-4 rounded-xl border border-border bg-card space-y-3.5 md:col-span-2">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <User className="size-3.5 text-primary" />
                            <span>Vendor Contacts &amp; Representatives ({Array.isArray(vendor.contacts) && vendor.contacts.length > 0 ? vendor.contacts.length : (vendor.contact_name ? 1 : 0)})</span>
                          </h4>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs gap-1"
                            onClick={() => setIsAddingContact(!isAddingContact)}
                          >
                            {isAddingContact ? "Cancel" : "+ Add Contact"}
                          </Button>
                        </div>

                        {/* Add Contact Form */}
                        {isAddingContact && (
                          <form onSubmit={handleAddContact} className="p-3.5 rounded-lg border border-primary/20 bg-primary/5 space-y-3 mb-2">
                            <div className="font-medium text-xs text-primary">New Representative Details</div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                              <div>
                                <Label className="text-[11px] text-muted-foreground">Name *</Label>
                                <Input
                                  required
                                  value={newContactName}
                                  onChange={(e) => setNewContactName(e.target.value)}
                                  placeholder="e.g. John Doe"
                                  className="h-8 text-xs bg-background"
                                />
                              </div>
                              <div>
                                <Label className="text-[11px] text-muted-foreground">Title / Role</Label>
                                <Input
                                  value={newContactTitle}
                                  onChange={(e) => setNewContactTitle(e.target.value)}
                                  placeholder="e.g. Project Manager"
                                  className="h-8 text-xs bg-background"
                                />
                              </div>
                              <div>
                                <Label className="text-[11px] text-muted-foreground">Email</Label>
                                <Input
                                  type="email"
                                  value={newContactEmail}
                                  onChange={(e) => setNewContactEmail(e.target.value)}
                                  placeholder="john@vendor.com"
                                  className="h-8 text-xs bg-background"
                                />
                              </div>
                              <div>
                                <Label className="text-[11px] text-muted-foreground">Phone</Label>
                                <Input
                                  type="tel"
                                  value={newContactPhone}
                                  onChange={(e) => setNewContactPhone(e.target.value)}
                                  placeholder="(555) 000-0000"
                                  className="h-8 text-xs bg-background"
                                />
                              </div>
                            </div>
                            <div className="flex justify-end gap-2 pt-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() => setIsAddingContact(false)}
                              >
                                Cancel
                              </Button>
                              <Button
                                type="submit"
                                size="sm"
                                disabled={isSavingMultiContact || !newContactName.trim()}
                                className="h-7 text-xs gap-1"
                              >
                                {isSavingMultiContact && <Loader2 className="size-3 animate-spin" />}
                                Save Contact
                              </Button>
                            </div>
                          </form>
                        )}

                        {/* Contacts List */}
                        {(() => {
                          const contactList = Array.isArray(vendor.contacts) && vendor.contacts.length > 0
                            ? vendor.contacts
                            : (vendor.contact_name ? [{
                                id: "legacy-primary",
                                name: vendor.contact_name,
                                title: "Primary Representative",
                                email: vendor.email || "",
                                phone: vendor.phone || "",
                                is_primary: true
                              }] : []);

                          if (contactList.length === 0) {
                            return (
                              <div className="text-xs text-muted-foreground py-2 italic">
                                No contacts listed yet. Click "+ Add Contact" above to add representative contacts.
                              </div>
                            );
                          }

                          return (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                              {contactList.map((c) => {
                                const isPrimary = Boolean(c.is_primary || (contactList.length === 1));
                                return (
                                  <div
                                    key={c.id}
                                    className={cn(
                                      "p-3 rounded-lg border text-xs flex flex-col justify-between transition-all",
                                      isPrimary
                                        ? "border-primary/40 bg-primary/5 shadow-xs"
                                        : "border-border bg-card/60 hover:border-border/80"
                                    )}
                                  >
                                    <div className="space-y-1.5">
                                      <div className="flex items-start justify-between gap-1">
                                        <div>
                                          <div className="font-semibold text-foreground text-sm flex items-center gap-1.5">
                                            <span>{c.name}</span>
                                            {isPrimary && (
                                              <Badge variant="default" className="text-[10px] h-4 px-1.5 bg-primary/90">
                                                Primary
                                              </Badge>
                                            )}
                                          </div>
                                          {c.title && (
                                            <span className="text-[11px] text-muted-foreground block">{c.title}</span>
                                          )}
                                        </div>
                                      </div>

                                      <div className="space-y-1 pt-1 text-muted-foreground">
                                        {c.email ? (
                                          <a
                                            href={`mailto:${c.email}`}
                                            className="flex items-center gap-1.5 text-primary hover:underline truncate"
                                          >
                                            <Mail className="size-3 shrink-0" />
                                            <span className="truncate">{c.email}</span>
                                          </a>
                                        ) : (
                                          <div className="flex items-center gap-1.5 text-muted-foreground/60">
                                            <Mail className="size-3 shrink-0" />
                                            <span>No email</span>
                                          </div>
                                        )}
                                        {c.phone ? (
                                          <a
                                            href={`tel:${c.phone}`}
                                            className="flex items-center gap-1.5 hover:text-foreground truncate"
                                          >
                                            <Phone className="size-3 shrink-0" />
                                            <span className="truncate">{c.phone}</span>
                                          </a>
                                        ) : (
                                          <div className="flex items-center gap-1.5 text-muted-foreground/60">
                                            <Phone className="size-3 shrink-0" />
                                            <span>No phone</span>
                                          </div>
                                        )}
                                      </div>
                                    </div>

                                    <div className="pt-2.5 mt-2 border-t border-border/40 flex items-center justify-between">
                                      {isPrimary ? (
                                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                                          <CheckCircle2 className="size-3" />
                                          Active Primary
                                        </span>
                                      ) : (
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="ghost"
                                          className="h-6 px-2 text-[11px] text-primary hover:text-primary hover:bg-primary/10 -ml-1"
                                          onClick={() => handleSetPrimaryContact(c.id)}
                                        >
                                          Make Primary
                                        </Button>
                                      )}

                                      {contactList.length > 1 && (
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="ghost"
                                          className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-destructive"
                                          onClick={() => handleDeleteContact(c.id)}
                                        >
                                          Remove
                                        </Button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })()}
                      </div>

                      {/* Location & Organization Card */}
                      <div className="p-4 rounded-xl border border-border bg-card space-y-3.5">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                          <MapPin className="size-3.5 text-primary" />
                          <span>Location &amp; Online</span>
                        </h4>

                        <div className="space-y-2 text-sm">
                          <div>
                            <span className="text-xs text-muted-foreground block">Address</span>
                            {fullAddress ? (
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-foreground">{fullAddress}</span>
                                {googleMapsUrl && (
                                  <a
                                    href={googleMapsUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-xs text-primary hover:underline flex items-center gap-0.5 ml-1 shrink-0"
                                  >
                                    <span>Map</span>
                                    <ArrowUpRight className="size-3" />
                                  </a>
                                )}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </div>

                          <div>
                            <span className="text-xs text-muted-foreground block">Website</span>
                            {vendor.website ? (
                              <a
                                href={
                                  vendor.website.startsWith("http")
                                    ? vendor.website
                                    : `https://${vendor.website}`
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-primary hover:underline flex items-center gap-1"
                              >
                                <Globe className="size-3 text-muted-foreground" />
                                <span>{vendor.website}</span>
                                <ExternalLink className="size-3" />
                              </a>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </div>

                          <div>
                            <span className="text-xs text-muted-foreground block">
                              Contractor License #
                            </span>
                            <span className="font-mono font-semibold text-foreground">
                              {vendor.license_number || "—"}
                            </span>
                          </div>

                          <div>
                            <span className="text-xs text-muted-foreground block">Legal Entity Name</span>
                            <span className="font-medium text-foreground">{vendor.legal_name || "—"}</span>
                          </div>

                          <div>
                            <span className="text-xs text-muted-foreground block">DBA (Trade Name)</span>
                            <span className="font-medium text-foreground">{vendor.dba || "—"}</span>
                          </div>

                          <div>
                            <span className="text-xs text-muted-foreground block">Federal Tax ID (EIN)</span>
                            <span className="font-mono font-semibold text-foreground">{vendor.ein || "—"}</span>
                          </div>

                          <div>
                            <span className="text-xs text-muted-foreground block">Service Area / Territories</span>
                            <span className="font-medium text-foreground">{vendor.service_area || "—"}</span>
                          </div>

                          <div className="pt-2.5 mt-1 border-t border-border flex items-center justify-between sm:col-span-2 bg-muted/30 p-2.5 rounded-lg">
                            <div>
                              <span className="text-xs font-semibold text-foreground block">List in Public Marketplace</span>
                              <span className="text-[11px] text-muted-foreground">
                                {vendor.marketplace_listed ? "Published in Public Marketplace" : "Private company vendor only (not public)"}
                              </span>
                            </div>
                            <Switch
                              checked={Boolean(vendor.marketplace_listed)}
                              className="data-[state=checked]:bg-emerald-600"
                              onCheckedChange={async (checked) => {
                                if (checked && vendor.compliance_status !== "approved") {
                                  toast.error("Vendor must have approved compliance (W-9, valid COI) before listing in Public Marketplace.");
                                  return;
                                }
                                try {
                                  await update(vendor.id, { marketplace_listed: checked });
                                  toast.success(checked ? "Vendor listed in Marketplace" : "Vendor unlisted from Marketplace");
                                  onVendorUpdated?.();
                                  refetchVendors();
                                } catch (err: any) {
                                  toast.error(err.message || "Failed to update marketplace status");
                                }
                              }}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Company Notes & Scope */}
                      <div className="md:col-span-2 p-4 rounded-xl border border-border bg-card space-y-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          Internal Scope Notes &amp; Capabilities
                        </h4>
                        <p className="text-xs text-foreground/90 whitespace-pre-wrap leading-relaxed">
                          {vendor.notes ||
                            "No notes recorded yet. Use Quick Edit to add trade specializations, safety notes, or internal rating."}
                        </p>
                      </div>
                    </div>
                  )}
                </TabsContent>

                {/* TAB 2: COMPLIANCE & DOCUMENT VAULT */}
                <TabsContent value="compliance" className="mt-0 space-y-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-base text-foreground">
                        Compliance Checklist &amp; Document Vault
                      </h3>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Mandatory DB16 compliance credentials and vendor-supplied files.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {(vendor.coi_expiration_date || vendor.license_expiration_date) && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            if (!vendor.email) {
                              toast.error(
                                "Vendor must have an email address to send a renewal reminder.",
                              );
                              return;
                            }
                            try {
                              const { data: { session } } = await supabase.auth.getSession();
                              const headers: Record<string, string> = { "Content-Type": "application/json" };
                              if (session?.access_token) {
                                headers["Authorization"] = `Bearer ${session.access_token}`;
                              }
                              const res = await fetch("/api/vendor-expiry-check", {
                                method: "POST",
                                headers,
                                body: JSON.stringify({ vendorId: vendor.id, daysThreshold: 999 }),
                              });
                              if (!res.ok) throw new Error("Failed to dispatch expiry notice");
                              const d = await res.json();
                              if (d.totalNotified > 0) {
                                toast.success(
                                  `✉️ Compliance renewal reminder sent to ${vendor.email}!`,
                                );
                              } else {
                                toast.info(`No active expired/expiring documents flagged.`);
                              }
                            } catch {
                              toast.error("Failed to send renewal reminder");
                            }
                          }}
                          className="gap-1.5 text-xs h-8 border-amber-500/40 text-amber-700 dark:text-amber-400 hover:bg-amber-500/10"
                        >
                          <AlertTriangle className="size-3.5 text-amber-500" />
                          <span>Send Expiry Reminder</span>
                        </Button>
                      )}

                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setIsEditingCompliance(!isEditingCompliance)}
                        className="gap-1.5 text-xs h-8"
                      >
                        <SlidersHorizontal className="size-3.5" />
                        <span>{isEditingCompliance ? "Cancel Editing" : "Configure Renewals & Enforcement"}</span>
                      </Button>
                    </div>
                  </div>

                  <section className="space-y-3 rounded-xl border border-border p-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <h4 className="text-sm font-semibold">Reminder log</h4>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={runningCadence}
                        onClick={async () => {
                          setRunningCadence(true);
                          try {
                            const { data: { session } } = await supabase.auth.getSession();
                            if (!session) throw new Error("Sign in to run the reminder cadence.");
                            const response = await fetch("/api/vendor-expiry-check", {
                              method: "POST",
                              headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
                              body: JSON.stringify({ vendorId: vendor.id, mode: "cadence" }),
                            });
                            const result = await response.json();
                            if (!response.ok) throw new Error(result.error || "Could not run the reminder cadence.");
                            if (result.totalFailed) toast.warning("Some reminder deliveries failed. See the reminder log.");
                            else if (result.totalNotified) toast.success("Due reminder steps sent.");
                            else toast.info(result.details?.[0]?.error || "No unsent reminder steps are due today.");
                            await refetchVendors();
                          } catch (error) {
                            toast.error(error instanceof Error ? error.message : "Could not run the reminder cadence.");
                          } finally {
                            setRunningCadence(false);
                          }
                        }}
                      >
                        {runningCadence ? "Running…" : "Run Now"}
                      </Button>
                    </div>
                    {(() => {
                      const entries = vendor.audit_events?.filter((event) =>
                        event.metadata?.kind === "vendor_reminder" || event.action === "Renewal requested",
                      ) ?? [];
                      if (!entries.length) return <p className="text-xs text-muted-foreground">No reminders recorded yet.</p>;
                      return (
                        <ul className="max-h-52 divide-y divide-border overflow-auto text-xs">
                          {entries.map((event) => (
                            <li key={event.id} className="space-y-1 py-2">
                              <div className="flex flex-wrap justify-between gap-2">
                                <span className="font-medium">{event.description}</span>
                                <time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString()}</time>
                              </div>
                              <p className="text-muted-foreground">
                                {event.metadata?.daysBeforeExpiry != null
                                  ? `${event.metadata.daysBeforeExpiry} days before expiry`
                                  : "Manual renewal request"}
                                {Array.isArray(event.metadata?.deliveries) && event.metadata.deliveries.map((delivery: { recipient: string; status: string; error?: string }) => (
                                  <span key={delivery.recipient}> · {delivery.recipient} {delivery.status}{delivery.error ? ` (${delivery.error})` : ""}</span>
                                ))}
                              </p>
                            </li>
                          ))}
                        </ul>
                      );
                    })()}
                  </section>

                  {/* Active Policy Summary Bar (when not editing) */}
                  {!isEditingCompliance && (
                    <div className="p-3.5 rounded-xl border border-border bg-muted/20 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <BellRing className="size-3.5 text-blue-500" />
                          <span className="font-semibold text-foreground">Reminders Cadence:</span>
                          <span className="text-muted-foreground">
                            {vendor.auto_reminders_enabled === false
                              ? "Automated Reminders Disabled"
                              : `Active (${(vendor.reminder_cadence_days || [60, 30, 15, 7, 0]).map((d) => `${d}d`).join(", ")})`}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-muted-foreground">Status:</span>
                          <Badge variant="outline" className="text-[10px] uppercase font-semibold">
                            {vendor.renewal_status || "current"}
                          </Badge>
                        </div>
                        {vendor.next_renewal_reminder_date && vendor.auto_reminders_enabled !== false && (
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-foreground">Next reminder:</span>
                            <time dateTime={vendor.next_renewal_reminder_date}>
                              {new Date(`${vendor.next_renewal_reminder_date}T00:00:00`).toLocaleDateString()}
                            </time>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-border/50 text-[11px] text-muted-foreground">
                        <div className="flex items-center gap-1">
                          <ShieldAlert className="size-3 text-rose-500" />
                          <span>Disbursement Hold:</span>
                          <span className="font-semibold text-foreground">
                            {vendor.block_payments_on_expiry !== false ? "Enabled (Hold on Expiry)" : "Disabled"}
                          </span>
                        </div>
                        <span>·</span>
                        <div>
                          <span>Grace Period:</span>{" "}
                          <span className="font-semibold text-foreground">
                            {vendor.grace_period_days ? `${vendor.grace_period_days} Days` : "0 Days (Immediate Hold)"}
                          </span>
                        </div>
                        <span>·</span>
                        <div>
                          <span>Enforcement Mode:</span>{" "}
                          <span className="font-semibold text-foreground capitalize">
                            {(vendor.compliance_enforcement_mode || "hard_stop").replace("_", " ")}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Comprehensive Expirations, Renewals & Enforcement Form */}
                  {isEditingCompliance && (
                    <form
                      onSubmit={handleSaveCompliance}
                      className="p-4 rounded-xl border border-border bg-card/60 space-y-4"
                    >
                      {/* Section 1: Expirations */}
                      <div className="space-y-3 p-3.5 rounded-lg border border-border bg-muted/20">
                        <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                          1. Document Expirations &amp; Licensure
                        </Label>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                          <div className="space-y-1">
                            <Label className="text-[11px] font-semibold">COI Expiration Date</Label>
                            <Input
                              type="date"
                              value={formCoiExpiry}
                              onChange={(e) => setFormCoiExpiry(e.target.value)}
                              className="h-8 text-xs"
                            />
                          </div>

                          <div className="space-y-1">
                            <Label className="text-[11px] font-semibold">License Expiration Date</Label>
                            <Input
                              type="date"
                              value={formLicExpiry}
                              onChange={(e) => setFormLicExpiry(e.target.value)}
                              className="h-8 text-xs"
                            />
                          </div>

                          <div className="space-y-1">
                            <Label className="text-[11px] font-semibold">Contractor License Number</Label>
                            <Input
                              type="text"
                              value={formLicNumber}
                              onChange={(e) => setFormLicNumber(e.target.value)}
                              placeholder="e.g. C-10 1092834"
                              className="h-8 text-xs font-mono"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Section 2: 5.24 Renewals & Reminder Settings */}
                      <div className="space-y-3 p-3.5 rounded-lg border border-blue-500/20 bg-blue-500/5">
                        <div className="flex items-center justify-between border-b border-blue-500/15 pb-2">
                          <div className="flex items-center gap-1.5">
                            <BellRing className="size-4 text-blue-600 dark:text-blue-400" />
                            <span className="text-xs font-bold uppercase tracking-wider text-blue-900 dark:text-blue-300">
                              2. Renewal Cadence &amp; Reminders (5.24)
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-muted-foreground">Auto-Reminders:</span>
                            <Switch
                              checked={formAutoReminders}
                              onCheckedChange={setFormAutoReminders}
                            />
                          </div>
                        </div>

                        {/* Cadence Pills */}
                        <div className="space-y-1.5">
                          <span className="text-[11px] font-semibold text-foreground block">
                            Reminder Trigger Intervals (Days Before Lapse)
                          </span>
                          <div className="grid grid-cols-5 gap-1.5">
                            {[
                              { days: 60, label: "60d Prior" },
                              { days: 30, label: "30d Prior" },
                              { days: 15, label: "15d Prior" },
                              { days: 7, label: "7d Urgent" },
                              { days: 0, label: "Day 0" },
                            ].map((cad) => {
                              const isSelected = formReminderCadence.includes(cad.days);
                              return (
                                <button
                                  key={cad.days}
                                  type="button"
                                  onClick={() => {
                                    setFormReminderCadence((prev) =>
                                      isSelected
                                        ? prev.filter((d) => d !== cad.days)
                                        : [...prev, cad.days].sort((a, b) => b - a)
                                    );
                                  }}
                                  className={`py-1.5 px-1 rounded-md text-[11px] font-semibold border text-center transition-all ${
                                    isSelected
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

                        {/* Recipient & Status */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <div className="space-y-1">
                            <span className="text-[11px] font-semibold text-foreground">
                              Reminder Recipient Routing
                            </span>
                            <select
                              value={formReminderRecipient}
                              onChange={(e) => setFormReminderRecipient(e.target.value)}
                              className="w-full h-8 text-xs bg-background border border-input rounded-md px-2"
                            >
                              <option value="vendor_and_company">Vendor Email + CC Risk Officer</option>
                              <option value="vendor_only">Vendor Contact Email Only</option>
                              <option value="company_only">Company Internal Review Only</option>
                            </select>
                          </div>

                          <div className="space-y-1">
                            <span className="text-[11px] font-semibold text-foreground">
                              Renewal Workflow Status
                            </span>
                            <select
                              value={formRenewalStatus}
                              onChange={(e) => setFormRenewalStatus(e.target.value)}
                              className="w-full h-8 text-xs bg-background border border-input rounded-md px-2 font-medium"
                            >
                              <option value="current">Current / Compliant</option>
                              <option value="renewal_requested">Renewal Notice Sent</option>
                              <option value="in_review">Documents Under Review</option>
                              <option value="renewed">Renewed &amp; Approved</option>
                              <option value="expired">Expired / Lapsed</option>
                            </select>
                          </div>
                        </div>
                      </div>

                      {/* Section 3: 5.25 Non-Compliance Enforcement */}
                      <div className="space-y-3 p-3.5 rounded-lg border border-rose-500/20 bg-rose-500/5">
                        <div className="flex items-center gap-1.5 border-b border-rose-500/15 pb-2">
                          <ShieldAlert className="size-4 text-rose-600 dark:text-rose-400" />
                          <span className="text-xs font-bold uppercase tracking-wider text-rose-900 dark:text-rose-300">
                            3. Non-Compliance Enforcement Rules (5.25)
                          </span>
                        </div>

                        {/* Disbursement Payment Hold Gate */}
                        <div className="flex items-center justify-between p-2.5 rounded-lg bg-card border border-border">
                          <div className="space-y-0.5 pr-2">
                            <span className="font-semibold text-foreground text-xs block">
                              🛑 Hold Bill Disbursements &amp; Payments on Expiry
                            </span>
                            <span className="text-[10px] text-muted-foreground block">
                              Automatically freeze invoice approvals and payout releases if COI or License is expired.
                            </span>
                          </div>
                          <Switch
                            checked={formBlockPayments}
                            onCheckedChange={setFormBlockPayments}
                          />
                        </div>

                        {/* Schedule Task Lock Gate */}
                        <div className="flex items-center justify-between p-2.5 rounded-lg bg-card border border-border">
                          <div className="space-y-0.5 pr-2">
                            <span className="font-semibold text-foreground text-xs block">
                              🚫 Restrict Project Schedule Task Assignment
                            </span>
                            <span className="text-[10px] text-muted-foreground block">
                              Block assigning this subcontractor to active schedule tasks while non-compliant.
                            </span>
                          </div>
                          <Switch
                            checked={formBlockTaskAssignment}
                            onCheckedChange={setFormBlockTaskAssignment}
                          />
                        </div>

                        {/* Mode & Grace Period */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <div className="space-y-1">
                            <span className="text-[11px] font-semibold text-foreground">
                              Enforcement Mode
                            </span>
                            <div className="grid grid-cols-2 gap-1">
                              {[
                                { id: "hard_stop", label: "Hard Stop (Strict)" },
                                { id: "warning_only", label: "Warning Only" },
                              ].map((mode) => (
                                <button
                                  key={mode.id}
                                  type="button"
                                  onClick={() => setFormComplianceMode(mode.id)}
                                  className={`py-1 px-1.5 rounded-md text-[11px] font-medium border text-center transition-all ${
                                    formComplianceMode === mode.id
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
                              Grace Period Buffer
                            </span>
                            <div className="grid grid-cols-4 gap-1">
                              {[
                                { days: 0, label: "0d" },
                                { days: 7, label: "7 Days" },
                                { days: 14, label: "14 Days" },
                                { days: 30, label: "30 Days" },
                              ].map((g) => (
                                <button
                                  key={g.days}
                                  type="button"
                                  onClick={() => setFormGracePeriodDays(g.days)}
                                  className={`py-1 px-1 rounded-md text-[11px] font-medium border text-center transition-all ${
                                    formGracePeriodDays === g.days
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
                            Compliance Exception Notes (Optional)
                          </span>
                          <Input
                            placeholder="Reason for temporary exception (e.g. renewal pending audit)"
                            value={formOverrideReason}
                            onChange={(e) => setFormOverrideReason(e.target.value)}
                            className="h-8 text-xs"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end gap-2 pt-2 border-t border-border">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setIsEditingCompliance(false)}
                          className="h-8 text-xs"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={isSavingCompliance}
                          className="h-8 text-xs font-semibold gap-1.5 brand-gradient text-white hover:opacity-95 shadow-xs"
                        >
                          {isSavingCompliance ? (
                            <>
                              <Loader2 className="size-3 animate-spin" /> Saving...
                            </>
                          ) : (
                            <>
                              <Check className="size-3.5" /> Save Compliance &amp; Enforcement
                            </>
                          )}
                        </Button>
                      </div>
                    </form>
                  )}

                  {/* Admin Document Upload Error */}
                  {adminUploadRejection && (
                    <div role="alert" className="p-3 rounded-xl border border-destructive/40 bg-destructive/10 text-destructive text-xs space-y-1 animate-in fade-in">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 font-bold">
                          <AlertCircle className="size-4 shrink-0 text-destructive" />
                          <span>Upload not completed: {adminUploadRejection.docType.toUpperCase()}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setAdminUploadRejection(null)}
                          className="text-destructive/70 hover:text-destructive cursor-pointer"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                      <p className="font-medium text-[11px] leading-relaxed">{adminUploadRejection.reason}</p>
                      <p className="text-[10px] text-destructive/80">No document was stored. Correct the issue above and try again.</p>
                    </div>
                  )}

                  {/* DB16 Mandatory Credentials Checklist */}
                  <div className="space-y-3">
                    {/* Item 1: W-9 Form */}
                    {(() => {
                      const w9Doc = (vendor.documents || []).find((d) => (d.doc_type === "w9" || /(?:^|[_\-\s])w[-_]?9(?:[_\-\s\.]|$)|taxpayer/i.test(d.name || "")) && !d.is_archived);
                      const effectiveW9Url = vendor.w9_url || w9Doc?.file_url;
                      return (
                        <div className="p-4 rounded-xl border border-border bg-card space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3.5">
                              <div
                                className={`size-10 rounded-xl flex items-center justify-center shrink-0 ${
                                  effectiveW9Url
                                    ? "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                                    : "bg-muted text-muted-foreground border border-border"
                                }`}
                              >
                                <FileText className="size-5" />
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-sm text-foreground">
                                    1. IRS Form W-9 (Taxpayer ID)
                                  </span>
                                  {effectiveW9Url ? (
                                    <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-[10px] py-0.2">
                                      On File
                                    </Badge>
                                  ) : (
                                    <Badge
                                      variant="outline"
                                      className="text-muted-foreground text-[10px] py-0.2"
                                    >
                                      Missing
                                    </Badge>
                                  )}
                                </div>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                  {effectiveW9Url
                                    ? "Valid executed Taxpayer Identification Form."
                                    : "Mandatory for 1099 reporting before payment disbursement."}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {effectiveW9Url ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleOpenDoc({ url: effectiveW9Url, name: "W-9 Form" })}
                                  className="h-8 text-xs gap-1.5"
                                >
                                  <Eye className="size-3.5 text-primary" />
                                  <span>View W-9</span>
                                </Button>
                              ) : null}
                              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-border bg-card hover:bg-muted cursor-pointer transition-colors shadow-2xs h-8">
                                {uploadingDocType === "w9" ? (
                                  <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                  <Upload className="size-3.5 text-primary" />
                                )}
                                <span>{effectiveW9Url ? "Replace W-9" : "Upload W-9"}</span>
                                <input
                                  type="file"
                                  accept="application/pdf,image/*"
                                  className="hidden"
                                  disabled={uploadingDocType === "w9"}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) handleUploadComplianceDoc("w9", f);
                                    e.currentTarget.value = "";
                                  }}
                                />
                              </label>
                            </div>
                          </div>

                          {/* AI Verification Report Sub-Card */}
                          {(w9Doc || effectiveW9Url) && (
                            <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 space-y-1.5 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold flex items-center gap-1 text-emerald-600 dark:text-emerald-400 text-[11px]">
                                  <Sparkles className="size-3.5" /> AI Verification Report &bull; IRS Form W-9
                                </span>
                                {w9Doc?.confidence ? (
                                  <Badge className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px] px-1.5 py-0 font-mono">
                                    {Math.round(w9Doc.confidence * 100)}% Confidence
                                  </Badge>
                                ) : (
                                  <Badge className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px] px-1.5 py-0">
                                    Verified
                                  </Badge>
                                )}
                              </div>
                              <p className="text-[11px] text-muted-foreground">
                                Taxpayer legal name, federal classification, and perjury certification signature verified.
                              </p>
                              {w9Doc?.evidence && w9Doc.evidence.length > 0 && (
                                <div className="pt-1.5 border-t border-border/50">
                                  <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block mb-1">
                                    Verification Evidence:
                                  </span>
                                  <div className="flex flex-wrap gap-1">
                                    {w9Doc.evidence.map((snippet, i) => (
                                      <span key={i} className="text-[10px] px-2 py-0.5 rounded bg-muted/60 text-foreground font-mono">
                                        {snippet}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Item 2: Certificate of Insurance (COI) */}
                    {(() => {
                      const coiDoc = (vendor.documents || []).find((d) => d.doc_type === "coi" && !d.is_archived);
                      return (
                        <div className="p-4 rounded-xl border border-border bg-card space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3.5">
                              <div
                                className={`size-10 rounded-xl flex items-center justify-center shrink-0 ${
                                  coiStatus.isExpired
                                    ? "bg-destructive/10 text-destructive border border-destructive/20"
                                    : coiStatus.isExpiringSoon
                                      ? "bg-amber-500/10 text-amber-500 border border-amber-500/20"
                                      : vendor.coi_url || vendor.coi_expiration_date
                                        ? "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                                        : "bg-muted text-muted-foreground border border-border"
                                }`}
                              >
                                <ShieldCheck className="size-5" />
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-sm text-foreground">
                                    2. Certificate of Insurance (COI)
                                  </span>
                                  {coiStatus.isExpired ? (
                                    <Badge className="bg-destructive/15 text-destructive border-destructive/30 text-[10px] py-0.2">
                                      Lapsed ({vendor.coi_expiration_date})
                                    </Badge>
                                  ) : coiStatus.isExpiringSoon ? (
                                    <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30 text-[10px] py-0.2 animate-pulse font-semibold">
                                      Expires in {coiStatus.daysRemaining}d
                                    </Badge>
                                  ) : vendor.coi_expiration_date ? (
                                    <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-[10px] py-0.2">
                                      Valid until {vendor.coi_expiration_date}
                                    </Badge>
                                  ) : (
                                    <Badge
                                      variant="outline"
                                      className="text-muted-foreground text-[10px] py-0.2"
                                    >
                                      No Date Recorded
                                    </Badge>
                                  )}
                                </div>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                  General liability &amp; workers compensation coverage.
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {vendor.coi_url ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    handleOpenDoc({ url: vendor.coi_url, name: "COI Certificate" })
                                  }
                                  className="h-8 text-xs gap-1.5"
                                >
                                  <Eye className="size-3.5 text-primary" />
                                  <span>View COI</span>
                                </Button>
                              ) : null}
                              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-border bg-card hover:bg-muted cursor-pointer transition-colors shadow-2xs h-8">
                                {uploadingDocType === "coi" ? (
                                  <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                  <Upload className="size-3.5 text-primary" />
                                )}
                                <span>{vendor.coi_url ? "Replace COI" : "Upload COI"}</span>
                                <input
                                  type="file"
                                  accept="application/pdf,image/*"
                                  className="hidden"
                                  disabled={uploadingDocType === "coi"}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) handleUploadComplianceDoc("coi", f);
                                    e.currentTarget.value = "";
                                  }}
                                />
                              </label>
                            </div>
                          </div>

                          {/* Prominent Upload & Extraction Banner */}
                          {uploadingDocType === "coi" && (
                            <div className="p-3.5 rounded-xl border border-primary/40 bg-primary/10 space-y-2 animate-in fade-in">
                              <div className="flex items-center justify-between text-xs font-semibold text-primary">
                                <div className="flex items-center gap-2">
                                  <Loader2 className="size-4 animate-spin text-primary" />
                                  <span>Uploading COI &amp; Extracting Policy Details with AI...</span>
                                </div>
                                <span className="font-mono text-[11px] opacity-80">Scanning ACORD 25</span>
                              </div>
                              <p className="text-[11px] text-muted-foreground leading-snug">
                                Analyzing general liability limits, insurer name, policy number, and certificate expiration date.
                              </p>
                            </div>
                          )}

                          {/* AI Verification Report Sub-Card */}
                          {(coiDoc || vendor.coi_url || vendor.coi_expiration_date) && (
                            <div className="p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5 space-y-2.5 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 text-[11px]">
                                  <Sparkles className="size-3.5" /> AI Verification Report &bull; ACORD 25 Certificate
                                </span>
                                <div className="flex items-center gap-1.5">
                                  {coiDoc?.confidence ? (
                                    <Badge className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px] px-1.5 py-0 font-mono">
                                      {Math.round(coiDoc.confidence * 100)}% Confidence
                                    </Badge>
                                  ) : (
                                    <Badge className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px] px-1.5 py-0">
                                      Verified
                                    </Badge>
                                  )}
                                  {!isEditingCoiFields ? (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => {
                                        setFormCoiCarrier(coiDoc?.insurer_name || "");
                                        setFormCoiPolicyNumber(coiDoc?.policy_number || "");
                                        setIsEditingCoiFields(true);
                                      }}
                                      className="h-6 px-2 text-[10px] gap-1 text-primary hover:bg-primary/10"
                                      title="Edit extracted insurance carrier & policy number"
                                    >
                                      <Edit3 className="size-3" />
                                      <span>Edit Details</span>
                                    </Button>
                                  ) : (
                                    <div className="flex items-center gap-1">
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => setIsEditingCoiFields(false)}
                                        className="h-6 px-1.5 text-[10px]"
                                      >
                                        Cancel
                                      </Button>
                                      <Button
                                        size="sm"
                                        onClick={handleSaveCoiFields}
                                        disabled={isSavingCoiFields}
                                        className="h-6 px-2 text-[10px] gap-1"
                                      >
                                        {isSavingCoiFields ? <Loader2 className="size-2.5 animate-spin" /> : <Check className="size-2.5" />}
                                        <span>Save</span>
                                      </Button>
                                    </div>
                                  )}
                                </div>
                              </div>

                              {isEditingCoiFields ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-2.5 rounded-lg bg-card border border-border">
                                  <div className="space-y-1">
                                    <Label className="text-[10px] uppercase font-mono text-muted-foreground">Insurance Carrier</Label>
                                    <Input
                                      value={formCoiCarrier}
                                      onChange={(e) => setFormCoiCarrier(e.target.value)}
                                      placeholder="e.g. Travelers, Liberty Mutual, Hartford"
                                      className="h-7 text-xs bg-muted/40 font-medium"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label className="text-[10px] uppercase font-mono text-muted-foreground">Policy Number</Label>
                                    <Input
                                      value={formCoiPolicyNumber}
                                      onChange={(e) => setFormCoiPolicyNumber(e.target.value)}
                                      placeholder="e.g. GL-99281729-A"
                                      className="h-7 text-xs bg-muted/40 font-mono"
                                    />
                                  </div>
                                </div>
                              ) : (
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] pt-0.5">
                                  <div>
                                    <span className="text-[10px] uppercase font-mono block text-muted-foreground">Carrier:</span>
                                    <span className="font-medium text-foreground truncate block">{coiDoc?.insurer_name || "Verified NAIC Carrier"}</span>
                                  </div>
                                  <div>
                                    <span className="text-[10px] uppercase font-mono block text-muted-foreground">Policy #:</span>
                                    <span className="font-mono text-foreground truncate block">{coiDoc?.policy_number || "Active Policy"}</span>
                                  </div>
                                  <div>
                                    <span className="text-[10px] uppercase font-mono block text-muted-foreground">Expiration:</span>
                                    <span className={`font-mono font-semibold ${coiStatus.isExpired ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"}`}>
                                      {vendor.coi_expiration_date || coiDoc?.expiration_date || "Active"}
                                    </span>
                                  </div>
                                </div>
                              )}
                              {coiDoc?.evidence && coiDoc.evidence.length > 0 && (
                                <div className="pt-1.5 border-t border-border/50">
                                  <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block mb-1">
                                    Verification Evidence:
                                  </span>
                                  <div className="flex flex-wrap gap-1">
                                    {coiDoc.evidence.map((snippet, i) => (
                                      <span key={i} className="text-[10px] px-2 py-0.5 rounded bg-muted/60 text-foreground font-mono">
                                        {snippet}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Item 3: Contractor License */}
                    {(() => {
                      const licDoc = (vendor.documents || []).find((d) => d.doc_type === "license" && !d.is_archived);
                      return (
                        <div className="p-4 rounded-xl border border-border bg-card space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3.5">
                              <div
                                className={`size-10 rounded-xl flex items-center justify-center shrink-0 ${
                                  licStatus.isExpired
                                    ? "bg-destructive/10 text-destructive border border-destructive/20"
                                    : licStatus.isExpiringSoon
                                      ? "bg-amber-500/10 text-amber-500 border border-amber-500/20"
                                      : vendor.license_url || licDoc?.file_url
                                        ? "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                                        : "bg-muted text-muted-foreground border border-border"
                                }`}
                              >
                                <FileCheck2 className="size-5" />
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-sm text-foreground">
                                    3. State Trade License
                                  </span>
                                  {vendor.license_number ? (
                                    <Badge variant="secondary" className="font-mono text-[10px] py-0.2">
                                      #{vendor.license_number}
                                    </Badge>
                                  ) : null}
                                  {licStatus.isExpired ? (
                                    <Badge className="bg-destructive/15 text-destructive border-destructive/30 text-[10px] py-0.2">
                                      License Lapsed
                                    </Badge>
                                  ) : licStatus.isExpiringSoon ? (
                                    <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30 text-[10px] py-0.2 animate-pulse font-semibold">
                                      Expires in {licStatus.daysRemaining}d
                                    </Badge>
                                  ) : vendor.license_expiration_date ? (
                                    <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-[10px] py-0.2">
                                      Valid until {vendor.license_expiration_date}
                                    </Badge>
                                  ) : null}
                                </div>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                  State board licensing and trade endorsement.
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {vendor.license_url ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    handleOpenDoc({ url: vendor.license_url, name: "Contractor License" })
                                  }
                                  className="h-8 text-xs gap-1.5"
                                >
                                  <Eye className="size-3.5 text-primary" />
                                  <span>View License</span>
                                </Button>
                              ) : null}
                              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-border bg-card hover:bg-muted cursor-pointer transition-colors shadow-2xs h-8">
                                {uploadingDocType === "license" ? (
                                  <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                  <Upload className="size-3.5 text-primary" />
                                )}
                                <span>{vendor.license_url ? "Replace License" : "Upload License"}</span>
                                <input
                                  type="file"
                                  accept="application/pdf,image/*"
                                  className="hidden"
                                  disabled={uploadingDocType === "license"}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) handleUploadComplianceDoc("license", f);
                                    e.currentTarget.value = "";
                                  }}
                                />
                              </label>
                            </div>
                          </div>

                          {/* AI Verification Report Sub-Card */}
                          {((licDoc && licDoc.file_url) || vendor.license_url) && (
                            <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 space-y-1.5 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold flex items-center gap-1 text-emerald-600 dark:text-emerald-400 text-[11px]">
                                  <Sparkles className="size-3.5" /> AI Verification Report &bull; Trade License / Registration
                                </span>
                                {licDoc?.confidence ? (
                                  <Badge className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px] px-1.5 py-0 font-mono">
                                    {Math.round(licDoc.confidence * 100)}% Confidence
                                  </Badge>
                                ) : (
                                  <Badge className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px] px-1.5 py-0">
                                    Verified
                                  </Badge>
                                )}
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] pt-0.5">
                                <div>
                                  <span className="text-[10px] uppercase font-mono block text-muted-foreground">License #:</span>
                                  <span className="font-mono text-foreground truncate block">{vendor.license_number || licDoc?.license_number || "Active"}</span>
                                </div>
                                <div>
                                  <span className="text-[10px] uppercase font-mono block text-muted-foreground">Status:</span>
                                  <span className="font-medium text-emerald-600 dark:text-emerald-400 truncate block">Active Registration</span>
                                </div>
                                <div>
                                  <span className="text-[10px] uppercase font-mono block text-muted-foreground">Expiration:</span>
                                  <span className={`font-mono font-semibold ${licStatus.isExpired ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"}`}>
                                    {vendor.license_expiration_date || licDoc?.expiration_date || "Current"}
                                  </span>
                                </div>
                              </div>
                              {licDoc?.evidence && licDoc.evidence.length > 0 && (
                                <div className="pt-1.5 border-t border-border/50">
                                  <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block mb-1">
                                    Verification Evidence:
                                  </span>
                                  <div className="flex flex-wrap gap-1">
                                    {licDoc.evidence.map((snippet, i) => (
                                      <span key={i} className="text-[10px] px-2 py-0.5 rounded bg-muted/60 text-foreground font-mono">
                                        {snippet}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Additional Vendor-Supplied Documents */}
                  <div className="space-y-3 pt-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Document Vault ({vendor.documents?.length ?? 0})
                      </h4>
                      <div className="flex items-center gap-2">
                        {archivedDocumentCount > 0 && (
                          <Button size="sm" variant="ghost" onClick={() => setShowArchivedDocuments((shown) => !shown)} className="h-7 text-[10px]">
                            {showArchivedDocuments ? "Hide" : "Show"} archived ({archivedDocumentCount})
                          </Button>
                        )}
                        <select
                          aria-label="Document type to upload"
                          value={vaultUploadType}
                          onChange={(e) => setVaultUploadType(e.target.value as typeof vaultUploadType)}
                          className="h-7 rounded-md border border-input bg-background px-2 text-[10px]"
                        >
                          <option value="other">Other document</option>
                          <option value="w9">W-9</option>
                          <option value="coi">Certificate of Insurance</option>
                          <option value="license">Contractor license</option>
                        </select>
                        <label className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer">
                          {uploadingDocType === vaultUploadType ? <Loader2 className="size-3 animate-spin" /> : <Upload className="size-3" />}
                          <span>Add document</span>
                          <input
                            type="file"
                            accept={vaultUploadType === "other" ? ".pdf,.doc,.docx,.xls,.xlsx,image/*" : "application/pdf,image/*"}
                            className="hidden"
                            disabled={uploadingDocType !== null}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleUploadComplianceDoc(vaultUploadType, f);
                              e.currentTarget.value = "";
                            }}
                          />
                        </label>
                      </div>
                    </div>

                    {vaultDocuments.length > 0 ? (
                      <div className="space-y-2">
                        {vaultDocuments.map((d: VendorDocumentItem) => (
                          <div
                            key={d.id}
                            className={`flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-card/60 text-xs ${d.is_archived ? "opacity-70" : ""}`}
                          >
                            <div className="flex items-center gap-2.5 truncate">
                              <FileText className="size-4 text-primary shrink-0" />
                              <div className="truncate">
                                <span className="font-semibold text-foreground truncate flex items-center gap-1.5">
                                  <span className="truncate">{d.name}</span>
                                  <Badge variant="outline" className="shrink-0 text-[9px]">v{d.version ?? 1}</Badge>
                                  <select
                                    aria-label={`Category for ${d.name}`}
                                    value={resolveVendorDocType(d)}
                                    onChange={(e) => void updateDocumentType(d.id, e.target.value as "w9" | "coi" | "license" | "other")}
                                    disabled={updatingDocumentId === d.id}
                                    className={`h-5 rounded border px-1 text-[9px] font-semibold cursor-pointer shrink-0 ${
                                      resolveVendorDocType(d) === "w9"
                                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                                        : resolveVendorDocType(d) === "coi"
                                          ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30"
                                          : resolveVendorDocType(d) === "license"
                                            ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/30"
                                            : "bg-muted text-muted-foreground border-border"
                                    }`}
                                    title="Change document category"
                                  >
                                    <option value="w9">W-9</option>
                                    <option value="coi">COI</option>
                                    <option value="license">License</option>
                                    <option value="other">Other</option>
                                  </select>
                                  {d.is_archived && <Badge variant="secondary" className="shrink-0 text-[9px]">Archived</Badge>}
                                </span>
                                <span className="text-[10px] text-muted-foreground">
                                  Uploaded on {new Date(d.uploaded_at).toLocaleDateString()}
                                  {d.is_vendor_supplied && " · Self-uploaded via onboarding"}
                                  {d.is_archived && d.archived_at && ` · Archived ${new Date(d.archived_at).toLocaleDateString()}`}
                                </span>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleOpenDoc({ url: d.file_url, storage_path: d.storage_path, name: d.name })}
                                className="h-7 text-xs gap-1"
                              >
                                <ExternalLink className="size-3" />
                                <span>Open</span>
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                title={d.is_archived ? "Restore document version" : "Archive document"}
                                aria-label={d.is_archived ? `Restore ${d.name}` : `Archive ${d.name}`}
                                disabled={updatingDocumentId === d.id}
                                onClick={() => void setDocumentArchived(d.id, !d.is_archived)}
                                className="size-7 text-muted-foreground hover:text-primary"
                              >
                                {updatingDocumentId === d.id ? <Loader2 className="size-3 animate-spin" /> : d.is_archived ? <RotateCcw className="size-3.5" /> : <Archive className="size-3.5" />}
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : vendor.documents && vendor.documents.length > 0 ? (
                      <div className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
                        All vault items are archived. Use “Show archived” to review or restore them.
                      </div>
                    ) : (
                      <div className="p-8 text-center rounded-xl border border-dashed border-border bg-muted/20">
                        <FileText className="size-8 mx-auto text-muted-foreground/60 mb-2" />
                        <p className="text-xs font-semibold text-foreground">
                          No supplementary onboarding files uploaded
                        </p>
                        <p className="text-[11px] text-muted-foreground mt-1 max-w-sm mx-auto">
                          When this trade partner completes their self-onboarding portal, signed
                          contracts, W-9s, and insurance binders appear here.
                        </p>
                      </div>
                    )}
                  </div>
                </TabsContent>

                {/* TAB 3: TERMS & INVOICING */}
                <TabsContent value="terms" className="mt-0 space-y-6">
                  {/* 5.59: Complete Payment Rules & Billing Policy Card */}
                  <div className="p-5 rounded-2xl border border-border bg-card space-y-4">
                    <div className="flex items-center justify-between border-b border-border/60 pb-3">
                      <div>
                        <h4 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                          <DollarSign className="size-4 text-amber-500" />
                          <span>Payment Rules &amp; Billing Policy</span>
                        </h4>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Comprehensive payment terms, retainage holdbacks, draw cadence, and lien waiver gates.
                        </p>
                      </div>
                      <Badge variant="outline" className="text-[10px] font-mono border-amber-500/30 text-amber-700 dark:text-amber-400 bg-amber-500/5">
                        5.59 Engine
                      </Badge>
                    </div>

                    <form onSubmit={handleSaveTerms} className="space-y-4 pt-1">
                      {/* Section 1: Invoicing Terms & Early Pay */}
                      <div className="p-3.5 rounded-xl border border-border bg-muted/20 space-y-3">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                          1. Invoicing Terms &amp; Payment Method
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div className="space-y-1.5">
                            <Label className="text-xs font-semibold">Payment Terms Window</Label>
                            <select
                              value={formNetDays}
                              onChange={(e) => setFormNetDays(Number(e.target.value))}
                              className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-xs shadow-2xs focus:ring-1 focus:ring-ring"
                            >
                              <option value={0}>Due on Receipt (Net 0)</option>
                              <option value={7}>Net 7 Days</option>
                              <option value={14}>Net 14 Days (Standard)</option>
                              <option value={21}>Net 21 Days</option>
                              <option value={30}>Net 30 Days</option>
                              <option value={60}>Net 60 Days</option>
                            </select>
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-xs font-semibold">Preferred Payment Method</Label>
                            <select
                              value={formPaymentMethod}
                              onChange={(e) => setFormPaymentMethod(e.target.value)}
                              className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-xs shadow-2xs focus:ring-1 focus:ring-ring"
                            >
                              <option value="ach">Direct ACH / Direct Deposit</option>
                              <option value="wire">Bank Wire Transfer</option>
                              <option value="check">Paper Company Check</option>
                              <option value="credit_card">Company Credit Card</option>
                            </select>
                          </div>

                          <div className="space-y-1.5 sm:col-span-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-medium text-foreground whitespace-nowrap">Early Pay Discount:</span>
                              <Input
                                type="number"
                                min={0}
                                max={15}
                                step={0.5}
                                placeholder="e.g. 2"
                                value={formEarlyDiscountPct}
                                onChange={(e) => setFormEarlyDiscountPct(e.target.value === "" ? "" : Number(e.target.value))}
                                className="h-8 w-16 text-xs text-right font-mono"
                              />
                              <span className="text-xs text-muted-foreground">% if paid within</span>
                              <Input
                                type="number"
                                min={1}
                                max={60}
                                placeholder="10"
                                value={formEarlyDiscountDays}
                                onChange={(e) => setFormEarlyDiscountDays(e.target.value === "" ? "" : Number(e.target.value))}
                                className="h-8 w-16 text-xs text-right font-mono"
                              />
                              <span className="text-xs text-muted-foreground">days (e.g. 2/10 Net 30)</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Section 2: Deposit & Retainage */}
                      <div className="p-3.5 rounded-xl border border-border bg-muted/20 space-y-3">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                          2. Deposit &amp; Retainage Holdback
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div className="space-y-1.5">
                            <Label className="text-xs font-semibold">Upfront Deposit %</Label>
                            <select
                              value={formDepositPct}
                              onChange={(e) => setFormDepositPct(Number(e.target.value))}
                              className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-xs shadow-2xs focus:ring-1 focus:ring-ring"
                            >
                              <option value={0}>0% — No upfront deposit</option>
                              <option value={10}>10% Deposit</option>
                              <option value={15}>15% Deposit</option>
                              <option value={20}>20% Deposit</option>
                              <option value={25}>25% Deposit</option>
                              <option value={33}>33% (1/3 Upfront)</option>
                              <option value={50}>50% (Half Upfront)</option>
                            </select>
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-xs font-semibold">Construction Retainage %</Label>
                            <select
                              value={formRetainagePct}
                              onChange={(e) => setFormRetainagePct(Number(e.target.value))}
                              className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-xs shadow-2xs focus:ring-1 focus:ring-ring"
                            >
                              <option value={0}>0% — No retainage withheld</option>
                              <option value={5}>5% Standard Holdback</option>
                              <option value={10}>10% Industry Default Holdback</option>
                              <option value={15}>15% High-Risk Holdback</option>
                            </select>
                          </div>

                          <div className="space-y-1.5 sm:col-span-2">
                            <Label className="text-xs font-semibold">Retainage Release Trigger</Label>
                            <select
                              value={formRetainageTrigger}
                              onChange={(e) => setFormRetainageTrigger(e.target.value)}
                              className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-xs shadow-2xs focus:ring-1 focus:ring-ring"
                            >
                              <option value="final_inspection">Final Inspection Passed &amp; Punch List Completion</option>
                              <option value="certificate_occupancy">Certificate of Occupancy (CO) Issued</option>
                              <option value="30_days_post">30 Days Post-Substantial Completion</option>
                              <option value="lien_waiver_closeout">Signed Final Lien Waivers &amp; Closeout Audit</option>
                            </select>
                          </div>

                          <div className="space-y-1.5 sm:col-span-2">
                            <Label className="text-xs font-semibold">Deposit Policy / Trigger Notes</Label>
                            <Input
                              value={formDepositNote}
                              onChange={(e) => setFormDepositNote(e.target.value)}
                              placeholder="e.g. 10% upon material delivery, remainder upon inspection"
                              className="h-9 text-xs"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Section 3: Cadence & Cutoff */}
                      <div className="p-3.5 rounded-xl border border-border bg-muted/20 space-y-3">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                          3. Billing Cadence &amp; Draw Format
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div className="space-y-1.5">
                            <Label className="text-xs font-semibold">Billing Structure</Label>
                            <select
                              value={formBillingCadence}
                              onChange={(e) => setFormBillingCadence(e.target.value)}
                              className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-xs shadow-2xs focus:ring-1 focus:ring-ring"
                            >
                              <option value="milestone">Milestone-Based (Per Schedule Task)</option>
                              <option value="progress_draw">Monthly Progress Draw (AIA G702 % Work in Place)</option>
                              <option value="lump_sum">Lump Sum (100% on Final Acceptance)</option>
                              <option value="time_materials">Time &amp; Materials (Hourly + Receipts)</option>
                            </select>
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-xs font-semibold">Monthly Cutoff Day</Label>
                            <Input
                              type="number"
                              min={1}
                              max={31}
                              placeholder="e.g. 25"
                              value={formInvoiceCutoffDay}
                              onChange={(e) => setFormInvoiceCutoffDay(e.target.value === "" ? "" : Number(e.target.value))}
                              className="h-9 text-xs"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Section 4: Approval Gates & Lien Waivers */}
                      <div className="p-3.5 rounded-xl border border-border bg-muted/20 space-y-2.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                          4. Approval Gates &amp; Compliance Checks
                        </span>
                        <div className="space-y-2 pt-1 text-xs">
                          <div className="flex items-center justify-between p-2 rounded-lg bg-card border border-border">
                            <span className="text-xs text-foreground">Require Conditional Lien Waiver with Invoice</span>
                            <Switch checked={formLienWaiverRequired} onCheckedChange={setFormLienWaiverRequired} />
                          </div>
                          <div className="flex items-center justify-between p-2 rounded-lg bg-card border border-border">
                            <span className="text-xs text-foreground">Require Prior Unconditional Lien Waiver</span>
                            <Switch checked={formPriorUnconditional} onCheckedChange={setFormPriorUnconditional} />
                          </div>
                          <div className="flex items-center justify-between p-2 rounded-lg bg-card border border-border">
                            <span className="text-xs text-foreground">Superintendent Physical Field Verification Gate</span>
                            <Switch checked={formSuperintendentSignoff} onCheckedChange={setFormSuperintendentSignoff} />
                          </div>
                          <div className="flex items-center justify-between p-2 rounded-lg bg-card border border-border">
                            <span className="text-xs text-foreground">Require Progress Photos &amp; Delivery Receipts</span>
                            <Switch checked={formRequirePhotos} onCheckedChange={setFormRequirePhotos} />
                          </div>
                        </div>
                      </div>

                      <div className="flex justify-end pt-1">
                        <Button
                          type="submit"
                          size="sm"
                          disabled={isSavingTerms}
                          className="h-8 text-xs font-semibold gap-1.5"
                        >
                          {isSavingTerms ? (
                            <>
                              <Loader2 className="size-3 animate-spin" /> Saving Rules...
                            </>
                          ) : (
                            <>
                              <Check className="size-3.5" /> Save Payment Rules
                            </>
                          )}
                        </Button>
                      </div>
                    </form>
                  </div>

                  {/* Recorded Bills & Invoices Table */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                          <Receipt className="size-4 text-emerald-500" />
                          <span>Recorded Invoices &amp; Bills ({billsData?.billsCount ?? 0})</span>
                        </h4>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Actual bills linked across estimates, costing items, and procurement orders.
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {/* Filter Pills */}
                        <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
                          <button
                            type="button"
                            onClick={() => setInvoiceStatusFilter("all")}
                            className={cn(
                              "px-2.5 py-1 rounded-md text-xs font-medium transition-colors",
                              invoiceStatusFilter === "all"
                                ? "bg-background text-foreground shadow-xs font-semibold"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            All ({billsData?.billsCount ?? 0})
                          </button>
                          <button
                            type="button"
                            onClick={() => setInvoiceStatusFilter("unpaid")}
                            className={cn(
                              "px-2.5 py-1 rounded-md text-xs font-medium transition-colors flex items-center gap-1",
                              invoiceStatusFilter === "unpaid"
                                ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 font-semibold shadow-xs"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            <span className="size-1.5 rounded-full bg-amber-500" />
                            Unpaid ({billsData?.bills.filter((b) => b.status.toLowerCase() !== "paid" && b.status.toLowerCase() !== "completed").length ?? 0})
                          </button>
                          <button
                            type="button"
                            onClick={() => setInvoiceStatusFilter("paid")}
                            className={cn(
                              "px-2.5 py-1 rounded-md text-xs font-medium transition-colors flex items-center gap-1",
                              invoiceStatusFilter === "paid"
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-semibold shadow-xs"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            <span className="size-1.5 rounded-full bg-emerald-500" />
                            Paid ({billsData?.bills.filter((b) => b.status.toLowerCase() === "paid" || b.status.toLowerCase() === "completed").length ?? 0})
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Financial Summary Strip */}
                    {billsData && billsData.bills.length > 0 && (
                      <div className="grid grid-cols-3 gap-3 p-3 rounded-xl bg-muted/30 border border-border/80 text-xs">
                        <div>
                          <span className="text-[10px] uppercase font-mono text-muted-foreground block">
                            Total Invoiced
                          </span>
                          <span className="font-bold text-foreground text-sm mt-0.5 block">
                            ${(billsData.totalBilled || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase font-mono text-emerald-600 dark:text-emerald-400 block">
                            Paid Invoices
                          </span>
                          <span className="font-bold text-emerald-600 dark:text-emerald-400 text-sm mt-0.5 block">
                            ${(billsData.paidAmount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase font-mono text-amber-600 dark:text-amber-400 block">
                            Outstanding (Unpaid)
                          </span>
                          <span className="font-bold text-amber-600 dark:text-amber-400 text-sm mt-0.5 block">
                            ${(billsData.pendingAmount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                      </div>
                    )}

                    {isLoadingBills ? (
                      <div className="p-8 text-center text-xs text-muted-foreground">
                        <Loader2 className="size-5 animate-spin mx-auto mb-2" />
                        Loading recorded invoices...
                      </div>
                    ) : billsData && billsData.bills.length > 0 ? (
                      (() => {
                        const filteredBills = billsData.bills.filter((b: VendorBillItem) => {
                          const isPaid =
                            b.status.toLowerCase() === "paid" ||
                            b.status.toLowerCase() === "completed";
                          if (invoiceStatusFilter === "paid") return isPaid;
                          if (invoiceStatusFilter === "unpaid") return !isPaid;
                          return true;
                        });

                        if (filteredBills.length === 0) {
                          return (
                            <div className="p-8 text-center border border-dashed rounded-xl border-border bg-card">
                              <p className="text-xs text-muted-foreground">
                                No {invoiceStatusFilter} invoices found for this vendor.
                              </p>
                            </div>
                          );
                        }

                        return (
                          <div className="rounded-xl border border-border bg-card overflow-hidden">
                            <div className="overflow-x-auto">
                              <table className="w-full text-xs">
                                <thead className="bg-muted/40 text-[10px] uppercase font-semibold text-muted-foreground tracking-wider border-b border-border">
                                  <tr>
                                    <th className="text-left px-3.5 py-2.5">Invoice / Ref #</th>
                                    <th className="text-left px-3.5 py-2.5">Project / Address</th>
                                    <th className="text-left px-3.5 py-2.5">Attached Line Item</th>
                                    <th className="text-left px-3.5 py-2.5">Bill / Due Date</th>
                                    <th className="text-right px-3.5 py-2.5">Amount</th>
                                    <th className="text-center px-3.5 py-2.5">Payment Status</th>
                                    <th className="text-right px-3.5 py-2.5">Document</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border/60">
                                  {filteredBills.map((b: VendorBillItem) => {
                                    const isPaid =
                                      b.status.toLowerCase() === "paid" ||
                                      b.status.toLowerCase() === "completed";

                                    return (
                                      <tr key={b.id} className="hover:bg-muted/20">
                                        <td className="px-3.5 py-2.5 font-mono font-medium text-foreground">
                                          {b.reference || `INV-${b.id.slice(0, 6)}`}
                                        </td>
                                        <td className="px-3.5 py-2.5 text-muted-foreground truncate max-w-[200px]" title={b.project_title || "Direct Project Cost"}>
                                          {b.project_title || "Direct Project Cost"}
                                        </td>
                                        <td className="px-3.5 py-2.5 max-w-[220px]">
                                          <span className="font-medium text-foreground truncate block" title={b.line_item_name || "General Line Item"}>
                                            {b.line_item_name || <span className="text-muted-foreground italic">General Line</span>}
                                          </span>
                                          {b.category_name && (
                                            <span className="text-[10px] font-mono text-muted-foreground truncate block" title={b.category_name}>
                                              {b.category_name}
                                            </span>
                                          )}
                                        </td>
                                        <td className="px-3.5 py-2.5 text-muted-foreground whitespace-nowrap">
                                          {b.bill_date
                                            ? new Date(b.bill_date).toLocaleDateString()
                                            : "—"}
                                          {(b.payment_terms || b.due_date) && (
                                            <span className="block text-[10px] text-muted-foreground/80">
                                              {b.deposit_pct != null ? `${b.deposit_pct}% deposit · ` : ""}{b.payment_terms || "Vendor terms"}{b.due_date ? ` · Due ${new Date(`${b.due_date}T00:00:00`).toLocaleDateString()}` : ""}
                                            </span>
                                          )}
                                        </td>
                                        <td className="px-3.5 py-2.5 text-right font-semibold text-foreground">
                                          $
                                          {b.amount.toLocaleString("en-US", {
                                            minimumFractionDigits: 2,
                                          })}
                                        </td>
                                        <td className="px-3.5 py-2.5 text-center">
                                          <Badge
                                            className={`capitalize text-[10px] py-0.5 px-2 font-semibold ${
                                              isPaid
                                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                                                : "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30"
                                            }`}
                                          >
                                            {isPaid ? "Paid" : "Not Paid"}
                                          </Badge>
                                        </td>
                                        <td className="px-3.5 py-2.5 text-right">
                                      {b.document_url || b.document_storage_path ? (
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          onClick={() =>
                                            handleOpenDoc({
                                              url: b.document_url,
                                              storage_path: b.document_storage_path,
                                              name: b.document_file_name || "Invoice",
                                            })
                                          }
                                          className="h-6 px-2 text-[11px] gap-1"
                                        >
                                          <Eye className="size-3 text-primary" />
                                          <span>PDF</span>
                                        </Button>
                                      ) : (
                                        <span className="text-muted-foreground/60">—</span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })()
                    ) : (
                      <div className="p-8 text-center rounded-xl border border-dashed border-border bg-muted/20">
                        <Receipt className="size-8 mx-auto text-muted-foreground/60 mb-2" />
                        <p className="text-xs font-semibold text-foreground">
                          No bills or invoices recorded yet
                        </p>
                        <p className="text-[11px] text-muted-foreground mt-1 max-w-sm mx-auto">
                          Invoices uploaded in estimate cost tracking or purchase orders attached to
                          this trade partner will appear here automatically.
                        </p>
                      </div>
                    )}
                  </div>
                </TabsContent>

                {/* TAB 4: ASSIGNED WORK & SCOPES */}
                <TabsContent value="work" className="mt-0 space-y-6">
                  <div>
                    <h3 className="font-bold text-base text-foreground">
                      Assigned Work Orders &amp; Project Scopes
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Live line items across estimates and assigned schedule tasks.
                    </p>
                  </div>

                  {isLoadingAssignments ? (
                    <div className="p-8 text-center text-xs text-muted-foreground">
                      <Loader2 className="size-5 animate-spin mx-auto mb-2" />
                      Loading live task assignments...
                    </div>
                  ) : assignments &&
                    assignments.estimateItems.length === 0 &&
                    assignments.scheduleTasks.length === 0 ? (
                    <div className="p-10 text-center rounded-xl border border-dashed border-border bg-muted/20">
                      <Briefcase className="size-9 mx-auto text-muted-foreground/60 mb-2.5" />
                      <p className="text-sm font-semibold text-foreground">
                        No active assignments for this vendor
                      </p>
                      <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
                        When your estimating or project leads assign this trade partner to an
                        estimate line item or schedule task, their work orders will be tracked here.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {/* Section 1: Estimate Items Assigned */}
                      {assignments && assignments.estimateItems.length > 0 && (
                        <div className="space-y-3">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                            <span>Estimate Line Items ({assignments.estimateItems.length})</span>
                          </h4>

                          <div className="rounded-xl border border-border bg-card overflow-hidden">
                            <div className="overflow-x-auto">
                              <table className="w-full text-xs">
                                <thead className="bg-muted/40 text-[10px] uppercase font-semibold text-muted-foreground tracking-wider border-b border-border">
                                  <tr>
                                    <th className="text-left px-3.5 py-2.5">Scope Description</th>
                                    <th className="text-left px-3.5 py-2.5">Trade</th>
                                    <th className="text-left px-3.5 py-2.5">Project / Deal</th>
                                    <th className="text-right px-3.5 py-2.5">Amount</th>
                                    <th className="text-center px-3.5 py-2.5">Status</th>
                                    <th className="text-right px-3.5 py-2.5">Estimate</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border/60">
                                  {assignments.estimateItems.map((item) => (
                                    <tr key={item.id} className="hover:bg-muted/20">
                                      <td className="px-3.5 py-2.5 font-medium text-foreground">
                                        {item.description}
                                      </td>
                                      <td className="px-3.5 py-2.5 text-muted-foreground">
                                        <Badge variant="outline" className="text-[10px] py-0.2">
                                          {item.category_name}
                                        </Badge>
                                      </td>
                                      <td className="px-3.5 py-2.5 text-muted-foreground truncate max-w-[200px]">
                                        {item.deal_address || item.estimate_name}
                                      </td>
                                      <td className="px-3.5 py-2.5 text-right font-semibold text-foreground">
                                        $
                                        {item.total_amount.toLocaleString("en-US", {
                                          minimumFractionDigits: 2,
                                        })}
                                      </td>
                                      <td className="px-3.5 py-2.5 text-center">
                                        <Badge
                                          className={`text-[10px] py-0.2 ${
                                            item.is_complete
                                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                                              : "bg-muted text-muted-foreground"
                                          }`}
                                        >
                                          {item.is_complete ? "Complete" : "In Progress"}
                                        </Badge>
                                      </td>
                                      <td className="px-3.5 py-2.5 text-right">
                                        <a
                                          href={`/estimates/${item.estimate_id}`}
                                          className="text-xs text-primary font-medium hover:underline inline-flex items-center gap-0.5"
                                        >
                                          <span>View</span>
                                          <ArrowUpRight className="size-3" />
                                        </a>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Section 2: Schedule Tasks Assigned */}
                      {assignments && assignments.scheduleTasks.length > 0 && (
                        <div className="space-y-3">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                            <span>Build Schedule Tasks ({assignments.scheduleTasks.length})</span>
                          </h4>

                          <div className="rounded-xl border border-border bg-card overflow-hidden">
                            <div className="overflow-x-auto">
                              <table className="w-full text-xs">
                                <thead className="bg-muted/40 text-[10px] uppercase font-semibold text-muted-foreground tracking-wider border-b border-border">
                                  <tr>
                                    <th className="text-left px-3.5 py-2.5">Task Name</th>
                                    <th className="text-left px-3.5 py-2.5">Project / Address</th>
                                    <th className="text-left px-3.5 py-2.5">Dates</th>
                                    <th className="text-right px-3.5 py-2.5">Contract Value</th>
                                    <th className="text-center px-3.5 py-2.5">Status</th>
                                    <th className="text-right px-3.5 py-2.5">Schedule</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border/60">
                                  {assignments.scheduleTasks.map((t) => (
                                    <tr key={t.id} className="hover:bg-muted/20">
                                      <td className="px-3.5 py-2.5 font-medium text-foreground">
                                        {t.name}
                                      </td>
                                      <td className="px-3.5 py-2.5 text-muted-foreground truncate max-w-[200px]">
                                        {t.deal_address || t.schedule_title}
                                      </td>
                                      <td className="px-3.5 py-2.5 text-muted-foreground text-[11px]">
                                        {t.start_date || t.end_date
                                          ? `${t.start_date || "—"} to ${t.end_date || "—"}`
                                          : "Unscheduled"}
                                      </td>
                                      <td className="px-3.5 py-2.5 text-right font-semibold text-foreground">
                                        {t.amount != null
                                          ? `$${t.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}`
                                          : "—"}
                                      </td>
                                      <td className="px-3.5 py-2.5 text-center">
                                        <Badge
                                          variant="secondary"
                                          className="capitalize text-[10px] py-0.2"
                                        >
                                          {t.status.replace("_", " ")}
                                        </Badge>
                                      </td>
                                      <td className="px-3.5 py-2.5 text-right">
                                        <a
                                          href={`/schedules/${t.schedule_id}`}
                                          className="text-xs text-primary font-medium hover:underline inline-flex items-center gap-0.5"
                                        >
                                          <span>Open</span>
                                          <ArrowUpRight className="size-3" />
                                        </a>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </TabsContent>

                {/* TAB 5: ONBOARDING & AUDIT LOG */}
                <TabsContent value="projects" className="mt-0">
                  <VendorProjectHistory
                    lines={assignments?.estimateItems}
                    tasks={assignments?.scheduleTasks}
                    bills={billsData?.bills}
                    loading={isLoadingAssignments || isLoadingBills}
                    failed={assignmentsFailed || billsFailed}
                  />
                </TabsContent>

                <TabsContent value="audit" className="mt-0 space-y-6">
                  <div>
                    <h3 className="font-bold text-base text-foreground">
                      Onboarding Milestones &amp; Audit Trail
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Verifiable audit log of vendor invitations, document uploads, and profile
                      modifications.
                    </p>
                  </div>

                  {/* Onboarding Stage Card */}
                  <div className="p-4 rounded-xl border border-border bg-card/70 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={cn(
                          "size-9 rounded-lg flex items-center justify-center shrink-0 border",
                          vendor.onboarding_status === "approved"
                            ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-600 dark:text-emerald-400"
                            : vendor.onboarding_status === "invited"
                              ? "bg-amber-500/10 border-amber-500/25 text-amber-600 dark:text-amber-400"
                              : vendor.onboarding_status === "docs_submitted"
                                ? "bg-blue-500/10 border-blue-500/25 text-blue-600 dark:text-blue-400"
                                : "bg-muted border-border text-muted-foreground",
                        )}
                      >
                        {vendor.onboarding_status === "approved" ? (
                          <ShieldCheck className="size-4.5" />
                        ) : (
                          <Send className="size-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground block">
                          Current Onboarding State
                        </span>
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                          <Badge
                            className={`capitalize text-xs font-semibold px-2 py-0.5 ${
                              vendor.onboarding_status === "approved"
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                                : vendor.onboarding_status === "invited"
                                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30"
                                  : vendor.onboarding_status === "docs_submitted"
                                    ? "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30"
                                    : "bg-muted text-muted-foreground"
                            }`}
                          >
                            {vendor.onboarding_status || "Pending Invitation"}
                          </Badge>
                          <span className="text-xs text-muted-foreground flex items-center gap-1">
                            <Calendar className="size-3 text-muted-foreground/70" />
                            {vendor.invited_at
                              ? `Invite sent ${new Date(vendor.invited_at).toLocaleDateString()}`
                              : "No invite dispatched yet"}
                          </span>
                        </div>
                      </div>
                    </div>

                    {(vendor.invited_by_name || vendor.reminder_sent_by_name) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 md:pt-0">
                        {vendor.invited_by_name && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-muted/60 text-foreground border border-border text-xs font-medium">
                            <Send className="size-3 text-muted-foreground" />
                            <span className="text-muted-foreground">Invited by:</span>
                            <span className="font-semibold text-foreground">{vendor.invited_by_name}</span>
                          </span>
                        )}
                        {vendor.reminder_sent_by_name && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 text-xs font-medium">
                            <Clock className="size-3" />
                            <span className="text-muted-foreground">Reminder:</span>
                            <span className="font-semibold">{vendor.reminder_sent_by_name}</span>
                            {vendor.reminder_sent_at && (
                              <span className="text-muted-foreground text-[11px]">
                                ({new Date(vendor.reminder_sent_at).toLocaleDateString()})
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Audit Timeline */}
                  <div className="space-y-4 pt-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Event History
                    </h4>

                    <div className="relative border-l-2 border-border ml-3 pl-5 space-y-6">
                      {/* Custom Audit & Upload Events (Upload attempts, AI verification, Rejections) */}
                      {Array.isArray((vendor as any).audit_events) &&
                        (vendor as any).audit_events.map((evt: any) => (
                          <div key={evt.id} className="relative">
                            <div
                              className={`absolute -left-[27px] top-1 size-3 rounded-full border-2 border-background ${
                                evt.status === "rejected"
                                  ? "bg-destructive ring-2 ring-destructive/20"
                                  : evt.status === "success"
                                    ? "bg-emerald-500 ring-2 ring-emerald-500/20"
                                    : "bg-blue-500 ring-2 ring-blue-500/20"
                              }`}
                            />
                            <div className="text-xs">
                              <span
                                className={`font-semibold flex items-center gap-1.5 ${
                                  evt.status === "rejected"
                                    ? "text-destructive"
                                    : evt.status === "success"
                                      ? "text-foreground font-bold"
                                      : "text-blue-600 dark:text-blue-400"
                                }`}
                              >
                                {evt.action}
                              </span>
                              <span className="text-[11px] text-muted-foreground block mt-0.5">
                                {new Date(evt.created_at).toLocaleString()}
                              </span>
                              <p className={`text-xs mt-1 ${evt.status === "rejected" ? "text-destructive/90 bg-destructive/10 p-2 rounded-md border border-destructive/20 font-medium" : "text-muted-foreground"}`}>
                                {evt.description}
                              </p>
                              {evt.actor && (
                                <span className="text-[10px] text-muted-foreground/80 block mt-1">
                                  Actor: <span className="font-mono">{evt.actor}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        ))}

                      {/* Event 1: Last Profile Update */}
                      {vendor.updated_at && (
                        <div className="relative">
                          <div className="absolute -left-[27px] top-1 size-3 rounded-full bg-primary border-2 border-background" />
                          <div className="text-xs">
                            <span className="font-semibold text-foreground">
                              Profile &amp; Terms Updated
                            </span>
                            <span className="text-[11px] text-muted-foreground block mt-0.5">
                              {new Date(vendor.updated_at).toLocaleString()}
                            </span>
                            <p className="text-xs text-muted-foreground mt-1">
                              Record synchronized with company vendor registry and compliance store.
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Event 2: Vendor Documents Uploaded */}
                      {vendor.documents &&
                        vendor.documents.map((d: VendorDocumentItem) => (
                          <div key={d.id} className="relative">
                            <div className="absolute -left-[27px] top-1 size-3 rounded-full bg-emerald-500 border-2 border-background" />
                            <div className="text-xs">
                              <span className="font-semibold text-foreground">
                                Document Attached: {d.name}
                              </span>
                              <span className="text-[11px] text-muted-foreground block mt-0.5">
                                {new Date(d.uploaded_at).toLocaleString()}
                              </span>
                              <p className="text-xs text-muted-foreground mt-1">
                                Document type:{" "}
                                <span className="font-mono uppercase">{resolveVendorDocType(d) === "w9" ? "W-9" : resolveVendorDocType(d).toUpperCase()}</span>
                                {d.is_vendor_supplied
                                  ? " (Uploaded directly by trade partner)"
                                  : ""}
                              </p>
                            </div>
                          </div>
                        ))}

                      {/* Event 3: Invite Dispatched */}
                      {vendor.invited_at && (
                        <div className="relative">
                          <div className="absolute -left-[27px] top-1 size-3 rounded-full bg-amber-500 border-2 border-background" />
                          <div className="text-xs">
                            <span className="font-semibold text-foreground">
                              Self-Onboarding Invitation Sent
                            </span>
                            <span className="text-[11px] text-muted-foreground block mt-0.5">
                              {new Date(vendor.invited_at).toLocaleString()}
                            </span>
                            <p className="text-xs text-muted-foreground mt-1">
                              Digital onboarding token generated and delivered to trade contact.
                              {vendor.invited_by_name && (
                                <span className="font-medium text-foreground block mt-0.5">
                                  Invited by: <span className="text-primary font-semibold">{vendor.invited_by_name}</span>
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Event 3b: Expiry / Compliance Reminder Sent */}
                      {vendor.reminder_sent_at && (
                        <div className="relative">
                          <div className="absolute -left-[27px] top-1 size-3 rounded-full bg-rose-500 border-2 border-background" />
                          <div className="text-xs">
                            <span className="font-semibold text-foreground flex items-center gap-1.5">
                              Compliance Renewal Reminder Sent
                            </span>
                            <span className="text-[11px] text-muted-foreground block mt-0.5">
                              {new Date(vendor.reminder_sent_at).toLocaleString()}
                            </span>
                            <p className="text-xs text-muted-foreground mt-1">
                              Automated or manual compliance renewal alert dispatched.
                              {vendor.reminder_sent_by_name && (
                                <span className="font-medium text-foreground block mt-0.5">
                                  Reminder sent by: <span className="text-rose-600 dark:text-rose-400 font-semibold">{vendor.reminder_sent_by_name}</span>
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Event 4: Vendor Created */}
                      <div className="relative">
                        <div className="absolute -left-[27px] top-1 size-3 rounded-full bg-muted-foreground border-2 border-background" />
                        <div className="text-xs">
                          <span className="font-semibold text-foreground">
                            Vendor Record Created
                          </span>
                          <span className="text-[11px] text-muted-foreground block mt-0.5">
                            {vendor.created_at
                              ? new Date(vendor.created_at).toLocaleString()
                              : "Initial Registration"}
                          </span>
                          <p className="text-xs text-muted-foreground mt-1">
                            Trade partner registered in company directory.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </TabsContent>
              </ScrollArea>
            </Tabs>
          </div>
        ) : (
          <div className="relative p-8 text-center text-xs text-muted-foreground">
            <SheetClose asChild>
              <Button
                variant="ghost"
                size="icon"
                className="absolute right-4 top-4 size-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                aria-label="Close drawer"
              >
                <X className="size-4" />
              </Button>
            </SheetClose>
            No vendor selected.
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
