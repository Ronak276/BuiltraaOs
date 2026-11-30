import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect, useRef, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ShieldCheck,
  Building2,
  FileText,
  Upload,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Sparkles,
  Phone,
  Mail,
  MapPin,
  ExternalLink,
  ChevronRight,
  HardHat,
  FolderGit2,
  Check,
  AlertCircle,
  FileCheck,
  Loader2,
  ArrowRight,
  KeyRound,
  Lock,
  Eye,
  EyeOff,
  ChevronDown,
  LogOut,
  User,
  Settings,
  Shield,
  Briefcase,
  DollarSign,
  Receipt,
  CreditCard,
  Edit3,
  Save,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { BrandLogo } from "@/components/brand-logo";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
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
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import {
  VendorOnboardingRecord,
  evaluateVendorCompliance,
  VendorDocumentItem,
  getExpiryStatus,
} from "@/lib/vendor-onboarding";
import { useVendorAssignments, useVendorBills, type VendorBillItem } from "@/hooks/use-vendor-detail";

export const Route = createFileRoute("/vendor-onboard/$token")({
  head: () => ({
    meta: [
      { title: "Builtraa — Vendor Self-Onboarding & Compliance" },
      {
        name: "description",
        content:
          "Upload your W-9, Certificate of Insurance, and contractor license to become an approved trade partner.",
      },
    ],
  }),
  component: VendorOnboardingPage,
});

