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
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
    data: recordData,
    isLoading,
    error,
    refetch,
  } = useQuery<VendorOnboardingRecord>({
    queryKey: ["vendor-onboard", token],
    queryFn: async () => {
      const res = await fetch(`/api/vendor-onboard?token=${encodeURIComponent(token)}`);
      if (!res.ok) {
        throw new Error("Unable to load invitation session. The link may have expired.");
      }
      const json = await res.json();
      return json.record;
    },
    retry: 1,
  });

  // Form states
  const [formData, setFormData] = useState<Partial<VendorOnboardingRecord>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadingDocType, setUploadingDocType] = useState<string | null>(null);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);

  // File input refs
  const w9InputRef = useRef<HTMLInputElement>(null);
  const coiInputRef = useRef<HTMLInputElement>(null);
  const licenseInputRef = useRef<HTMLInputElement>(null);

  // Initialize form state when record loads
  useEffect(() => {
    if (recordData) {
      setFormData(recordData);
      if (recordData.onboarding_status === "approved" || recordData.compliance_status === "approved") {
        setSubmittedSuccess(true);
      }
    }
  }, [recordData]);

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
      const path = `vendors/${vendorId}/${docType}-${Date.now()}-${safeName}`;

      try {
        const { error: upErr } = await supabase.storage
          .from("deal-files")
          .upload(path, file, { upsert: true });

        if (!upErr) {
          const { data: pub } = supabase.storage.from("deal-files").getPublicUrl(path);
          if (pub?.publicUrl) fileUrl = pub.publicUrl;
        }
      } catch (storageErr) {
        console.warn("Storage upload notice:", storageErr);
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
      refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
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

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-foreground py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-8">
        
        {/* Top Branding Header */}
        <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-6 rounded-2xl bg-card border border-border shadow-sm">
          <div className="flex items-center gap-4">
            <div className="size-12 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary font-display font-black text-xl">
              B
            </div>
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
                {recordData.company_name || "Apex Construction & Development"}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            {complianceEval.isApproved ? (
              <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 gap-1.5 py-1 px-3">
                <CheckCircle2 className="size-3.5" /> Approved Vendor
              </Badge>
            ) : complianceEval.complianceStatus === "action_required" ? (
              <Badge className="bg-destructive/15 text-destructive border-destructive/30 gap-1.5 py-1 px-3">
                <AlertTriangle className="size-3.5" /> Action Required (COI Expired)
              </Badge>
            ) : (
              <Badge variant="outline" className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 gap-1.5 py-1 px-3">
                <Clock className="size-3.5" /> Verification Pending
              </Badge>
            )}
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
                  Projects and trade work you are currently assigned to with {recordData.company_name}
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
          <div className="p-6 rounded-2xl bg-card border border-border shadow-lg flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="space-y-1 text-center sm:text-left">
              <div className="flex items-center justify-center sm:justify-start gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Compliance Evaluation:</span>
                {complianceEval.isApproved ? (
                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="size-3.5" /> All DB16 Criteria Met (Ready for Approval)
                  </span>
                ) : (
                  <span className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                    <AlertTriangle className="size-3.5" /> Missing: {complianceEval.missing.concat(complianceEval.expired).join(", ")}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Documents are tagged as vendor-supplied and synchronized directly to your company vendor record.
              </p>
            </div>

            <Button
              type="submit"
              size="lg"
              disabled={isSubmitting}
              className="gap-2 min-h-[48px] px-8 font-bold shadow-md w-full sm:w-auto"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>Verifying Credentials…</span>
                </>
              ) : (
                <>
                  <span>Save &amp; Complete Verification</span>
                  <ArrowRight className="size-4" />
                </>
              )}
            </Button>
          </div>

        </form>

      </div>
    </div>
  );
}
