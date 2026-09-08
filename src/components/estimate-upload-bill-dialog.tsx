import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumericInput } from "@/components/ui/numeric-input";
import { VendorPicker } from "@/components/vendor-picker";
import { useBillActions } from "@/hooks/use-estimate-bills";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Upload,
  Paperclip,
  FileText,
  Loader2,
  X,
  CheckCircle2,
} from "lucide-react";
import { resolveItemSpineCategory } from "@/routes/_authenticated/estimates.$estimateId";
import { SPINE_CATEGORIES } from "@/lib/cost-categories";

const today = () => new Date().toISOString().slice(0, 10);

export function EstimateUploadBillDialog({
  estimateId,
  dealId,
  items = [],
  trigger,
  preselectedItemId,
  onUploaded,
}: {
  estimateId: string;
  dealId?: string | null;
  items: Array<{
    id: string;
    description: string;
    category_name?: string | null;
    line_type?: string | null;
    quantity?: number;
    unit_cost?: number;
  }>;
  trigger?: React.ReactNode;
  preselectedItemId?: string | null;
  onUploaded?: (itemId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const { create } = useBillActions(estimateId, dealId);
  const qc = useQueryClient();

  const [selectedItemId, setSelectedItemId] = useState<string>(preselectedItemId || items[0]?.id || "");
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [vendorName, setVendorName] = useState("");
  const [amount, setAmount] = useState("");
  const [billDate, setBillDate] = useState(today());
  const [reference, setReference] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // When dialog opens, reset or initialize
  const handleOpenChange = (isOpen: boolean) => {
    setOpen(isOpen);
    if (isOpen) {
      if (preselectedItemId) setSelectedItemId(preselectedItemId);
      else if (!selectedItemId && items.length > 0) setSelectedItemId(items[0].id);
    } else {
      setSelectedFile(null);
      setAmount("");
      setReference("");
      setVendorName("");
      setVendorId(null);
    }
  };

  // Auto-detect matching line item and vendor name from uploaded file
  const handleFileChosen = (file: File) => {
    setSelectedFile(file);
    const cleanName = file.name.replace(/\.[^/.]+$/, "").replace(/[_-]/g, " ");

    // Pre-populate reference with filename
    if (!reference) setReference(cleanName);

    // Auto-detect vendor
    const vendorMatch = cleanName.match(/^([A-Za-z0-9\s&]+?)(?:\s+(?:invoice|bill|receipt|statement|sample))/i);
    if (vendorMatch && vendorMatch[1] && !vendorName) {
      setVendorName(vendorMatch[1].trim());
    }

    // Auto-match best estimate line item if not preselected
    if (!preselectedItemId && items.length > 0) {
      const lower = cleanName.toLowerCase();
      let matched = items.find((it) => {
        const descWords = `${it.description} ${it.category_name || ""}`.toLowerCase().split(/[^a-z0-9]+/);
        return descWords.some((w) => w.length > 3 && lower.includes(w));
      });

      if (!matched) {
        if (/lumber|framing|stud|sheathing/i.test(lower)) {
          matched = items.find((i) => /fram|lumber/i.test(`${i.description} ${i.category_name}`));
        } else if (/concrete|slab|foundation|pour/i.test(lower)) {
          matched = items.find((i) => /concrete|foundation|slab/i.test(`${i.description} ${i.category_name}`));
        } else if (/plumb/i.test(lower)) {
          matched = items.find((i) => /plumb/i.test(`${i.description} ${i.category_name}`));
        } else if (/roof/i.test(lower)) {
          matched = items.find((i) => /roof/i.test(`${i.description} ${i.category_name}`));
        }
      }

      if (matched) {
        setSelectedItemId(matched.id);
        toast.info(`Auto-matched line item: "${matched.description}"`);
      }
    }
  };

  const submit = async () => {
    if (!selectedItemId) {
      toast.error("Please select an estimate line item for this bill.");
      return;
    }
    const val = Number(amount);
    if (!Number.isFinite(val) || val < 0) {
      toast.error("Please enter a valid bill amount.");
      return;
    }

    setUploading(true);
    try {
      let storagePath: string | null = null;
      let docUrl: string | null = null;
      let docName = selectedFile?.name || (reference ? `${reference}.pdf` : "Bill-Attachment.pdf");

      if (selectedFile) {
        const safe = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${dealId || "general"}/bills/${Date.now()}-${safe}`;

        const { error: upErr } = await supabase.storage
          .from("deal-files")
          .upload(path, selectedFile, { upsert: true });

        if (upErr) {
          console.warn("Storage upload error:", upErr);
        } else {
          storagePath = path;
          const { data: signed } = await supabase.storage
            .from("deal-files")
            .createSignedUrl(path, 60 * 60 * 24 * 365);
          docUrl = signed?.signedUrl || null;

          // Register in deal documents
          if (dealId) {
            try {
              const { data: deal } = await supabase
                .from("deals")
                .select("documents")
                .eq("id", dealId)
                .maybeSingle();

              const existing = Array.isArray(deal?.documents) ? deal.documents : [];
              const newDoc = {
                id: `doc_${Date.now()}`,
                name: selectedFile.name,
                size: selectedFile.size,
                type: selectedFile.type,
                folder: "Bills & Invoices",
                category: "Estimates & Invoices",
                storage_path: path,
                added_at: new Date().toISOString(),
                url: docUrl,
              };
              await supabase
                .from("deals")
                .update({ documents: [newDoc, ...existing] })
                .eq("id", dealId);
            } catch {}
          }
        }
      }

      await create({
        itemId: selectedItemId,
        amount: val,
        billDate,
        vendorId,
        vendorName: vendorName.trim() || null,
        reference: reference.trim() || null,
        documentName: docName,
        documentUrl: docUrl,
        storagePath: storagePath,
      });

      const matchedDesc = items.find((i) => i.id === selectedItemId)?.description || "cost line";
      toast.success(`Bill uploaded & attached to "${matchedDesc}"!`);
      onUploaded?.(selectedItemId);
      qc.invalidateQueries({ queryKey: ["estimate-bills", estimateId] });
      setOpen(false);
    } catch (err: any) {
      toast.error(err.message || "Failed to upload bill.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button size="sm" variant="outline" className="h-8 gap-1.5 font-mono text-xs font-semibold">
            <Upload className="size-3.5 text-accent-yellow" />
            <span>Upload Bill</span>
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-lg p-5 max-h-[90vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle className="text-base font-display flex items-center gap-2">
            <Upload className="size-4 text-primary shrink-0" />
            <span>Upload Bill to Estimate Line</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Attach a vendor invoice, receipt, or subcontractor bill directly to an estimate cost line.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 w-full min-w-0">
          {/* File Picker */}
          <div className="space-y-1.5 w-full min-w-0">
            <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
              Select or Drop Bill / Invoice Document
            </Label>
            <div className="flex items-center gap-2 w-full min-w-0">
              <label className="flex h-12 flex-1 min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border-2 border-dashed border-border/80 bg-card px-3 text-xs font-mono text-muted-foreground hover:bg-muted/30 hover:border-primary/50 transition overflow-hidden">
                <Paperclip className="size-4 text-primary shrink-0" />
                <div className="min-w-0 flex-1 truncate">
                  {selectedFile ? (
                    <span className="text-foreground font-semibold flex items-center gap-1.5 min-w-0 truncate">
                      <FileText className="size-3.5 text-emerald-500 shrink-0" />
                      <span className="truncate">{selectedFile.name}</span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">({(selectedFile.size / 1024).toFixed(0)} KB)</span>
                    </span>
                  ) : (
                    <span className="truncate">Click to select bill or drop file here</span>
                  )}
                </div>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileChosen(f);
                  }}
                />
              </label>
              {selectedFile && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-12 px-2 text-muted-foreground hover:text-destructive shrink-0"
                  onClick={() => setSelectedFile(null)}
                >
                  <X className="size-4" />
                </Button>
              )}
            </div>
          </div>

          {/* Line item target selection */}
          <div className="space-y-1.5 w-full min-w-0">
            <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
              Assign to Estimate Cost Line
            </Label>
            <select
              value={selectedItemId}
              onChange={(e) => setSelectedItemId(e.target.value)}
              className="w-full max-w-full rounded-lg border border-border bg-card px-3 py-2 text-xs font-mono text-foreground focus:border-primary/50 focus:outline-none min-w-0 truncate"
            >
              {items.map((it) => {
                const spine = resolveItemSpineCategory(it);
                const spineDef = SPINE_CATEGORIES[spine] || SPINE_CATEGORIES.CON;
                return (
                  <option key={it.id} value={it.id}>
                    [{spineDef.code}] {it.description}
                  </option>
                );
              })}
            </select>
          </div>

          {/* Amount & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full min-w-0">
            <div className="space-y-1.5 min-w-0">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Bill Amount ($)
              </Label>
              <NumericInput
                value={amount}
                onCommit={setAmount}
                placeholder="0.00"
                className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm font-mono shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring min-w-0"
              />
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Bill Date
              </Label>
              <Input
                type="date"
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
                className="font-mono text-xs w-full min-w-0 bg-card"
              />
            </div>
          </div>

          {/* Vendor & Reference */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full min-w-0">
            <div className="space-y-1.5 min-w-0">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Vendor
              </Label>
              <div className="rounded-md border border-input bg-card min-w-0 overflow-hidden">
                <VendorPicker
                  value={vendorId}
                  onChange={(id) => setVendorId(id)}
                  className="w-full min-w-0"
                />
              </div>
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Invoice / Reference #
              </Label>
              <Input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="e.g. INV-2026-081"
                className="font-mono text-xs w-full min-w-0 bg-card"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-border mt-2 w-full">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setOpen(false)}
            disabled={uploading}
            className="text-xs"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={submit}
            disabled={uploading}
            className="text-xs gap-1.5 font-mono font-semibold"
          >
            {uploading ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Uploading…
              </>
            ) : (
              <>
                <CheckCircle2 className="size-3.5" />
                Save & Attach Bill
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
