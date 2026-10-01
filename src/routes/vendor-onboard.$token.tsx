import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect, useRef } from "react";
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
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { BrandLogo } from "@/components/brand-logo";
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
} from "@/lib/vendor-onboarding";

export const Route = createFileRoute("/vendor-onboard/$token")({
  head: () => ({
    meta: [
      { title: "BuildOS — Vendor Self-Onboarding & Compliance" },
      { name: "description", content: "Upload your W-9, Certificate of Insurance, and contractor license to become an approved trade partner." },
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
  const [submittedSuccess, setSubmittedSuccess] = useState(false);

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

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await supabase.auth.signOut();
      toast.success("Signed out of vendor portal.");
      // Reload page so all state is cleared and login gate re-appears cleanly
      setTimeout(() => {
        window.location.reload();
      }, 800);
    } catch (err: any) {
      toast.error(err?.message || "Failed to log out");
      setIsLoggingOut(false);
      setIsProfileModalOpen(false);
    }
  };


  // Check URL hash for recovery tokens or expired OTPs
  useEffect(() => {
    if (typeof window !== "undefined") {
      const hash = window.location.hash || "";
      if (hash.includes("otp_expired") || hash.includes("access_denied") || hash.includes("error=")) {
        window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
        setAuthMode("reset");
        toast.info("Set a new password below to access your vendor portal.");
      } else if (hash.includes("type=recovery") || hash.includes("access_token=")) {
        window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
        setAuthMode("reset");
      }
    }
  }, []);

  // Initialize form state when record loads
  useEffect(() => {
    if (recordData) {
      setFormData(recordData);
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
      if (signupPassword.length < 6) {
        toast.error("Password must be at least 6 characters.");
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
        toast.success(`Password updated successfully! Welcome, ${formData.vendor_name || recordData?.vendor_name}`);
        setIsSignUpStep(false);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Password reset failed");
      } finally {
        setIsAuthLoading(false);
      }
      return;
    }

    if (authMode === "signup") {
      if (signupPassword.length < 6) {
        toast.error("Password must be at least 6 characters.");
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
            if (msg.includes("already registered") || msg.includes("already exists") || msg.includes("user already")) {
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
        toast.success(`Account created! Welcome, ${formData.vendor_name || recordData?.vendor_name}`);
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
        toast.success(`Welcome back, ${formData.vendor_name || recordData?.vendor_name}! Signed in.`);
        setIsSignUpStep(false);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Login failed. Please check your password.");
      } finally {
        setIsAuthLoading(false);
      }
    }
  };

  // Handle generic file upload to storage or resilient data URI
  const handleUploadFile = async (
    file: File,
    docType: "w9" | "coi" | "license",
    expirationDate?: string
  ) => {
    if (!formData.vendor_id && !recordData?.vendor_id) return;
    const vendorId = formData.vendor_id || recordData!.vendor_id;
    setUploadingDocType(docType);

    try {
      let fileUrl = "";
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      let path = `vendors/${vendorId}/${docType}-${Date.now()}-${safeName}`;

      try {
        const uploadData = new FormData();
        uploadData.append("file", file);
        uploadData.append("vendorId", vendorId);
        uploadData.append("docType", docType);

        const upRes = await fetch("/api/vendor-upload", {
          method: "POST",
          body: uploadData,
        });

        if (upRes.ok) {
          const upJson = await upRes.json();
          if (upJson.fileUrl) {
            fileUrl = upJson.fileUrl;
            path = upJson.storagePath || path;
          }
        }
      } catch (uploadApiErr) {
        console.warn("Server upload fallback:", uploadApiErr);
      }

      // Fallback base64 / blob URL for resilient direct preview
      if (!fileUrl) {
        fileUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = (e) => resolve((e.target?.result as string) || URL.createObjectURL(file));
          reader.readAsDataURL(file);
        });
      }

      const newDoc: VendorDocumentItem = {
        id: `vdoc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        name: file.name,
        doc_type: docType,
        file_url: fileUrl,
        storage_path: path,
        expiration_date: expirationDate || null,
        uploaded_at: new Date().toISOString(),
        is_vendor_supplied: true,
        status: "valid",
      };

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
          if (expirationDate) patch.coi_expiration_date = expirationDate;
        } else if (docType === "license") {
          patch.license_url = fileUrl;
          patch.license_name = file.name;
          patch.license_is_vendor_supplied = true;
        }

        return patch;
      });

      toast.success(`Uploaded ${file.name} as vendor-supplied credential`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to upload document");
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
      if (password && password.length >= 6 && emailToRegister) {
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
            toast.success("🔐 Vendor account created! You can now log in anytime to maintain your credentials.");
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
        <p className="text-sm font-medium text-muted-foreground">Loading vendor onboarding portal…</p>
      </div>
    );
  }


  if (error || !recordData) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md w-full p-8 rounded-2xl bg-card border border-border shadow-lg space-y-4">
          <div className="size-14 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
            <AlertCircle className="size-8" />
          </div>
          <h2 className="text-xl font-bold">Invitation Not Found</h2>
          <p className="text-sm text-muted-foreground">
            This vendor onboarding invitation link is invalid or has expired. Please reach out to your project manager to receive a new link.
          </p>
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
                BuildOS Network · Trade Partner Registration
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
                ? `Set up your password for ${recordData.vendor_name} to access your private portal, upload DB16 compliance documents, and view assigned projects.`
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
                  You are already registered with this email. Please enter your password to sign in directly.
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
                  Enter your new password below. You'll be signed in immediately to manage your documents.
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
              <Label className="text-xs font-semibold">Email Address</Label>
              <div className="relative">
                <Mail className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  disabled
                  value={recordData.email}
                  className="pl-9 text-xs bg-muted/40 font-medium"
                />
              </div>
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
                    {showConfirmPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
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
                  <span>
                    {authMode === "reset" ? "Saving new password…" : "Please wait…"}
                  </span>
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

            <button
              type="button"
              onClick={() => setIsSignUpStep(false)}
              className="text-[11px] text-muted-foreground hover:text-foreground underline pt-1"
            >
              Skip account creation &amp; continue to documents as guest &rarr;
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-foreground py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-8">
        
        {/* Top Branding Header */}
        <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-6 rounded-2xl bg-card border border-border shadow-sm">
          <div className="flex items-center gap-4">
            <BrandLogo height={42} className="shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-primary">
                  BuildOS Network
                </span>
                <span className="text-xs text-muted-foreground">·</span>
                <span className="text-xs font-semibold text-muted-foreground">
                  Vendor Self-Onboarding
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                {recordData?.company_name || "General Contractor"}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {complianceEval.isApproved ? (
              <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 gap-1.5 py-1 px-3 text-xs font-semibold whitespace-nowrap">
                <CheckCircle2 className="size-3.5" /> Approved Vendor
              </Badge>
            ) : complianceEval.complianceStatus === "action_required" ? (
              <Badge className="bg-destructive/15 text-destructive border-destructive/30 gap-1.5 py-1 px-3 text-xs font-semibold whitespace-nowrap">
                <AlertTriangle className="size-3.5" /> Action Required (COI Expired)
              </Badge>
            ) : (
              <Badge variant="outline" className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 gap-1.5 py-1 px-3 text-xs font-semibold whitespace-nowrap">
                <Clock className="size-3.5" /> Verification Pending
              </Badge>
            )}

            {/* Profile Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex items-center gap-2 py-1 pl-1 pr-2.5 rounded-full bg-muted/60 hover:bg-muted border border-border shadow-xs transition-colors text-left focus:outline-none focus:ring-2 focus:ring-primary/20 shrink-0"
                >
                  <div className="size-7 rounded-full bg-primary/20 text-primary font-bold text-xs flex items-center justify-center border border-primary/30">
                    {(formData.vendor_name || recordData.vendor_name || "V")
                      .split(" ")
                      .map((n: string) => n[0])
                      .slice(0, 2)
                      .join("")
                      .toUpperCase()}
                  </div>
                  <span className="text-xs font-semibold max-w-[120px] truncate hidden sm:inline-block">
                    {formData.vendor_name || recordData.vendor_name}
                  </span>
                  <ChevronDown className="size-3 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 p-2 shadow-xl border border-border rounded-xl">
                <div className="p-2 border-b border-border mb-1">
                  <div className="flex items-center gap-2.5 mb-1.5">
                    <div className="size-8 rounded-full bg-primary/20 text-primary font-bold text-xs flex items-center justify-center border border-primary/30 shrink-0">
                      {(formData.vendor_name || recordData.vendor_name || "V")
                        .split(" ")
                        .map((n: string) => n[0])
                        .slice(0, 2)
                        .join("")
                        .toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">
                        {formData.vendor_name || recordData.vendor_name}
                      </p>
                      <p className="text-[10px] text-muted-foreground truncate">
                        {formData.email || recordData.email}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="secondary" className="text-[10px] py-0 px-2 font-mono">
                      Trade Partner
                    </Badge>
                    <Badge variant="outline" className="text-[10px] py-0 px-2 font-mono text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10">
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
                  <span>Log Out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Quick Logout Icon Button */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="size-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-full shrink-0"
              title="Log out of portal"
            >
              <LogOut className="size-3.5" />
            </Button>
          </div>
        </header>

        {/* Welcome Banner */}
        <div className="p-6 rounded-2xl bg-gradient-to-r from-primary/10 via-primary/5 to-transparent border border-primary/20 space-y-2">
          <div className="flex items-center gap-2 text-primary font-semibold text-sm">
            <Sparkles className="size-4" />
            <span>Approved Trade Partner Registration (S16 &amp; DB16)</span>
          </div>
          <h2 className="text-xl font-bold">
            Welcome, {formData.vendor_name || recordData.vendor_name}!
          </h2>
          <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
            Please confirm your trade credentials and upload your required compliance documents below. Once submitted, your credentials will automatically flow into our vendor directory as <strong className="text-foreground">vendor-supplied</strong> records and authorize you for project work orders.
          </p>
        </div>

        {/* Success Modal/Banner if already approved */}
        {submittedSuccess && complianceEval.isApproved && (
          <div className="p-6 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-950 dark:text-emerald-200 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="size-12 rounded-xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="size-7" />
              </div>
              <div>
                <h3 className="font-bold text-base text-emerald-800 dark:text-emerald-300">
                  You are an Approved Trade Partner!
                </h3>
                <p className="text-xs text-emerald-700/80 dark:text-emerald-400/80 mt-0.5">
                  All mandatory compliance items (W-9, active COI, and license) are verified. Your vendor account is active.
                </p>
              </div>
            </div>
            <Badge className="bg-emerald-600 text-white shrink-0">
              Status: Verified
            </Badge>
          </div>
        )}

        {/* Main Onboarding Form */}
        <form onSubmit={handleSubmitOnboarding} className="space-y-8">
          
          {/* Section 1: Trade & Contact Details */}
          <div className="p-6 rounded-2xl bg-card border border-border shadow-sm space-y-6">
            <div className="flex items-center gap-3 pb-3 border-b border-border">
              <div className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold text-sm">
                1
              </div>
              <div>
                <h3 className="font-bold text-base">Trade &amp; Contact Details</h3>
                <p className="text-xs text-muted-foreground">Confirm your company details and contractor license number</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="vendor_name" className="text-xs font-semibold">Legal Company Name *</Label>
                <Input
                  id="vendor_name"
                  value={formData.vendor_name || ""}
                  onChange={(e) => setFormData({ ...formData, vendor_name: e.target.value })}
                  placeholder="e.g. Signature Drywall LLC"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="trade_category" className="text-xs font-semibold">Primary Trade / Category *</Label>
                <Input
                  id="trade_category"
                  value={formData.trade_category || ""}
                  onChange={(e) => setFormData({ ...formData, trade_category: e.target.value })}
                  placeholder="e.g. Drywall, Electrical, Plumbing"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="contact_name" className="text-xs font-semibold">Primary Contact Name</Label>
                <Input
                  id="contact_name"
                  value={formData.contact_name || ""}
                  onChange={(e) => setFormData({ ...formData, contact_name: e.target.value })}
                  placeholder="e.g. John Doe"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-xs font-semibold">Email Address *</Label>
                <Input
                  id="email"
                  type="email"
                  value={formData.email || ""}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="vendor@company.com"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="phone" className="text-xs font-semibold">Phone Number</Label>
                <Input
                  id="phone"
                  value={formData.phone || ""}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="(555) 123-4567"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="license_number" className="text-xs font-semibold flex items-center justify-between">
                  <span>Contractor License # *</span>
                  <span className="text-[10px] text-primary font-mono font-normal">DB16 Requirement</span>
                </Label>
                <Input
                  id="license_number"
                  value={formData.license_number || ""}
                  onChange={(e) => setFormData({ ...formData, license_number: e.target.value })}
                  placeholder="e.g. CGC-1528491"
                  required
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="address" className="text-xs font-semibold">Business Address</Label>
                <Input
                  id="address"
                  value={formData.address || ""}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="Street address, City, State ZIP"
                />
              </div>

              {/* Password Setup for Permanent Account (only if guest/not registered yet) */}
              {!isAlreadyRegistered && !accountCreated && (
                <div className="space-y-1.5 sm:col-span-2 pt-2 border-t border-border/50">
                  <Label htmlFor="account_password" className="text-xs font-semibold flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <KeyRound className="size-3.5 text-primary" /> Create Portal Password (Optional)
                    </span>
                    <span className="text-[10px] text-muted-foreground font-normal">
                      Set a password to log back in anytime to update expired insurance &amp; view projects
                    </span>
                  </Label>
                  <Input
                    id="account_password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Set a password (min 6 characters) to save your permanent account"
                    autoComplete="new-password"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Section 2: Mandatory Compliance Documents (DB16) */}
          <div className="p-6 rounded-2xl bg-card border border-border shadow-sm space-y-6">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div className="flex items-center gap-3">
                <div className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold text-sm">
                  2
                </div>
                <div>
                  <h3 className="font-bold text-base flex items-center gap-2">
                    Required Compliance Credentials
                    <Badge variant="outline" className="text-[10px] uppercase font-mono border-primary/30 text-primary">
                      DB16 Mandatory
                    </Badge>
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Upload your current W-9, COI with active dates, and contractor license
                  </p>
                </div>
              </div>

              <div className="text-right text-xs">
                <span className="text-muted-foreground">Mandatory progress: </span>
                <strong className={complianceEval.missing.length === 0 ? "text-emerald-500" : "text-amber-500"}>
                  {3 - complianceEval.missing.length} / 3 Completed
                </strong>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              
              {/* Card 1: W-9 Form */}
              <div className={`p-4 rounded-xl border transition-all ${
                formData.w9_url ? "border-emerald-500/40 bg-emerald-500/5" : "border-border hover:border-primary/40 bg-muted/20"
              } flex flex-col justify-between space-y-3`}>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-bold text-sm">
                      <FileText className="size-4 text-primary" />
                      <span>1. W-9 Form</span>
                    </div>
                    {formData.w9_url ? (
                      <Badge className="bg-emerald-500 text-white text-[10px] gap-1 px-1.5 py-0.5">
                        <Check className="size-2.5" /> Uploaded
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-destructive border-destructive/30 text-[10px] px-1.5 py-0.5">
                        Mandatory
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Signed IRS W-9 form for tax classification and 1099 reporting.
                  </p>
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
                    accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.[0]) {
                        void handleUploadFile(e.target.files[0], "w9");
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant={formData.w9_url ? "outline" : "default"}
                    size="sm"
                    className="w-full gap-1.5 text-xs h-8"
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

              {/* Card 2: Certificate of Insurance (COI) */}
              <div className={`p-4 rounded-xl border transition-all ${
                formData.coi_url && !complianceEval.expired.length ? "border-emerald-500/40 bg-emerald-500/5" : "border-border hover:border-primary/40 bg-muted/20"
              } flex flex-col justify-between space-y-3`}>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-bold text-sm">
                      <ShieldCheck className="size-4 text-primary" />
                      <span>2. COI Insurance</span>
                    </div>
                    {formData.coi_url ? (
                      formData.coi_expiration_date && new Date(formData.coi_expiration_date) >= new Date() ? (
                        <Badge className="bg-emerald-500 text-white text-[10px] gap-1 px-1.5 py-0.5">
                          <Check className="size-2.5" /> Valid
                        </Badge>
                      ) : (
                        <Badge className="bg-destructive text-white text-[10px] gap-1 px-1.5 py-0.5">
                          <AlertTriangle className="size-2.5" /> Expired
                        </Badge>
                      )
                    ) : (
                      <Badge variant="outline" className="text-destructive border-destructive/30 text-[10px] px-1.5 py-0.5">
                        Mandatory
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    General Liability insurance certificate with active coverage dates.
                  </p>

                  <div className="space-y-1">
                    <Label htmlFor="coi_exp" className="text-[11px] font-semibold text-foreground flex items-center justify-between">
                      <span>COI Expiration Date *</span>
                      {formData.coi_expiration_date && (
                        <span className={`text-[9px] font-mono ${
                          new Date(formData.coi_expiration_date) >= new Date() ? "text-emerald-500" : "text-destructive font-bold"
                        }`}>
                          {new Date(formData.coi_expiration_date) >= new Date() ? "Coverage Active" : "Date in Past!"}
                        </span>
                      )}
                    </Label>
                    <Input
                      id="coi_exp"
                      type="date"
                      value={formData.coi_expiration_date || ""}
                      onChange={(e) => setFormData({ ...formData, coi_expiration_date: e.target.value })}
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
                    accept=".pdf,.png,.jpg,.jpeg"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.[0]) {
                        void handleUploadFile(e.target.files[0], "coi", formData.coi_expiration_date || undefined);
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant={formData.coi_url ? "outline" : "default"}
                    size="sm"
                    className="w-full gap-1.5 text-xs h-8"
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

              {/* Card 3: Contractor License */}
              <div className={`p-4 rounded-xl border transition-all ${
                formData.license_url || formData.license_number ? "border-emerald-500/40 bg-emerald-500/5" : "border-border hover:border-primary/40 bg-muted/20"
              } flex flex-col justify-between space-y-3`}>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-bold text-sm">
                      <HardHat className="size-4 text-primary" />
                      <span>3. Trade License</span>
                    </div>
                    {formData.license_url || formData.license_number ? (
                      <Badge className="bg-emerald-500 text-white text-[10px] gap-1 px-1.5 py-0.5">
                        <Check className="size-2.5" /> Supplied
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-destructive border-destructive/30 text-[10px] px-1.5 py-0.5">
                        Mandatory
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    State trade license or workers comp exemption verification.
                  </p>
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
                    accept=".pdf,.png,.jpg,.jpeg"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.[0]) {
                        void handleUploadFile(e.target.files[0], "license");
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant={formData.license_url ? "outline" : "default"}
                    size="sm"
                    className="w-full gap-1.5 text-xs h-8"
                    disabled={uploadingDocType === "license"}
                    onClick={() => licenseInputRef.current?.click()}
                  >
                    {uploadingDocType === "license" ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Upload className="size-3" />
                    )}
                    <span>{formData.license_url ? "Replace License" : "Upload License Document"}</span>
                  </Button>
                </div>
              </div>

            </div>
          </div>

          {/* Section 3: Assigned Projects View */}
          <div className="p-6 rounded-2xl bg-card border border-border shadow-sm space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-border">
              <div className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold text-sm">
                3
              </div>
              <div>
                <h3 className="font-bold text-base">Assigned Project Scopes</h3>
                <p className="text-xs text-muted-foreground">
                  Projects and trade work you are currently assigned to {recordData?.company_name ? `with ${recordData.company_name}` : ""}
                </p>
              </div>
            </div>

            {formData.assigned_projects && formData.assigned_projects.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {formData.assigned_projects.map((proj) => (
                  <div key={proj.id} className="p-3.5 rounded-xl border border-border bg-muted/20 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm flex items-center gap-1.5">
                        <FolderGit2 className="size-3.5 text-primary" /> {proj.name}
                      </span>
                      <Badge variant="outline" className="text-[10px] font-mono">
                        Active Scope
                      </Badge>
                    </div>
                    {proj.address && (
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        <MapPin className="size-3" /> {proj.address}
                      </p>
                    )}
                    <p className="text-xs text-primary font-medium mt-1">
                      Scope: {proj.trade_scope || "Subcontract Agreement"}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-6 rounded-xl border border-dashed border-border text-center text-xs text-muted-foreground">
                No specific projects assigned yet. Your company will be eligible for bid packages and purchase orders upon approval.
              </div>
            )}
          </div>

          {/* Section 4: Submission Footer */}
          <div className={`p-6 rounded-2xl border shadow-lg flex flex-col sm:flex-row items-center justify-between gap-4 transition-all ${
            complianceEval.isApproved
              ? "bg-emerald-500/5 border-emerald-500/30"
              : "bg-card border-border"
          }`}>
            <div className="space-y-1 text-center sm:text-left">
              <div className="flex items-center justify-center sm:justify-start gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Compliance Evaluation:</span>
                {complianceEval.isApproved ? (
                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                    <CheckCircle2 className="size-4" /> All DB16 Criteria Met (Active &amp; Approved)
                  </span>
                ) : (
                  <span className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                    <AlertTriangle className="size-4" /> Missing: {complianceEval.missing.concat(complianceEval.expired).join(", ")}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {complianceEval.isApproved
                  ? "Your credentials are confirmed as vendor-supplied and synchronized to the builder's vendor directory."
                  : "Upload the missing documents above to activate your vendor approval and qualify for purchase orders."}
              </p>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
              {complianceEval.isApproved && (
                <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 gap-1.5 py-1.5 px-3 text-xs hidden md:flex font-semibold">
                  <CheckCircle2 className="size-3.5" /> Approved Vendor
                </Badge>
              )}

              <Button
                type="submit"
                size="lg"
                disabled={isSubmitting}
                variant={complianceEval.isApproved ? "outline" : "default"}
                className={`gap-2 min-h-[48px] px-8 font-bold shadow-md w-full sm:w-auto ${
                  complianceEval.isApproved ? "border-emerald-500/40 hover:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : ""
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

        </form>

      </div>

      {/* Vendor Profile & Account Dialog */}
      <Dialog open={isProfileModalOpen} onOpenChange={setIsProfileModalOpen}>
        <DialogContent className="max-w-md sm:max-w-lg p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg">
              <User className="size-5 text-primary" />
              <span>Vendor Profile &amp; Account</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Your registered trade partner details and active portal credentials.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            <div className="p-4 rounded-xl bg-muted/40 border border-border flex items-center gap-4">
              <div className="size-12 rounded-xl bg-primary/20 text-primary font-bold text-lg flex items-center justify-center border border-primary/30 shrink-0">
                {(formData.vendor_name || recordData.vendor_name || "V")
                  .split(" ")
                  .map((n: string) => n[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-bold text-sm truncate">
                  {formData.vendor_name || recordData.vendor_name}
                </p>
                <p className="text-xs text-muted-foreground truncate">
                  {formData.email || recordData.email}
                </p>
                <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                  <Badge variant="outline" className="text-[10px] py-0 px-2">
                    {formData.trade_category || "General Contractor"}
                  </Badge>
                  {complianceEval.isApproved ? (
                    <Badge className="text-[10px] py-0 px-2 bg-emerald-500/15 text-emerald-600 border-emerald-500/30">
                      Approved DB16
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px] py-0 px-2 bg-amber-500/10 text-amber-600 border-amber-500/30">
                      Verification Pending
                    </Badge>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg border border-border bg-card">
                <p className="text-muted-foreground font-medium text-[11px]">Inviting Builder</p>
                <p className="font-semibold mt-0.5 truncate">{recordData.company_name || "Apex Construction"}</p>
              </div>
              <div className="p-3 rounded-lg border border-border bg-card">
                <p className="text-muted-foreground font-medium text-[11px]">Contact Person</p>
                <p className="font-semibold mt-0.5 truncate">{formData.contact_name || recordData.contact_name || "Primary Contact"}</p>
              </div>
              <div className="p-3 rounded-lg border border-border bg-card">
                <p className="text-muted-foreground font-medium text-[11px]">Phone Number</p>
                <p className="font-semibold mt-0.5 truncate">{formData.phone || recordData.phone || "Not set"}</p>
              </div>
              <div className="p-3 rounded-lg border border-border bg-card">
                <p className="text-muted-foreground font-medium text-[11px]">Contractor License</p>
                <p className="font-semibold mt-0.5 truncate font-mono">{formData.license_number || "Pending entry"}</p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-border bg-card space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold">Portal Password &amp; Security</p>
                  <p className="text-[11px] text-muted-foreground">Manage your credentials anytime</p>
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

            <div className="pt-2 flex items-center justify-between border-t border-border">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={handleLogout}
                disabled={isLoggingOut}
                className="gap-2 text-xs"
              >
                <LogOut className="size-3.5" />
                <span>Log Out of Portal</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsProfileModalOpen(false)}
                className="text-xs"
              >
                Close
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