function VendorOnboardingPage() {
  const { token } = Route.useParams();

  // Load record from API / server
  const {
    data: onboardData,
    isLoading,
    error,
    refetch,
  } = useQuery<{ record: VendorOnboardingRecord; isAlreadyRegistered: boolean }>({
    queryKey: ["vendor-onboard", token],
    queryFn: async () => {
      const res = await fetch(`/api/vendor-onboard?token=${encodeURIComponent(token)}`);
      if (!res.ok) {
        throw new Error("Unable to load invitation session. The link may have expired.");
      }
      const json = await res.json();
      return {
        record: json.record,
        isAlreadyRegistered: Boolean(json.isAlreadyRegistered),
      };
    },
    retry: 1,
  });

  const recordData = onboardData?.record;
  const isAlreadyRegistered = onboardData?.isAlreadyRegistered ?? false;

  // Form states
  const [formData, setFormData] = useState<Partial<VendorOnboardingRecord>>({});
  const [password, setPassword] = useState("");
  const [accountCreated, setAccountCreated] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadingDocType, setUploadingDocType] = useState<string | null>(null);
  const [uploadErrors, setUploadErrors] = useState<Partial<Record<"w9" | "coi" | "license", string>>>({});
  // VM-08: Editable Carrier and Policy Number in Portal
  const [editingCoiFields, setEditingCoiFields] = useState(false);
  const [editedCarrier, setEditedCarrier] = useState("");
  const [editedPolicyNumber, setEditedPolicyNumber] = useState("");
  const [uploadReviews, setUploadReviews] = useState<
    Partial<
      Record<
        "w9" | "coi" | "license",
        {
          accepted: boolean;
          confidence?: number | null;
          policyNumber?: string | null;
          insurerName?: string | null;
          licenseNumber?: string | null;
          evidence?: string[];
          rejectionReason?: string | null;
          rejectionCodes?: string[];
        }
      >
    >
  >({});
  const [submittedSuccess, setSubmittedSuccess] = useState(false);

  // Live vendor assignments (queries database + synchronized task scopes)
  const { data: assignments } = useVendorAssignments(
    recordData?.vendor_id,
    recordData?.vendor_name || (recordData as any)?.name,
  );

  // Live vendor bills and invoices (estimate bills + orders)
  const { data: billsData, isLoading: isLoadingBills } = useVendorBills(
    recordData?.vendor_id,
    recordData?.vendor_name || (recordData as any)?.name,
  );
  const [portalInvoiceFilter, setPortalInvoiceFilter] = useState<"all" | "paid" | "unpaid">("all");

  const displayedProjects = useMemo(() => {
    const list: Array<{ id: string; name: string; address?: string; trade_scope?: string }> = [];
    const seenIds = new Set<string>();

    // 1. Directly from recordData / formData (server invite & DB liveContext)
    const rawList = formData.assigned_projects || recordData?.assigned_projects || [];
    for (const p of rawList) {
      if (p && !seenIds.has(p.id)) {
        seenIds.add(p.id);
        list.push(p);
      }
    }

    // 2. Schedule tasks from useVendorAssignments (live DB + local storage sync)
    if (assignments?.scheduleTasks && assignments.scheduleTasks.length > 0) {
      for (const t of assignments.scheduleTasks) {
        if (!seenIds.has(t.id)) {
          seenIds.add(t.id);
          const taskScope = t.amount ? `${t.name} ($${t.amount.toLocaleString()})` : t.name;
          list.push({
            id: t.id,
            name: t.deal_address || t.schedule_title || "Assigned Project",
            address: t.deal_address || undefined,
            trade_scope: taskScope,
          });
        }
      }
    }

    // 3. Estimate items from useVendorAssignments
    if (assignments?.estimateItems && assignments.estimateItems.length > 0) {
      for (const it of assignments.estimateItems) {
        if (!seenIds.has(it.id)) {
          seenIds.add(it.id);
          const itemScope = it.total_amount
            ? `${it.description} ($${it.total_amount.toLocaleString()})`
            : it.description;
          list.push({
            id: it.id,
            name: it.deal_address || it.estimate_name || "Assigned Project",
            address: it.deal_address || undefined,
            trade_scope: itemScope,
          });
        }
      }
    }

    return list;
  }, [formData.assigned_projects, recordData?.assigned_projects, assignments]);

  // File input refs
  const w9InputRef = useRef<HTMLInputElement>(null);
  const coiInputRef = useRef<HTMLInputElement>(null);
  const licenseInputRef = useRef<HTMLInputElement>(null);

  // Step 1: Vendor Account Signup Gate
  // isSessionChecked: true once we've confirmed Supabase session status on mount
  const [isSignUpStep, setIsSignUpStep] = useState(true);
  const [isSessionChecked, setIsSessionChecked] = useState(false);
  const [hasActiveSession, setHasActiveSession] = useState(false);

  // Check Supabase session on mount — gate login based on REAL session, not just status
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      const active = !!data.session;
      setHasActiveSession(active);
      setIsSessionChecked(true);
      if (!active) {
        // No session — always show login gate regardless of onboarding_status
        setIsSignUpStep(true);
      }
    });

    // Listen for auth changes (e.g. signout from another tab)
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const active = !!session;
      setHasActiveSession(active);
      if (!active) {
        setIsSignUpStep(true);
      }
    });

    return () => listener.subscription.unsubscribe();
  }, []);
  const [authMode, setAuthMode] = useState<"signup" | "login" | "reset">("signup");
  const [signupPassword, setSignupPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Profile Edit States & Handlers
  const [activeProfileTab, setActiveProfileTab] = useState<string>("contact");
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileDraft, setProfileDraft] = useState({
    vendor_name: "",
    trade_category: "",
    contact_name: "",
    email: "",
    phone: "",
    address: "",
    city: "",
    state: "",
    zip: "",
    license_number: "",
  });

  const openProfileModal = (editMode = false) => {
    setProfileDraft({
      vendor_name: formData.vendor_name || recordData?.vendor_name || "",
      trade_category: formData.trade_category || recordData?.trade_category || "",
      contact_name: formData.contact_name || recordData?.contact_name || "",
      email: formData.email || recordData?.email || "",
      phone: formData.phone || recordData?.phone || "",
      address: formData.address || recordData?.address || "",
      city: formData.city || recordData?.city || "",
      state: formData.state || recordData?.state || "",
      zip: (formData as any).zip || (recordData as any)?.zip || "",
      license_number: formData.license_number || recordData?.license_number || "",
    });
    setActiveProfileTab("contact");
    setIsEditingProfile(editMode);
    setIsProfileModalOpen(true);
  };

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!profileDraft.vendor_name?.trim()) {
      toast.error("Business name is required.");
      return;
    }
    if (!profileDraft.email?.trim()) {
      toast.error("Official email is required.");
      return;
    }

    setIsSavingProfile(true);
    try {
      const res = await fetch("/api/vendor-onboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_profile",
          token,
          updates: {
            ...profileDraft,
            vendor_name: profileDraft.vendor_name.trim(),
            trade_category: profileDraft.trade_category.trim(),
            contact_name: profileDraft.contact_name.trim(),
            email: profileDraft.email.trim(),
            phone: profileDraft.phone.trim(),
            address: profileDraft.address.trim(),
            city: profileDraft.city.trim(),
            state: profileDraft.state.trim(),
            zip: profileDraft.zip.trim(),
            license_number: profileDraft.license_number.trim(),
          },
        }),
      });

      if (!res.ok) {
        const errJson = await res.json();
        throw new Error(errJson.error || "Failed to update vendor profile");
      }

      const json = await res.json();
      setFormData((prev) => ({
        ...prev,
        ...json.record,
      }));
      setIsEditingProfile(false);
      toast.success("Profile updated and synchronized with vendor directory!");
      refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update profile");
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await supabase.auth.signOut();

      // Immediately clear dashboard and switch to sign-in view
      setSubmittedSuccess(false);
      setIsSignUpStep(true);
      setAuthMode("login");
      setIsProfileModalOpen(false);
      toast.success("Signed out of vendor portal.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to log out");
    } finally {
      setIsLoggingOut(false);
    }
  };

  // Check URL hash for recovery tokens or expired OTPs
  useEffect(() => {
    if (typeof window !== "undefined") {
      const hash = window.location.hash || "";
      if (
        hash.includes("otp_expired") ||
        hash.includes("access_denied") ||
        hash.includes("error=")
      ) {
        window.history.replaceState(
          {},
          document.title,
          window.location.pathname + window.location.search,
        );
        setAuthMode("reset");
        toast.info("Set a new password below to access your vendor portal.");
      } else if (hash.includes("type=recovery") || hash.includes("access_token=")) {
        window.history.replaceState(
          {},
          document.title,
          window.location.pathname + window.location.search,
        );
        setAuthMode("reset");
      }
    }
  }, []);

  // Initialize form state when record loads
  useEffect(() => {
    if (recordData) {
      setFormData(recordData);
      // Hydrate persisted upload reviews from database so rejection reasons and dates survive re-login
      if ((recordData as any).upload_reviews) {
        setUploadReviews((prev) => ({
          ...prev,
          ...(recordData as any).upload_reviews,
        }));
      }
      if (isAlreadyRegistered) {
        setAuthMode((prev) => (prev === "reset" ? "reset" : "login"));
      }
      // Only bypass login gate if there IS an active Supabase session
      // Without session check, approved vendors would skip login after logout
      if (
        hasActiveSession &&
        (recordData.onboarding_status === "approved" || recordData.compliance_status === "approved")
      ) {
        setSubmittedSuccess(true);
        setIsSignUpStep(false);
      }
    }
  }, [recordData, isAlreadyRegistered, hasActiveSession]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = formData.email || recordData?.email;

    if (authMode === "reset") {
      if (signupPassword.length < 8) {
        toast.error("Password must be at least 8 characters.");
        return;
      }
      if (signupPassword !== confirmPassword) {
        toast.error("Passwords do not match.");
        return;
      }

      setIsAuthLoading(true);
      try {
        const res = await fetch("/api/vendor-onboard", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "reset-password",
            token,
            newPassword: signupPassword,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to update password.");

        if (email) {
          await supabase.auth.signInWithPassword({
            email,
            password: signupPassword,
          });
        }

        setPassword(signupPassword);
        toast.success(
          `Password updated successfully! Welcome, ${formData.vendor_name || recordData?.vendor_name}`,
        );
        setIsSignUpStep(false);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Password reset failed");
      } finally {
        setIsAuthLoading(false);
      }
      return;
    }

    if (authMode === "signup") {
      if (signupPassword.length < 8) {
        toast.error("Password must be at least 8 characters.");
        return;
      }
      if (signupPassword !== confirmPassword) {
        toast.error("Passwords do not match.");
        return;
      }

      setIsAuthLoading(true);
      try {
        if (email) {
          const { error: signErr } = await supabase.auth.signUp({
            email,
            password: signupPassword,
            options: {
              data: {
                role: "vendor",
                vendor_id: formData.vendor_id || recordData?.vendor_id,
                vendor_name: formData.vendor_name || recordData?.vendor_name,
              },
            },
          });
          if (signErr) {
            const msg = signErr.message.toLowerCase();
            if (
              msg.includes("already registered") ||
              msg.includes("already exists") ||
              msg.includes("user already")
            ) {
              setAuthMode("login");
              toast.info("You are already registered! Please sign in directly with your password.");
              return;
            } else {
              throw signErr;
            }
          }
        }
        setAccountCreated(true);
        setPassword(signupPassword);
        toast.success(
          `Account created! Welcome, ${formData.vendor_name || recordData?.vendor_name}`,
        );
        setIsSignUpStep(false);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Account setup notice");
        setIsSignUpStep(false);
      } finally {
        setIsAuthLoading(false);
      }
    } else {
      // Login mode
      setIsAuthLoading(true);
      try {
        if (email) {
          const { error: loginErr } = await supabase.auth.signInWithPassword({
            email,
            password: signupPassword,
          });
          if (loginErr) throw loginErr;
        }
        toast.success(
          `Welcome back, ${formData.vendor_name || recordData?.vendor_name}! Signed in.`,
        );
        setIsSignUpStep(false);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Login failed. Please check your password.",
        );
      } finally {
        setIsAuthLoading(false);
      }
    }
  };

  // Ask Claude to validate the document before storing or accepting it.
  const handleUploadFile = async (
    file: File,
    docType: "w9" | "coi" | "license",
    expirationDate?: string,
  ) => {
    if (!formData.vendor_id && !recordData?.vendor_id) return;
    const vendorId = formData.vendor_id || recordData!.vendor_id;
    setUploadingDocType(docType);
    setUploadErrors((prev) => ({ ...prev, [docType]: undefined }));
    try {
      const extensionMimeTypes: Record<string, string> = {
        pdf: "application/pdf",
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        png: "image/png",
        webp: "image/webp",
      };
      const supportedMimeTypes = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
      const extensionMime = extensionMimeTypes[file.name.split(".").pop()?.toLowerCase() ?? ""];
      const detectedMime = supportedMimeTypes.includes(file.type) ? file.type : extensionMime;
      if (!detectedMime || !supportedMimeTypes.includes(detectedMime)) {
        throw new Error("Upload a PDF, JPG, PNG, or WEBP document so Claude can review it.");
      }

      const uploadData = new FormData();
      uploadData.append("file", file);
      uploadData.append("vendorId", vendorId);
      uploadData.append("docType", docType);
      uploadData.append("token", token);
      const upRes = await fetch("/api/vendor-upload", { method: "POST", body: uploadData });
      const upJson = await upRes.json();
      if (!upRes.ok || !upJson.fileUrl) {
        const errorMsg = upJson.rejectionReason || upJson.error || "This document could not be verified. Please try again.";
        setUploadReviews((prev) => ({
          ...prev,
          [docType]: {
            accepted: false,
            rejectionReason: errorMsg,
            rejectionCodes: upJson.rejectionCodes || [],
            evidence: upJson.evidence || [],
          },
        }));
        throw new Error(errorMsg);
      }
      const fileUrl = upJson.fileUrl as string;
      const path = (upJson.storagePath as string) || "";
      const detectedExpirationDate = upJson.expirationDate || expirationDate || null;
      if (expirationDate) {
        setFormData((prev) => ({
          ...prev,
          ...(docType === "coi" ? { coi_expiration_date: expirationDate } : {}),
          ...(docType === "license" ? { license_expiration_date: expirationDate } : {}),
        }));
      }
      const detectedLicenseNumber: string | null = upJson.licenseNumber || null;

      const docExpiry = getExpiryStatus(detectedExpirationDate);
      const newDoc: VendorDocumentItem = {
        id: `vdoc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        name: file.name,
        doc_type: docType,
        file_url: fileUrl,
        storage_path: path,
        expiration_date: detectedExpirationDate,
        uploaded_at: new Date().toISOString(),
        is_vendor_supplied: true,
        status: docExpiry.isExpired ? "expired" : "valid",
        confidence: upJson.confidence ?? null,
        policy_number: upJson.policyNumber ?? null,
        insurer_name: upJson.insurerName ?? null,
        license_number: detectedLicenseNumber || upJson.licenseNumber || null,
        effective_date: upJson.effectiveDate ?? null,
        evidence: upJson.evidence || [],
      };

      setUploadReviews((prev) => ({
        ...prev,
        [docType]: {
          accepted: true,
          confidence: upJson.confidence,
          policyNumber: upJson.policyNumber,
          insurerName: upJson.insurerName,
          licenseNumber: upJson.licenseNumber,
          evidence: upJson.evidence || [],
        },
      }));

      setFormData((prev) => {
        const existingDocs = (prev.documents || []).filter((d) => d.doc_type !== docType);
        const updatedDocs = [...existingDocs, newDoc];

        const patch: Partial<VendorOnboardingRecord> = {
          ...prev,
          documents: updatedDocs,
        };

        if (docType === "w9") {
          patch.w9_url = fileUrl;
          patch.w9_name = file.name;
          patch.w9_is_vendor_supplied = true;
        } else if (docType === "coi") {
          patch.coi_url = fileUrl;
          patch.coi_name = file.name;
          patch.coi_is_vendor_supplied = true;
          if (detectedExpirationDate) patch.coi_expiration_date = detectedExpirationDate;
        } else if (docType === "license") {
          patch.license_url = fileUrl;
          patch.license_name = file.name;
          patch.license_is_vendor_supplied = true;
          if (detectedExpirationDate) patch.license_expiration_date = detectedExpirationDate;
          if (detectedLicenseNumber && !prev.license_number)
            patch.license_number = detectedLicenseNumber;
        }

        return patch;
      });

      if (upJson.documentStatus === "expired") {
        toast.warning("Expired COI saved. Upload a current certificate to renew coverage.");
      } else {
        toast.success(`Uploaded ${file.name} as a verified vendor credential`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to verify document";
      setUploadErrors((prev) => ({ ...prev, [docType]: message }));
      const shortMsg = message.split(".")[0].replace(/^Document not accepted:\s*/i, "").trim() + ".";
      toast.error(shortMsg || "Document not accepted.");
    } finally {
      setUploadingDocType(null);
    }
  };

  // Live compliance evaluation (DB16)
  const complianceEval = evaluateVendorCompliance(formData);

  // Submit handler
  const handleSubmitOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/vendor-onboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          updates: {
            ...formData,
            onboarding_status: complianceEval.isApproved ? "approved" : "docs_submitted",
            compliance_status: complianceEval.complianceStatus,
          },
        }),
      });

      if (!res.ok) {
        const errJson = await res.json();
        throw new Error(errJson.error || "Failed to submit onboarding credentials");
      }

      const json = await res.json();
      setFormData(json.record);
      setSubmittedSuccess(true);

      if (json.isApproved) {
        toast.success("🎉 Verification Approved! You are now an active approved trade partner.");
      } else {
        toast.info("Credentials submitted! Some mandatory items are still pending verification.");
      }

      // Create permanent Supabase Auth account if password was specified
      const emailToRegister = formData.email || recordData?.email;
      if (password && password.length >= 8 && emailToRegister) {
        try {
          const { error: signUpError } = await supabase.auth.signUp({
            email: emailToRegister,
            password,
            options: {
              data: {
                role: "vendor",
                vendor_id: formData.vendor_id || recordData?.vendor_id,
                vendor_name: formData.vendor_name || recordData?.vendor_name,
              },
            },
          });
          if (!signUpError) {
            setAccountCreated(true);
            toast.success(
              "🔐 Vendor account created! You can now log in anytime to maintain your credentials.",
            );
          }
        } catch (authErr) {
          console.warn("[Vendor Auth Setup Notice]:", authErr);
        }
      }

      refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading || !isSessionChecked) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-6">
        <Loader2 className="size-10 text-primary animate-spin mb-4" />
        <p className="text-sm font-medium text-muted-foreground">
          Loading vendor onboarding portal…
        </p>
      </div>
    );
  }

  if (error || !recordData) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md w-full p-8 rounded-2xl bg-card border border-border shadow-xl space-y-5">
          <div className="flex justify-center mb-2">
            <BrandLogo height={36} />
          </div>
          <div className="size-14 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
            <AlertCircle className="size-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              Invitation Expired or Inactive
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              This onboarding link is no longer valid or this vendor profile has been removed by the company administrator.
            </p>
          </div>
          <div className="pt-2">
            <Button
              variant="outline"
              className="w-full text-xs font-medium"
              onClick={() => {
                window.location.href = "/";
              }}
            >
              Return to Builtraa Home
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Step 1: Vendor Account Signup Gate
  if (isSignUpStep && !submittedSuccess) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-foreground flex flex-col items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full bg-card border border-border rounded-2xl shadow-xl p-6 sm:p-8 space-y-6">
          {/* Brand header */}
          <div className="flex items-center gap-3 pb-4 border-b border-border">
            <BrandLogo height={38} className="shrink-0" />
            <div>
              <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-primary">
                Builtraa Network · Trade Partner Registration
              </div>
              <h2 className="text-xs font-semibold text-muted-foreground truncate">
                Invited by {recordData?.company_name || "General Contractor"}
              </h2>
            </div>
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl font-bold tracking-tight">
              {authMode === "signup"
                ? "Create Vendor Account"
                : authMode === "reset"
                  ? "Reset Your Password"
                  : "Sign In to Vendor Portal"}
            </h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {authMode === "signup"
                ? `Set up your password for ${recordData.vendor_name} to access your private portal, upload compliance documents, and view assigned projects.`
                : authMode === "reset"
                  ? `Set a new password for ${recordData.vendor_name} to sign in directly.`
                  : `Enter your password to sign in and access your vendor portal.`}
            </p>
          </div>

          {authMode === "login" && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-primary/10 border border-primary/20 text-xs text-foreground">
              <KeyRound className="size-4 shrink-0 text-primary mt-0.5" />
              <div>
                <p className="font-semibold text-primary">Already Registered Account</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  You are already registered with this email. Please enter your password to sign in
                  directly.
                </p>
              </div>
            </div>
          )}

          {authMode === "reset" && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-800 dark:text-amber-200">
              <KeyRound className="size-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div>
                <p className="font-semibold">Reset Your Password</p>
                <p className="text-[11px] opacity-90 mt-0.5">
                  Enter your new password below. You'll be signed in immediately to manage your
                  documents.
                </p>
              </div>
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Trade Company</Label>
              <div className="relative">
                <Building2 className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  disabled
                  value={recordData.vendor_name}
                  className="pl-9 text-xs bg-muted/40 font-medium"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Email Address</Label>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/25">
                  <CheckCircle2 className="size-3 text-emerald-500" /> Verified via Invite
                </span>
              </div>
              <div className="relative">
                <Mail className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  disabled
                  value={recordData.email}
                  className="pl-9 text-xs bg-muted/40 font-medium border-emerald-500/30"
                />
              </div>
              <p className="text-[10px] text-muted-foreground">
                Email ownership confirmed via one-time secure onboarding invite dispatch.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="auth_pass" className="text-xs font-semibold">
                  {authMode === "signup"
                    ? "Create Password *"
                    : authMode === "reset"
                      ? "New Password *"
                      : "Password *"}
                </Label>
                {authMode === "login" && (
                  <button
                    type="button"
                    onClick={() => {
                      setSignupPassword("");
                      setConfirmPassword("");
                      setAuthMode("reset");
                    }}
                    className="text-[11px] text-primary hover:underline font-medium"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="auth_pass"
                  type={showPassword ? "text" : "password"}
                  required
                  placeholder="Min 6 characters"
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                  className="pl-9 pr-10 text-xs"
                  autoFocus
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded transition-colors focus:outline-none"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            {authMode !== "login" && (
              <div className="space-y-1.5">
                <Label htmlFor="auth_confirm_pass" className="text-xs font-semibold">
                  {authMode === "reset" ? "Confirm New Password *" : "Confirm Password *"}
                </Label>
                <div className="relative">
                  <Lock className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="auth_confirm_pass"
                    type={showConfirmPassword ? "text" : "password"}
                    required
                    placeholder="Re-enter password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="pl-9 pr-10 text-xs"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded transition-colors focus:outline-none"
                    aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </button>
                </div>
              </div>
            )}

            <Button
              type="submit"
              disabled={isAuthLoading}
              className="w-full gap-2 font-bold min-h-[44px] shadow-sm mt-2"
            >
              {isAuthLoading ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>{authMode === "reset" ? "Saving new password…" : "Please wait…"}</span>
                </>
              ) : (
                <>
                  <span>
                    {authMode === "signup"
                      ? "Create Account & Continue"
                      : authMode === "reset"
                        ? "Save New Password & Sign In"
                        : "Sign In & Access Portal"}
                  </span>
                  <ArrowRight className="size-4" />
                </>
              )}
            </Button>
          </form>

          <div className="pt-2 border-t border-border flex flex-col items-center justify-center gap-2 text-center text-xs text-muted-foreground">
            {authMode === "reset" ? (
              <p>
                Remember your password?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setSignupPassword("");
                    setConfirmPassword("");
                    setAuthMode("login");
                  }}
                  className="text-primary font-semibold hover:underline"
                >
                  Back to Sign In
                </button>
              </p>
            ) : authMode === "signup" ? (
              <p>
                Already set up an account?{" "}
                <button
                  type="button"
                  onClick={() => setAuthMode("login")}
                  className="text-primary font-semibold hover:underline"
                >
                  Sign In
                </button>
              </p>
            ) : (
              <p>
                {!isAlreadyRegistered ? (
                  <>
                    Need to create a new account?{" "}
                    <button
                      type="button"
                      onClick={() => setAuthMode("signup")}
                      className="text-primary font-semibold hover:underline"
                    >
                      Sign Up
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSignupPassword("");
                      setConfirmPassword("");
                      setAuthMode("reset");
                    }}
                    className="text-primary font-semibold hover:underline"
                  >
                    Need to reset your password? Click here
                  </button>
                )}
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50/80 dark:bg-slate-950 text-foreground flex flex-col">
      {/* 1. Full-Width Sticky Top Navigation Bar */}
      <header className="sticky top-0 z-40 w-full border-b border-border/80 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 shadow-xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3.5 min-w-0">
            <BrandLogo height={28} className="shrink-0 sm:hidden" />
            <BrandLogo height={36} className="shrink-0 hidden sm:block" />
            <div className="h-5 w-px bg-border/80 hidden md:block" />
            <div className="min-w-0 hidden md:block">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-primary truncate">
                  Trade Partner Portal
                </span>
                <span className="text-muted-foreground/60">•</span>
                <span className="text-xs font-semibold text-foreground truncate">
                  {recordData?.company_name || "General Contractor"}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {complianceEval.isApproved ? (
              <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 gap-1 sm:gap-1.5 py-0.5 sm:py-1 px-1.5 sm:px-3 text-[10px] sm:text-xs font-semibold whitespace-nowrap shadow-xs">
                <CheckCircle2 className="size-3 sm:size-3.5 text-emerald-500 shrink-0" />
                <span className="hidden sm:inline">Approved</span>
                <span className="sm:hidden">Approved</span>
              </Badge>
            ) : complianceEval.complianceStatus === "action_required" ? (
              <Badge className="bg-destructive/15 text-destructive border-destructive/30 gap-1 sm:gap-1.5 py-0.5 sm:py-1 px-1.5 sm:px-3 text-[10px] sm:text-xs font-semibold whitespace-nowrap shadow-xs">
                <AlertTriangle className="size-3 sm:size-3.5 shrink-0" />
                <span className="hidden sm:inline">
                  Action Required (
                  {complianceEval.expired.length > 0
                    ? complianceEval.expired.map((e) => e.replace(/ on .*/, "")).join(", ")
                    : "Expired Documents"}
                  )
                </span>
                <span className="sm:hidden">Action Required</span>
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 gap-1 sm:gap-1.5 py-0.5 sm:py-1 px-1.5 sm:px-3 text-[10px] sm:text-xs font-semibold whitespace-nowrap shadow-xs"
              >
                <Clock className="size-3 sm:size-3.5 text-amber-500 shrink-0" />
                <span className="hidden sm:inline">Verification Pending</span>
                <span className="sm:hidden">Pending</span>
              </Badge>
            )}

            {/* Profile Menu Trigger */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex items-center gap-1.5 sm:gap-2 py-1 pl-1 sm:pl-1.5 pr-1.5 sm:pr-2.5 rounded-full bg-muted/70 hover:bg-muted border border-border/80 shadow-xs transition-colors text-left focus:outline-none focus:ring-2 focus:ring-primary/20 shrink-0 cursor-pointer"
                >
                  <div className="size-6 sm:size-7 rounded-full bg-primary/20 text-primary font-bold text-[10px] sm:text-xs flex items-center justify-center border border-primary/30 shrink-0">
                    {(formData.vendor_name || recordData?.vendor_name || "V")
                      .split(" ")
                      .map((n: string) => n[0])
                      .slice(0, 2)
                      .join("")
                      .toUpperCase()}
                  </div>
                  <span className="text-xs font-semibold max-w-[120px] truncate hidden sm:inline-block">
                    {formData.vendor_name || recordData?.vendor_name}
                  </span>
                  <ChevronDown className="size-3 text-muted-foreground hidden sm:block" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-64 p-2 shadow-xl border border-border rounded-xl"
              >
                <div className="p-2 border-b border-border mb-1">
                  <div className="flex items-center gap-2.5 mb-1.5">
                    <div className="size-8 rounded-full bg-primary/20 text-primary font-bold text-xs flex items-center justify-center border border-primary/30 shrink-0">
                      {(formData.vendor_name || recordData?.vendor_name || "V")
                        .split(" ")
                        .map((n: string) => n[0])
                        .slice(0, 2)
                        .join("")
                        .toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">
                        {formData.vendor_name || recordData?.vendor_name}
                      </p>
                      <p className="text-[10px] text-muted-foreground truncate">
                        {formData.email || recordData?.email}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="secondary" className="text-[10px] py-0 px-2 font-mono">
                      Trade Partner
                    </Badge>
                    <Badge
                      variant="outline"
                      className="text-[10px] py-0 px-2 font-mono text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10"
                    >
                      External Portal
                    </Badge>
                  </div>
                </div>

                <DropdownMenuItem
                  onClick={() => setIsProfileModalOpen(true)}
                  className="cursor-pointer gap-2 text-xs py-2 rounded-lg"
                >
                  <User className="size-4 text-muted-foreground" />
                  <span>Trade Partner Profile</span>
                </DropdownMenuItem>

                <DropdownMenuItem
                  onClick={() => {
                    setIsSignUpStep(true);
                    setAuthMode("reset");
                  }}
                  className="cursor-pointer gap-2 text-xs py-2 rounded-lg"
                >
                  <KeyRound className="size-4 text-muted-foreground" />
                  <span>Change Password</span>
                </DropdownMenuItem>

                <DropdownMenuSeparator className="my-1" />

                <DropdownMenuItem
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                  className="cursor-pointer gap-2 text-xs py-2 rounded-lg text-destructive focus:text-destructive focus:bg-destructive/10"
                >
                  <LogOut className="size-4" />
                  <span>Log Out of Portal</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Quick Logout Button (hidden on mobile, in dropdown instead) */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="size-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-full shrink-0 hidden sm:inline-flex"
              title="Log out of portal"
            >
              <LogOut className="size-3.5" />
            </Button>
          </div>
        </div>
      </header>

      {/* 2. Main Portal Body Container */}
      <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8 w-full flex-1 space-y-4 sm:space-y-6">
        {/* Hero Welcome & Onboarding Stepper Banner */}
        <div className="p-4 sm:p-7 rounded-2xl bg-gradient-to-br from-card via-card to-primary/5 border border-border shadow-sm space-y-4 sm:space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge
                  variant="outline"
                  className="text-[10px] sm:text-[11px] font-mono tracking-wider text-primary border-primary/30 bg-primary/10 gap-1.5 py-0.5"
                >
                  <Sparkles className="size-3 text-primary shrink-0" /> Vendor Onboarding Portal
                </Badge>
                <span className="text-[11px] sm:text-xs text-muted-foreground font-mono">
                  Mandatory Compliance Standard
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl md:text-3xl font-bold font-display tracking-tight text-foreground break-words">
                Welcome, {formData.vendor_name || recordData?.vendor_name}!
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground max-w-2xl leading-relaxed">
                Complete your company verification for{" "}
                <strong className="text-foreground">
                  {recordData?.company_name || "Apex Construction"}
                </strong>
                . Your submitted credentials automatically synchronize to project work orders and
                cash-flow schedules.
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0 self-start md:self-auto w-full sm:w-auto">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsProfileModalOpen(true)}
                className="gap-2 text-xs h-9 bg-background/80 hover:bg-background border-border shadow-2xs cursor-pointer w-full sm:w-auto justify-center"
              >
                <User className="size-3.5 text-primary" />
                <span>View Full Profile</span>
              </Button>
            </div>
          </div>

          {/* Visual 4-Stage Stepper */}
          <div className="pt-3 sm:pt-4 border-t border-border/80">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
              <div className="p-2 sm:p-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 flex items-center gap-2 sm:gap-2.5 min-w-0">
                <div className="size-5 sm:size-6 rounded-full bg-emerald-500 text-white flex items-center justify-center text-xs font-bold shrink-0">
                  <Check className="size-2.5 sm:size-3" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-[9px] sm:text-[10px] font-mono uppercase tracking-wider text-emerald-700 dark:text-emerald-400 block font-semibold truncate">
                    Step 1
                  </span>
                  <span className="text-[11px] sm:text-xs font-bold text-foreground truncate block">
                    <span className="sm:hidden">Account</span>
                    <span className="hidden sm:inline">Account Verified</span>
                  </span>
                </div>
              </div>

              <div className="p-2 sm:p-2.5 rounded-xl border border-primary/30 bg-primary/10 flex items-center gap-2 sm:gap-2.5 min-w-0">
                <div className="size-5 sm:size-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-xs font-bold shrink-0">
                  2
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-[9px] sm:text-[10px] font-mono uppercase tracking-wider text-primary block font-semibold truncate">
                    Step 2
                  </span>
                  <span className="text-[11px] sm:text-xs font-bold text-foreground truncate block">
                    <span className="sm:hidden">Company</span>
                    <span className="hidden sm:inline">Company Details</span>
                  </span>
                </div>
              </div>

              <div
                className={`p-2 sm:p-2.5 rounded-xl border flex items-center gap-2 sm:gap-2.5 min-w-0 ${complianceEval.isApproved
                    ? "border-emerald-500/30 bg-emerald-500/10"
                    : "border-border bg-card"
                  }`}
              >
                <div
                  className={`size-5 sm:size-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${complianceEval.isApproved
                      ? "bg-emerald-500 text-white"
                      : "bg-muted text-muted-foreground"
                    }`}
                >
                  {complianceEval.isApproved ? <Check className="size-2.5 sm:size-3" /> : "3"}
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-[9px] sm:text-[10px] font-mono uppercase tracking-wider text-muted-foreground block font-semibold truncate">
                    Step 3
                  </span>
                  <span className="text-[11px] sm:text-xs font-bold text-foreground truncate block">
                    Docs ({3 - complianceEval.missing.length}/3)
                  </span>
                </div>
              </div>

              <div
                className={`p-2 sm:p-2.5 rounded-xl border flex items-center gap-2 sm:gap-2.5 min-w-0 ${complianceEval.isApproved
                    ? "border-emerald-500/30 bg-emerald-500/10"
                    : "border-border bg-card"
                  }`}
              >
                <div
                  className={`size-5 sm:size-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${complianceEval.isApproved
                      ? "bg-emerald-500 text-white"
                      : "bg-muted text-muted-foreground"
                    }`}
                >
                  {complianceEval.isApproved ? <Check className="size-2.5 sm:size-3" /> : "4"}
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-[9px] sm:text-[10px] font-mono uppercase tracking-wider text-muted-foreground block font-semibold truncate">
                    Step 4
                  </span>
                  <span className="text-[11px] sm:text-xs font-bold text-foreground truncate block">
                    <span className="sm:hidden">{complianceEval.isApproved ? "Approved" : "Review"}</span>
                    <span className="hidden sm:inline">
                      {complianceEval.isApproved ? "Work Ready" : "Awaiting Review"}
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Success Banner if already fully approved */}
        {submittedSuccess && complianceEval.isApproved && (
          <div className="p-4 sm:p-5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-950 dark:text-emerald-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 shadow-xs">
            <div className="flex items-start sm:items-center gap-3 sm:gap-4 min-w-0">
              <div className="size-10 sm:size-11 rounded-xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                <ShieldCheck className="size-5 sm:size-6" />
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-sm sm:text-base text-emerald-800 dark:text-emerald-300 break-words">
                  Approved Trade Partner Status Active
                </h3>
                <p className="text-xs text-emerald-700/80 dark:text-emerald-400/80 mt-0.5 leading-relaxed">
                  All mandatory compliance items (W-9 and active COI) are
                  verified. Your vendor record is approved for dispatch.
                </p>
              </div>
            </div>
            <Badge className="bg-emerald-600 text-white shrink-0 py-1 px-3 text-xs self-start sm:self-auto">
              Status: Verified
            </Badge>
          </div>
        )}

        {/* 3. Responsive 2-Column Portal Dashboard Form */}
        <form
          onSubmit={handleSubmitOnboarding}
          className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
        >
          {/* LEFT COLUMN: Main Form Workflow (lg:col-span-8) */}
          <div className="lg:col-span-8 space-y-6">
            {/* Section 1: Trade & Company Identity */}
            <div className="p-4 sm:p-6 rounded-2xl bg-card border border-border shadow-xs space-y-5 sm:space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-border">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold text-sm shrink-0">
                    1
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm sm:text-base text-foreground truncate sm:whitespace-normal">
                      Trade Partner &amp; Company Details
                    </h3>
                    <p className="text-[11px] sm:text-xs text-muted-foreground">
                      Confirm your company identity and legal registration details
                    </p>
                  </div>
                </div>
                <Badge variant="secondary" className="text-[10px] font-mono self-start sm:self-auto shrink-0">
                  Identity &amp; License
                </Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="vendor_name" className="text-xs font-semibold">
                    Legal Company Name *
                  </Label>
                  <Input
                    id="vendor_name"
                    value={formData.vendor_name || ""}
                    onChange={(e) => setFormData({ ...formData, vendor_name: e.target.value })}
                    placeholder="e.g. Apex Electrical Services LLC"
                    required
                    className="h-9.5 text-xs bg-background"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="trade_category" className="text-xs font-semibold">
                    Primary Trade / Specialty *
                  </Label>
                  <Input
                    id="trade_category"
                    value={formData.trade_category || ""}
                    onChange={(e) => setFormData({ ...formData, trade_category: e.target.value })}
                    placeholder="e.g. Electrical, Plumbing, Drywall"
                    required
                    className="h-9.5 text-xs bg-background"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="contact_name" className="text-xs font-semibold">
                    Primary Contact Person
                  </Label>
                  <Input
                    id="contact_name"
                    value={formData.contact_name || ""}
                    onChange={(e) => setFormData({ ...formData, contact_name: e.target.value })}
                    placeholder="e.g. John Doe"
                    className="h-9.5 text-xs bg-background"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-xs font-semibold">
                    Official Business Email *
                  </Label>
                  <Input
                    id="email"
                    type="email"
                    value={formData.email || ""}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="vendor@company.com"
                    required
                    className="h-9.5 text-xs bg-background"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="phone" className="text-xs font-semibold">
                    Direct Phone Number
                  </Label>
                  <Input
                    id="phone"
                    value={formData.phone || ""}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="(555) 123-4567"
                    className="h-9.5 text-xs bg-background"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="license_number"
                    className="text-xs font-semibold flex items-center justify-between"
                  >
                    <span>Contractor License # *</span>
                    <span className="text-[10px] text-primary font-mono font-normal">
                      Mandatory Requirement
                    </span>
                  </Label>
                  <Input
                    id="license_number"
                    value={formData.license_number || ""}
                    onChange={(e) => setFormData({ ...formData, license_number: e.target.value })}
                    placeholder="e.g. CGC-1528491"
                    required
                    className="h-9.5 text-xs bg-background font-mono"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="address" className="text-xs font-semibold">
                    Business Physical Address
                  </Label>
                  <Input
                    id="address"
                    value={formData.address || ""}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    placeholder="Street address, City, State ZIP"
                    className="h-9.5 text-xs bg-background"
                  />
                </div>

                {/* Password Setup for Permanent Account (if guest/not registered yet) */}
                {!isAlreadyRegistered && !accountCreated && (
                  <div className="space-y-1.5 sm:col-span-2 pt-2 border-t border-border/50">
                    <Label
                      htmlFor="account_password"
                      className="text-xs font-semibold flex items-center justify-between"
                    >
                      <span className="flex items-center gap-1.5">
                        <KeyRound className="size-3.5 text-primary" /> Create Portal Password
                        (Optional)
                      </span>
                      <span className="text-[10px] text-muted-foreground font-normal">
                        Save password to log back in anytime to update expired insurance
                      </span>
                    </Label>
                    <Input
                      id="account_password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Set a password (min 6 characters) to save your permanent account"
                      autoComplete="new-password"
                      className="h-9.5 text-xs bg-background"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Section 2: Mandatory Compliance Documents (DB16) */}
            <div className="p-4 sm:p-6 rounded-2xl bg-card border border-border shadow-xs space-y-5 sm:space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-border">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold text-sm shrink-0">
                    2
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm sm:text-base flex items-center gap-2 flex-wrap">
                      <span>Required Compliance Documents</span>
                      <Badge
                        variant="outline"
                        className="text-[9px] sm:text-[10px] uppercase font-mono border-primary/30 text-primary"
                      >
                        Mandatory
                      </Badge>
                    </h3>
                    <p className="text-[11px] sm:text-xs text-muted-foreground">
                      Upload your current W-9, COI with valid expiration dates, and contractor license
                    </p>
                  </div>
                </div>

                <div className="text-left sm:text-right text-xs shrink-0 self-start sm:self-auto">
                  <span className="text-muted-foreground">Progress: </span>
                  <strong
                    className={
                      complianceEval.missing.length === 0
                        ? "text-emerald-500 font-bold"
                        : "text-amber-500 font-bold"
                    }
                  >
                    {3 - complianceEval.missing.length} / 3 Uploaded
                  </strong>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Document Card 1: W-9 Form */}
                {(() => {
                  const w9Doc = formData.documents?.find((d) => d.doc_type === "w9");
                  const w9Review = uploadReviews.w9 || (w9Doc ? {
                    accepted: w9Doc.status === "valid",
                    confidence: w9Doc.confidence,
                    evidence: w9Doc.evidence,
                    rejectionReason: w9Doc.rejection_reason,
                  } : null);
                  const isRejected = w9Review?.accepted === false || !!uploadErrors.w9;
                  const rejectionMsg = uploadErrors.w9 || w9Review?.rejectionReason;

                  return (
                    <div
                      className={`p-4 rounded-xl border transition-all ${isRejected
                          ? "border-destructive/60 bg-destructive/5"
                          : formData.w9_url
                            ? "border-emerald-500/40 bg-emerald-500/5"
                            : "border-border hover:border-primary/40 bg-muted/20"
                        } flex flex-col justify-between space-y-3`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 font-bold text-sm">
                            <FileText className="size-4 text-primary" />
                            <span>1. W-9 Form</span>
                          </div>
                          {uploadingDocType === "w9" ? (
                            <Badge className="bg-blue-500 text-white text-[10px] gap-1 px-1.5 py-0.5 animate-pulse">
                              <Loader2 className="size-2.5 animate-spin" /> Verifying...
                            </Badge>
                          ) : isRejected ? (
                            <Badge className="bg-destructive text-white text-[10px] gap-1 px-1.5 py-0.5">
                              <AlertCircle className="size-2.5" /> Rejected
                            </Badge>
                          ) : formData.w9_url ? (
                            <Badge className="bg-emerald-500 text-white text-[10px] gap-1 px-1.5 py-0.5">
                              <Check className="size-2.5" /> Verified
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-destructive border-destructive/30 text-[10px] px-1.5 py-0.5"
                            >
                              Mandatory
                            </Badge>
                          )}
                        </div>

                        <p className="text-xs text-muted-foreground leading-relaxed">
                          Signed IRS W-9 form for tax classification and 1099 reporting.
                        </p>

                        {/* AI Rejection Banner */}
                        {isRejected && rejectionMsg && (
                          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 space-y-1 text-xs text-destructive animate-in fade-in">
                            <div className="flex items-center gap-1.5 font-bold">
                              <AlertCircle className="size-3.5 shrink-0 text-destructive" />
                              <span>❌ Rejected by AI Verification</span>
                            </div>
                            <p className="leading-snug font-medium text-[11px]">{rejectionMsg}</p>
                            <p className="text-[10px] text-destructive/80">
                              Upload an official IRS W-9 form that is signed and matches your legal business name.
                            </p>
                          </div>
                        )}

                        {/* AI Approved Verification Card */}
                        {!isRejected && uploadingDocType !== "w9" && formData.w9_url && (
                          <div className="p-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 space-y-1 text-xs text-emerald-800 dark:text-emerald-300">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold flex items-center gap-1 text-emerald-600 dark:text-emerald-400 text-[11px]">
                                <Sparkles className="size-3" /> AI Verified IRS W-9
                              </span>
                              {w9Review?.confidence ? (
                                <Badge className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[9px] px-1 py-0 font-mono">
                                  {Math.round(w9Review.confidence * 100)}% Confidence
                                </Badge>
                              ) : null}
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              Taxpayer name, classification &amp; certification signature verified.
                            </p>
                          </div>
                        )}

                        {formData.w9_name && (
                          <div className="p-2 rounded bg-card border border-border text-xs truncate font-mono text-muted-foreground flex items-center justify-between">
                            <span className="truncate">{formData.w9_name}</span>
                            <span className="text-[9px] px-1 py-0.5 rounded bg-purple-500/10 text-purple-600 font-bold shrink-0 ml-1">
                              vendor-supplied
                            </span>
                          </div>
                        )}
                      </div>

                      <div>
                        <input
                          ref={w9InputRef}
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp"
                          className="hidden"
                          onChange={(e) => {
                            if (e.target.files?.[0]) {
                              void handleUploadFile(e.target.files[0], "w9");
                            }
                            e.target.value = "";
                          }}
                        />
                        <Button
                          type="button"
                          variant={formData.w9_url ? "outline" : "default"}
                          size="sm"
                          className="w-full gap-1.5 text-xs h-8 cursor-pointer"
                          disabled={uploadingDocType === "w9"}
                          onClick={() => w9InputRef.current?.click()}
                        >
                          {uploadingDocType === "w9" ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Upload className="size-3" />
                          )}
                          <span>{formData.w9_url ? "Replace W-9" : "Upload W-9 (PDF)"}</span>
                        </Button>
                      </div>
                    </div>
                  );
                })()}

                {/* Document Card 2: COI */}
                {(() => {
                  const coiDoc = formData.documents?.find((d) => d.doc_type === "coi");
                  const coiReview = uploadReviews.coi || (coiDoc ? {
                    accepted: coiDoc.status === "valid",
                    confidence: coiDoc.confidence,
                    policyNumber: coiDoc.policy_number,
                    insurerName: coiDoc.insurer_name,
                    evidence: coiDoc.evidence,
                    rejectionReason: coiDoc.rejection_reason,
                  } : null);
                  const isRejected = coiReview?.accepted === false || !!uploadErrors.coi;
                  const rejectionMsg = uploadErrors.coi || coiReview?.rejectionReason;
                  const expStatus = getExpiryStatus(formData.coi_expiration_date);

                  return (
                    <div
                      className={`p-4 rounded-xl border transition-all ${isRejected || expStatus.isExpired
                          ? "border-destructive/60 bg-destructive/5"
                          : formData.coi_url
                            ? "border-emerald-500/40 bg-emerald-500/5"
                            : "border-border hover:border-primary/40 bg-muted/20"
                        } flex flex-col justify-between space-y-3`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 font-bold text-sm">
                            <ShieldCheck className="size-4 text-primary" />
                            <span>2. COI Insurance</span>
                          </div>
                          {uploadingDocType === "coi" ? (
                            <Badge className="bg-blue-500 text-white text-[10px] gap-1 px-1.5 py-0.5 animate-pulse">
                              <Loader2 className="size-2.5 animate-spin" /> Verifying...
                            </Badge>
                          ) : isRejected ? (
                            <Badge className="bg-destructive text-white text-[10px] gap-1 px-1.5 py-0.5">
                              <AlertCircle className="size-2.5" /> Rejected
                            </Badge>
                          ) : formData.coi_url ? (
                            expStatus.isExpired ? (
                              <Badge className="bg-destructive text-white text-[10px] gap-1 px-1.5 py-0.5">
                                <AlertTriangle className="size-2.5" /> Expired
                              </Badge>
                            ) : expStatus.isExpiringSoon ? (
                              <Badge className="bg-amber-500 text-white text-[10px] gap-1 px-1.5 py-0.5 animate-pulse">
                                <AlertTriangle className="size-2.5" /> Expiring Soon
                              </Badge>
                            ) : (
                              <Badge className="bg-emerald-500 text-white text-[10px] gap-1 px-1.5 py-0.5">
                                <Check className="size-2.5" /> Valid
                              </Badge>
                            )
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-destructive border-destructive/30 text-[10px] px-1.5 py-0.5"
                            >
                              Mandatory
                            </Badge>
                          )}
                        </div>

                        <p className="text-xs text-muted-foreground leading-relaxed">
                          General Liability certificate with verified expiration date.
                        </p>

                        {/* AI Rejection Banner */}
                        {isRejected && rejectionMsg && (
                          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 space-y-1 text-xs text-destructive animate-in fade-in">
                            <div className="flex items-center gap-1.5 font-bold">
                              <AlertCircle className="size-3.5 shrink-0 text-destructive" />
                              <span>❌ Rejected by AI Verification</span>
                            </div>
                            <p className="leading-snug font-medium text-[11px]">{rejectionMsg}</p>
                            <p className="text-[10px] text-destructive/80">
                              Upload an active, unexpired ACORD 25 certificate with General Liability coverage.
                            </p>
                          </div>
                        )}

                        {/* Prominent Upload & Extraction Progress Banner */}
                        {uploadingDocType === "coi" && (
                          <div className="p-3 rounded-lg border border-primary/30 bg-primary/10 space-y-1.5 animate-in fade-in">
                            <div className="flex items-center justify-between text-xs font-semibold text-primary">
                              <span className="flex items-center gap-1.5">
                                <Loader2 className="size-3.5 animate-spin" /> Uploading COI &amp; Extracting Policy Details with AI...
                              </span>
                              <span className="font-mono text-[10px] opacity-80">Scanning ACORD 25</span>
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              Extracting insurance carrier name, policy number, and coverage period...
                            </p>
                          </div>
                        )}

                        {/* AI Approved Verification Card */}
                        {!isRejected && uploadingDocType !== "coi" && formData.coi_url && !expStatus.isExpired && (
                          <div className="p-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 space-y-1.5 text-xs text-emerald-800 dark:text-emerald-300">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold flex items-center gap-1 text-emerald-600 dark:text-emerald-400 text-[11px]">
                                <Sparkles className="size-3" /> AI Verified ACORD 25
                              </span>
                              <div className="flex items-center gap-1">
                                {coiReview?.confidence ? (
                                  <Badge className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[9px] px-1 py-0 font-mono">
                                    {Math.round(coiReview.confidence * 100)}% Confidence
                                  </Badge>
                                ) : null}
                                {!editingCoiFields ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditedCarrier(coiReview?.insurerName || (coiReview as any)?.insurer_name || "");
                                      setEditedPolicyNumber(coiReview?.policyNumber || (coiReview as any)?.policy_number || "");
                                      setEditingCoiFields(true);
                                    }}
                                    className="text-[10px] text-primary hover:underline font-semibold ml-1"
                                  >
                                    Edit
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setUploadReviews((prev) => ({
                                        ...prev,
                                        coi: {
                                          ...(prev.coi || {}),
                                          accepted: true,
                                          insurerName: editedCarrier.trim(),
                                          policyNumber: editedPolicyNumber.trim(),
                                        },
                                      }));
                                      setEditingCoiFields(false);
                                      toast.success("Policy details saved!");
                                    }}
                                    className="text-[10px] text-emerald-700 dark:text-emerald-300 font-bold bg-emerald-500/20 px-1.5 py-0.5 rounded border border-emerald-500/30 ml-1"
                                  >
                                    Save
                                  </button>
                                )}
                              </div>
                            </div>

                            {editingCoiFields ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-emerald-500/20">
                                <div className="space-y-0.5">
                                  <span className="text-[9px] uppercase font-mono block text-muted-foreground">Carrier:</span>
                                  <Input
                                    value={editedCarrier}
                                    onChange={(e) => setEditedCarrier(e.target.value)}
                                    placeholder="Insurance Carrier"
                                    className="h-7 text-xs bg-background"
                                  />
                                </div>
                                <div className="space-y-0.5">
                                  <span className="text-[9px] uppercase font-mono block text-muted-foreground">Policy #:</span>
                                  <Input
                                    value={editedPolicyNumber}
                                    onChange={(e) => setEditedPolicyNumber(e.target.value)}
                                    placeholder="Policy Number"
                                    className="h-7 text-xs bg-background font-mono"
                                  />
                                </div>
                              </div>
                            ) : (
                              <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground pt-0.5">
                                <div>
                                  <span className="text-[9px] uppercase font-mono block text-muted-foreground/80">Carrier:</span>
                                  <span className="font-medium text-foreground truncate block">{coiReview?.insurerName || (coiReview as any)?.insurer_name || "Verified Insurer"}</span>
                                </div>
                                <div>
                                  <span className="text-[9px] uppercase font-mono block text-muted-foreground/80">Policy #:</span>
                                  <span className="font-mono text-foreground truncate block">{coiReview?.policyNumber || (coiReview as any)?.policy_number || "Verified"}</span>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="space-y-1">
                          <Label
                            htmlFor="coi_exp"
                            className="text-[11px] font-semibold text-foreground flex items-center justify-between"
                          >
                            <span>Expiration Date *</span>
                            {formData.coi_expiration_date && (
                              <span
                                className={`text-[9px] font-mono ${expStatus.isExpired
                                    ? "text-destructive font-bold"
                                    : "text-emerald-500 font-bold"
                                  }`}
                              >
                                {expStatus.isExpired ? "Expired!" : "Active"}
                              </span>
                            )}
                          </Label>
                          <Input
                            id="coi_exp"
                            type="date"
                            value={formData.coi_expiration_date || ""}
                            onChange={(e) =>
                              setFormData({ ...formData, coi_expiration_date: e.target.value })
                            }
                            className="h-8 text-xs bg-background"
                            required
                          />
                        </div>

                        {formData.coi_name && (
                          <div className="p-2 rounded bg-card border border-border text-xs truncate font-mono text-muted-foreground flex items-center justify-between">
                            <span className="truncate">{formData.coi_name}</span>
                            <span className="text-[9px] px-1 py-0.5 rounded bg-purple-500/10 text-purple-600 font-bold shrink-0 ml-1">
                              vendor-supplied
                            </span>
                          </div>
                        )}
                      </div>

                      <div>
                        <input
                          ref={coiInputRef}
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp"
                          className="hidden"
                          onChange={(e) => {
                            if (e.target.files?.[0]) {
                              void handleUploadFile(
                                e.target.files[0],
                                "coi",
                                formData.coi_expiration_date || undefined,
                              );
                            }
                            e.target.value = "";
                          }}
                        />
                        <Button
                          type="button"
                          variant={formData.coi_url ? "outline" : "default"}
                          size="sm"
                          className="w-full gap-1.5 text-xs h-8 cursor-pointer"
                          disabled={uploadingDocType === "coi"}
                          onClick={() => coiInputRef.current?.click()}
                        >
                          {uploadingDocType === "coi" ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Upload className="size-3" />
                          )}
                          <span>{formData.coi_url ? "Replace COI" : "Upload COI (PDF)"}</span>
                        </Button>
                      </div>
                    </div>
                  );
                })()}

                {/* Document Card 3: License */}
                {(() => {
                  const licDoc = formData.documents?.find((d) => d.doc_type === "license");
                  const licReview = uploadReviews.license || (licDoc ? {
                    accepted: licDoc.status === "valid",
                    confidence: licDoc.confidence,
                    licenseNumber: licDoc.license_number,
                    evidence: licDoc.evidence,
                    rejectionReason: licDoc.rejection_reason,
                  } : null);
                  const isRejected = licReview?.accepted === false || !!uploadErrors.license;
                  const rejectionMsg = uploadErrors.license || licReview?.rejectionReason;
                  const licExpiry = getExpiryStatus(formData.license_expiration_date);
                  const isLicExpired = licExpiry.isExpired;
                  const hasLicDoc = !!(formData.license_url || licDoc?.file_url);
                  const hasLic = hasLicDoc;

                  return (
                    <div
                      className={`p-4 rounded-xl border transition-all ${isRejected || (hasLic && isLicExpired)
                          ? "border-destructive/60 bg-destructive/5"
                          : hasLic
                            ? "border-emerald-500/40 bg-emerald-500/5"
                            : "border-border hover:border-primary/40 bg-muted/20"
                        } flex flex-col justify-between space-y-3`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 font-bold text-sm">
                            <HardHat className="size-4 text-primary" />
                            <span>3. Trade License</span>
                          </div>
                          {uploadingDocType === "license" ? (
                            <Badge className="bg-blue-500 text-white text-[10px] gap-1 px-1.5 py-0.5 animate-pulse">
                              <Loader2 className="size-2.5 animate-spin" /> Verifying...
                            </Badge>
                          ) : isRejected ? (
                            <Badge className="bg-destructive text-white text-[10px] gap-1 px-1.5 py-0.5">
                              <AlertCircle className="size-2.5" /> Rejected
                            </Badge>
                          ) : hasLic ? (
                            formData.license_expiration_date ? (
                              isLicExpired ? (
                                <Badge className="bg-destructive text-white text-[10px] gap-1 px-1.5 py-0.5">
                                  <AlertTriangle className="size-2.5" /> Expired
                                </Badge>
                              ) : licExpiry.isExpiringSoon ? (
                                <Badge className="bg-amber-500 text-white text-[10px] gap-1 px-1.5 py-0.5 animate-pulse">
                                  <AlertTriangle className="size-2.5" /> Expiring Soon
                                </Badge>
                              ) : (
                                <Badge className="bg-emerald-500 text-white text-[10px] gap-1 px-1.5 py-0.5">
                                  <Check className="size-2.5" /> Valid
                                </Badge>
                              )
                            ) : (
                              <Badge
                                variant="outline"
                                className="text-amber-500 border-amber-500/30 text-[10px] px-1.5 py-0.5"
                              >
                                Missing Expiry
                              </Badge>
                            )
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-muted-foreground border-border text-[10px] px-1.5 py-0.5"
                            >
                              Optional
                            </Badge>
                          )}
                        </div>

                        <p className="text-xs text-muted-foreground leading-relaxed">
                          State trade license or official verification document (optional).
                        </p>

                        {/* AI Rejection Banner */}
                        {isRejected && rejectionMsg && (
                          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 space-y-1 text-xs text-destructive animate-in fade-in">
                            <div className="flex items-center gap-1.5 font-bold">
                              <AlertCircle className="size-3.5 shrink-0 text-destructive" />
                              <span>❌ Rejected by AI Verification</span>
                            </div>
                            <p className="leading-snug font-medium text-[11px]">{rejectionMsg}</p>
                            <p className="text-[10px] text-destructive/80">
                              Upload an official, active contractor registration from the state licensing board.
                            </p>
                          </div>
                        )}

                        {/* AI Approved Verification Card */}
                        {!isRejected && uploadingDocType !== "license" && formData.license_url && !isLicExpired && (
                          <div className="p-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 space-y-1 text-xs text-emerald-800 dark:text-emerald-300">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold flex items-center gap-1 text-emerald-600 dark:text-emerald-400 text-[11px]">
                                <Sparkles className="size-3" /> AI Verified License
                              </span>
                              {licReview?.confidence ? (
                                <Badge className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[9px] px-1 py-0 font-mono">
                                  {Math.round(licReview.confidence * 100)}% Confidence
                                </Badge>
                              ) : null}
                            </div>
                            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground pt-0.5">
                              <div>
                                <span className="text-[9px] uppercase font-mono block text-muted-foreground/80">License #:</span>
                                <span className="font-mono text-foreground truncate block">{formData.license_number || licReview?.licenseNumber || (licReview as any)?.license_number || "Active"}</span>
                              </div>
                              <div>
                                <span className="text-[9px] uppercase font-mono block text-muted-foreground/80">Status:</span>
                                <span className="font-medium text-emerald-600 dark:text-emerald-400 truncate block">Active / Verified</span>
                              </div>
                            </div>
                          </div>
                        )}

                        <div className="space-y-1">
                          <Label
                            htmlFor="license_exp"
                            className="text-[11px] font-semibold text-foreground flex items-center justify-between"
                          >
                            <span>Expiration Date *</span>
                            {formData.license_expiration_date && (
                              <span
                                className={`text-[9px] font-mono ${isLicExpired
                                    ? "text-destructive font-bold"
                                    : "text-emerald-500 font-bold"
                                  }`}
                              >
                                {isLicExpired ? "Expired!" : "Active"}
                              </span>
                            )}
                          </Label>
                          <Input
                            id="license_exp"
                            type="date"
                            value={formData.license_expiration_date || ""}
                            onChange={(e) =>
                              setFormData({ ...formData, license_expiration_date: e.target.value })
                            }
                            className="h-8 text-xs bg-background"
                            required
                          />
                        </div>

                        <div className="space-y-1">
                          <Label
                            htmlFor="license_num"
                            className="text-[11px] font-semibold text-foreground"
                          >
                            License Number
                          </Label>
                          <Input
                            id="license_num"
                            placeholder="e.g. C-10 9948210"
                            value={formData.license_number || ""}
                            onChange={(e) =>
                              setFormData({ ...formData, license_number: e.target.value })
                            }
                            className="h-8 text-xs bg-background font-mono"
                          />
                        </div>

                        {formData.license_name && (
                          <div className="p-2 rounded bg-card border border-border text-xs truncate font-mono text-muted-foreground flex items-center justify-between">
                            <span className="truncate">{formData.license_name}</span>
                            <span className="text-[9px] px-1 py-0.5 rounded bg-purple-500/10 text-purple-600 font-bold shrink-0 ml-1">
                              vendor-supplied
                            </span>
                          </div>
                        )}
                      </div>

                      <div>
                        <input
                          ref={licenseInputRef}
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp"
                          className="hidden"
                          onChange={(e) => {
                            if (e.target.files?.[0]) {
                              void handleUploadFile(
                                e.target.files[0],
                                "license",
                                formData.license_expiration_date || undefined,
                              );
                            }
                            e.target.value = "";
                          }}
                        />
                        <Button
                          type="button"
                          variant={formData.license_url ? "outline" : "default"}
                          size="sm"
                          className="w-full gap-1.5 text-xs h-8 cursor-pointer"
                          disabled={uploadingDocType === "license"}
                          onClick={() => licenseInputRef.current?.click()}
                        >
                          {uploadingDocType === "license" ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Upload className="size-3" />
                          )}
                          <span>{formData.license_url ? "Replace License" : "Upload License"}</span>
                        </Button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Section 3: Assigned Project Scopes */}
            <div className="p-4 sm:p-6 rounded-2xl bg-card border border-border shadow-xs space-y-4">
              <div className="flex items-center gap-3 pb-3 border-b border-border">
                <div className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold text-sm shrink-0">
                  3
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-sm sm:text-base truncate">Assigned Project Scopes</h3>
                  <p className="text-[11px] sm:text-xs text-muted-foreground">
                    Active construction jobs you are associated with{" "}
                    {recordData?.company_name ? `at ${recordData.company_name}` : ""}
                  </p>
                </div>
              </div>

              {displayedProjects && displayedProjects.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {displayedProjects.map((proj) => (
                    <div
                      key={proj.id}
                      className="p-3 sm:p-3.5 rounded-xl border border-border bg-muted/20 space-y-1 min-w-0"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm flex items-center gap-1.5 truncate">
                          <FolderGit2 className="size-3.5 text-primary shrink-0" /> {proj.name}
                        </span>
                        <Badge variant="outline" className="text-[10px] font-mono shrink-0">
                          Active Scope
                        </Badge>
                      </div>
                      {proj.address && (
                        <p className="text-xs text-muted-foreground flex items-center gap-1 truncate">
                          <MapPin className="size-3 shrink-0" /> {proj.address}
                        </p>
                      )}
                      <p className="text-xs text-primary font-medium mt-1 truncate">
                        Scope: {proj.trade_scope || "Subcontract Agreement"}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-6 rounded-xl border border-dashed border-border text-center text-xs text-muted-foreground">
                  No specific projects assigned yet. Your company will be eligible for bid packages
                  and purchase orders upon verification.
                </div>
              )}
            </div>

            {/* Section 4: Invoices & Payment Status */}
            <div className="p-4 sm:p-6 rounded-2xl bg-card border border-border shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border">
                <div className="flex items-center gap-3">
                  <div className="size-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-sm shrink-0">
                    4
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm sm:text-base flex items-center gap-2 truncate">
                      <Receipt className="size-4 text-emerald-500 shrink-0" />
                      <span>Invoices &amp; Payment Status</span>
                      <Badge variant="secondary" className="text-[10px] font-mono py-0 px-1.5 ml-1">
                        {billsData?.billsCount ?? 0} Recorded
                      </Badge>
                    </h3>
                    <p className="text-[11px] sm:text-xs text-muted-foreground">
                      Submitted bills, progress draws, and disbursements recorded by{" "}
                      {recordData?.company_name || "the general contractor"}.
                    </p>
                  </div>
                </div>

                {/* Filter Pills */}
                <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5 text-xs self-start sm:self-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => setPortalInvoiceFilter("all")}
                    className={cn(
                      "px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer",
                      portalInvoiceFilter === "all"
                        ? "bg-background text-foreground shadow-xs font-semibold"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    All ({billsData?.billsCount ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPortalInvoiceFilter("unpaid")}
                    className={cn(
                      "px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1.5 cursor-pointer",
                      portalInvoiceFilter === "unpaid"
                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 font-semibold shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span className="size-1.5 rounded-full bg-amber-500" />
                    Unpaid ({billsData?.bills.filter((b) => b.status.toLowerCase() !== "paid" && b.status.toLowerCase() !== "completed").length ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPortalInvoiceFilter("paid")}
                    className={cn(
                      "px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1.5 cursor-pointer",
                      portalInvoiceFilter === "paid"
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-semibold shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span className="size-1.5 rounded-full bg-emerald-500" />
                    Paid ({billsData?.bills.filter((b) => b.status.toLowerCase() === "paid" || b.status.toLowerCase() === "completed").length ?? 0})
                  </button>
                </div>
              </div>

              {/* Balance Summary Cards */}
              {billsData && billsData.bills.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-muted/20 border border-border space-y-0.5">
                    <span className="text-[10px] uppercase font-mono text-muted-foreground block">
                      Total Invoiced
                    </span>
                    <span className="font-bold text-foreground text-base">
                      ${(billsData.totalBilled || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-emerald-500/5 border border-emerald-500/20 space-y-0.5">
                    <span className="text-[10px] uppercase font-mono text-emerald-600 dark:text-emerald-400 block">
                      Paid to Date
                    </span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400 text-base">
                      ${(billsData.paidAmount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-amber-500/5 border border-amber-500/20 space-y-0.5">
                    <span className="text-[10px] uppercase font-mono text-amber-600 dark:text-amber-400 block">
                      Pending / Unpaid
                    </span>
                    <span className="font-bold text-amber-600 dark:text-amber-400 text-base">
                      ${(billsData.pendingAmount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              )}

              {/* Invoices List / Table */}
              {isLoadingBills ? (
                <div className="p-8 text-center text-xs text-muted-foreground">
                  <Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
                  Loading account invoices...
                </div>
              ) : billsData && billsData.bills.length > 0 ? (
                (() => {
                  const filtered = billsData.bills.filter((b: VendorBillItem) => {
                    const isPaid =
                      b.status.toLowerCase() === "paid" ||
                      b.status.toLowerCase() === "completed";
                    if (portalInvoiceFilter === "paid") return isPaid;
                    if (portalInvoiceFilter === "unpaid") return !isPaid;
                    return true;
                  });

                  if (filtered.length === 0) {
                    return (
                      <div className="p-6 text-center border border-dashed rounded-xl border-border bg-muted/10">
                        <p className="text-xs text-muted-foreground">
                          No {portalInvoiceFilter} invoices found.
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
                              <th className="text-left px-3.5 py-2.5">Date</th>
                              <th className="text-right px-3.5 py-2.5">Amount</th>
                              <th className="text-center px-3.5 py-2.5">Status</th>
                              <th className="text-right px-3.5 py-2.5">Document</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/60">
                            {filtered.map((b: VendorBillItem) => {
                              const isPaid =
                                b.status.toLowerCase() === "paid" ||
                                b.status.toLowerCase() === "completed";

                              const docLink = b.document_url || (b.document_storage_path ? supabase.storage.from("deal_documents").getPublicUrl(b.document_storage_path).data.publicUrl : null);

                              return (
                                <tr key={b.id} className="hover:bg-muted/20 transition-colors">
                                  <td className="px-3.5 py-2.5 font-mono font-medium text-foreground">
                                    {b.reference || `INV-${b.id.slice(0, 6)}`}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-muted-foreground truncate max-w-[200px]" title={b.project_title || "Project Direct"}>
                                    {b.project_title || "Park Street, Taltala, Kolkata"}
                                  </td>
                                  <td className="px-3.5 py-2.5">
                                    <div className="min-w-0 max-w-[220px]">
                                      <p className="font-semibold text-foreground truncate" title={b.line_item_name || "General Line Item"}>
                                        {b.line_item_name || <span className="text-muted-foreground italic">General Line Item</span>}
                                      </p>
                                      {b.category_name && (
                                        <span className="inline-block px-1.5 py-0.2 rounded text-[9px] font-mono bg-muted text-muted-foreground border border-border/80 mt-0.5">
                                          {b.category_name}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-3.5 py-2.5 text-muted-foreground whitespace-nowrap">
                                    {b.bill_date ? new Date(b.bill_date).toLocaleDateString() : "—"}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-semibold text-foreground">
                                    ${b.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-center">
                                    <Badge
                                      className={`capitalize text-[10px] py-0.5 px-2 font-semibold ${isPaid
                                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                                          : "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30"
                                        }`}
                                    >
                                      {isPaid ? "Paid" : "Pending Payment"}
                                    </Badge>
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right">
                                    {docLink ? (
                                      <a
                                        href={docLink}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline font-medium"
                                      >
                                        <FileText className="size-3" />
                                        <span>View</span>
                                      </a>
                                    ) : (
                                      <span className="text-[11px] text-muted-foreground">—</span>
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
                <div className="p-8 rounded-xl bg-muted/20 border border-dashed border-border text-center space-y-2">
                  <div className="size-10 rounded-full bg-muted flex items-center justify-center mx-auto text-muted-foreground">
                    <Receipt className="size-5" />
                  </div>
                  <p className="text-xs font-semibold text-foreground">
                    No Invoices or Bills Recorded Yet
                  </p>
                  <p className="text-[11px] text-muted-foreground max-w-md mx-auto">
                    When your general contractor attaches invoices, purchase orders, or payment draws to your trade items, they will appear here with live payment status tracking.
                  </p>
                </div>
              )}
            </div>

            {/* Main Submit Bar */}
            <div
              className={`p-4 sm:p-6 rounded-2xl border shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 transition-all ${complianceEval.isApproved
                  ? "bg-emerald-500/5 border-emerald-500/30"
                  : "bg-card border-border"
                }`}
            >
              <div className="space-y-1 text-left min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Compliance Evaluation:
                  </span>
                  {complianceEval.isApproved ? (
                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                      <CheckCircle2 className="size-4 shrink-0" /> All Criteria Met (Active &amp;
                      Approved)
                    </span>
                  ) : (
                    <span className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5 break-words">
                      <AlertTriangle className="size-4 shrink-0" /> Missing:{" "}
                      {complianceEval.missing.concat(complianceEval.expired).join(", ")}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {complianceEval.isApproved
                    ? "Credentials verified and synchronized with builder's vendor directory."
                    : "Upload all required documents to finalize vendor approval and enable automated payments."}
                </p>
              </div>

              <div className="flex items-center gap-3 w-full sm:w-auto justify-end shrink-0">
                <Button
                  type="submit"
                  size="lg"
                  disabled={isSubmitting}
                  variant={complianceEval.isApproved ? "outline" : "default"}
                  className={`gap-2 min-h-[46px] px-6 sm:px-8 font-bold shadow-sm w-full sm:w-auto cursor-pointer ${complianceEval.isApproved
                      ? "border-emerald-500/40 hover:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : ""
                    }`}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      <span>Synchronizing…</span>
                    </>
                  ) : complianceEval.isApproved ? (
                    <>
                      <Check className="size-4 text-emerald-500" />
                      <span>Update / Save Changes</span>
                    </>
                  ) : (
                    <>
                      <span>Save &amp; Complete Verification</span>
                      <ArrowRight className="size-4" />
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Persistent Portal Dashboard Sidebar (lg:col-span-4) */}
          <aside className="lg:col-span-4 space-y-6">
            {/* Widget 1: Live Compliance Checklist */}
            <div className="p-4 sm:p-5 rounded-2xl bg-card border border-border shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-border/80">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-4.5 text-primary" />
                  <h4 className="font-bold text-sm text-foreground">Compliance Checklist</h4>
                </div>
                <Badge variant="outline" className="text-[10px] font-mono">
                  {3 - complianceEval.missing.length}/3 Done
                </Badge>
              </div>

              <div className="space-y-2.5 text-xs">
                {/* W9 Item */}
                <div className="p-3 rounded-xl border border-border/80 bg-muted/20 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`size-6 rounded-full flex items-center justify-center text-xs shrink-0 ${formData.w9_url
                          ? "bg-emerald-500 text-white"
                          : "bg-muted text-muted-foreground"
                        }`}
                    >
                      {formData.w9_url ? <Check className="size-3" /> : "1"}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground truncate">W-9 Tax Form</p>
                      <p className="text-[11px] text-muted-foreground">
                        Tax ID &amp; 1099 verification
                      </p>
                    </div>
                  </div>
                  {formData.w9_url ? (
                    <Badge className="bg-emerald-500/15 text-emerald-600 border-emerald-500/30 text-[10px] py-0 px-1.5 shrink-0">
                      On File
                    </Badge>
                  ) : (
                    <Badge
                      variant="outline"
                      className="text-amber-600 border-amber-500/30 text-[10px] py-0 px-1.5 shrink-0"
                    >
                      Pending
                    </Badge>
                  )}
                </div>

                {/* COI Item */}
                <div className="p-3 rounded-xl border border-border/80 bg-muted/20 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`size-6 rounded-full flex items-center justify-center text-xs shrink-0 ${formData.coi_url && !complianceEval.expired.length
                          ? "bg-emerald-500 text-white"
                          : "bg-muted text-muted-foreground"
                        }`}
                    >
                      {formData.coi_url && !complianceEval.expired.length ? (
                        <Check className="size-3" />
                      ) : (
                        "2"
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground truncate">Insurance (COI)</p>
                      <p className="text-[11px] text-muted-foreground">
                        {formData.coi_expiration_date
                          ? `Exp: ${formData.coi_expiration_date}`
                          : "Requires active dates"}
                      </p>
                    </div>
                  </div>
                  {formData.coi_url && !complianceEval.expired.length ? (
                    <Badge className="bg-emerald-500/15 text-emerald-600 border-emerald-500/30 text-[10px] py-0 px-1.5 shrink-0">
                      Active
                    </Badge>
                  ) : (
                    <Badge
                      variant="outline"
                      className="text-amber-600 border-amber-500/30 text-[10px] py-0 px-1.5 shrink-0"
                    >
                      Pending
                    </Badge>
                  )}
                </div>

                {/* License Item */}
                {(() => {
                  const licDoc = formData.documents?.find((d) => d.doc_type === "license");
                  const licReview = uploadReviews.license || (licDoc ? {
                    accepted: licDoc.status === "valid",
                    rejectionReason: licDoc.rejection_reason,
                  } : null);
                  const isLicRejected = licReview?.accepted === false || !!uploadErrors.license;
                  const licSt = getExpiryStatus(formData.license_expiration_date);
                  const hasLicDoc = !!(formData.license_url || licDoc?.file_url);
                  const isExpired = licSt.isExpired;

                  return (
                    <div className="p-3 rounded-xl border border-border/80 bg-muted/20 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`size-6 rounded-full flex items-center justify-center text-xs shrink-0 ${isLicRejected
                              ? "bg-destructive text-white"
                              : hasLicDoc
                                ? isExpired
                                  ? "bg-destructive text-white"
                                  : "bg-emerald-500 text-white"
                                : "bg-muted text-muted-foreground"
                            }`}
                        >
                          {isLicRejected ? (
                            <AlertTriangle className="size-3" />
                          ) : hasLicDoc ? (
                            isExpired ? (
                              <AlertTriangle className="size-3" />
                            ) : (
                              <Check className="size-3" />
                            )
                          ) : (
                            "3"
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground truncate">Trade License</p>
                          <p className="text-[11px] text-muted-foreground font-mono">
                            {formData.license_number ? `#${formData.license_number}` : "Optional"}
                            {formData.license_expiration_date
                              ? ` · Exp: ${formData.license_expiration_date}`
                              : ""}
                          </p>
                        </div>
                      </div>
                      {isLicRejected ? (
                        <Badge className="bg-destructive/15 text-destructive border-destructive/30 text-[10px] py-0 px-1.5 shrink-0">
                          Rejected
                        </Badge>
                      ) : hasLicDoc ? (
                        isExpired ? (
                          <Badge className="bg-destructive/15 text-destructive border-destructive/30 text-[10px] py-0 px-1.5 shrink-0">
                            Expired
                          </Badge>
                        ) : licSt.isExpiringSoon ? (
                          <Badge className="bg-amber-500/15 text-amber-600 border-amber-500/30 text-[10px] py-0 px-1.5 shrink-0">
                            Expiring Soon
                          </Badge>
                        ) : (
                          <Badge className="bg-emerald-500/15 text-emerald-600 border-emerald-500/30 text-[10px] py-0 px-1.5 shrink-0">
                            Verified
                          </Badge>
                        )
                      ) : (
                        <Badge
                          variant="outline"
                          className="text-amber-600 border-amber-500/30 text-[10px] py-0 px-1.5 shrink-0"
                        >
                          {formData.license_number ? "Pending Document" : "Pending"}
                        </Badge>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Widget 2: Trade Partner Profile Snapshot */}
            <div className="p-4 sm:p-5 rounded-2xl bg-card border border-border shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-border/80">
                <span className="font-bold text-sm text-foreground flex items-center gap-2">
                  <User className="size-4 text-primary" /> Vendor Profile
                </span>
                <button
                  type="button"
                  onClick={() => openProfileModal(true)}
                  className="text-xs text-primary font-semibold hover:underline cursor-pointer"
                >
                  Edit Profile
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <span className="text-[10px] font-mono uppercase text-muted-foreground block">
                    Operating Trade
                  </span>
                  <span className="font-semibold text-foreground">
                    {formData.trade_category ||
                      recordData?.trade_category ||
                      "General Trade Partner"}
                  </span>
                </div>
                <div className="pt-2 border-t border-border/60">
                  <span className="text-[10px] font-mono uppercase text-muted-foreground block">
                    Contact Representative
                  </span>
                  <span className="font-semibold text-foreground">
                    {formData.contact_name || recordData?.contact_name || "Primary Contact"}
                  </span>
                </div>
                <div className="pt-2 border-t border-border/60">
                  <span className="text-[10px] font-mono uppercase text-muted-foreground block">
                    Direct Phone
                  </span>
                  <span className="font-semibold text-foreground">
                    {formData.phone || recordData?.phone || "Not set"}
                  </span>
                </div>
                <div className="pt-2 border-t border-border/60">
                  <span className="text-[10px] font-mono uppercase text-muted-foreground block">
                    Official Email
                  </span>
                  <span className="font-semibold text-foreground truncate block">
                    {formData.email || recordData?.email}
                  </span>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openProfileModal(false)}
                className="w-full text-xs h-8.5 gap-1.5 cursor-pointer mt-2"
              >
                <Eye className="size-3.5" /> View All Profile Credentials
              </Button>
            </div>

            {/* Widget 3: Agreed Financial Terms (S8) */}
            <div className="p-4 sm:p-5 rounded-2xl bg-card border border-border shadow-xs space-y-3 text-xs">
              <div className="flex items-center gap-2 pb-2 border-b border-border/80 text-foreground font-bold text-sm">
                <DollarSign className="size-4 text-primary" />
                <span>Payment Terms &amp; Draws (S8)</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div className="p-2.5 rounded-xl border border-border bg-muted/20">
                  <span className="text-[9px] font-mono uppercase text-muted-foreground block">Invoicing Terms</span>
                  <p className="font-bold text-foreground text-xs mt-0.5">
                    {recordData?.net_days != null
                      ? recordData.net_days === 0
                        ? "Due on Receipt"
                        : `Net ${recordData.net_days} Days`
                      : recordData?.payment_terms || "Net 14 Days"}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl border border-border bg-muted/20">
                  <span className="text-[9px] font-mono uppercase text-muted-foreground block">Deposit Upfront</span>
                  <p className="font-bold text-foreground text-xs mt-0.5">
                    {recordData?.deposit_pct != null ? `${recordData.deposit_pct}% Deposit` : "0% (Draws)"}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl border border-border bg-muted/20">
                  <span className="text-[9px] font-mono uppercase text-muted-foreground block">Retainage</span>
                  <p className="font-bold text-foreground text-xs mt-0.5">
                    {(recordData as any)?.retainage_pct != null && (recordData as any).retainage_pct > 0
                      ? `${(recordData as any).retainage_pct}% Withheld`
                      : "0% Retainage"}
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed pt-0.5">
                {recordData?.deposit_policy_note ||
                  "Agreed payment rules govern estimate payments, retainage holdbacks, and project draw cycles."}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setActiveProfileTab("invoices");
                  setIsProfileModalOpen(true);
                }}
                className="w-full text-xs h-8 gap-1.5 cursor-pointer mt-1"
              >
                <Receipt className="size-3.5 text-emerald-500" /> View Billing Breakdown ({billsData?.billsCount ?? 0})
              </Button>
            </div>

            {/* Widget 4: Inviting General Contractor Support */}
            <div className="p-4 sm:p-5 rounded-2xl bg-primary/5 border border-primary/20 shadow-xs space-y-3 text-xs">
              <div className="flex items-center gap-2 text-foreground font-bold text-sm">
                <Building2 className="size-4 text-primary" />
                <span>Contractor Office &amp; Support</span>
              </div>
              <p className="font-semibold text-foreground text-sm">
                {recordData?.company_name || "Apex Construction"}
              </p>
              <div className="space-y-1.5 text-[11px] text-muted-foreground">
                <p className="flex items-center gap-2">
                  <Mail className="size-3.5 text-primary shrink-0" />
                  <span className="truncate">
                    {recordData?.company_email || "office@builder.com"}
                  </span>
                </p>
                {recordData?.company_phone && (
                  <p className="flex items-center gap-2">
                    <Phone className="size-3.5 text-primary shrink-0" />
                    <span>{recordData.company_phone}</span>
                  </p>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground pt-1 border-t border-primary/10">
                Questions about insurance coverage, trade scopes, or job site access? Contact your
                superintendent or PM.
              </p>
            </div>
          </aside>
        </form>
      </main>

      {/* Vendor Profile & Account Dialog */}
      <Dialog open={isProfileModalOpen} onOpenChange={setIsProfileModalOpen}>
        <DialogContent className="fixed inset-0 left-0 top-0 translate-x-0 translate-y-0 w-full h-[100dvh] max-w-none max-h-none rounded-none border-0 p-4 pb-8 overflow-y-auto sm:inset-auto sm:left-[50%] sm:top-[50%] sm:translate-x-[-50%] sm:translate-y-[-50%] sm:w-[95vw] sm:max-w-4xl lg:sm:max-w-5xl sm:h-auto sm:max-h-[90vh] sm:rounded-2xl sm:border sm:p-6 sm:pr-7 shadow-2xl overflow-x-hidden min-w-0">
          <DialogHeader className="pb-2.5 border-b border-border/80 pr-8">
            <div className="flex items-center justify-between">
              <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
                <User className="size-4.5 sm:size-5 text-primary shrink-0" />
                <span className="truncate">Trade Partner Profile &amp; Account</span>
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs text-muted-foreground leading-relaxed">
              Complete company credentials, compliance status, agreed financial terms, and project
              assignments.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-2 w-full min-w-0">
            {/* Top Identity Card */}
            <div className="p-3.5 sm:p-4 rounded-xl bg-muted/40 border border-border flex items-start gap-3 sm:gap-4 w-full min-w-0">
              <div className="size-12 sm:size-14 rounded-xl bg-primary/20 text-primary font-bold text-lg sm:text-xl flex items-center justify-center border border-primary/30 shrink-0 shadow-xs">
                {(formData.vendor_name || recordData?.vendor_name || "V")
                  .split(" ")
                  .map((n: string) => n[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5 sm:gap-2 flex-wrap">
                  <h3 className="font-bold text-sm sm:text-base text-foreground truncate">
                    {formData.vendor_name || recordData?.vendor_name || "Trade Partner"}
                  </h3>
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    {complianceEval.isApproved ? (
                      <Badge className="text-[10px] sm:text-[11px] py-0.5 px-2 bg-emerald-500/15 text-emerald-600 border-emerald-500/30 gap-1 shrink-0">
                        <CheckCircle2 className="size-3" /> Approved
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-[10px] sm:text-[11px] py-0.5 px-2 bg-amber-500/10 text-amber-600 border-amber-500/30 gap-1 shrink-0"
                      >
                        <AlertTriangle className="size-3" /> Verification Pending
                      </Badge>
                    )}
                    <Badge variant="secondary" className="text-[10px] sm:text-[11px] py-0.5 px-2 font-mono shrink-0">
                      {formData.trade_category || recordData?.trade_category || "General Trade"}
                    </Badge>
                  </div>
                </div>

                <p className="text-xs text-muted-foreground flex items-center gap-1.5 sm:gap-2 mt-1 flex-wrap">
                  <span className="flex items-center gap-1 min-w-0">
                    <Mail className="size-3 text-muted-foreground/80 shrink-0" />
                    <span className="truncate">{formData.email || recordData?.email}</span>
                  </span>
                  {formData.phone || recordData?.phone ? (
                    <>
                      <span>•</span>
                      <span className="flex items-center gap-1">
                        <Phone className="size-3 text-muted-foreground/80 shrink-0" />
                        <span>{formData.phone || recordData?.phone}</span>
                      </span>
                    </>
                  ) : null}
                </p>

                <p className="text-[11px] text-muted-foreground/90 mt-1 flex items-center gap-1.5">
                  <Building2 className="size-3 text-primary shrink-0" />
                  <span className="truncate">
                    Inviting General Contractor:{" "}
                    <strong className="text-foreground">
                      {recordData?.company_name || "Apex Construction"}
                    </strong>
                  </span>
                </p>
              </div>
            </div>

            {/* Profile Detail Tabs */}
            <Tabs
              value={activeProfileTab}
              onValueChange={(val) => {
                setActiveProfileTab(val);
                if (val !== "contact") {
                  setIsEditingProfile(false);
                }
              }}
              className="space-y-3"
            >
              <TabsList className="grid grid-cols-5 w-full h-9 p-0.5 sm:p-1 min-w-0">
                <TabsTrigger value="contact" className="text-[11px] sm:text-xs gap-1 sm:gap-1.5 px-1 sm:px-2">
                  <Briefcase className="size-3 sm:size-3.5 shrink-0" /> Contact
                </TabsTrigger>
                <TabsTrigger value="compliance" className="text-[11px] sm:text-xs gap-1 sm:gap-1.5 px-1 sm:px-2">
                  <ShieldCheck className="size-3 sm:size-3.5 shrink-0" /> Compliance
                </TabsTrigger>
                <TabsTrigger value="terms" className="text-[11px] sm:text-xs gap-1 sm:gap-1.5 px-1 sm:px-2">
                  <DollarSign className="size-3 sm:size-3.5 shrink-0" />
                  <span className="sm:hidden">Terms</span>
                  <span className="hidden sm:inline">Terms</span>
                </TabsTrigger>
                <TabsTrigger value="invoices" className="text-[11px] sm:text-xs gap-1 sm:gap-1.5 px-1 sm:px-2">
                  <Receipt className="size-3 sm:size-3.5 shrink-0" />
                  <span className="sm:hidden">Bills</span>
                  <span className="hidden sm:inline">Invoices</span>
                </TabsTrigger>
                <TabsTrigger value="security" className="text-[11px] sm:text-xs gap-1 sm:gap-1.5 px-1 sm:px-2">
                  <KeyRound className="size-3 sm:size-3.5 shrink-0" /> Security
                </TabsTrigger>
              </TabsList>

              {/* Tab 1: Contact Details & Interactive Edit Mode */}
              <TabsContent value="contact" className="space-y-3 pt-1">
                {isEditingProfile ? (
                  <form id="vendor-profile-form" onSubmit={handleSaveProfile} className="space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-border">
                      <div>
                        <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                          <Edit3 className="size-3.5 text-primary" /> Edit Trade Partner Profile
                        </h4>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          Updates will immediately synchronize with your general contractor's Vendor
                          Directory.
                        </p>
                      </div>
                      <Badge
                        variant="outline"
                        className="text-[10px] text-primary border-primary/30"
                      >
                        Editing Mode
                      </Badge>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {/* Business Name */}
                      <div className="space-y-1">
                        <Label className="text-[10px] font-mono uppercase text-muted-foreground">
                          Legal Business / Trade Name *
                        </Label>
                        <Input
                          required
                          value={profileDraft.vendor_name}
                          onChange={(e) =>
                            setProfileDraft((p) => ({ ...p, vendor_name: e.target.value }))
                          }
                          placeholder="e.g. Apex Electrical Services LLC"
                          className="text-xs h-9 bg-background"
                        />
                      </div>

                      {/* Operating Trade */}
                      <div className="space-y-1">
                        <Label className="text-[10px] font-mono uppercase text-muted-foreground">
                          Operating Trade / Category
                        </Label>
                        <Input
                          list="standard-trades-list"
                          value={profileDraft.trade_category}
                          onChange={(e) =>
                            setProfileDraft((p) => ({ ...p, trade_category: e.target.value }))
                          }
                          placeholder="e.g. Electrician, Plumbing, HVAC..."
                          className="text-xs h-9 bg-background font-medium"
                        />
                        <datalist id="standard-trades-list">
                          <option value="Electrician" />
                          <option value="Plumbing & Piping" />
                          <option value="HVAC & Mechanical" />
                          <option value="Framing & Carpentry" />
                          <option value="Roofing & Siding" />
                          <option value="Concrete & Foundation" />
                          <option value="Drywall & Plaster" />
                          <option value="Painting & Finishing" />
                          <option value="Flooring & Tiling" />
                          <option value="Landscaping & Earthwork" />
                          <option value="Masonry & Stone" />
                          <option value="Glass & Glazing" />
                          <option value="Demolition & Excavation" />
                          <option value="Fire Protection" />
                          <option value="General Trade Partner" />
                        </datalist>
                      </div>

                      {/* Contact Person */}
                      <div className="space-y-1">
                        <Label className="text-[10px] font-mono uppercase text-muted-foreground">
                          Primary Contact Representative
                        </Label>
                        <Input
                          value={profileDraft.contact_name}
                          onChange={(e) =>
                            setProfileDraft((p) => ({ ...p, contact_name: e.target.value }))
                          }
                          placeholder="e.g. Rohan Maheshwari"
                          className="text-xs h-9 bg-background"
                        />
                      </div>

                      {/* Direct Phone */}
                      <div className="space-y-1">
                        <Label className="text-[10px] font-mono uppercase text-muted-foreground">
                          Direct Phone Number
                        </Label>
                        <Input
                          type="tel"
                          value={profileDraft.phone}
                          onChange={(e) =>
                            setProfileDraft((p) => ({ ...p, phone: e.target.value }))
                          }
                          placeholder="e.g. (555) 234-5678"
                          className="text-xs h-9 bg-background"
                        />
                      </div>

                      {/* Official Email */}
                      <div className="space-y-1">
                        <Label className="text-[10px] font-mono uppercase text-muted-foreground">
                          Official Notification Email *
                        </Label>
                        <Input
                          type="email"
                          required
                          value={profileDraft.email}
                          onChange={(e) =>
                            setProfileDraft((p) => ({ ...p, email: e.target.value }))
                          }
                          placeholder="e.g. office@vendor.com"
                          className="text-xs h-9 bg-background"
                        />
                      </div>

                      {/* License Number */}
                      <div className="space-y-1">
                        <Label className="text-[10px] font-mono uppercase text-muted-foreground">
                          Contractor License Number
                        </Label>
                        <Input
                          value={profileDraft.license_number}
                          onChange={(e) =>
                            setProfileDraft((p) => ({ ...p, license_number: e.target.value }))
                          }
                          placeholder="e.g. EC-12345678"
                          className="text-xs h-9 bg-background"
                        />
                      </div>

                      {/* Street Address */}
                      <div className="space-y-1 sm:col-span-2">
                        <Label className="text-[10px] font-mono uppercase text-muted-foreground">
                          Business Street Address
                        </Label>
                        <Input
                          value={profileDraft.address}
                          onChange={(e) =>
                            setProfileDraft((p) => ({ ...p, address: e.target.value }))
                          }
                          placeholder="e.g. 104 Construction Blvd, Suite 200"
                          className="text-xs h-9 bg-background"
                        />
                      </div>

                      {/* City & State */}
                      <div className="space-y-1 sm:col-span-2 grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-[10px] font-mono uppercase text-muted-foreground">
                            City
                          </Label>
                          <Input
                            value={profileDraft.city}
                            onChange={(e) =>
                              setProfileDraft((p) => ({ ...p, city: e.target.value }))
                            }
                            placeholder="e.g. Austin"
                            className="text-xs h-9 bg-background"
                          />
                        </div>
                        <div>
                          <Label className="text-[10px] font-mono uppercase text-muted-foreground">
                            State / Province
                          </Label>
                          <Input
                            value={profileDraft.state}
                            onChange={(e) =>
                              setProfileDraft((p) => ({ ...p, state: e.target.value }))
                            }
                            placeholder="e.g. TX"
                            className="text-xs h-9 bg-background"
                          />
                        </div>
                      </div>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between pb-1">
                      <span className="text-xs font-bold text-foreground">
                        Verified Contact &amp; Identity Credentials
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openProfileModal(true)}
                        className="h-7 text-xs gap-1.5 border-primary/30 text-primary hover:bg-primary/10"
                      >
                        <Edit3 className="size-3" /> Edit Profile Details
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-lg border border-border bg-card space-y-1">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                          Legal Business Name
                        </span>
                        <p className="font-semibold text-foreground text-sm truncate">
                          {formData.vendor_name || recordData?.vendor_name || "Not set"}
                        </p>
                      </div>

                      <div className="p-3 rounded-lg border border-border bg-card space-y-1">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                          Operating Trade / Specialty
                        </span>
                        <p className="font-semibold text-foreground text-sm truncate text-primary">
                          {formData.trade_category ||
                            recordData?.trade_category ||
                            "General Trade Partner"}
                        </p>
                      </div>

                      <div className="p-3 rounded-lg border border-border bg-card space-y-1">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                          Primary Contact Representative
                        </span>
                        <p className="font-semibold text-foreground text-sm truncate">
                          {formData.contact_name || recordData?.contact_name || "Primary Contact"}
                        </p>
                      </div>

                      <div className="p-3 rounded-lg border border-border bg-card space-y-1">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                          Email Address
                        </span>
                        <p className="font-semibold text-foreground text-sm truncate">
                          {formData.email || recordData?.email || "Not set"}
                        </p>
                      </div>

                      <div className="p-3 rounded-lg border border-border bg-card space-y-1">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                          Phone Number
                        </span>
                        <p className="font-semibold text-foreground text-sm truncate">
                          {formData.phone || recordData?.phone || "Not set"}
                        </p>
                      </div>

                      <div className="p-3 rounded-lg border border-border bg-card space-y-1">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                          Contractor License #
                        </span>
                        <p className="font-semibold text-foreground text-sm truncate">
                          {formData.license_number || recordData?.license_number || "Pending entry"}
                        </p>
                      </div>

                      <div className="p-3 rounded-lg border border-border bg-card space-y-1 sm:col-span-2">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                          Business Street Address
                        </span>
                        <p className="font-semibold text-foreground text-sm">
                          {formData.address ||
                            recordData?.address ||
                            "Street address pending entry"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {[formData.city || recordData?.city, formData.state || recordData?.state]
                            .filter(Boolean)
                            .join(", ") || "City, State pending entry"}
                        </p>
                      </div>
                    </div>

                    {/* Inviting GC Card */}
                    <div className="p-3.5 rounded-xl border border-primary/20 bg-primary/5 space-y-1.5 text-xs">
                      <div className="flex items-center gap-2">
                        <Building2 className="size-4 text-primary" />
                        <span className="font-bold text-foreground">
                          Inviting General Contractor Information
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[11px]">
                        <div>
                          <span className="text-muted-foreground block">Company:</span>
                          <span className="font-semibold">
                            {recordData?.company_name || "Apex Construction"}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground block">Contact Email:</span>
                          <span className="font-semibold truncate block">
                            {recordData?.company_email || "office@builder.com"}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground block">Direct Phone:</span>
                          <span className="font-semibold">
                            {recordData?.company_phone || "Not provided"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </TabsContent>

              {/* Tab 2: Compliance & Documents */}
              <TabsContent value="compliance" className="space-y-3 pt-1">
                <div className="space-y-2.5">
                  {/* W-9 */}
                  {(() => {
                    const w9Doc = formData.documents?.find((d) => d.doc_type === "w9");
                    const w9Review = uploadReviews.w9 || (w9Doc ? {
                      accepted: w9Doc.status === "valid",
                      confidence: w9Doc.confidence,
                      evidence: w9Doc.evidence,
                    } : null);
                    return (
                      <div className="p-3 rounded-xl border border-border bg-card flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-3">
                          <div
                            className={`size-9 rounded-lg flex items-center justify-center shrink-0 ${formData.w9_url
                                ? "bg-emerald-500/10 text-emerald-600"
                                : "bg-muted text-muted-foreground"
                              }`}
                          >
                            <FileText className="size-4" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-foreground">
                                W-9 Form (Tax Identification)
                              </span>
                              {formData.w9_url ? (
                                <Badge className="text-[10px] py-0 px-1.5 bg-emerald-500/15 text-emerald-600 border-emerald-500/30 gap-1">
                                  <Sparkles className="size-2.5" /> AI Verified
                                  {w9Review?.confidence ? ` (${Math.round(w9Review.confidence * 100)}%)` : ""}
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] py-0 px-1.5 text-amber-600 border-amber-500/30"
                                >
                                  Pending
                                </Badge>
                              )}
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              {formData.w9_url
                                ? "W-9 tax classification and certification signature verified."
                                : "Required for taxable contractor reporting."}
                            </p>
                          </div>
                        </div>
                        {formData.w9_url && (
                          <a
                            href={formData.w9_url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-primary hover:underline font-semibold inline-flex items-center gap-1 shrink-0"
                          >
                            <Eye className="size-3" /> View W-9
                          </a>
                        )}
                      </div>
                    );
                  })()}

                  {/* COI */}
                  {(() => {
                    const coiDoc = formData.documents?.find((d) => d.doc_type === "coi");
                    const coiReview = uploadReviews.coi || (coiDoc ? {
                      accepted: coiDoc.status === "valid",
                      confidence: coiDoc.confidence,
                      policyNumber: coiDoc.policy_number,
                      insurerName: coiDoc.insurer_name,
                    } : null);
                    const exp = getExpiryStatus(formData.coi_expiration_date);

                    return (
                      <div className="p-3 rounded-xl border border-border bg-card flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-3">
                          <div
                            className={`size-9 rounded-lg flex items-center justify-center shrink-0 ${formData.coi_url
                                ? exp.isExpired
                                  ? "bg-destructive/10 text-destructive"
                                  : "bg-emerald-500/10 text-emerald-600"
                                : "bg-muted text-muted-foreground"
                              }`}
                          >
                            <ShieldCheck className="size-4" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-foreground">
                                Certificate of Insurance (COI)
                              </span>
                              {formData.coi_url ? (
                                exp.isExpired ? (
                                  <Badge variant="destructive" className="text-[10px] py-0 px-1.5">
                                    Expired ({exp.formatted})
                                  </Badge>
                                ) : exp.isExpiringSoon ? (
                                  <Badge className="text-[10px] py-0 px-1.5 bg-amber-500/15 text-amber-600 border-amber-500/30">
                                    Expiring in {exp.daysRemaining}d
                                  </Badge>
                                ) : (
                                  <Badge className="text-[10px] py-0 px-1.5 bg-emerald-500/15 text-emerald-600 border-emerald-500/30 gap-1">
                                    <Sparkles className="size-2.5" /> AI Verified
                                    {coiReview?.confidence ? ` (${Math.round(coiReview.confidence * 100)}%)` : ""}
                                  </Badge>
                                )
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] py-0 px-1.5 text-amber-600 border-amber-500/30"
                                >
                                  Missing COI
                                </Badge>
                              )}
                            </div>
                            <div className="text-[11px] text-muted-foreground mt-0.5 space-y-0.5">
                              <div>
                                Expiration:{" "}
                                <strong className="text-foreground">
                                  {formData.coi_expiration_date
                                    ? new Date(formData.coi_expiration_date).toLocaleDateString()
                                    : "Pending entry"}
                                </strong>
                              </div>
                              {((coiReview as any)?.insurerName || (coiReview as any)?.insurer_name) && (
                                <div className="text-[10px] text-muted-foreground">
                                  Carrier: <span className="font-medium text-foreground">{(coiReview as any).insurerName || (coiReview as any).insurer_name}</span> | Policy #: <span className="font-mono text-foreground">{(coiReview as any).policyNumber || (coiReview as any).policy_number}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                        {formData.coi_url && (
                          <a
                            href={formData.coi_url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-primary hover:underline font-semibold inline-flex items-center gap-1 shrink-0"
                          >
                            <Eye className="size-3" /> View COI
                          </a>
                        )}
                      </div>
                    );
                  })()}

                  {/* License */}
                  {(() => {
                    const licDoc = formData.documents?.find((d) => d.doc_type === "license");
                    const licReview = uploadReviews.license || (licDoc ? {
                      accepted: licDoc.status === "valid",
                      confidence: licDoc.confidence,
                      licenseNumber: licDoc.license_number,
                    } : null);
                    const licExp = getExpiryStatus(formData.license_expiration_date);

                    return (
                      <div className="p-3 rounded-xl border border-border bg-card flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-3">
                          <div
                            className={`size-9 rounded-lg flex items-center justify-center shrink-0 ${formData.license_number || formData.license_url
                                ? licExp.isExpired
                                  ? "bg-destructive/10 text-destructive"
                                  : "bg-emerald-500/10 text-emerald-600"
                                : "bg-muted text-muted-foreground"
                              }`}
                          >
                            <HardHat className="size-4" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-foreground">
                                Trade Contractor License
                              </span>
                              {formData.license_number ? (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] py-0 px-1.5 font-mono text-primary border-primary/30"
                                >
                                  #{formData.license_number}
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] py-0 px-1.5 text-muted-foreground"
                                >
                                  Pending
                                </Badge>
                              )}
                              {formData.license_url && !licExp.isExpired && (
                                <Badge className="text-[10px] py-0 px-1.5 bg-emerald-500/15 text-emerald-600 border-emerald-500/30 gap-1">
                                  <Sparkles className="size-2.5" /> AI Verified
                                </Badge>
                              )}
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              Expiration:{" "}
                              <strong className="text-foreground">
                                {formData.license_expiration_date
                                  ? new Date(formData.license_expiration_date).toLocaleDateString()
                                  : "Not set"}
                              </strong>
                            </p>
                          </div>
                        </div>
                        {formData.license_url && (
                          <a
                            href={formData.license_url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-primary hover:underline font-semibold inline-flex items-center gap-1 shrink-0"
                          >
                            <Eye className="size-3" /> View License
                          </a>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </TabsContent>

              {/* Tab 3: Payment Terms & Jobs */}
              <TabsContent value="terms" className="space-y-3 pt-1">
                <div className="flex items-center justify-between pb-1">
                  <span className="text-xs font-bold text-foreground">
                    Commercial Agreement &amp; Assigned Scope
                  </span>
                  <Badge
                    variant="secondary"
                    className="text-[10px] font-mono text-muted-foreground border-border"
                  >
                    Managed by Builder (S8) · Read Only
                  </Badge>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg border border-border bg-card space-y-1">
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <Clock className="size-3.5 text-primary" />
                      <span className="text-[10px] font-mono uppercase tracking-wider">
                        Payment Terms
                      </span>
                    </div>
                    <p className="font-bold text-foreground text-sm">
                      {recordData?.net_days != null
                        ? recordData.net_days === 0
                          ? "Due on Receipt"
                          : `Net ${recordData.net_days} Days`
                        : recordData?.payment_terms || "Net 14 Days (Standard)"}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Standard AP window after invoice submission.
                    </p>
                  </div>

                  <div className="p-3 rounded-lg border border-border bg-card space-y-1">
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <Receipt className="size-3.5 text-primary" />
                      <span className="text-[10px] font-mono uppercase tracking-wider">
                        Deposit Requirement
                      </span>
                    </div>
                    <p className="font-bold text-foreground text-sm">
                      {recordData?.deposit_pct != null
                        ? `${recordData.deposit_pct}% Upfront Deposit`
                        : "0% Deposit (Progress Draws)"}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {recordData?.deposit_policy_note ||
                        "Standard progress draw schedule based on milestone completion."}
                    </p>
                  </div>
                </div>

                {/* Assigned Projects Section */}
                <div className="p-3.5 rounded-xl border border-border bg-card space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <FolderGit2 className="size-4 text-primary" />
                      <span className="text-xs font-bold text-foreground">
                        Assigned Projects &amp; Job Sites
                      </span>
                    </div>
                    <Badge variant="secondary" className="text-[10px] font-mono py-0 px-2">
                      {recordData?.assigned_projects?.length || 0} Assigned
                    </Badge>
                  </div>

                  {recordData?.assigned_projects && recordData.assigned_projects.length > 0 ? (
                    <div className="space-y-2 pt-1">
                      {recordData.assigned_projects.map((proj) => (
                        <div
                          key={proj.id}
                          className="p-2.5 rounded-lg border border-border/80 bg-muted/20 flex items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <p className="font-bold text-foreground">{proj.name}</p>
                            {proj.address && (
                              <p className="text-[11px] text-muted-foreground">{proj.address}</p>
                            )}
                          </div>
                          {proj.trade_scope && (
                            <Badge
                              variant="outline"
                              className="text-[10px] py-0 px-1.5 font-mono shrink-0"
                            >
                              {proj.trade_scope}
                            </Badge>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-4 rounded-lg bg-muted/30 border border-dashed border-border text-center text-xs text-muted-foreground">
                      No active project assignments yet. Your builder will assign you to estimates
                      and schedule tasks.
                    </div>
                  )}
                </div>
              </TabsContent>

              {/* Tab: Invoices & Billing */}
              <TabsContent value="invoices" className="space-y-3 pt-1">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1">
                  <div>
                    <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Receipt className="size-3.5 text-emerald-500" />
                      Invoices &amp; Payment Status ({billsData?.billsCount ?? 0})
                    </span>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Your submitted bills, draws, and payment progress recorded by the builder.
                    </p>
                  </div>

                  {/* Filter Pills */}
                  <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5 text-xs self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setPortalInvoiceFilter("all")}
                      className={cn(
                        "px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors",
                        portalInvoiceFilter === "all"
                          ? "bg-background text-foreground shadow-xs font-semibold"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      All ({billsData?.billsCount ?? 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPortalInvoiceFilter("unpaid")}
                      className={cn(
                        "px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1",
                        portalInvoiceFilter === "unpaid"
                          ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 font-semibold shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span className="size-1.5 rounded-full bg-amber-500" />
                      Unpaid ({billsData?.bills.filter((b) => b.status.toLowerCase() !== "paid" && b.status.toLowerCase() !== "completed").length ?? 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPortalInvoiceFilter("paid")}
                      className={cn(
                        "px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1",
                        portalInvoiceFilter === "paid"
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-semibold shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span className="size-1.5 rounded-full bg-emerald-500" />
                      Paid ({billsData?.bills.filter((b) => b.status.toLowerCase() === "paid" || b.status.toLowerCase() === "completed").length ?? 0})
                    </button>
                  </div>
                </div>

                {/* Balance Summary Cards */}
                {billsData && billsData.bills.length > 0 && (
                  <div className="grid grid-cols-3 gap-2.5 p-3 rounded-xl bg-muted/30 border border-border text-xs w-full min-w-0">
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
                        Paid to Date
                      </span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400 text-sm mt-0.5 block">
                        ${(billsData.paidAmount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-mono text-amber-600 dark:text-amber-400 block">
                        Pending / Unpaid
                      </span>
                      <span className="font-bold text-amber-600 dark:text-amber-400 text-sm mt-0.5 block">
                        ${(billsData.pendingAmount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>
                )}

                {isLoadingBills ? (
                  <div className="p-6 text-center text-xs text-muted-foreground">
                    <Loader2 className="size-4 animate-spin mx-auto mb-2" />
                    Loading account invoices...
                  </div>
                ) : billsData && billsData.bills.length > 0 ? (
                  (() => {
                    const filtered = billsData.bills.filter((b: VendorBillItem) => {
                      const isPaid =
                        b.status.toLowerCase() === "paid" ||
                        b.status.toLowerCase() === "completed";
                      if (portalInvoiceFilter === "paid") return isPaid;
                      if (portalInvoiceFilter === "unpaid") return !isPaid;
                      return true;
                    });

                    if (filtered.length === 0) {
                      return (
                        <div className="p-6 text-center border border-dashed rounded-xl border-border bg-card">
                          <p className="text-xs text-muted-foreground">
                            No {portalInvoiceFilter} invoices found.
                          </p>
                        </div>
                      );
                    }

                    return (
                      <div className="rounded-xl border border-border bg-card overflow-hidden w-full min-w-0 shadow-2xs">
                        <div className="overflow-x-auto w-full">
                          <table className="w-full text-xs">
                            <thead className="bg-muted/40 text-[10px] uppercase font-semibold text-muted-foreground tracking-wider border-b border-border">
                              <tr>
                                <th className="text-left px-3.5 py-2.5 whitespace-nowrap">Invoice / Ref #</th>
                                <th className="text-left px-3.5 py-2.5 min-w-[150px]">Project / Address</th>
                                <th className="text-left px-3.5 py-2.5 min-w-[180px]">Attached Line Item</th>
                                <th className="text-left px-3.5 py-2.5 whitespace-nowrap">Date</th>
                                <th className="text-right px-3.5 py-2.5 whitespace-nowrap">Amount</th>
                                <th className="text-center px-3.5 py-2.5 whitespace-nowrap">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/60">
                              {filtered.map((b: VendorBillItem) => {
                                const isPaid =
                                  b.status.toLowerCase() === "paid" ||
                                  b.status.toLowerCase() === "completed";

                                return (
                                  <tr key={b.id} className="hover:bg-muted/20">
                                    <td className="px-3.5 py-2.5 font-mono font-medium text-foreground whitespace-nowrap">
                                      {b.reference || `INV-${b.id.slice(0, 6)}`}
                                    </td>
                                    <td className="px-3.5 py-2.5 text-muted-foreground max-w-[200px]" title={b.project_title || "Park Street, Taltala, Kolkata"}>
                                      <span className="truncate block font-medium">
                                        {b.project_title || "Park Street, Taltala, Kolkata"}
                                      </span>
                                    </td>
                                    <td className="px-3.5 py-2.5">
                                      <div className="min-w-0 max-w-[220px]">
                                        <p className="font-semibold text-foreground truncate" title={b.line_item_name || "General Line Item"}>
                                          {b.line_item_name || <span className="text-muted-foreground italic">General Line Item</span>}
                                        </p>
                                        {b.category_name && (
                                          <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-mono bg-muted text-muted-foreground border border-border/80 mt-0.5">
                                            {b.category_name}
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="px-3.5 py-2.5 text-muted-foreground whitespace-nowrap">
                                      {b.bill_date ? new Date(b.bill_date).toLocaleDateString() : "—"}
                                    </td>
                                    <td className="px-3.5 py-2.5 text-right font-semibold text-foreground font-mono whitespace-nowrap">
                                      ${b.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                                    </td>
                                    <td className="px-3.5 py-2.5 text-center whitespace-nowrap">
                                      <Badge
                                        className={`capitalize text-[10px] py-0.5 px-2 font-semibold ${isPaid
                                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                                            : "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30"
                                          }`}
                                      >
                                        {isPaid ? "Paid" : "Not Paid"}
                                      </Badge>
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
                  <div className="p-6 rounded-xl bg-muted/20 border border-dashed border-border text-center text-xs text-muted-foreground">
                    No invoices recorded for your vendor account yet.
                  </div>
                )}
              </TabsContent>

              {/* Tab 5: Security & Credentials */}
              <TabsContent value="security" className="space-y-3 pt-1">
                <div className="p-3.5 rounded-xl border border-border bg-card space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-bold text-foreground">Portal Account Access</p>
                      <p className="text-[11px] text-muted-foreground">
                        Registered email:{" "}
                        <strong className="text-foreground">
                          {formData.email || recordData?.email}
                        </strong>
                      </p>
                    </div>
                    <Badge className="bg-emerald-500/15 text-emerald-600 border-emerald-500/30 text-[10px] py-0.5 px-2">
                      Active Credentials
                    </Badge>
                  </div>

                  <div className="pt-2 border-t border-border flex items-center justify-between">
                    <div>
                      <p className="font-semibold text-foreground">Portal Password</p>
                      <p className="text-[11px] text-muted-foreground">
                        Update your secure sign-in password anytime
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setIsProfileModalOpen(false);
                        setIsSignUpStep(true);
                        setAuthMode("reset");
                      }}
                      className="text-xs gap-1.5 h-8"
                    >
                      <KeyRound className="size-3.5" />
                      <span>Change Password</span>
                    </Button>
                  </div>
                </div>
              </TabsContent>
            </Tabs>

            {/* Bottom Actions */}
            <div className="pt-3.5 flex items-center justify-between border-t border-border w-full min-w-0">
              {activeProfileTab === "contact" && isEditingProfile ? (
                <>
                  <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 min-w-0">
                    <span className="size-2 rounded-full bg-primary animate-pulse shrink-0" />
                    <span className="font-medium truncate">Unsaved profile edits</span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setIsEditingProfile(false)}
                      disabled={isSavingProfile}
                      className="text-xs h-8 px-3 text-muted-foreground hover:text-foreground shrink-0"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      form="vendor-profile-form"
                      size="sm"
                      disabled={isSavingProfile}
                      className="text-xs h-8 gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold shadow-xs cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {isSavingProfile ? (
                        <>
                          <Loader2 className="size-3.5 animate-spin" />
                          <span>Saving Changes...</span>
                        </>
                      ) : (
                        <>
                          <Save className="size-3.5" />
                          <span>Save Profile &amp; Sync Directory</span>
                        </>
                      )}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleLogout}
                    disabled={isLoggingOut}
                    className="gap-1.5 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 h-8 shrink-0"
                  >
                    <LogOut className="size-3.5" />
                    <span>Log Out of Portal</span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsProfileModalOpen(false)}
                    className="text-xs h-8 px-4 font-medium shrink-0"
                  >
                    Close
                  </Button>
                </>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
