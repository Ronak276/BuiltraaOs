import { useState, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ShieldCheck,
  FileText,
  Upload,
  FolderOpen,
  Download,
  Eye,
  Plus,
  ArrowRight,
  Sparkles,
  CheckCircle2,
  Calendar,
  Layers,
  FileCheck,
  Clock,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  OWNERS_REP_FOLDER_NAME,
  getOwnersRepDocuments,
  uploadContractToOwnersRepFolder,
  type StoredDocRow,
} from "@/lib/owners-rep-storage";
import { getSignedOwnersRepAgreement, type SignedAgreement } from "@/lib/owners-rep.functions";
import { money } from "@/lib/owners-rep-agreement";

function formatBytes(bytes: number | null) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function OwnersRepSection({
  dealId,
  dealAddress,
  onOpenAgreementDialog,
  onNavigateToDocumentsFolder,
}: {
  dealId?: string | null;
  dealAddress?: string | null;
  onOpenAgreementDialog?: () => void;
  onNavigateToDocumentsFolder?: (folderName: string) => void;
}) {
  const qc = useQueryClient();
  const [storeModalOpen, setStoreModalOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [contractTitle, setContractTitle] = useState("");
  const [uploading, setUploading] = useState(false);
  const [viewingDoc, setViewingDoc] = useState<StoredDocRow | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 1. Fetch documents in the "Owner's Representative" folder
  const { data: folderData, isLoading: docsLoading } = useQuery({
    queryKey: ["owners-rep-documents", dealId ?? "all"],
    queryFn: () => getOwnersRepDocuments(dealId),
  });

  // 2. Fetch latest signed agreement for this deal or account
  const { data: signedAgreement, isLoading: agreementLoading } = useQuery({
    queryKey: ["owners-rep-signed-agreement", dealId ?? "all"],
    queryFn: async () => {
      try {
        const ag = await getSignedOwnersRepAgreement({ data: { dealId: dealId ?? null } });
        return ag as SignedAgreement | null;
      } catch {
        return null;
      }
    },
  });

  const storedContracts = folderData?.documents ?? [];
  const hasFolder = !!folderData?.folder;

  const handleUploadContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      toast.error("Please select a contract PDF to store.");
      return;
    }
    setUploading(true);
    try {
      const res = await uploadContractToOwnersRepFolder({
        dealId,
        file: uploadFile,
        docTitle: contractTitle || undefined,
      });

      toast.success("Contract stored successfully", {
        description: `"${res.fileName}" is filed in Documents under "${OWNERS_REP_FOLDER_NAME}".`,
      });

      setStoreModalOpen(false);
      setUploadFile(null);
      setContractTitle("");
      qc.invalidateQueries({ queryKey: ["owners-rep-documents", dealId] });
      qc.invalidateQueries({ queryKey: ["deal-documents", dealId] });
      qc.invalidateQueries({ queryKey: ["deal", dealId] });
    } catch (err: any) {
      toast.error("Failed to store contract", {
        description: err.message || "An unexpected error occurred.",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadDoc = async (doc: StoredDocRow) => {
    if (!doc.storage_path) {
      toast.error("No storage path found for this document.");
      return;
    }
    try {
      const { data, error } = await supabase.storage
        .from("deal-files")
        .download(doc.storage_path);
      if (error || !data) throw error || new Error("Could not download file");

      const url = URL.createObjectURL(data);
      const a = document.createElement("a");
      a.href = url;
      a.download = doc.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast.error("Download failed", { description: err.message });
    }
  };

  const handleViewDoc = async (doc: StoredDocRow) => {
    if (!doc.storage_path) {
      toast.error("No storage path available to preview.");
      return;
    }
    try {
      // Secure private access: create temporary signed URL valid for 1 hour
      const { data, error } = await supabase.storage
        .from("deal-files")
        .createSignedUrl(doc.storage_path, 3600);

      if (data?.signedUrl) {
        window.open(data.signedUrl, "_blank");
      } else {
        await handleDownloadDoc(doc);
      }
    } catch {
      await handleDownloadDoc(doc);
    }
  };

  return (
    <div className="rounded-3xl border border-border bg-card p-6 shadow-sm space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/70">
        <div className="flex items-start gap-3">
          <div className="h-11 w-11 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0 border border-primary/20">
            <ShieldCheck className="size-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display font-bold text-lg text-foreground">
                Owner's Representative
              </h3>
              {signedAgreement?.status === "signed" ? (
                <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-medium text-xs gap-1">
                  <CheckCircle2 className="size-3" />
                  Executed · {signedAgreement.tier_label || signedAgreement.tier}
                </Badge>
              ) : (
                <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                  Engagement Available
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 max-w-xl leading-relaxed">
              Your independent advocate tracking the build, managing schedule and draw payments, and coordinating contractors on your behalf.
            </p>
          </div>
        </div>

        {/* Header Actions */}
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setStoreModalOpen(true)}
            className="gap-1.5 h-8 text-xs border-primary/30 text-primary hover:bg-primary/5 hover:border-primary"
          >
            <Plus className="size-3.5" />
            Store Contract
          </Button>

          {onOpenAgreementDialog && (
            <Button
              size="sm"
              onClick={onOpenAgreementDialog}
              className="gap-1.5 h-8 text-xs font-medium"
            >
              <FileCheck className="size-3.5" />
              {signedAgreement?.status === "signed" ? "View / Re-sign Agreement" : "Review & Sign Agreement"}
            </Button>
          )}
        </div>
      </div>

      {/* Contracts & Filing Section */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="text-xs font-display font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <FolderOpen className="size-3.5 text-primary" />
              Stored Contracts &amp; Documents
            </div>
            <span className="text-[11px] font-mono text-muted-foreground/70 bg-muted px-2 py-0.5 rounded-full">
              {storedContracts.length} {storedContracts.length === 1 ? "file" : "files"}
            </span>
          </div>

          {onNavigateToDocumentsFolder && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigateToDocumentsFolder(OWNERS_REP_FOLDER_NAME)}
              className="h-7 text-[11px] text-primary gap-1 px-2 hover:bg-primary/5"
            >
              Open folder in Documents Vault
              <ArrowRight className="size-3" />
            </Button>
          )}
        </div>

        {/* Contracts List / Empty State */}
        {docsLoading ? (
          <div className="rounded-2xl border border-dashed border-border p-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin text-primary" />
            Loading Owner's Representative contracts…
          </div>
        ) : storedContracts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border/80 bg-muted/20 p-6 text-center space-y-3">
            <div className="mx-auto h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <FileText className="size-5" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <div className="text-sm font-display font-semibold text-foreground">
                No contracts stored in this section yet
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                When you sign an Owner's Representative agreement, it is automatically stored in the dedicated{" "}
                <span className="font-semibold text-foreground">"{OWNERS_REP_FOLDER_NAME}"</span> folder. You can also upload existing contracts and addendums here.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setStoreModalOpen(true)}
                className="gap-1.5 text-xs h-8"
              >
                <Upload className="size-3.5" /> Store / Upload Contract
              </Button>
              {onOpenAgreementDialog && (
                <Button size="sm" onClick={onOpenAgreementDialog} className="gap-1.5 text-xs h-8">
                  <Sparkles className="size-3.5" /> Sign Agreement
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {storedContracts.map((doc) => (
              <div
                key={doc.id}
                className="rounded-2xl border border-border/80 bg-card hover:border-primary/40 transition-colors p-3.5 flex items-start justify-between gap-3 shadow-xs"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0 mt-0.5">
                    <FileText className="size-4.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground truncate" title={doc.name}>
                      {doc.name}
                    </div>
                    <div className="flex items-center gap-2 mt-1 text-[10px] text-muted-foreground">
                      <span>{formatBytes(doc.size_bytes)}</span>
                      <span>•</span>
                      <span>{new Date(doc.created_at).toLocaleDateString()}</span>
                      <span className="px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono">
                        Stored
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleViewDoc(doc)}
                    title="View Document"
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                  >
                    <Eye className="size-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDownloadDoc(doc)}
                    title="Download Document"
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                  >
                    <Download className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Engagement Summary (if active) */}
      {signedAgreement?.status === "signed" && (
        <div className="rounded-2xl border border-border/70 bg-muted/20 p-4 space-y-3">
          <div className="text-xs font-display font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Layers className="size-3.5 text-primary" />
            Executed Engagement Terms
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl border border-border/50 bg-background/50 p-2.5">
              <div className="text-[10px] text-muted-foreground uppercase font-mono tracking-wider">Tier</div>
              <div className="font-semibold mt-0.5">{signedAgreement.tier_label || signedAgreement.tier}</div>
            </div>
            <div className="rounded-xl border border-border/50 bg-background/50 p-2.5">
              <div className="text-[10px] text-muted-foreground uppercase font-mono tracking-wider">Total Fee</div>
              <div className="font-mono font-semibold mt-0.5">{money(Number(signedAgreement.fee))}</div>
            </div>
            <div className="rounded-xl border border-border/50 bg-background/50 p-2.5">
              <div className="text-[10px] text-muted-foreground uppercase font-mono tracking-wider">Due at Signing</div>
              <div className="font-mono font-semibold mt-0.5">
                {money(Number(signedAgreement.mobilization_fee) + Number(signedAgreement.onboarding_fee))}
              </div>
            </div>
            <div className="rounded-xl border border-border/50 bg-background/50 p-2.5">
              <div className="text-[10px] text-muted-foreground uppercase font-mono tracking-wider">Monthly</div>
              <div className="font-mono font-semibold mt-0.5">
                {money(Number(signedAgreement.monthly_installment))} × {signedAgreement.installment_count}mo
              </div>
            </div>
          </div>
          {signedAgreement.signed_name && (
            <div className="text-[11px] text-muted-foreground flex items-center gap-2 pt-1 border-t border-border/40">
              <Clock className="size-3.5 text-primary shrink-0" />
              <span>
                Legally executed by <strong className="text-foreground">{signedAgreement.signed_name}</strong> on{" "}
                {new Date(signedAgreement.signed_at || Date.now()).toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Store Contract Dialog Modal */}
      <Dialog open={storeModalOpen} onOpenChange={setStoreModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display font-bold text-lg flex items-center gap-2">
              <FolderOpen className="size-5 text-primary" />
              Store Contract in Owner's Representative Section
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Files uploaded here are automatically stored in the dedicated{" "}
              <strong className="text-foreground">"{OWNERS_REP_FOLDER_NAME}"</strong> folder in your Document Vault.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleUploadContract} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="contract-title" className="text-xs font-semibold">
                Contract Title / Description (optional)
              </Label>
              <Input
                id="contract-title"
                placeholder="e.g. Owner's Rep Agreement Addendum, Executed GC Contract"
                value={contractTitle}
                onChange={(e) => setContractTitle(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Contract File (PDF)</Label>
              <div
                onClick={() => fileInputRef.current?.click()}
                className="rounded-2xl border-2 border-dashed border-border hover:border-primary/60 transition-colors p-6 text-center cursor-pointer bg-muted/10"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setUploadFile(f);
                      if (!contractTitle) {
                        setContractTitle(f.name.replace(/\.pdf$/i, ""));
                      }
                    }
                  }}
                />
                {uploadFile ? (
                  <div className="space-y-1">
                    <FileCheck className="size-6 text-emerald-500 mx-auto" />
                    <div className="text-xs font-semibold text-foreground truncate max-w-xs mx-auto">
                      {uploadFile.name}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {formatBytes(uploadFile.size)} • Click to choose another file
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <Upload className="size-6 text-muted-foreground mx-auto" />
                    <div className="text-xs font-medium text-foreground">Click to upload contract PDF</div>
                    <div className="text-[11px] text-muted-foreground">Supports PDF documents up to 50MB</div>
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-primary/5 border border-primary/15 p-2.5 text-[11px] text-muted-foreground flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary shrink-0" />
              <span>
                Filed directly into <strong className="text-foreground">Documents → {OWNERS_REP_FOLDER_NAME}</strong>
              </span>
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStoreModalOpen(false)}
                disabled={uploading}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={!uploadFile || uploading} className="gap-1.5">
                {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                {uploading ? "Storing…" : "Store Contract"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
