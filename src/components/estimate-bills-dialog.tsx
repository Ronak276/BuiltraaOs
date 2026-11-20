import { BillPaymentTerms } from "@/components/bill-payment-terms";
import { getBillPayable } from "@/lib/vendor-bill-terms";
import React, { useState, useEffect } from "react";
import { NumericInput } from "@/components/ui/numeric-input";
import {
  Receipt,
  Trash2,
  Paperclip,
  FileText,
  ExternalLink,
  Plus,
  Sparkles,
  Loader2,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { VendorPicker } from "@/components/vendor-picker";
import { useCompanyVendors } from "@/hooks/use-company-vendors";
import { useBillActions, openBillDocument, getVendorBillTerms, type EstimateBill } from "@/hooks/use-estimate-bills";
import { money } from "@/lib/estimate-costing";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { detectDocumentTypeWithConfidence } from "@/lib/document-rules-engine";

const today = () => new Date().toISOString().slice(0, 10);

type CategorizedDoc = {
  id: string;
  name: string;
  storage_path?: string | null;
  url?: string | null;
  folder?: string | null;
  category?: string | null;
  source: string;
  isMatch: boolean;
};

/**
 * Bills recorded against a single estimate line.
 * When a line has bills they become its actual cost.
 * Allows uploading document receipts directly, and surfaces any
 * bills/invoices uploaded through Foreman or Document Upload.
 */
export function EstimateBillsDialog({
  estimateId,
  itemId,
  itemDescription,
  estimated,
  bills,
  trigger,
  dealId,
  categoryName,
}: {
  estimateId: string;
  itemId: string;
  itemDescription: string;
  estimated: number;
  bills: EstimateBill[];
  trigger?: React.ReactNode;
  dealId?: string | null;
  categoryName?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const { create, remove, update } = useBillActions(estimateId, dealId);
  const { data: vendors = [] } = useCompanyVendors();

  const [vendorId, setVendorId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [dueDateOverride, setDueDateOverride] = useState<string | undefined>();
  const [billDate, setBillDate] = useState(today());
  const [reference, setReference] = useState("");
  const [billStatus, setBillStatus] = useState<"unpaid" | "paid" | "committed">("unpaid");
  const [linkedPoId, setLinkedPoId] = useState<string>("");
  const [saving, setSaving] = useState(false);

  const itemPos = bills.filter((b) => ["committed", "po", "subcontract"].includes((b.status || "").toLowerCase()));

  // Attached document state for new bill
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedDocName, setSelectedDocName] = useState<string | null>(null);
  const [selectedDocUrl, setSelectedDocUrl] = useState<string | null>(null);
  const [selectedStoragePath, setSelectedStoragePath] = useState<string | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const committedTotal = bills
    .filter((b) => ["committed", "po", "subcontract"].includes((b.status || "").toLowerCase()))
    .reduce((s, b) => s + Number(b.amount ?? 0), 0);
  const total = bills
    .filter((b) => !["void", "committed", "po", "subcontract"].includes((b.status || "").toLowerCase()))
    .reduce((s, b) => s + Number(b.amount ?? 0), 0);

  // ---------- Query Categorized Documents from Deal & Foreman ----------
  const { data: categorizedDocs = [], refetch: refetchDocs } = useQuery({
    queryKey: ["categorized-bills-for-item", dealId, estimateId, itemId, open],
    enabled: open,
    queryFn: async () => {
      const results: CategorizedDoc[] = [];
      const seenPaths = new Set<string>();

      // 1. Check deal's documents array (populated by Foreman & Document Upload)
      if (dealId) {
        const { data: deal } = await supabase
          .from("deals")
          .select("documents")
          .eq("id", dealId)
          .maybeSingle();

        const docs = Array.isArray(deal?.documents) ? (deal.documents as any[]) : [];
        for (const doc of docs) {
          const name = doc.name || "";
          const folder = doc.folder || "";
          const cat = doc.category || "";
          const path = doc.storage_path || "";
          if (path && seenPaths.has(path)) continue;
          if (path) seenPaths.add(path);

          // Check if categorized as a bill/invoice
          const isBillFolder = /bill|invoice|receipt/i.test(folder);
          const isBillCat = /estimate|invoice|bill/i.test(cat);
          const isForeman = /foreman/i.test(folder) || /foreman/i.test(name);
          const isAiInvoice = detectDocumentTypeWithConfidence(name).type === "VENDOR_INVOICE";
          const hasKeyword = /invoice|bill|receipt|statement|quote|bid|draw/i.test(name);

          if (isBillFolder || isBillCat || isAiInvoice || hasKeyword || isForeman) {
            // Check keyword match against this line item
            const itemWords = `${itemDescription} ${categoryName || ""}`
              .toLowerCase()
              .split(/[^a-z0-9]+/)
              .filter((w) => w.length > 3);
            const isMatch = itemWords.some((w) => name.toLowerCase().includes(w));

            results.push({
              id: doc.id || path || name,
              name,
              storage_path: path || null,
              url: doc.url || null,
              folder: folder || (isForeman ? "Foreman Deliverables" : "Bills & Invoices"),
              category: cat || "Estimates & Invoices",
              source: isForeman ? "Foreman AI" : "Document Vault",
              isMatch,
            });
          }
        }
      }

      // 2. Check estimate_files
      const { data: estFiles } = await supabase
        .from("estimate_files")
        .select("*")
        .eq("estimate_id", estimateId);

      for (const f of estFiles ?? []) {
        if (f.storage_path && seenPaths.has(f.storage_path)) continue;
        if (f.storage_path) seenPaths.add(f.storage_path);
        results.push({
          id: f.id,
          name: f.file_name,
          storage_path: f.storage_path,
          folder: "Estimate Files",
          category: f.category,
          source: "Estimate Upload",
          isMatch: false,
        });
      }

      // Sort matching trade documents first
      return results.sort((a, b) => (b.isMatch ? 1 : 0) - (a.isMatch ? 1 : 0));
    },
  });

  // Open document in new tab using signed URL or multi-source resolution
  const openDoc = async (doc: { storage_path?: string | null; url?: string | null; name: string }) => {
    await openBillDocument({
      storage_path: doc.storage_path,
      document_url: doc.url,
      document_name: doc.name,
      dealId,
    });
  };

  // Attach a categorized document from the list
  const attachCategorizedDoc = (doc: CategorizedDoc) => {
    setSelectedDocName(doc.name);
    setSelectedDocUrl(doc.url || null);
    setSelectedStoragePath(doc.storage_path || null);
    setSelectedFile(null);

    // Auto prefill vendor if match found in doc name
    const docLower = doc.name.toLowerCase();
    const matchedVendor = vendors.find(
      (v) => v.name && v.name.trim().length > 2 && docLower.includes(v.name.trim().toLowerCase()),
    );
    if (matchedVendor) {
      setVendorId(matchedVendor.id);
    }

    // Auto prefill reference
    if (!reference) {
      const clean = doc.name.replace(/\.[^/.]+$/, "");
      setReference(clean);
    }
    toast.success(`Attached "${doc.name}" — enter the bill amount to save.`);
  };

  const handleFileChosen = (file: File) => {
    setSelectedFile(file);
    setSelectedDocName(file.name);
    setSelectedDocUrl(null);
    setSelectedStoragePath(null);

    // Auto prefill vendor if match found in file name
    const fileLower = file.name.toLowerCase();
    const matchedVendor = vendors.find(
      (v) => v.name && v.name.trim().length > 2 && fileLower.includes(v.name.trim().toLowerCase()),
    );
    if (matchedVendor) {
      setVendorId(matchedVendor.id);
    }

    if (!reference) {
      const clean = file.name.replace(/\.[^/.]+$/, "");
      setReference(clean);
    }
  };

  const submit = async () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Please enter a valid bill amount.");
      return;
    }

    setSaving(true);
    let finalDocName = selectedDocName;
    let finalDocUrl = selectedDocUrl;
    let finalStoragePath = selectedStoragePath;

    // If the user selected a new file from their computer, upload it now
    if (selectedFile) {
      setUploadingDoc(true);
      try {
        const sanitized = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${dealId || "general"}/bills/${Date.now()}-${sanitized}`;

        const { error: upErr } = await supabase.storage
          .from("deal-files")
          .upload(path, selectedFile, { upsert: true });

        if (!upErr) {
          finalStoragePath = path;
          finalDocName = selectedFile.name;

          const { data: signed } = await supabase.storage
            .from("deal-files")
            .createSignedUrl(path, 60 * 60 * 24 * 365);
          finalDocUrl = signed?.signedUrl || null;

          // Also register under deal documents so it shows in the Document Vault
          if (dealId) {
            try {
              const { data: deal } = await supabase
                .from("deals")
                .select("documents")
                .eq("id", dealId)
                .maybeSingle();

              const existing = Array.isArray(deal?.documents) ? deal.documents : [];
              const newDocItem = {
                id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                name: selectedFile.name,
                size: selectedFile.size,
                type: selectedFile.type,
                category: "Estimates & Invoices",
                folder: "Bills & Invoices",
                storage_path: path,
                added_at: new Date().toISOString(),
                url: finalDocUrl,
              };
              await supabase
                .from("deals")
                .update({ documents: [newDocItem, ...existing] })
                .eq("id", dealId);
            } catch {/* noop */}
          }

          // Register in estimate_files
          try {
            const { data: auth } = await supabase.auth.getUser();
            if (auth.user?.id) {
              await supabase.from("estimate_files").insert({
                estimate_id: estimateId,
                owner_id: auth.user.id,
                storage_path: path,
                file_name: selectedFile.name,
                category: "invoice",
                size_bytes: selectedFile.size,
                mime_type: selectedFile.type,
              });
            }
          } catch {/* noop */}
        }
      } catch (err: any) {
        console.warn("Storage upload warning:", err);
      } finally {
        setUploadingDoc(false);
      }
    }

    let finalVendorName = vendors.find((v) => v.id === vendorId)?.name ?? null;
    if (!finalVendorName && vendorId) {
      try {
        const { data: vRow } = await supabase.from("vendors").select("name").eq("id", vendorId).maybeSingle();
        if (vRow?.name) finalVendorName = vRow.name;
      } catch {}
    }

    const selectedVendor = vendors.find((v) => v.id === vendorId) ?? null;
    const terms = getVendorBillTerms(billDate, selectedVendor);
    const linkedPo = linkedPoId ? itemPos.find((p) => p.id === linkedPoId) ?? null : null;
    const ok = await create({
      itemId,
      amount: value,
      billDate,
      dueDate: dueDateOverride === undefined ? terms.due_date : dueDateOverride || null,
      retainagePct: terms.retainage_pct,
      paymentTerms: terms.payment_terms,
      netDays: terms.net_days,
      depositPct: terms.deposit_pct,
      vendorId,
      vendorName: finalVendorName,
      reference: reference.trim() || null,
      status: billStatus,
      poId: linkedPo?.id ?? null,
      poReference: linkedPo ? linkedPo.reference || `PO ${money(Number(linkedPo.amount ?? 0))}` : null,
      documentName: finalDocName,
      documentUrl: finalDocUrl,
      storagePath: finalStoragePath,
    });

    setSaving(false);
    if (ok) {
      setVendorId(null);
      setAmount("");
      setReference("");
      setLinkedPoId("");
      setBillStatus("unpaid");
      setDueDateOverride(undefined);
      setSelectedFile(null);
      setSelectedDocName(null);
      setSelectedDocUrl(null);
      setSelectedStoragePath(null);
      toast.success("Bill recorded successfully.");
      refetchDocs();
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <button
            type="button"
            className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground hover:text-accent-yellow transition cursor-pointer"
          >
            <Receipt className="size-3" />
            {bills.length}
          </button>
        )}
      </DialogTrigger>
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-2xl max-h-[90vh] flex flex-col p-5 overflow-hidden">
        <DialogHeader>
          <DialogTitle className="text-base font-display flex items-center justify-between gap-2 pr-6">
            <span className="truncate">
              Bills · <span className="font-normal text-muted-foreground">{itemDescription}</span>
            </span>
          </DialogTitle>
        </DialogHeader>

        {/* Budget vs Actuals summary */}
        <div className="flex flex-wrap gap-x-6 gap-y-1 border-b border-border pb-3 font-mono text-[11px]">
          <span className="text-muted-foreground">
            Estimated <span className="tabular-nums text-foreground">{money(estimated)}</span>
          </span>
          <span className="text-muted-foreground">
            Billed <span className="tabular-nums text-accent-yellow">{money(total)}</span>
          </span>
          {committedTotal > 0 && (
            <span className="text-muted-foreground">
              Committed (PO/Sub) <span className="tabular-nums text-purple-500 font-semibold">{money(committedTotal)}</span>
            </span>
          )}
          <span className="text-muted-foreground">
            Remaining{" "}
            <span
              className={`tabular-nums font-semibold ${estimated - total < 0 ? "text-destructive" : "text-emerald-500"}`}
            >
              {money(estimated - total)}
            </span>
          </span>
        </div>

        <div className="space-y-4 overflow-y-auto pr-1 flex-1">
          {/* Categorized Documents from Foreman or Document Upload */}
          {categorizedDocs.length > 0 && (
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-mono text-xs font-bold text-foreground">
                  <Sparkles className="size-3.5 text-primary" />
                  Categorized Bills & Invoices ({categorizedDocs.length})
                </span>
                <span className="text-[10px] font-mono text-muted-foreground">
                  From Foreman & Document Uploads
                </span>
              </div>
              <div className="max-h-32 overflow-y-auto space-y-1.5 pr-1">
                {categorizedDocs.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-border/80 bg-card px-2.5 py-1.5 text-xs shadow-2xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="size-3.5 text-primary shrink-0" />
                      <span className="truncate font-medium text-foreground">{doc.name}</span>
                      {doc.isMatch && (
                        <span className="shrink-0 rounded bg-emerald-500/15 border border-emerald-500/30 px-1 py-0.2 text-[9px] font-mono font-semibold text-emerald-500">
                          Trade Match
                        </span>
                      )}
                      <span className="shrink-0 text-[9px] font-mono text-muted-foreground">
                        {doc.folder || doc.source}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
                        onClick={() => void openDoc(doc)}
                      >
                        <ExternalLink className="size-3 mr-1" /> View
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[10px] font-mono font-semibold text-primary border-primary/30 hover:bg-primary/10"
                        onClick={() => attachCategorizedDoc(doc)}
                      >
                        <Plus className="size-3 mr-1" /> Use as Bill
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Existing Bills List */}
          <div className="space-y-1.5">
            <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Recorded Bills ({bills.length})
            </p>
            {bills.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground border border-dashed border-border rounded-lg bg-card/40">
                No bills on this line yet. Add or upload one below to set the line's actual cost.
              </p>
            ) : (
              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {bills.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-2xs"
                  >
                    <span className="w-20 shrink-0 font-mono text-muted-foreground">{b.bill_date}</span>
                    <div className="min-w-0 flex-1 truncate flex items-center gap-2">
                      <span className="font-semibold text-foreground">
                        {b.vendor_name || "No vendor"}
                      </span>
                      {b.reference && (
                        <span className="text-muted-foreground"> · {b.reference}</span>
                      )}
                      {b.po_reference && (
                        <span className="rounded bg-purple-500/15 border border-purple-500/30 px-1.5 py-0.2 text-[9px] font-mono font-semibold text-purple-500">
                          Linked {b.po_reference}
                        </span>
                      )}
                      {["committed", "po", "subcontract"].includes((b.status || "").toLowerCase()) && (() => {
                        const billedVsPo = bills
                          .filter((x) => x.po_id === b.id && (x.status || "").toLowerCase() !== "void")
                          .reduce((s, x) => s + Number(x.amount ?? 0), 0);
                        const openPo = Math.max(0, Number(b.amount ?? 0) - billedVsPo);
                        return (
                          <button
                            type="button"
                            onClick={() => {
                              setBillStatus("paid");
                              setLinkedPoId(b.id);
                              if (b.vendor_id) setVendorId(b.vendor_id);
                              setAmount(String(openPo > 0 ? openPo : Number(b.amount ?? 0)));
                            }}
                            className="rounded bg-primary/10 border border-primary/30 px-1.5 py-0.5 text-[9px] font-mono font-semibold text-primary hover:bg-primary/20 transition"
                            title="Log a partial or full invoice against this PO"
                          >
                            + Bill PO ({money(openPo)} open)
                          </button>
                        );
                      })()}
                      {b.payment_terms && (
                        <span className="text-muted-foreground">
                          · {b.deposit_pct != null ? `${b.deposit_pct}% deposit · ` : ""}{b.payment_terms}
                        </span>
                      )}
                      {b.due_date && <span> · Due {b.due_date}</span>}
                      {!!b.retainage_pct && (() => {
                        const { held, netPayable } = getBillPayable(Number(b.amount), b.retainage_pct);
                        return <span> · {money(held)} held · {money(netPayable)} net payable</span>;
                      })()}
                      {(b.document_name || b.document_url || b.storage_path) && (
                        <button
                          type="button"
                          onClick={() =>
                            void openDoc({
                              name: b.document_name || "Invoice",
                              url: b.document_url,
                              storage_path: b.storage_path,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded bg-primary/10 border border-primary/20 px-1.5 py-0.5 font-mono text-[10px] text-primary hover:bg-primary/20 transition cursor-pointer shrink-0"
                          title="View attached document"
                        >
                          <FileText className="size-3" />
                          <span className="max-w-28 truncate">{b.document_name || "Invoice"}</span>
                          <ExternalLink className="size-2.5 opacity-60" />
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      title="Click to cycle status (Unpaid → Paid → Committed PO)"
                      onClick={() => {
                        const cur = (b.status || "unpaid").toLowerCase();
                        const next = cur === "unpaid" ? "paid" : cur === "paid" ? "committed" : "unpaid";
                        void update(b.id, { status: next, paid_amount: next === "paid" ? getBillPayable(Number(b.amount), b.retainage_pct).netPayable : 0 }, b);
                      }}
                      className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider transition ${
                        b.status === "paid"
                          ? "border-emerald-500/40 text-emerald-500 bg-emerald-500/10 font-semibold"
                          : ["committed", "po", "subcontract"].includes((b.status || "").toLowerCase())
                            ? "border-purple-500/40 text-purple-500 bg-purple-500/10 font-semibold"
                            : "border-border text-muted-foreground hover:border-border/80"
                      }`}
                    >
                      {["committed", "po", "subcontract"].includes((b.status || "").toLowerCase()) ? "Committed PO" : b.status}
                    </button>
                    <span className="w-24 shrink-0 text-right font-mono tabular-nums font-bold text-foreground">
                      {money(Number(b.amount ?? 0))}
                    </span>
                    <button
                      type="button"
                      aria-label="Remove bill"
                      onClick={() =>
                        void remove(b.id, {
                          name: b.document_name,
                          storagePath: b.storage_path,
                        })
                      }
                      title="Remove / Unlink bill from this line"
                      className="shrink-0 text-muted-foreground/60 hover:text-destructive transition cursor-pointer p-1 rounded hover:bg-destructive/10"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Add New Bill Form with Upload Document Feature */}
          <div className="rounded-xl border border-border bg-muted/15 p-3.5 space-y-3">
            <p className="text-[10px] font-mono uppercase tracking-widest font-semibold text-foreground">
              Add New Bill & Upload Document
            </p>

            {/* Document Upload Option */}
            <div className="space-y-1.5">
              <Label className="text-[10px] font-mono uppercase tracking-wider flex items-center justify-between">
                <span>Upload Bill / Invoice Document</span>
                {uploadingDoc && (
                  <span className="text-primary font-semibold animate-pulse text-[10px] flex items-center gap-1">
                    <Loader2 className="size-3 animate-spin" /> Uploading to vault…
                  </span>
                )}
              </Label>
              <div className="flex items-center gap-2">
                <label className="flex h-9 flex-1 cursor-pointer items-center gap-2 rounded-md border border-dashed border-border bg-card px-3 text-xs font-mono text-muted-foreground hover:bg-muted/40 hover:text-foreground transition">
                  <Paperclip className="size-3.5 text-primary shrink-0" />
                  <span className="truncate">
                    {selectedFile
                      ? selectedFile.name
                      : selectedDocName
                        ? `Attached: ${selectedDocName}`
                        : "Upload document (PDF, PNG, JPG, Receipt)..."}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.xlsx"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFileChosen(f);
                    }}
                  />
                </label>
                {(selectedFile || selectedDocName) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-9 px-2 text-muted-foreground hover:text-destructive"
                    onClick={() => {
                      setSelectedFile(null);
                      setSelectedDocName(null);
                      setSelectedDocUrl(null);
                      setSelectedStoragePath(null);
                    }}
                  >
                    <X className="size-3.5" />
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 w-full min-w-0">
              <div className="space-y-1 min-w-0">
                <Label className="text-[10px] font-mono uppercase tracking-wider">Vendor</Label>
                <div className="rounded-md border border-input bg-card overflow-hidden">
                  <VendorPicker value={vendorId} onChange={setVendorId} className="w-full min-w-0" />
                </div>
              </div>
              <div className="space-y-1 min-w-0">
                <Label className="text-[10px] font-mono uppercase tracking-wider">Amount ($)</Label>
                <NumericInput
                  value={amount}
                  onCommit={(plain: string) => setAmount(plain)}
                  placeholder="0.00"
                  className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm tabular-nums shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring min-w-0"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
                  }}
                />
              </div>
              <div className="space-y-1 min-w-0">
                <Label className="text-[10px] font-mono uppercase tracking-wider">Entry Type / Status</Label>
                <select
                  value={billStatus}
                  onChange={(e) => setBillStatus(e.target.value as "unpaid" | "paid" | "committed")}
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 py-1 text-xs font-mono shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring min-w-0"
                >
                  <option value="unpaid">Unpaid Bill (Actual)</option>
                  <option value="paid">Paid Bill (Actual)</option>
                  <option value="committed">Committed (PO / Subcontract)</option>
                </select>
              </div>
              <div className="space-y-1 min-w-0">
                <Label className="text-[10px] font-mono uppercase tracking-wider">Date</Label>
                <Input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} className="bg-card w-full min-w-0 font-mono text-xs" />
              </div>
              <div className="space-y-1 min-w-0">
                <Label className="text-[10px] font-mono uppercase tracking-wider">Invoice # / PO Ref</Label>
                <Input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="e.g. PO-1042"
                  className="bg-card w-full min-w-0 font-mono text-xs"
                />
              </div>
            </div>

            {(() => {
              const terms = getVendorBillTerms(billDate, vendors.find((vendor) => vendor.id === vendorId));
              return <BillPaymentTerms dueDate={dueDateOverride ?? terms.due_date ?? ""} onDueDateChange={setDueDateOverride} paymentTerms={terms.payment_terms} amount={Number(amount)} retainagePct={terms.retainage_pct} />;
            })()}

            {billStatus !== "committed" && itemPos.length > 0 && (
              <div className="space-y-1">
                <Label className="text-[10px] font-mono uppercase tracking-wider text-purple-500">
                  Link Invoice to Original PO (Optional)
                </Label>
                <select
                  value={linkedPoId}
                  onChange={(e) => setLinkedPoId(e.target.value)}
                  className="flex h-8 w-full rounded-md border border-purple-500/30 bg-card px-2.5 py-1 text-xs font-mono"
                >
                  <option value="">None (Standalone invoice)</option>
                  {itemPos.map((po) => (
                    <option key={po.id} value={po.id}>
                      {po.reference || "PO"} · {po.vendor_name || "Vendor"} · {money(Number(po.amount ?? 0))}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <Button
                size="sm"
                disabled={saving || !amount}
                onClick={() => void submit()}
                className="font-mono font-semibold"
              >
                {saving ? (
                  <>
                    <Loader2 className="size-3.5 mr-1.5 animate-spin" /> Saving…
                  </>
                ) : (
                  <>
                    <Plus className="size-3.5 mr-1.5" /> Add bill
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
