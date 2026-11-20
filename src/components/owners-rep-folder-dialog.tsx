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
  FileCheck,
  Clock,
  Loader2,
  CheckCircle2,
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

export function OwnersRepFolderDialog({
  open,
  onOpenChange,
  dealId,
  onOpenSignAgreement,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  dealId?: string | null;
  onOpenSignAgreement?: () => void;
}) {
  const qc = useQueryClient();
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [contractTitle, setContractTitle] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: folderData, isLoading: docsLoading } = useQuery({
    queryKey: ["owners-rep-module-documents", dealId ?? "all"],
    queryFn: () => getOwnersRepDocuments(dealId),
    enabled: open,
  });

  const { data: signedAgreement } = useQuery({
    queryKey: ["owners-rep-signed-agreement-module", dealId ?? "all"],
    queryFn: async () => {
      try {
        const ag = await getSignedOwnersRepAgreement({ data: { dealId: dealId ?? null } });
        return ag as SignedAgreement | null;
      } catch {
        return null;
      }
    },
    enabled: open,
  });

  const storedContracts = folderData?.documents ?? [];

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
        description: `"${res.fileName}" is filed in the "${OWNERS_REP_FOLDER_NAME}" folder in this module.`,
      });

      setUploadModalOpen(false);
      setUploadFile(null);
      setContractTitle("");
      qc.invalidateQueries({ queryKey: ["owners-rep-module-documents"] });
      qc.invalidateQueries({ queryKey: ["owners-rep-documents"] });
      qc.invalidateQueries({ queryKey: ["deal-documents"] });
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
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col gap-4 overflow-hidden">
          <DialogHeader className="pb-2 border-b border-border/70">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <FolderOpen className="size-5" />
                </div>
                <div>
                  <DialogTitle className="font-display font-bold text-lg flex items-center gap-2">
                    {OWNERS_REP_FOLDER_NAME} Folder
                    <Badge variant="outline" className="text-[11px] font-mono font-normal">
                      This Module
                    </Badge>
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    Contracts, executed agreements, and documents filed in this Owner's Representative module.
                  </DialogDescription>
                </div>
              </div>

              <Button
                size="sm"
                onClick={() => setUploadModalOpen(true)}
                className="gap-1.5 h-8 text-xs shrink-0"
              >
                <Plus className="size-3.5" />
                Store Contract
              </Button>
            </div>
          </DialogHeader>

          {/* Active Agreement Summary banner if available */}
          {signedAgreement?.status === "signed" && (
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="size-4 text-emerald-500 shrink-0" />
                <div className="min-w-0">
                  <span className="font-semibold text-foreground">
                    Active Signed Agreement: {signedAgreement.tier_label || signedAgreement.tier}
                  </span>
                  <div className="text-[11px] text-muted-foreground">
                    Fee: {money(Number(signedAgreement.fee))} • Due at signing:{" "}
                    {money(Number(signedAgreement.mobilization_fee) + Number(signedAgreement.onboarding_fee))} •{" "}
                    {money(Number(signedAgreement.monthly_installment))} monthly
                  </div>
                </div>
              </div>
              <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-[10px] shrink-0 font-mono">
                Executed
              </Badge>
            </div>
          )}

          {/* Stored Documents List */}
          <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 min-h-[220px]">
            {docsLoading ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-5 animate-spin text-primary" />
                <span>Loading contracts in this module folder…</span>
              </div>
            ) : storedContracts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border/80 bg-muted/20 p-8 text-center space-y-3 my-4">
                <div className="mx-auto h-11 w-11 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
                  <FileText className="size-5.5" />
                </div>
                <div className="space-y-1 max-w-sm mx-auto">
                  <div className="text-sm font-display font-semibold text-foreground">
                    No contracts in this folder yet
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Contracts signed or stored in this Owner's Representative module will appear here automatically.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setUploadModalOpen(true)}
                    className="gap-1.5 text-xs h-8"
                  >
                    <Upload className="size-3.5" /> Store / Upload Contract
                  </Button>
                  {onOpenSignAgreement && (
                    <Button
                      size="sm"
                      onClick={() => {
                        onOpenChange(false);
                        onOpenSignAgreement();
                      }}
                      className="gap-1.5 text-xs h-8"
                    >
                      <FileCheck className="size-3.5" /> Review &amp; Sign Agreement
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                  Stored Contracts ({storedContracts.length})
                </div>
                {storedContracts.map((doc) => (
                  <div
                    key={doc.id}
                    className="rounded-xl border border-border bg-card p-3 flex items-center justify-between gap-3 hover:border-primary/40 transition shadow-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-8 w-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <FileText className="size-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-foreground truncate max-w-sm" title={doc.name}>
                          {doc.name}
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-muted-foreground mt-0.5">
                          <span>{formatBytes(doc.size_bytes)}</span>
                          <span>•</span>
                          <span>{new Date(doc.created_at).toLocaleDateString()}</span>
                          <span className="px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono text-[9px]">
                            Stored in Folder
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
                        className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                      >
                        <Eye className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDownloadDoc(doc)}
                        title="Download Document"
                        className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                      >
                        <Download className="size-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <DialogFooter className="pt-2 border-t border-border/70 flex items-center justify-between sm:justify-between w-full">
            <div className="text-[11px] text-muted-foreground flex items-center gap-1.5">
              <ShieldCheck className="size-3.5 text-primary" />
              <span>Owner's Representative Contracts Vault</span>
            </div>
            <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Upload/Store Modal */}
      <Dialog open={uploadModalOpen} onOpenChange={setUploadModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display font-bold text-base flex items-center gap-2">
              <FolderOpen className="size-4.5 text-primary" />
              Store Contract in {OWNERS_REP_FOLDER_NAME}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Uploaded files are stored directly into this module's folder for instant access and record-keeping.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleUploadContract} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="module-contract-title" className="text-xs font-semibold">
                Contract Title / Description (optional)
              </Label>
              <Input
                id="module-contract-title"
                placeholder="e.g. Owner's Rep Agreement Addendum, Signed Contract"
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
                    <div className="text-xs font-medium text-foreground">Click to select contract PDF</div>
                    <div className="text-[11px] text-muted-foreground">Supports PDF up to 50MB</div>
                  </div>
                )}
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setUploadModalOpen(false)}
                disabled={uploading}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={!uploadFile || uploading} className="gap-1.5">
                {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                {uploading ? "Storing…" : "Store in Folder"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
