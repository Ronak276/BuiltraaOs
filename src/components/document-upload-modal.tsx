import React, { useRef, useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  Upload,
  FileText,
  FileSpreadsheet,
  Image as ImageIcon,
  FolderArchive,
  Layers,
  Loader2,
  X,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Folder,
  Sparkles,
  Building2,
} from "lucide-react";
import {
  uploadDealDocument,
  autoDetectDocumentFolder,
  DEFAULT_DOCUMENT_FOLDERS,
  type ConstructionDocCategory,
} from "@/lib/documents.functions";
import {
  Canonical5DocType,
  CANONICAL_5_DOC_TYPES,
  getDocTypeDefinition,
  detectDocumentTypeWithConfidence,
  saveStoredDocTag,
} from "@/lib/document-rules-engine";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const CATEGORIES: ConstructionDocCategory[] = [
  "Blueprints & Plans",
  "Permits & Compliance",
  "Contracts & Legal",
  "Surveys & Environmental",
  "Estimates & Invoices",
  "Appraisals & Valuation",
  "Other",
];

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dealId?: string;
  targetFolder?: string;
  availableFolders?: string[];
  onSuccess?: () => void;
};

export function DocumentUploadModal({
  open,
  onOpenChange,
  dealId: initialDealId,
  targetFolder: initialFolder,
  availableFolders = [],
  onSuccess,
}: Props) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [selectedDealId, setSelectedDealId] = useState<string>(initialDealId || "");
  const [selectedFolder, setSelectedFolder] = useState<string>(initialFolder || "auto");
  const [category, setCategory] = useState<ConstructionDocCategory>("Blueprints & Plans");
  const [isUploading, setIsUploading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploadStatuses, setUploadStatuses] = useState<Record<string, "idle" | "uploading" | "success" | "error">>({});

  // Synchronize when opened with a specific deal or folder
  useEffect(() => {
    if (initialDealId) setSelectedDealId(initialDealId);
    if (initialFolder) setSelectedFolder(initialFolder);
    else setSelectedFolder("auto");
  }, [initialDealId, initialFolder, open]);

  // Fetch deals if no initial deal was provided (e.g. global dashboard upload)
  const { data: deals = [] } = useQuery({
    queryKey: ["deals-for-upload"],
    enabled: open && !initialDealId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deals")
        .select("id, address, city, state")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  // Auto-select first deal if opened without one
  useEffect(() => {
    if (!selectedDealId && deals.length > 0) {
      setSelectedDealId(deals[0].id);
    }
  }, [deals, selectedDealId]);

  const allFolderOptions = Array.from(
    new Set([
      ...DEFAULT_DOCUMENT_FOLDERS,
      ...availableFolders,
    ])
  );

  const handleFilesAdded = (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    const added = Array.from(files);
    setSelectedFiles((prev) => {
      const existingNames = new Set(prev.map((f) => f.name + f.size));
      const filtered = added.filter((f) => !existingNames.has(f.name + f.size));
      return [...prev, ...filtered];
    });
  };

  const handleRemoveFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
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
      handleFilesAdded(e.dataTransfer.files);
    }
  };

  const handleSubmit = async () => {
    if (selectedFiles.length === 0) {
      toast.error("Please select at least one document to upload.");
      return;
    }
    const targetDealId = initialDealId || selectedDealId;
    if (!targetDealId) {
      toast.error("Please select a property for these documents.");
      return;
    }

    setIsUploading(true);
    let successCount = 0;

    // Initialize all statuses to idle
    const initialStatuses: Record<string, "idle" | "uploading" | "success" | "error"> = {};
    selectedFiles.forEach((file) => {
      initialStatuses[file.name + file.size] = "idle";
    });
    setUploadStatuses(initialStatuses);

    for (const file of selectedFiles) {
      const key = file.name + file.size;
      setUploadStatuses((prev) => ({ ...prev, [key]: "uploading" }));
      try {
        const destFolder =
          selectedFolder !== "auto"
            ? selectedFolder
            : autoDetectDocumentFolder(file.name, category);

        const uploaded = await uploadDealDocument({
          file,
          dealId: targetDealId,
          category,
          folder: destFolder,
        });
        if (uploaded?.id) {
          const aiTag = detectDocumentTypeWithConfidence(file.name);
          if (aiTag.type) saveStoredDocTag(uploaded.id, aiTag.type);
        }
        setUploadStatuses((prev) => ({ ...prev, [key]: "success" }));
        successCount++;
      } catch (err) {
        setUploadStatuses((prev) => ({ ...prev, [key]: "error" }));
        const msg = err instanceof Error ? err.message : "Upload failed.";
        toast.error(`Failed to upload "${file.name}": ${msg}`);
      }
    }

    setIsUploading(false);

    if (successCount > 0) {
      if (targetDealId) {
        queryClient.invalidateQueries({ queryKey: ["deal", targetDealId] });
        queryClient.invalidateQueries({ queryKey: ["deal-activities", targetDealId] });
        queryClient.invalidateQueries({ queryKey: ["deal-documents", targetDealId] });
      }
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      queryClient.invalidateQueries({ queryKey: ["categorized-bills-for-item"] });
    }

    if (successCount === selectedFiles.length) {
      toast.success(
        successCount === 1
          ? `Uploaded "${selectedFiles[0].name}" successfully!`
          : `Uploaded ${successCount} documents successfully!`
      );
      setTimeout(() => {
        setSelectedFiles([]);
        setUploadStatuses({});
        onOpenChange(false);
        if (onSuccess) onSuccess();
      }, 900);
    } else {
      if (successCount > 0) {
        toast.warning(`Uploaded ${successCount}/${selectedFiles.length} documents.`);
      }
      if (onSuccess) onSuccess();
    }
  };

  function formatBytes(bytes: number) {
    if (bytes === 0) return "0 Bytes";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  }

  function getFileIcon(fileName: string) {
    const ext = fileName.split(".").pop()?.toLowerCase();
    if (ext === "dwg" || ext === "dxf" || ext === "rvt" || ext === "ifc") {
      return <Layers className="size-5 text-amber-500 shrink-0" />;
    }
    if (ext === "xlsx" || ext === "xls" || ext === "csv") {
      return <FileSpreadsheet className="size-5 text-emerald-500 shrink-0" />;
    }
    if (ext === "png" || ext === "jpg" || ext === "jpeg" || ext === "webp") {
      return <ImageIcon className="size-5 text-blue-500 shrink-0" />;
    }
    if (ext === "zip" || ext === "7z") {
      return <FolderArchive className="size-5 text-purple-500 shrink-0" />;
    }
    return <FileText className="size-5 text-primary shrink-0" />;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg rounded-2xl p-6 bg-card border border-border shadow-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-bold flex items-center gap-2">
            <Upload className="size-5 text-primary" /> Upload Documents
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Upload blueprints, invoices, estimates, permits, or contracts. They will be auto-classified and organized into the appropriate property folders.
          </DialogDescription>
        </DialogHeader>

        {/* Property Selector (when opened from global dashboard) */}
        {!initialDealId && deals.length > 0 && (
          <div className="space-y-1.5 bg-muted/30 p-3 rounded-xl border border-border">
            <label className="text-xs font-semibold text-foreground flex items-center gap-1.5 uppercase tracking-wider">
              <Building2 className="size-3.5 text-primary" /> Select Property / Deal
            </label>
            <select
              value={selectedDealId}
              onChange={(e) => setSelectedDealId(e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
            >
              {deals.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.address} {[d.city, d.state].filter(Boolean).join(", ")}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* File Drag-and-Drop Area */}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`relative border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all ${
            isDragOver
              ? "border-primary bg-primary/5"
              : selectedFiles.length > 0
              ? "border-emerald-500/50 bg-emerald-500/5"
              : "border-border hover:border-primary/50 hover:bg-accent/40"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="*/*"
            className="hidden"
            onChange={(e) => handleFilesAdded(e.target.files)}
          />

          <div className="space-y-2">
            <div className="size-10 rounded-full bg-primary/10 text-primary mx-auto flex items-center justify-center">
              <Upload className="size-5" />
            </div>
            <div className="text-sm font-medium text-foreground">
              Click to browse or drop files here
            </div>
            <div className="text-[11px] text-muted-foreground">
              Accepts CAD (.dwg/.dxf), PDF, Drawings, Photos, Excel, ZIP &amp; Word docs
            </div>
          </div>
        </div>

        {/* Selected Files List with Auto-Folder Detection Preview */}
        {selectedFiles.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-foreground uppercase tracking-wider">
              <span>Selected Documents ({selectedFiles.length})</span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-primary hover:underline text-[11px] flex items-center gap-1 font-normal lowercase"
              >
                <Plus className="size-3" /> Add more files
              </button>
            </div>
            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
              {selectedFiles.map((file, idx) => {
                const detected = autoDetectDocumentFolder(file.name, category);
                const targetFolderDisplay =
                  selectedFolder !== "auto" ? selectedFolder : detected;
                return (
                  <div
                    key={file.name + idx}
                    className="flex items-center gap-3 px-3 py-2 rounded-xl border border-border bg-background text-left hover:border-primary/40 transition"
                  >
                    {getFileIcon(file.name)}
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-foreground truncate">
                        {file.name}
                      </div>
                      <div className="text-[10px] text-muted-foreground flex items-center gap-2 mt-0.5">
                        <span>{formatBytes(file.size)}</span>
                        <span className="inline-flex items-center gap-1 text-primary/80 font-medium">
                          <Folder className="size-3" /> {targetFolderDisplay}
                        </span>
                      </div>
                      {(() => {
                        const aiClassification = detectDocumentTypeWithConfidence(file.name);
                        if (!aiClassification.type || !CANONICAL_5_DOC_TYPES[aiClassification.type]) return null;
                        const docDef = CANONICAL_5_DOC_TYPES[aiClassification.type];
                        return (
                          <div className="flex items-center gap-2 mt-1">
                            <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${docDef.badgeClass}`}>
                              <Sparkles className="size-2.5" />
                              {docDef.shortLabel}
                            </span>
                            <span className="text-[10px] text-muted-foreground font-mono">
                              {Math.round(aiClassification.confidence * 100)}% AI confidence
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                    {uploadStatuses[file.name + file.size] === "uploading" && (
                      <Loader2 className="size-4 animate-spin text-primary shrink-0" />
                    )}
                    {uploadStatuses[file.name + file.size] === "success" && (
                      <CheckCircle2 className="size-4 text-emerald-500 shrink-0" />
                    )}
                    {uploadStatuses[file.name + file.size] === "error" && (
                      <AlertTriangle className="size-4 text-destructive shrink-0" />
                    )}
                    {(!uploadStatuses[file.name + file.size] || uploadStatuses[file.name + file.size] === "idle") && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6 rounded-full text-muted-foreground hover:text-destructive shrink-0"
                        disabled={isUploading}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveFile(idx);
                        }}
                      >
                        <X className="size-3.5" />
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Target Folder Selector */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground flex items-center justify-between uppercase tracking-wider">
            <span>Destination Folder</span>
            {selectedFolder === "auto" && (
              <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-semibold lowercase flex items-center gap-1">
                <Sparkles className="size-3" /> AI auto-organize
              </span>
            )}
          </label>
          <select
            value={selectedFolder}
            onChange={(e) => setSelectedFolder(e.target.value)}
            className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="auto">✨ Auto-organize by type (Bills, Quotes, Plans, Contracts...)</option>
            {allFolderOptions.map((f) => (
              <option key={f} value={f}>
                📁 {f}
              </option>
            ))}
          </select>
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={isUploading}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleSubmit}
            disabled={selectedFiles.length === 0 || isUploading}
            className="brand-gradient text-white font-semibold"
          >
            {isUploading ? (
              <>
                <Loader2 className="size-3.5 animate-spin mr-1.5" /> Uploading ({selectedFiles.length})…
              </>
            ) : (
              <>
                <Upload className="size-3.5 mr-1.5" />
                {selectedFiles.length > 1
                  ? `Upload ${selectedFiles.length} Documents`
                  : "Upload Document"}
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
