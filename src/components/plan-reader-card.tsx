import React, { useState, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  FileText,
  Sparkles,
  Upload,
  X,
  Loader2,
  FileCheck,
  CheckCircle2,
  AlertCircle,
  FileSearch,
  Layers,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { readPlanWithClaude } from "@/lib/plan-reader.functions";

type Props = {
  compact?: boolean;
  onAnalyzed: (analysis: string, fileNames: string[]) => void;
  onDismiss?: () => void;
};

type PickedFile = {
  file: File;
  name: string;
  size: number;
  mediaType: string;
  dataBase64: string;
};

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = reader.result as string;
      const b64 = res.split(",")[1] || "";
      resolve(b64);
    };
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
}

export function PlanReaderCard({ compact = false, onAnalyzed, onDismiss }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const [progressStep, setProgressStep] = useState<string>("");
  const [instructions, setInstructions] = useState("");

  const analyzePlanFn = useServerFn(readPlanWithClaude);

  const handleAddFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;

    const newPicked: PickedFile[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      const ext = f.name.split(".").pop()?.toLowerCase();
      const isPdf = ext === "pdf" || f.type === "application/pdf";
      const isImg = ["jpg", "jpeg", "png", "webp"].includes(ext || "") || f.type.startsWith("image/");

      if (!isPdf && !isImg) {
        toast.error(`"${f.name}" is not a supported plan format. Please upload PDF or image files.`);
        continue;
      }

      if (f.size > 30 * 1024 * 1024) {
        toast.error(`"${f.name}" exceeds the 30MB limit.`);
        continue;
      }

      try {
        const b64 = await fileToBase64(f);
        newPicked.push({
          file: f,
          name: f.name,
          size: f.size,
          mediaType: isPdf ? "application/pdf" : f.type || "image/png",
          dataBase64: b64,
        });
      } catch {
        toast.error(`Failed to read file ${f.name}`);
      }
    }

    setFiles((prev) => [...prev, ...newPicked].slice(0, 8));
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAnalyze = async () => {
    if (files.length === 0) {
      toast.error("Please select at least one plan document or drawing.");
      return;
    }

    setIsReading(true);
    setProgressStep("Connecting to Claude AI Plan Reader…");

    try {
      setTimeout(() => {
        setProgressStep("Reading architectural sheets, dimensions & schedules…");
      }, 1500);

      setTimeout(() => {
        setProgressStep("Extracting structural specs, areas, and takeoff metrics…");
      }, 4500);

      const res = await analyzePlanFn({
        data: {
          files: files.map((f) => ({
            name: f.name,
            mediaType: f.mediaType,
            dataBase64: f.dataBase64,
          })),
          instructions: instructions.trim() || undefined,
        },
      });

      if (res && res.analysis) {
        toast.success("Plan analysis complete!");
        onAnalyzed(res.analysis, res.fileNames);
      } else {
        throw new Error("No analysis returned from Claude.");
      }
    } catch (err: any) {
      console.error("Plan reading error:", err);
      const msg = err instanceof Error ? err.message : "Failed to analyze plans with Claude.";
      toast.error(msg);
    } finally {
      setIsReading(false);
      setProgressStep("");
    }
  };

  return (
    <div className="rounded-2xl border border-primary/30 bg-card shadow-md overflow-hidden text-foreground">
      {/* Header */}
      <div className="px-4 py-3 bg-gradient-to-r from-primary/15 via-primary/5 to-transparent border-b border-border/70 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="size-8 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shrink-0 shadow-sm">
            <FileSearch className="size-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-primary font-mono">
                Read Plan
              </span>
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-mono bg-primary/10 text-primary border-primary/20">
                Claude 4.6
              </Badge>
            </div>
            <div className="text-sm font-semibold truncate">
              Upload Architectural Plans &amp; Blueprints
            </div>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            disabled={isReading}
            aria-label="Dismiss plan reader"
            className="size-7 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition disabled:opacity-50"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      {/* Body */}
      <div className="p-4 space-y-3.5">
        {/* Drop Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            if (e.dataTransfer.files) void handleAddFiles(e.dataTransfer.files);
          }}
          onClick={() => !isReading && fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition flex flex-col items-center justify-center gap-2 ${
            isDragOver
              ? "border-primary bg-primary/10"
              : "border-border hover:border-primary/50 hover:bg-accent/30"
          } ${isReading ? "opacity-60 pointer-events-none" : ""}`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,image/png,image/jpeg,image/webp,image/jpg"
            className="hidden"
            onChange={(e) => void handleAddFiles(e.target.files)}
          />
          <div className="size-10 rounded-full bg-primary/10 text-primary flex items-center justify-center">
            <Upload className="size-5" />
          </div>
          <div>
            <div className="text-xs font-semibold">
              Drop plan sheets (PDF, PNG, JPG) or <span className="text-primary underline">browse</span>
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              Floor plans, elevations, electrical, structural drawings (up to 8 sheets)
            </div>
          </div>
        </div>

        {/* Selected Files List */}
        {files.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-muted-foreground px-1">
              <span>{files.length} document{files.length > 1 ? "s" : ""} selected</span>
              <button
                type="button"
                onClick={() => setFiles([])}
                disabled={isReading}
                className="text-[11px] text-destructive hover:underline disabled:opacity-50"
              >
                Clear all
              </button>
            </div>
            <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
              {files.map((f, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between bg-secondary/50 rounded-lg px-2.5 py-1.5 text-xs border border-border/60"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="size-3.5 text-primary shrink-0" />
                    <span className="truncate font-medium">{f.name}</span>
                    <span className="text-[10px] text-muted-foreground font-mono shrink-0">
                      ({formatSize(f.size)})
                    </span>
                  </div>
                  {!isReading && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFile(idx);
                      }}
                      className="text-muted-foreground hover:text-foreground p-0.5 rounded"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Optional Custom Instructions */}
        <div>
          <input
            type="text"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            disabled={isReading}
            placeholder="Specific focus (optional, e.g. 'verify bed/bath counts & ceiling heights')"
            className="w-full text-xs px-3 py-2 rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>

        {/* Progress & Submit Button */}
        {isReading ? (
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-primary">
              <Loader2 className="size-4 animate-spin text-primary shrink-0" />
              <span>{progressStep}</span>
            </div>
            <div className="w-full bg-secondary rounded-full h-1.5 overflow-hidden">
              <div className="bg-primary h-full w-2/3 animate-pulse" />
            </div>
            <div className="text-[11px] text-muted-foreground">
              Claude is analyzing drawings and generating full takeoff details…
            </div>
          </div>
        ) : (
          <Button
            type="button"
            onClick={handleAnalyze}
            disabled={files.length === 0}
            className="w-full brand-gradient text-white font-medium text-xs h-9 shadow-sm"
          >
            <Sparkles className="size-3.5 mr-1.5" />
            Read &amp; Extract Info with Claude ({files.length} {files.length === 1 ? "sheet" : "sheets"})
          </Button>
        )}
      </div>
    </div>
  );
}
