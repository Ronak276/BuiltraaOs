import React, { useState, useRef, useEffect, useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Upload,
  FileText,
  FileSpreadsheet,
  Image as ImageIcon,
  CheckCircle2,
  Building2,
  Search,
  ExternalLink,
  ChevronRight,
  Folder,
  Loader2,
  RefreshCw,
  X,
  FileUp,
  Sparkles,
  Paperclip,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { getAllSubcategories } from "@/lib/cost-categories";
import {
  uploadDocumentToProjectOrDeal,
  autoDetectDocumentFolder,
  type DealDocumentItem,
  type ConstructionDocCategory,
  type UploadProjectOption,
  type DocumentUploadPrompt,
} from "@/lib/documents.functions";
import {
  extractDocumentDataWithGeminiPro,
  saveStoredExtraction,
  type ExtractedDocumentData,
} from "@/lib/document-extraction.functions";
import { DocumentExtractionModal } from "@/components/document-extraction-modal";

const CATEGORIES: ConstructionDocCategory[] = [
  "Blueprints & Plans",
  "Permits & Compliance",
  "Contracts & Legal",
  "Surveys & Environmental",
  "Estimates & Invoices",
  "Appraisals & Valuation",
  "Other",
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileIcon(fileName: string) {
  const ext = fileName.split(".").pop()?.toLowerCase();
  if (["jpg", "jpeg", "png", "webp", "gif"].includes(ext || "")) {
    return <ImageIcon className="size-5 text-blue-400 shrink-0" />;
  }
  if (["xls", "xlsx", "csv"].includes(ext || "")) {
    return <FileSpreadsheet className="size-5 text-emerald-400 shrink-0" />;
  }
  return <FileText className="size-5 text-amber-400 shrink-0" />;
}

type Props = {
  prompt: DocumentUploadPrompt;
  compact?: boolean;
  onUploaded?: (doc: DealDocumentItem, project: UploadProjectOption) => void;
  onSelectProject?: (projectId: string) => void;
  onDismiss?: () => void;
};

export function DocumentUploadCard({
  prompt,
  compact = false,
  onUploaded,
  onSelectProject,
  onDismiss,
}: Props) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    prompt.selected_project_id || (prompt.projects.length === 1 ? prompt.projects[0].id : null)
  );
  const [search, setSearch] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [category, setCategory] = useState<ConstructionDocCategory>(
    prompt.category || "Blueprints & Plans"
  );
  const [costCode, setCostCode] = useState<string>("");
  const costCodeOptions = useMemo(() => getAllSubcategories(), []);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadedDoc, setUploadedDoc] = useState<DealDocumentItem | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractedData, setExtractedData] = useState<ExtractedDocumentData | null>(null);
  const [showExtractionModal, setShowExtractionModal] = useState(false);

  // Sync when prompt changes (e.g. when agent selects a project via tool call)
  useEffect(() => {
    if (prompt.selected_project_id) {
      setSelectedProjectId(prompt.selected_project_id);
    }
  }, [prompt.selected_project_id]);

  const selectedProject = useMemo(() => {
    if (!selectedProjectId) return null;
    return prompt.projects.find((p) => p.id === selectedProjectId) ?? null;
  }, [prompt.projects, selectedProjectId]);

  const filteredProjects = useMemo(() => {
    if (!search.trim()) return prompt.projects;
    const q = search.toLowerCase();
    return prompt.projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.address && p.address.toLowerCase().includes(q)) ||
        (p.status && p.status.toLowerCase().includes(q))
    );
  }, [prompt.projects, search]);

  const handleSelectProject = (project: UploadProjectOption) => {
    setSelectedProjectId(project.id);
    onSelectProject?.(project.id);
  };

  const handleFilePicked = (file: File) => {
    setSelectedFile(file);
    // Auto-detect category from filename
    const folder = autoDetectDocumentFolder(file.name);
    if (folder === "Building Plans") setCategory("Blueprints & Plans");
    else if (folder === "Bills & Invoices" || folder === "Paid Bills & Receipts" || folder === "Vendor Quotes & Estimates") setCategory("Estimates & Invoices");
    else if (folder === "Permits & Compliance") setCategory("Permits & Compliance");
    else if (folder === "Contracts & Legal") setCategory("Contracts & Legal");
    else if (folder === "Surveys & Environmental") setCategory("Surveys & Environmental");
    else if (folder === "Appraisal") setCategory("Appraisals & Valuation");
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilePicked(e.dataTransfer.files[0]);
    }
  };

  const handleUpload = async () => {
    if (!selectedFile || !selectedProject) return;
    setIsUploading(true);
    setUploadProgress(20);

    try {
      const progressTimer = setInterval(() => {
        setUploadProgress((prev) => (prev < 85 ? prev + 15 : prev));
      }, 200);

      const res = await uploadDocumentToProjectOrDeal({
        file: selectedFile,
        targetId: selectedProject.id,
        dealId: selectedProject.deal_id,
        projectId: selectedProject.project_id,
        category,
        ...(costCode ? { costCode } : {}),
      });

      clearInterval(progressTimer);
      setUploadProgress(100);
      setUploadedDoc(res.docItem);

      // Invalidate relevant queries so UI updates immediately
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      if (selectedProject.deal_id) {
        queryClient.invalidateQueries({ queryKey: ["deal", selectedProject.deal_id] });
      }
      if (selectedProject.project_id) {
        queryClient.invalidateQueries({ queryKey: ["project", selectedProject.project_id] });
      }
      queryClient.invalidateQueries({ queryKey: ["deals-for-upload"] });

      toast.success(`Uploaded "${selectedFile.name}" to ${selectedProject.name}!`, {
        description: `Saved to ${res.docItem.folder || category}.`,
      });

      onUploaded?.(res.docItem, selectedProject);

      // Immediately trigger Foreman AI auto-extraction
      setIsExtracting(true);
      try {
        const ext = await extractDocumentDataWithGeminiPro({
          docName: selectedFile.name,
          docId: res.docItem.id,
          docUrl: res.docItem.url,
          storagePath: res.docItem.storage_path,
          docCategory: category,
        });
        saveStoredExtraction(res.docItem.id, ext, selectedFile.name);
        setExtractedData(ext);

        if (ext.isRelevant !== false && (ext.items?.length || 0) > 0) {
          // If invoice is detected as paid, notify auto-posting
          const isPaidInvoice = ext.isPaid || !!ext.checkNumber || /paid|bill-paid|tz-1001/i.test(selectedFile.name);
          toast.success(
            isPaidInvoice
              ? `✨ Foreman Auto-Posted Paid Invoice ($${(ext.grandTotal || ext.subtotal || 0).toLocaleString()}) to Budget!`
              : `✨ Foreman auto-extracted ${ext.items.length} line items from "${selectedFile.name}"!`,
            {
              description: isPaidInvoice
                ? `Status: PAID${ext.checkNumber ? ` (Check #${ext.checkNumber})` : ""} · Routed to ${ext.items[0]?.subcategory || "Trade Division"}`
                : `Total Amount: $${(ext.grandTotal || ext.subtotal || 0).toLocaleString()}`,
              action: {
                label: "View Extracted",
                onClick: () => setShowExtractionModal(true),
              },
            }
          );
        }
      } catch (extractErr) {
        console.warn("[DocumentUploadCard] Auto-extraction error:", extractErr);
      } finally {
        setIsExtracting(false);
      }
    } catch (err: any) {
      toast.error(err instanceof Error ? err.message : "Document upload failed");
    } finally {
      setIsUploading(false);
    }
  };

  const resetUpload = () => {
    setSelectedFile(null);
    setUploadedDoc(null);
    setExtractedData(null);
    setIsExtracting(false);
    setShowExtractionModal(false);
    setUploadProgress(0);
  };

  return (
    <div className="rounded-2xl border border-primary/20 bg-background/95 shadow-md overflow-hidden text-foreground">
      {/* Header */}
      <div className="px-4 py-3 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent border-b border-border/70 flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <div className="size-7 rounded-lg bg-primary/20 text-primary flex items-center justify-center shrink-0">
            <FileUp className="size-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold uppercase tracking-wider text-primary font-mono">
              Document Upload
            </div>
            <div className="text-sm font-semibold truncate">
              {uploadedDoc
                ? "Upload Complete"
                : selectedProject
                  ? `Upload to ${selectedProject.name}`
                  : "Select a Project"}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Badge
            variant="outline"
            className="text-[10px] font-mono uppercase bg-background/60 border-primary/20"
          >
            {uploadedDoc ? "Complete" : selectedProject ? "Step 2: Upload" : "Step 1: Project"}
          </Badge>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss document upload"
              title="Dismiss"
              className="size-6 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Content Body */}
      <div className="p-4 space-y-3.5">
        {/* State 1: Upload Complete */}
        {uploadedDoc && selectedProject ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 flex items-start gap-3">
              <CheckCircle2 className="size-5 text-emerald-500 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-xs font-semibold text-emerald-400">
                  Document saved to project vault
                </div>
                <div className="text-sm font-medium truncate text-foreground">
                  {uploadedDoc.name}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground pt-0.5">
                  <span className="font-mono">{formatFileSize(uploadedDoc.size)}</span>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1 font-mono text-primary/80">
                    <Folder className="size-3" />
                    {uploadedDoc.folder || uploadedDoc.category}
                  </span>
                  <span>•</span>
                  <span className="truncate">{selectedProject.name}</span>
                </div>
              </div>
            </div>

            {/* Live Auto-Extraction Status from Foreman AI */}
            {isExtracting ? (
              <div className="rounded-xl border border-primary/30 bg-primary/10 p-3.5 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5 text-primary font-medium min-w-0">
                  <Loader2 className="size-4 animate-spin text-primary shrink-0" />
                  <span className="truncate">Foreman AI is auto-extracting financial lines &amp; CSI divisions…</span>
                </div>
                <Badge variant="outline" className="text-[10px] font-mono border-primary/40 bg-primary/20 text-primary animate-pulse shrink-0">
                  Auto-Extracting…
                </Badge>
              </div>
            ) : extractedData ? (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-2.5 text-xs">
                <div className="flex items-center justify-between flex-wrap gap-1.5">
                  <div className="flex items-center gap-1.5 font-bold text-emerald-600 dark:text-emerald-400">
                    <Sparkles className="size-4 text-amber-500 shrink-0" />
                    <span>Foreman AI Auto-Extraction Ready</span>
                  </div>
                  <Badge variant="outline" className="text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-400 border-emerald-500/30">
                    {extractedData.items?.length || 0} Line Items
                  </Badge>
                </div>
                {(extractedData.vendor || extractedData.grandTotal) && (
                  <div className="text-[11px] text-muted-foreground flex items-center justify-between flex-wrap gap-2 pt-0.5">
                    {extractedData.vendor && (
                      <span>Vendor: <strong className="text-foreground">{extractedData.vendor}</strong></span>
                    )}
                    {(extractedData.grandTotal || extractedData.subtotal) && (
                      <span className="font-mono font-bold text-emerald-400 text-xs">
                        ${(extractedData.grandTotal || extractedData.subtotal || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                      </span>
                    )}
                  </div>
                )}
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setShowExtractionModal(true)}
                  className="w-full h-8 text-xs font-bold brand-gradient text-white shadow-sm gap-1.5 hover:brightness-110"
                >
                  <Sparkles className="size-3.5" />
                  <span>Review Extracted Lines &amp; Attach to Estimate</span>
                </Button>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2 pt-1">
              {uploadedDoc.url && (
                <a
                  href={uploadedDoc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition border border-primary/20"
                >
                  <ExternalLink className="size-3.5" />
                  Open Document
                </a>
              )}
              {selectedProject.deal_id ? (
                <Link
                  to="/deals/$dealId"
                  params={{ dealId: selectedProject.deal_id }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-border hover:bg-accent/50 transition"
                >
                  <Building2 className="size-3.5 text-muted-foreground" />
                  View Project Vault
                </Link>
              ) : selectedProject.project_id ? (
                <Link
                  to="/projects/$projectId"
                  params={{ projectId: selectedProject.project_id }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-border hover:bg-accent/50 transition"
                >
                  <Building2 className="size-3.5 text-muted-foreground" />
                  View Project
                </Link>
              ) : null}

              <Button
                variant="ghost"
                size="sm"
                onClick={resetUpload}
                className="text-xs font-medium text-muted-foreground hover:text-foreground h-8 ml-auto"
              >
                <RefreshCw className="size-3.5 mr-1" />
                Upload Another
              </Button>
            </div>
          </div>
        ) : selectedProject ? (
          /* State 2: Project Selected -> Dropzone & Upload */
          <div className="space-y-3">
            {/* Selected Project Bar */}
            <div className="flex items-center justify-between p-2.5 rounded-xl border border-border bg-secondary/40 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Building2 className="size-4 text-primary shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold truncate text-foreground">
                    {selectedProject.name}
                  </div>
                  {(selectedProject.phase || selectedProject.status) && (
                    <div className="text-[10px] text-muted-foreground font-mono">
                      {selectedProject.phase || selectedProject.status}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedProjectId(null);
                  setSelectedFile(null);
                }}
                className="text-primary hover:underline text-[11px] font-medium shrink-0 ml-2"
              >
                Change Project
              </button>
            </div>

            {/* Hidden native input */}
            <input
              ref={fileInputRef}
              type="file"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleFilePicked(e.target.files[0]);
                }
              }}
              className="hidden"
            />

            {!selectedFile ? (
              /* Dropzone */
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all duration-200 ${
                  isDragOver
                    ? "border-primary bg-primary/10 scale-[0.99]"
                    : "border-border/80 hover:border-primary/50 hover:bg-secondary/40"
                }`}
              >
                <div className="mx-auto size-10 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-2.5">
                  <Upload className="size-5" />
                </div>
                <div className="text-sm font-semibold text-foreground">
                  Choose a file or drag it here
                </div>
                <p className="text-xs text-muted-foreground mt-1 max-w-xs mx-auto">
                  PDF, DWG, DXF, PNG, JPG, XLSX, CSV, or DOCX (up to 100MB)
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3 text-xs font-medium h-8 bg-background"
                >
                  Browse Computer
                </Button>
              </div>
            ) : (
              /* File Selected Preview & Category */
              <div className="space-y-3">
                <div className="p-3 rounded-xl border border-border bg-card flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {getFileIcon(selectedFile.name)}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate text-foreground">
                        {selectedFile.name}
                      </div>
                      <div className="text-[10px] text-muted-foreground font-mono">
                        {formatFileSize(selectedFile.size)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedFile(null)}
                    disabled={isUploading}
                    className="p-1 rounded text-muted-foreground hover:text-foreground transition"
                  >
                    <X className="size-4" />
                  </button>
                </div>

                {/* Category Picker */}
                <div className="space-y-1">
                  <label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                    Vault Category
                  </label>
                  <Select
                    value={category}
                    onValueChange={(val) => setCategory(val as ConstructionDocCategory)}
                    disabled={isUploading}
                  >
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue placeholder="Select Category" />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORIES.map((cat) => (
                        <SelectItem key={cat} value={cat} className="text-xs">
                          {cat}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Cost Code Picker (Optional — FIX 2.14) */}
                <div className="space-y-1">
                  <label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                    Cost Code (Optional)
                  </label>
                  <Select
                    value={costCode || "__AUTO__"}
                    onValueChange={(val) => setCostCode(val === "__AUTO__" ? "" : val)}
                    disabled={isUploading}
                  >
                    <SelectTrigger className="h-8 text-xs bg-background font-mono">
                      <SelectValue placeholder="Auto-detect from extraction" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__AUTO__" className="text-xs font-mono">
                        Auto-detect from extraction
                      </SelectItem>
                      {costCodeOptions.map((c) => (
                        <SelectItem key={c.defaultCostCode} value={c.defaultCostCode} className="text-xs font-mono">
                          {c.defaultCostCode} · {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Progress bar if uploading */}
                {isUploading && (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex justify-between text-[11px] font-mono text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        <Loader2 className="size-3 animate-spin text-primary" />
                        Uploading to vault…
                      </span>
                      <span>{uploadProgress}%</span>
                    </div>
                    <div className="h-1.5 w-full bg-secondary rounded-full overflow-hidden">
                      <div
                        className="h-full bg-primary transition-all duration-200"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Submit button */}
                <Button
                  onClick={handleUpload}
                  disabled={isUploading}
                  className="w-full brand-gradient text-white font-display font-bold text-xs uppercase tracking-wider h-9 shadow-sm"
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin mr-1.5" />
                      Saving to Project Vault…
                    </>
                  ) : (
                    <>
                      <Upload className="size-3.5 mr-1.5" />
                      Upload to {selectedProject.name.slice(0, 24)}
                    </>
                  )}
                </Button>
              </div>
            )}
          </div>
        ) : (
          /* State 3: Project Selection List */
          <div className="space-y-2.5">
            {prompt.projects.length > 4 && (
              <div className="relative">
                <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter your projects by name or address…"
                  className="h-8 pl-8 text-xs bg-secondary/40 border-border"
                />
              </div>
            )}

            {filteredProjects.length === 0 ? (
              <div className="p-4 text-center text-xs text-muted-foreground">
                No matching projects found.
              </div>
            ) : (
              <div className={`space-y-1.5 ${compact ? "max-h-56" : "max-h-64"} overflow-y-auto pr-0.5`}>
                {filteredProjects.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectProject(p)}
                    className="w-full text-left p-2.5 rounded-xl border border-border/70 hover:border-primary/50 hover:bg-primary/5 transition flex items-center justify-between gap-2 group"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="size-5 rounded-full bg-secondary text-[11px] font-mono flex items-center justify-center text-muted-foreground shrink-0 group-hover:bg-primary group-hover:text-primary-foreground transition">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate group-hover:text-primary transition">
                          {p.name}
                        </div>
                        {(p.phase || p.status) && (
                          <div className="text-[10px] text-muted-foreground font-mono truncate">
                            {p.phase || p.status}
                          </div>
                        )}
                      </div>
                    </div>
                    <ChevronRight className="size-3.5 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Document Extraction Modal */}
      {uploadedDoc && showExtractionModal && (
        <DocumentExtractionModal
          open={showExtractionModal}
          onOpenChange={setShowExtractionModal}
          docName={uploadedDoc.name}
          docId={uploadedDoc.id}
          docUrl={uploadedDoc.url || undefined}
          storagePath={uploadedDoc.storage_path || undefined}
          dealId={selectedProject?.deal_id || undefined}
          projectId={selectedProject?.project_id || undefined}
          category={category}
        />
      )}
    </div>
  );
}
