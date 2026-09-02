import React, { useRef, useState } from "react";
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
} from "lucide-react";
import {
  uploadDealDocument,
  type ConstructionDocCategory,
} from "@/lib/documents.functions";

const CATEGORIES: ConstructionDocCategory[] = [
  "Blueprints & Plans",
  "Permits & Compliance",
  "Contracts & Legal",
  "Surveys & Environmental",
  "Estimates & Invoices",
  "Other",
];

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dealId?: string;
  onSuccess?: () => void;
};

export function DocumentUploadModal({
  open,
  onOpenChange,
  dealId,
  onSuccess,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [category, setCategory] =
    useState<ConstructionDocCategory>("Blueprints & Plans");
  const [isUploading, setIsUploading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploadStatuses, setUploadStatuses] = useState<Record<string, "idle" | "uploading" | "success" | "error">>({});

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
    if (!dealId) {
      toast.error("No target property selected. Please select a property.");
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
        await uploadDealDocument({
          file,
          dealId,
          category,
        });
        setUploadStatuses((prev) => ({ ...prev, [key]: "success" }));
        successCount++;
      } catch (err) {
        setUploadStatuses((prev) => ({ ...prev, [key]: "error" }));
        const msg = err instanceof Error ? err.message : "Upload failed.";
        toast.error(`Failed to upload "${file.name}": ${msg}`);
      }
    }

    setIsUploading(false);

    if (successCount === selectedFiles.length) {
      toast.success(
        successCount === 1
          ? `Uploaded "${selectedFiles[0].name}" successfully!`
          : `Uploaded ${successCount} documents successfully!`
      );
      // Wait a brief moment to show success states before closing
      setTimeout(() => {
        setSelectedFiles([]);
        setUploadStatuses({});
        onOpenChange(false);
        if (onSuccess) onSuccess();
      }, 1000);
    } else {
      if (successCount > 0) {
        toast.warning(`Uploaded ${successCount}/${selectedFiles.length} documents. Some failed.`);
      } else {
        toast.error("All document uploads failed.");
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
      return <Layers className="size-6 text-amber-500 shrink-0" />;
    }
    if (ext === "xlsx" || ext === "xls" || ext === "csv") {
      return <FileSpreadsheet className="size-6 text-emerald-500 shrink-0" />;
    }
    if (ext === "png" || ext === "jpg" || ext === "jpeg" || ext === "webp") {
      return <ImageIcon className="size-6 text-blue-500 shrink-0" />;
    }
    if (ext === "zip" || ext === "7z") {
      return <FolderArchive className="size-6 text-purple-500 shrink-0" />;
    }
    return <FileText className="size-6 text-primary shrink-0" />;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg rounded-2xl p-6 bg-card border border-border shadow-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-bold flex items-center gap-2">
            <Upload className="size-5 text-primary" /> Upload Construction Documents
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Select single or multiple construction files (PDF, CAD .dwg, Blueprints, Photos, Excel, ZIP) to attach to this property.
          </DialogDescription>
        </DialogHeader>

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
              Click to browse or drop single or multiple construction files here
            </div>
            <div className="text-[11px] text-muted-foreground">
              Accepts CAD (.dwg/.dxf), PDF, Drawings, Photos, Excel, ZIP & Docs (Select multiple files supported)
            </div>
          </div>
        </div>

        {/* Selected Files List */}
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
            <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
              {selectedFiles.map((file, idx) => (
                <div
                  key={file.name + idx}
                  className="flex items-center gap-3 px-3 py-2 rounded-xl border border-border bg-background text-left hover:border-primary/40 transition"
                >
                  {getFileIcon(file.name)}
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold text-foreground truncate">
                      {file.name}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      {formatBytes(file.size)}
                    </div>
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
              ))}
            </div>
          </div>
        )}

        {/* Supported Types Badges */}
        <div className="flex flex-wrap gap-1.5 justify-center py-1">
          <span className="px-2 py-0.5 rounded-md bg-muted text-[10px] font-mono text-muted-foreground">
            📐 CAD / DWG
          </span>
          <span className="px-2 py-0.5 rounded-md bg-muted text-[10px] font-mono text-muted-foreground">
            📄 PDF Plans
          </span>
          <span className="px-2 py-0.5 rounded-md bg-muted text-[10px] font-mono text-muted-foreground">
            🖼️ Photos
          </span>
          <span className="px-2 py-0.5 rounded-md bg-muted text-[10px] font-mono text-muted-foreground">
            📊 Excel / CSV
          </span>
          <span className="px-2 py-0.5 rounded-md bg-muted text-[10px] font-mono text-muted-foreground">
            📦 ZIP
          </span>
        </div>

        {/* Category Tag Selector */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground uppercase tracking-wider">
            Document Category
          </label>
          <div className="grid grid-cols-2 gap-2">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`text-xs px-3 py-2 rounded-lg border text-left font-medium transition-all ${
                  category === cat
                    ? "border-primary bg-primary/10 text-primary font-semibold shadow-xs"
                    : "border-border bg-card text-muted-foreground hover:border-border hover:bg-accent/40"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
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
