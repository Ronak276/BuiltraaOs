import { acceptsDocument, DOCUMENT_ACCEPT, DOCUMENT_TYPES_LABEL, isOfficeDocument, uploadDocumentWithProgress } from "@/lib/document-upload";
import { useEffect, useRef, useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Folder,
  FolderPlus,
  FolderOpen,
  FileText,
  Upload,
  MoreVertical,
  Pencil,
  Trash2,
  Download,
  ChevronRight,
  FolderInput,
  Loader2,
  Sparkles,
  Check,
  CheckCircle2,
  Filter,
  ShieldCheck,
  AlertTriangle,
  Receipt,
  Eye,
  Archive,
  History,
  RotateCcw,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Canonical5DocType,
  CANONICAL_5_DOC_TYPES,
  getDocTypeDefinition,
  detectDocumentTypeWithConfidence,
  getStoredDocTag,
  saveStoredDocTag,
} from "@/lib/document-rules-engine";
import { getAllSubcategories } from "@/lib/cost-categories";
import { DocumentExtractionModal } from "@/components/document-extraction-modal";
import { EstimateUploadBillDialog } from "@/components/estimate-upload-bill-dialog";
import { logDealActivity } from "@/lib/activity-logger";
import { autoPostInvoiceToEstimate } from "@/lib/documents.functions";
import {
  extractDocumentDataWithGeminiPro,
  getStoredExtraction, isLegacyUnverifiedExtraction,
  saveStoredExtraction,
  type ExtractedDocumentData,
} from "@/lib/document-extraction.functions";

type DocRow = {
  id: string;
  deal_id: string;
  parent_id: string | null;
  kind: "folder" | "file";
  name: string;
  storage_path: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  created_at: string;
  url?: string | null;
  extracted_data?: ExtractedDocumentData | null;
};

/** Legacy JSONB documents delivered by fulfilled orders. */
type LegacyDoc = { id: string; name: string; url?: string; added_at: string; storage_path?: string };

const BUCKET = "deal-files";

function formatSize(bytes: number | null) {
  if (!bytes) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DealDocumentVault({
  dealId,
  legacyDocuments,
  initialFolderName,
  initialFolderId,
}: {
  dealId: string;
  legacyDocuments?: unknown;
  initialFolderName?: string | null;
  initialFolderId?: string | null;
}) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const versionFileRef = useRef<HTMLInputElement>(null);
  const [cwd, setCwd] = useState<string | null>(initialFolderId ?? null); // current folder id
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [dragOver, setDragOver] = useState(false);

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renaming, setRenaming] = useState<DocRow | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [moving, setMoving] = useState<DocRow | null>(null);
  const [deleting, setDeleting] = useState<DocRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [manualBillOpen, setManualBillOpen] = useState(false);
  const [versioning, setVersioning] = useState<DocRow | null>(null);
  const [uploadingVersion, setUploadingVersion] = useState(false);

  const legacy: LegacyDoc[] = Array.isArray(legacyDocuments)
    ? (legacyDocuments as LegacyDoc[])
    : [];

  const { data: rows = [], isLoading, refetch } = useQuery({
    queryKey: ["deal-documents", dealId],
    queryFn: async () => {
      let remoteRows: DocRow[] = [];
      try {
        const { data, error } = await supabase
          .from("deal_documents")
          .select("*")
          .eq("deal_id", dealId)
          .order("kind", { ascending: true })
          .order("name", { ascending: true });
        if (!error && data && data.length > 0) {
          remoteRows = data as DocRow[];
        }
      } catch {
        // deal_documents table may not be migrated in Supabase
      }

      // Also read from deals.documents column
      let dealJsonDocs: DocRow[] = [];
      try {
        const { data: deal } = await supabase
          .from("deals")
          .select("documents")
          .eq("id", dealId)
          .maybeSingle();
        if (deal && Array.isArray(deal.documents)) {
          // Identify any explicit folders first to link files
          const rawDocs = deal.documents as any[];
          const foremanFolder = rawDocs.find(
            (d) => (d.name?.toLowerCase() === "foreman" || d.name?.toLowerCase() === "foreman deliverables") && (d.kind === "folder" || d.type === "folder")
          );
          const foremanFolderId = foremanFolder?.id || null;

          dealJsonDocs = rawDocs.map((d: any) => {
            const rawKind = (d.kind ?? d.type ?? "").toLowerCase();
            const kind: "folder" | "file" = rawKind === "folder" ? "folder" : "file";
            let parent_id = d.parent_id ?? null;
            if (!parent_id && kind === "file" && (d.folder?.toLowerCase() === "foreman" || d.folder?.toLowerCase() === "foreman deliverables")) {
              parent_id = foremanFolderId;
            }
            return {
              id: d.id || crypto.randomUUID(),
              deal_id: dealId,
              parent_id,
              kind,
              name: d.name || "Untitled",
              storage_path: d.storage_path || d.path || null,
              mime_type: d.mime_type || d.type || null,
              size_bytes: d.size_bytes || d.size || null,
              created_at: d.created_at || d.added_at || new Date().toISOString(),
              url: d.url || null,
              extracted_data: d.extracted_data || null,
            };
          });
        }
      } catch {}

      // Also read from legacyDocuments prop
      let legacyRows: DocRow[] = [];
      if (Array.isArray(legacyDocuments)) {
        legacyRows = (legacyDocuments as any[]).map((d: any) => ({
          id: d.id || crypto.randomUUID(),
          deal_id: dealId,
          parent_id: d.parent_id ?? null,
          kind: d.kind ?? "file",
          name: d.name || "Untitled",
          storage_path: d.storage_path || d.path || null,
          mime_type: d.mime_type || d.type || null,
          size_bytes: d.size_bytes || d.size || null,
          created_at: d.created_at || d.added_at || new Date().toISOString(),
          url: d.url || null,
          extracted_data: d.extracted_data || null,
        }));
      }

      // Also read from localStorage
      let localDocs: DocRow[] = [];
      try {
        const raw = localStorage.getItem(`deal_documents_vault_${dealId}`);
        if (raw) localDocs = JSON.parse(raw);
      } catch {}

      const byId = new Map<string, DocRow>();
      for (const d of legacyRows) byId.set(d.id, d);
      for (const d of dealJsonDocs) byId.set(d.id, { ...(byId.get(d.id) || {}), ...d });
      for (const d of localDocs) byId.set(d.id, { ...(byId.get(d.id) || {}), ...d });
      for (const d of remoteRows) byId.set(d.id, { ...(byId.get(d.id) || {}), ...d });

      // Storage recovery: if files exist in storage for this deal that are not yet in byId, recover them!
      try {
        const { data: auth } = await supabase.auth.getUser();
        const uid = auth.user?.id;
        if (uid && dealId) {
          const { data: storageFiles } = await supabase.storage
            .from(BUCKET)
            .list(`${uid}/${dealId}/docs`);
          if (storageFiles && storageFiles.length > 0) {
            for (const sf of storageFiles) {
              if (!sf.name || sf.name.startsWith(".")) continue;
              const fullPath = `${uid}/${dealId}/docs/${sf.name}`;
              const cleanTitle = sf.name.replace(/^\d+-/, "");
              const alreadyFound = Array.from(byId.values()).some(
                (r) => r.storage_path === fullPath || r.name === sf.name || r.name === cleanTitle
              );
              if (!alreadyFound) {
                const recovered: DocRow = {
                  id: `storage_${sf.name}`,
                  deal_id: dealId,
                  parent_id: null,
                  kind: "file",
                  name: cleanTitle,
                  storage_path: fullPath,
                  mime_type: (sf.metadata as any)?.mimetype || "application/pdf",
                  size_bytes: (sf.metadata as any)?.size || null,
                  created_at: sf.created_at || new Date().toISOString(),
                };
                byId.set(recovered.id, recovered);
              }
            }
          }
        }
      } catch (err) {
        console.warn("[deal-document-vault] storage recovery error:", err);
      }

      // Deduplicate rows by canonical key (name/path for files, id/name for folders)
      const dedupedMap = new Map<string, DocRow>();
      for (const d of Array.from(byId.values())) {
        const canonicalKey = d.kind === "folder"
          ? `folder_${d.parent_id || "root"}_${d.name.toLowerCase().trim()}`
          : `file_${(d.storage_path || d.name).toLowerCase().trim().replace(/^\d+-/, "")}`;

        const existing = dedupedMap.get(canonicalKey);
        if (!existing) {
          dedupedMap.set(canonicalKey, d);
        } else {
          // Merge metadata, preferring rows with extracted_data or storage_path or DB id
          dedupedMap.set(canonicalKey, {
            ...existing,
            ...d,
            id: existing.id.startsWith("storage_") ? d.id : existing.id,
            storage_path: d.storage_path || existing.storage_path,
            url: d.url || existing.url,
            extracted_data: d.extracted_data || existing.extracted_data,
            size_bytes: d.size_bytes || existing.size_bytes,
            created_at: existing.created_at || d.created_at,
          });
        }
      }

      const combined = Array.from(dedupedMap.values());
      for (const d of combined) {
        if (d.extracted_data && !isLegacyUnverifiedExtraction(d.extracted_data)) {
          saveStoredExtraction(d.id, d.extracted_data, d.name);
        }
      }
      return combined;
    },
  });

  // Deep-link into folder by name or ID if provided
  useEffect(() => {
    if (initialFolderId) {
      setCwd(initialFolderId);
    } else if (initialFolderName && rows.length > 0) {
      const target = initialFolderName.toLowerCase().trim();
      const match = rows.find(
        (r) =>
          r.kind === "folder" &&
          !r.parent_id &&
          (r.name.toLowerCase() === target ||
            (target === "foreman" && r.name.toLowerCase().includes("foreman"))),
      );
      if (match) {
        setCwd(match.id);
      }
    }
  }, [initialFolderId, initialFolderName, rows]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["deal-documents", dealId] });
    qc.invalidateQueries({ queryKey: ["deal-document-attached-bills", dealId] });
    qc.invalidateQueries({ queryKey: ["estimate-bills"] });
    qc.invalidateQueries({ queryKey: ["deal", dealId] });
    qc.invalidateQueries({ queryKey: ["deal-activities", dealId] });
  };

  const syncDocs = async (nextDocs: DocRow[]) => {
    const { data, error } = await supabase
      .from("deals")
      .update({ documents: nextDocs as never })
      .eq("id", dealId)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Document changes were not saved. Check that you still have access to this deal.");
    try { localStorage.setItem(`deal_documents_vault_${dealId}`, JSON.stringify(nextDocs)); } catch {}
    qc.invalidateQueries({ queryKey: ["deal", dealId] });
    qc.invalidateQueries({ queryKey: ["deals"] });
  };

  const byId = new Map(rows.map((r) => [r.id, r]));
  const children = rows.filter((r) => r.parent_id === cwd);
  const folders = children.filter((r) => r.kind === "folder");
  const allFiles = rows.filter((r) => r.kind === "file");
  const files = cwd === null ? allFiles : children.filter((r) => r.kind === "file");

  // Breadcrumb trail from root to cwd
  const trail: DocRow[] = [];
  {
    let cur = cwd ? byId.get(cwd) : undefined;
    while (cur) {
      trail.unshift(cur);
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
  }

  /* --------------------------------- actions -------------------------------- */

  const createFolder = async () => {
    const name = newFolderName.trim();
    if (!name) return;
    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) throw new Error("Sign in again to upload documents.");

      const newFolder: DocRow = {
        id: crypto.randomUUID(),
        deal_id: dealId,
        parent_id: cwd,
        kind: "folder",
        name,
        storage_path: null,
        mime_type: null,
        size_bytes: null,
        created_at: new Date().toISOString(),
      };

      try {
        await supabase.from("deal_documents").insert({
          ...newFolder,
          owner_id: uid,
        } as never);
      } catch {}

      await syncDocs([...rows, newFolder]);
      setNewFolderOpen(false);
      setNewFolderName("");
      toast.success("Folder created");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create folder");
    } finally {
      setBusy(false);
    }
  };

  const [activeTypeFilter, setActiveTypeFilter] = useState<string>("ALL");
  const [uploadCostCode, setUploadCostCode] = useState<string>("");
  const [extractingDoc, setExtractingDoc] = useState<DocRow | null>(null);
  const allCostCodeOptions = useMemo(() => getAllSubcategories(), []);
  const [tagVersion, setTagVersion] = useState(0);
  const [extractingDocIds, setExtractingDocIds] = useState<Set<string>>(new Set());
  const [extractionVersion, setExtractionVersion] = useState(0);

  // Query all bills attached to estimate items for this deal
  const { data: attachedBills = [] } = useQuery({
    queryKey: ["deal-document-attached-bills", dealId],
    queryFn: async () => {
      try {
        const { data: est } = await supabase
          .from("estimates")
          .select("id")
          .eq("deal_id", dealId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        const allBills: Array<{
          id: string;
          item_id: string;
          document_file_name?: string | null;
          document_storage_path?: string | null;
          amount?: number | null;
          vendor_name?: string | null;
        }> = [];

        if (est?.id) {
          const { data } = await supabase
            .from("estimate_item_bills")
            .select("id, item_id, vendor_name, amount, document_storage_path, document_file_name, notes")
            .eq("estimate_id", est.id);

          if (data && Array.isArray(data)) {
            for (const b of data) {
              allBills.push({
                id: b.id,
                item_id: b.item_id,
                document_file_name: b.document_file_name,
                document_storage_path: b.document_storage_path,
                amount: Number(b.amount) || 0,
                vendor_name: b.vendor_name,
              });
            }
          }

          // Also query database-backed app_settings for verified bills to match ledger
          try {
            const { data: bData } = await (supabase as any)
              .from("app_settings")
              .select("value")
              .eq("key", `estimate_bills:${est.id}`)
              .maybeSingle();
            if (bData?.value) {
              const list = typeof bData.value === "string" ? JSON.parse(bData.value) : bData.value;
              if (Array.isArray(list)) {
                for (const lb of list) {
                  if (!allBills.some((b) => b.id === lb.id)) {
                    allBills.push({
                      id: lb.id,
                      item_id: lb.item_id,
                      document_file_name: lb.document_file_name || lb.document_name,
                      document_storage_path: lb.document_storage_path || lb.storage_path,
                      amount: Number(lb.amount) || 0,
                      vendor_name: lb.vendor_name,
                    });
                  }
                }
              }
            }
          } catch {}
        }
        return allBills;
      } catch (err) {
        console.warn("[deal-document-vault] attached bills fetch error:", err);
        return [];
      }
    },
    enabled: !!dealId,
  });

  // Fast map of attached bills by doc name and storage path
  const attachedBillsByDoc = useMemo(() => {
    const map = new Map<string, { id: string; itemId: string; amount: number; vendor?: string }>();
    for (const b of attachedBills) {
      const amt = Number(b.amount) || 0;
      if (b.document_file_name) {
        map.set(b.document_file_name.toLowerCase().trim(), { id: b.id, itemId: b.item_id, amount: amt, vendor: b.vendor_name || undefined });
      }
      if (b.document_storage_path) {
        map.set(b.document_storage_path.toLowerCase().trim(), { id: b.id, itemId: b.item_id, amount: amt, vendor: b.vendor_name || undefined });
      }
    }
    return map;
  }, [attachedBills]);

  const isInternalReportName = (name: string) =>
    /\b(arv|after\s+repair\s+value|feasibility|initial\s+feasibility|zoning)\s+report\b|\bplan\s+set\b|\bblueprint\b/i.test(
      name.replace(/[_.-]/g, " "),
    );

  const getRowDocTag = (row: DocRow): Canonical5DocType | null => {
    const stored = getStoredDocTag(row.id);
    if (stored) {
      // Clear legacy false-positive "VENDOR_INVOICE" tags on internal ARV/Feasibility reports
      if (stored === "VENDOR_INVOICE" && isInternalReportName(row.name)) {
        return null;
      }
      return stored;
    }
    return detectDocumentTypeWithConfidence(row.name).type;
  };

  const getDocExtraction = (row: DocRow): ExtractedDocumentData | null => {
    if (row.extracted_data && !isLegacyUnverifiedExtraction(row.extracted_data) && (row.extracted_data.isRelevant === false || (row.extracted_data.items && row.extracted_data.items.length > 0))) {
      if (row.extracted_data.items && row.extracted_data.items.length > 0) {
        return { ...row.extracted_data, isRelevant: true };
      }
      return row.extracted_data;
    }
    const stored = getStoredExtraction(row.id);
    if (stored && stored.items && stored.items.length > 0) {
      return { ...stored, isRelevant: true };
    }
    return stored;
  };

  const getRowConfidence = (row: DocRow): number | null => {
    const ext = getDocExtraction(row);
    if (ext?.items && ext.items.length > 0) {
      const vals = ext.items
        .map((i: any) => (typeof i.confidence === "number" ? i.confidence : null))
        .filter((v): v is number => v !== null);
      if (vals.length > 0) {
        const minConf = Math.min(...vals);
        return minConf;
      }
    }
    const det = detectDocumentTypeWithConfidence(row.name);
    return det.confidence > 0 ? det.confidence : null;
  };

  const rowNeedsReview = (row: DocRow): boolean => {
    // 2.20 FIX: Once a document/bill has been matched & attached to an estimate line, it leaves the Review Queue.
    const isAttached =
      attachedBillsByDoc.has(row.name.toLowerCase().trim()) ||
      (row.storage_path ? attachedBillsByDoc.has(row.storage_path.toLowerCase().trim()) : false) ||
      attachedBillsByDoc.has(row.id);
    if (isAttached) return false;

    const ext = getDocExtraction(row);
    if (ext?.items && ext.items.some((i: any) => i.needsReview || (typeof i.confidence === "number" && i.confidence < 0.85))) {
      return true;
    }
    const det = detectDocumentTypeWithConfidence(row.name);
    return det.confidence > 0 && det.confidence < 0.85;
  };

  const getRowCostCode = (row: DocRow): string | null => {
    if ((row as any).cost_code) return String((row as any).cost_code);
    try {
      return localStorage.getItem(`doc-cost-code:${row.id}`);
    } catch {
      return null;
    }
  };

  const triggerBackgroundExtraction = async (doc: DocRow) => {
    setExtractingDocIds((prev) => new Set(prev).add(doc.id));
    try {
      const tag = getRowDocTag(doc);
      const extracted = await extractDocumentDataWithGeminiPro({
        docName: doc.name,
        docId: doc.id,
        docUrl: doc.url || undefined,
        storagePath: doc.storage_path || undefined,
        docCategory: tag || undefined,
      });

      saveStoredExtraction(doc.id, extracted, doc.name);

      // Persist to document list
      setExtractionVersion((v) => v + 1);
      const isInvoice =
        !isInternalReportName(doc.name) &&
        (/bill|invoice|receipt|paint|drywall|signature|draw/i.test(doc.name) || tag === "VENDOR_INVOICE");
      const totalAmount = extracted.grandTotal ?? 0;

      const updated = rows.map((r) =>
        r.id === doc.id
          ? {
              ...r,
              extracted_data: extracted,
              amount: totalAmount > 0 ? totalAmount : null,
              vendor: extracted.vendor || (r as any).vendor || null,
              folder: isInvoice ? "Bills & Invoices" : (r as any).folder || "Documents",
              category: isInvoice ? "Vendor Invoice" : (r as any).category,
            }
          : r
      );
      void syncDocs(updated);

      if (!extracted.customerAgreement && isInvoice && (extracted.isRelevant !== false || (extracted.items && extracted.items.length > 0))) {
        try {
          const { data: auth } = await supabase.auth.getUser();
          if (auth.user?.id) {
            await autoPostInvoiceToEstimate({
              dealId,
              docItem: {
                id: doc.id,
                name: doc.name,
                size: doc.size_bytes || 0,
                type: doc.mime_type || "application/pdf",
                category: "Estimates & Invoices",
                folder: "Bills & Invoices",
                storage_path: doc.storage_path || "",
                added_at: doc.created_at || new Date().toISOString(),
                url: doc.url || undefined,
                extracted_data: extracted,
              } as any,
              userId: auth.user.id,
            });
          }
        } catch {/* noop */}
      }

      if (extracted.isRelevant === false && (!extracted.items || extracted.items.length === 0)) {
        toast.info(`Classification Complete: "${doc.name}"`, {
          description: "Document does not appear to contain financial or cost lines.",
          action: {
            label: "View Status",
            onClick: () => {
              setExtractingDoc({
                ...doc,
                extracted_data: extracted,
              });
            },
          },
        });
      } else {
        const count = extracted.items?.length || 0;
        toast.success(`✨ Auto-Extracted "${doc.name}"`, {
          description: `${count} line item${count === 1 ? "" : "s"} extracted in background. Ready to review.`,
          action: {
            label: "View Extracted",
            onClick: () => {
              setExtractingDoc({
                ...doc,
                extracted_data: extracted,
              });
            },
          },
        });
      }
    } catch (err) {
      console.error("Auto-extraction failed for", doc.name, err);
    } finally {
      setExtractingDocIds((prev) => {
        const next = new Set(prev);
        next.delete(doc.id);
        return next;
      });
    }
  };

  const autoExtractAllUnextracted = async () => {
    const isMedia = (name: string) => /\.(jfif|jpg|jpeg|png|webp|gif|heic|svg|mp4|mov|avi)$/i.test(name);
    const unextracted = files.filter(
      (f) => !extractingDocIds.has(f.id) && !getDocExtraction(f) && (!isMedia(f.name) || /invoice|bill|receipt/i.test(f.name))
    );
    if (unextracted.length === 0) {
      toast.info("All documents are already extracted!");
      return;
    }
    toast.info(`Starting background extraction for ${unextracted.length} document${unextracted.length === 1 ? "" : "s"}…`);
    for (const f of unextracted) {
      void triggerBackgroundExtraction(f);
    }
  };

  const uploadFiles = async (list: FileList | File[]) => {
    if (uploading) return;
    const selected = Array.from(list);
    const unsupported = selected.filter((file) => !acceptsDocument(file.name));
    if (unsupported.length) toast.error(`Unsupported files: ${unsupported.map((file) => file.name).join(", ")}. Accepted: ${DOCUMENT_TYPES_LABEL}.`);
    const seen = new Set(rows.filter((row) => row.kind === "file")
      .map((row) => `${row.name.trim().toLowerCase()}:${row.size_bytes}`));
    const arr = selected.filter((file) => {
      if (!acceptsDocument(file.name)) return false;
      const key = `${file.name.trim().toLowerCase()}:${file.size}`;
      if (seen.has(key)) {
        toast.warning(`Duplicate file skipped: "${file.name}". Use Upload new version if needed.`);
        return false;
      }
      seen.add(key);
      return true;
    });
    if (!arr.length) return;
    const totalBytes = arr.reduce((total, file) => total + file.size, 0);
    let uploadedBytes = 0;
    setUploadProgress(0);
    setUploading(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id || "user";
      
      const taggedResults: Array<{ name: string; tag: string }> = [];
      const newItems: DocRow[] = [];

      for (const file of arr) {
        const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${uid}/${dealId}/docs/${Date.now()}-${safe}`;
        await uploadDocumentWithProgress(BUCKET, path, file, (bytes) => {
          setUploadProgress(totalBytes ? Math.min(100, Math.floor(100 * (uploadedBytes + bytes) / totalBytes)) : 100);
        });
        uploadedBytes += file.size;

        // Try getting public url or signed url
        let fileUrl: string | undefined;
        try {
          const { data: pub } = supabase.storage.from(BUCKET).getPublicUrl(path);
          if (pub?.publicUrl) fileUrl = pub.publicUrl;
        } catch {}

        const aiClassification = detectDocumentTypeWithConfidence(file.name);
        const newFileId = crypto.randomUUID();

        // Appraisal Auto-Routing (Item 8): Ensure appraisal files route to 'Appraisal' folder, never vault root as Other
        let targetParentId = cwd;
        const isAppraisal = /appraisal/i.test(file.name);
        if (isAppraisal && cwd === null) {
          // Check if an "Appraisal" or "Appraisals" folder already exists in rows
          let appraisalFolder = rows.find(
            (r) => r.kind === "folder" && !r.parent_id && /^appraisals?$/i.test(r.name.trim())
          );
          if (!appraisalFolder) {
            // Check if newly created in this batch
            appraisalFolder = newItems.find(
              (r) => r.kind === "folder" && !r.parent_id && /^appraisals?$/i.test(r.name.trim())
            );
          }
          if (!appraisalFolder) {
            // Create "Appraisal" folder automatically
            const newFolderId = crypto.randomUUID();
            const createdFolder: DocRow = {
              id: newFolderId,
              deal_id: dealId,
              parent_id: null,
              kind: "folder",
              name: "Appraisal",
              storage_path: null,
              mime_type: null,
              size_bytes: null,
              created_at: new Date().toISOString(),
            };
            newItems.push(createdFolder);
            try {
              await supabase.from("deal_documents").insert({
                ...createdFolder,
                owner_id: uid,
              } as never);
            } catch {}
            appraisalFolder = createdFolder;
          }
          if (appraisalFolder) {
            targetParentId = appraisalFolder.id;
          }
        }

        const newDoc: DocRow & { cost_code?: string; category?: string } = {
          id: newFileId,
          deal_id: dealId,
          parent_id: targetParentId,
          kind: "file",
          name: file.name,
          storage_path: path,
          mime_type: file.type || null,
          size_bytes: file.size,
          created_at: new Date().toISOString(),
          url: fileUrl,
          ...(isAppraisal ? { category: "Appraisals & Valuation" } : {}),
          ...(uploadCostCode ? { cost_code: uploadCostCode } : {}),
        };
        if (uploadCostCode) {
          try {
            localStorage.setItem(`doc-cost-code:${newFileId}`, uploadCostCode);
          } catch {}
        }

        // Try inserting into deal_documents table if it exists
        try {
          await supabase.from("deal_documents").insert({
            ...newDoc,
            owner_id: uid,
          } as never);
        } catch {}

        if (aiClassification.type && CANONICAL_5_DOC_TYPES[aiClassification.type]) {
          saveStoredDocTag(newFileId, aiClassification.type);
          taggedResults.push({
            name: file.name,
            tag: CANONICAL_5_DOC_TYPES[aiClassification.type].shortLabel,
          });
        } else {
          taggedResults.push({
            name: file.name,
            tag: "Unclassified",
          });
        }
        newItems.push(newDoc);

        const isInvoice =
          !isInternalReportName(file.name) &&
          (/bill|invoice|receipt/i.test(file.name) || aiClassification.type === "VENDOR_INVOICE");
        await logDealActivity({
          deal_id: dealId,
          actor: "Foreman AI",
          activity_type: "document_categorized",
          title: isInvoice ? `Foreman categorized invoice "${file.name}"` : `Uploaded document "${file.name}"`,
          description: isInvoice
            ? "Foreman categorized this upload as an invoice."
            : `Uploaded into Document Vault.`,
          created_at: newDoc.created_at,
          file_name: file.name,
          file_url: fileUrl,
          storage_path: path,
        });

      }

      const merged = [...rows, ...newItems];
      await syncDocs(merged);

      if (taggedResults.length === 1) {
        toast.success(`✨ Uploaded & AI Tagged as "${taggedResults[0].tag}"`);
      } else {
        toast.success(`✨ ${taggedResults.length} files uploaded & AI Auto-Tagged`);
      }
      setTagVersion((v) => v + 1);
      refresh();

      // Automatically trigger background extraction for each newly uploaded document (skip plain photos/media)
      const isMedia = (name: string) => /\.(jfif|jpg|jpeg|png|webp|gif|heic|svg|mp4|mov|avi)$/i.test(name);
      for (const item of newItems) {
        if (!isMedia(item.name) || /invoice|bill|receipt/i.test(item.name)) {
          void triggerBackgroundExtraction(item);
        }
      }

      // If a single document was uploaded, open extraction modal immediately only if it is NOT an invoice/bill that auto-posts cleanly
      if (newItems.length === 1 && !/invoice|bill|receipt|tz-1001/i.test(newItems[0].name)) {
        setExtractingDoc(newItems[0]);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const doRename = async () => {
    if (!renaming) return;
    const name = renameValue.trim();
    if (!name) return;
    setBusy(true);
    try {
      await supabase
        .from("deal_documents")
        .update({ name } as never)
        .eq("id", renaming.id);
    } catch {}

    const updated = rows.map((r) => (r.id === renaming.id ? { ...r, name } : r));
    await syncDocs(updated);
    setBusy(false);
    setRenaming(null);
    toast.success("Renamed");
    refresh();
  };

  const doMove = async (targetId: string | null) => {
    if (!moving) return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from("deal_documents")
        .update({ parent_id: targetId } as never)
        .eq("id", moving.id)
        .eq("deal_id", dealId);
      if (error) throw error;
      const updated = rows.map((r) => (r.id === moving.id ? { ...r, parent_id: targetId } : r));
      await syncDocs(updated);
      setMoving(null);
      toast.success("Moved");
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not move document");
    } finally {
      setBusy(false);
    }
  };

  const doArchive = async (row: DocRow) => {
    setBusy(true);
    try {
      let archiveFolder = rows.find((candidate) => candidate.kind === "folder" && candidate.name.toLowerCase() === "archive" && candidate.parent_id === null);
      if (!archiveFolder) {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) throw new Error("Sign in again to archive documents.");
        archiveFolder = {
          id: crypto.randomUUID(), deal_id: dealId, parent_id: null, kind: "folder", name: "Archive",
          storage_path: null, mime_type: null, size_bytes: null, created_at: new Date().toISOString(),
        };
        const { error } = await supabase.from("deal_documents").insert({ ...archiveFolder, owner_id: auth.user.id } as never);
        if (error) throw error;
      }
      const { error: moveError } = await supabase
        .from("deal_documents")
        .update({ parent_id: archiveFolder.id } as never)
        .eq("id", row.id)
        .eq("deal_id", dealId);
      if (moveError) throw moveError;
      const updated = rows
        .filter((candidate) => candidate.id !== archiveFolder!.id)
        .map((candidate) => candidate.id === row.id ? { ...candidate, parent_id: archiveFolder!.id } : candidate);
      if (!rows.some((candidate) => candidate.id === archiveFolder!.id)) updated.push(archiveFolder);
      await syncDocs(updated);
      toast.success(`Archived “${row.name}”`);
      setVersioning(null);
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not archive document");
    } finally {
      setBusy(false);
    }
  };

  const restoreFromArchive = async (row: DocRow) => {
    setBusy(true);
    try {
      const { error } = await supabase
        .from("deal_documents")
        .update({ parent_id: null } as never)
        .eq("id", row.id)
        .eq("deal_id", dealId);
      if (error) throw error;
      const updated = rows.map((candidate) => candidate.id === row.id ? { ...candidate, parent_id: null } : candidate);
      await syncDocs(updated);
      toast.success(`Restored “${row.name}” to the main vault`);
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not restore document");
    } finally {
      setBusy(false);
    }
  };

  const uploadNewVersion = async (file?: File) => {
    if (!file || !versioning || uploadingVersion) return;
    if (!acceptsDocument(file.name)) {
      toast.error(`Unsupported file type. Accepted: ${DOCUMENT_TYPES_LABEL}.`);
      return;
    }
    setUploadProgress(0);
    setUploadingVersion(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Sign in again to upload a new version.");
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${auth.user.id}/${dealId}/docs/${Date.now()}-${safe}`;
      await uploadDocumentWithProgress(BUCKET, path, file, (bytes) =>
        setUploadProgress(file.size ? Math.floor(100 * bytes / file.size) : 100),
      );
      const version: DocRow = {
        id: crypto.randomUUID(), deal_id: dealId, parent_id: versioning.id, kind: "file", name: versioning.name,
        storage_path: path, mime_type: file.type || null, size_bytes: file.size, created_at: new Date().toISOString(),
      };
      const { error: rowError } = await supabase.from("deal_documents").insert({ ...version, owner_id: auth.user.id } as never);
      if (rowError) {
        await supabase.storage.from(BUCKET).remove([path]);
        throw rowError;
      }
      await syncDocs([...rows, version]);
      setVersioning(versioning);
      toast.success(`Uploaded a new version of “${versioning.name}”`);
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not upload document version");
    } finally {
      setUploadingVersion(false);
      if (versionFileRef.current) versionFileRef.current.value = "";
    }
  };

  const doDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const paths: string[] = [];
      const deletedIds = new Set<string>([deleting.id]);
      const walk = (id: string) => {
        for (const r of rows.filter((x) => x.parent_id === id)) {
          deletedIds.add(r.id);
          if (r.kind === "file" && r.storage_path) paths.push(r.storage_path);
          walk(r.id);
        }
      };
      if (deleting.kind === "file" && deleting.storage_path) paths.push(deleting.storage_path);
      else if (deleting.kind === "folder") walk(deleting.id);

      if (paths.length > 0) {
        try {
          await supabase.storage.from(BUCKET).remove(paths);
        } catch (storageErr) {
          console.warn("[deal-document-vault] Storage remove non-fatal warning:", storageErr);
        }
      }
      try {
        await supabase
          .from("deal_documents")
          .delete()
          .eq("id", deleting.id)
          .eq("deal_id", dealId);
      } catch (dbErr) {
        console.warn("[deal-document-vault] DB deal_documents delete warning:", dbErr);
      }

      const updated = rows.filter((r) => !deletedIds.has(r.id));
      await syncDocs(updated);
      toast.success("Deleted");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };

  const openFile = async (row: DocRow) => {
    const isFeasibilityReport =
      row.name?.toLowerCase().includes("feasibility") ||
      row.storage_path?.toLowerCase().includes("feasibility");

    if (isOfficeDocument(row.name) && row.storage_path) {
      const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(row.storage_path, 600, { download: row.name });
      if (error || !data?.signedUrl) {
        toast.error("Could not download this document.");
        return;
      }
      window.open(data.signedUrl, "_blank", "noopener");
      return;
    }

    // 1. If explicit web URL exists, open it directly
    if (row.url) {
      window.open(row.url, "_blank", "noopener");
      return;
    }

    // 2. If storage path exists, attempt signed URL
    if (row.storage_path) {
      try {
        const { data, error } = await supabase.storage
          .from(BUCKET)
          .createSignedUrl(row.storage_path, 60 * 10);
        if (!error && data?.signedUrl) {
          window.open(data.signedUrl, "_blank", "noopener");
          return;
        }

        // Try sanitized path if unicode em-dash present
        if (row.storage_path.includes("–") || row.storage_path.includes("—")) {
          const sanitizedPath = row.storage_path
            .replace(/[–—]/g, "_")
            .replace(/\s+/g, "_");
          const { data: altData } = await supabase.storage
            .from(BUCKET)
            .createSignedUrl(sanitizedPath, 60 * 10);
          if (altData?.signedUrl) {
            window.open(altData.signedUrl, "_blank", "noopener");
            return;
          }
        }
      } catch (e) {
        console.warn("[openFile] Storage signed URL error:", e);
      }
    }

    // 3. If file has no storage_path or storage retrieval failed, and it is a feasibility report:
    // Generate and open the PDF preview instantly from deal data!
    if (isFeasibilityReport && dealId) {
      toast.info("Opening feasibility report...");
      try {
        const { data: currentDeal } = await supabase
          .from("deals")
          .select("id, address, city, state, lot_size_sf, zoning_code, max_buildable_sf, feasibility_data")
          .eq("id", dealId)
          .maybeSingle();

        if (currentDeal) {
          const { buildFeasibilityReportPdf } = await import("@/lib/feasibility-report");
          const blob = await buildFeasibilityReportPdf({
            dealId: currentDeal.id,
            address: currentDeal.address || "Subject property",
            city: currentDeal.city,
            state: currentDeal.state,
            lotSizeSf: currentDeal.lot_size_sf,
            zoningCode: currentDeal.zoning_code,
            maxBuildableSf: currentDeal.max_buildable_sf,
            feasibilityData: currentDeal.feasibility_data,
          });
          const blobUrl = URL.createObjectURL(blob);
          window.open(blobUrl, "_blank", "noopener");
          return;
        }
      } catch (genErr) {
        console.error("[openFile] Feasibility PDF generation fallback failed:", genErr);
      }
    }

    if (row.storage_path) {
      const { data: pub } = supabase.storage.from(BUCKET).getPublicUrl(row.storage_path);
      if (pub?.publicUrl) {
        window.open(pub.publicUrl, "_blank", "noopener");
        return;
      }
    }

    toast.error("Could not open file");
  };

  /* Folders that are valid move targets (exclude self + own descendants). */
  const moveTargets = (() => {
    if (!moving) return [] as DocRow[];
    const blocked = new Set<string>([moving.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const r of rows) {
        if (r.parent_id && blocked.has(r.parent_id) && !blocked.has(r.id)) {
          blocked.add(r.id);
          grew = true;
        }
      }
    }
    return rows.filter((r) => r.kind === "folder" && !blocked.has(r.id));
  })();

  const folderPath = (row: DocRow) => {
    const parts: string[] = [];
    let cur: DocRow | undefined = row;
    while (cur) {
      parts.unshift(cur.name);
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    return parts.join(" / ");
  };

  const filteredFiles = files.filter((f) => {
    if (activeTypeFilter === "ALL") return true;
    if (activeTypeFilter === "NEEDS_REVIEW") return rowNeedsReview(f);
    const tag = getRowDocTag(f);
    return tag === activeTypeFilter;
  });

  /* ---------------------------------- view ---------------------------------- */

  return (
    <div className="bg-card border border-border rounded-2xl p-6 shadow-sm">
      <div className="flex flex-col gap-3 mb-2">
        <div className="min-w-0">
          <h2 className="font-display font-bold text-lg mb-1 flex flex-wrap items-center gap-2">
            <span>Document Vault</span>
            <span className="text-[10px] font-mono font-normal uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
              <Sparkles className="size-3 shrink-0" /> AI Auto-Tagged &amp; Auto-Extracted
            </span>
          </h2>
          <p className="text-sm text-muted-foreground">
            Feasibility reports, ALTA statements, invoices, and lender documents for this deal. Automatically classified across 5 canonical cost rules and pre-extracted in background.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {files.some((f) => !getDocExtraction(f) && !extractingDocIds.has(f.id)) && (
            <button
              type="button"
              onClick={autoExtractAllUnextracted}
              disabled={extractingDocIds.size > 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 hover:bg-primary/10 text-primary px-3 py-2 text-[11px] font-display font-bold uppercase tracking-wider transition disabled:opacity-50"
              title="Run background auto-extraction on unextracted documents"
            >
              {extractingDocIds.size > 0 ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Sparkles className="size-3.5" />
              )}
              <span>Auto-Extract All ({files.filter((f) => !getDocExtraction(f) && !extractingDocIds.has(f.id)).length})</span>
            </button>
          )}
          <button
            onClick={() => {
              setNewFolderName("");
              setNewFolderOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-[11px] font-display font-bold uppercase tracking-wider hover:border-primary/50 hover:text-primary transition"
          >
            <FolderPlus className="size-3.5" /> New folder
          </button>
          <button
            type="button"
            onClick={() => setManualBillOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 hover:bg-primary/20 text-primary px-3 py-2 text-[11px] font-display font-bold uppercase tracking-wider transition shadow-sm"
            title="Directly enter a manual bill or receipt and attach it to an estimate line"
          >
            <Receipt className="size-3.5" />
            <span>+ Enter Bill Manually</span>
          </button>
          <select
            value={uploadCostCode}
            onChange={(e) => setUploadCostCode(e.target.value)}
            aria-label="Default Cost Code for Upload"
            title="Optional: pick a cost code to tag uploaded files (R1/FIX)"
            className="h-9 rounded-lg border border-border bg-card px-2.5 text-[11px] font-mono text-foreground max-w-[190px] truncate"
          >
            <option value="">Auto-Detect Cost Code</option>
            {allCostCodeOptions.map((c) => (
              <option key={c.defaultCostCode} value={c.defaultCostCode}>
                {c.defaultCostCode} · {c.name}
              </option>
            ))}
          </select>
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-[11px] font-display font-bold uppercase tracking-wider text-primary-foreground hover:bg-primary/90 transition disabled:opacity-60"
          >
            {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            {uploading ? (uploadProgress < 100 ? `Uploading ${uploadProgress}%` : "Saving documents…") : "Upload"}
          </button>
          <input
            ref={fileRef}
            accept={DOCUMENT_ACCEPT}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) void uploadFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {uploading && <progress aria-label="Document upload progress" value={uploadProgress} max={100} className="mb-2 h-2 w-full" />}
      {/* 5 Canonical Rule Sets Filter Pills Bar */}
      <div className="flex flex-wrap items-center gap-1.5 py-2.5 my-1 border-b border-border/60">
        <button
          type="button"
          onClick={() => setActiveTypeFilter("ALL")}
          className={`px-2.5 py-1 rounded-full text-xs font-medium transition shrink-0 ${
            activeTypeFilter === "ALL"
              ? "bg-foreground text-background font-semibold"
              : "bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground"
          }`}
        >
          All ({files.length})
        </button>
        {(Object.keys(CANONICAL_5_DOC_TYPES) as Canonical5DocType[]).map((typeKey) => {
          const def = CANONICAL_5_DOC_TYPES[typeKey];
          const count = files.filter((f) => getRowDocTag(f) === typeKey).length;
          const isActive = activeTypeFilter === typeKey;
          return (
            <button
              key={typeKey}
              type="button"
              onClick={() => setActiveTypeFilter(isActive ? "ALL" : typeKey)}
              className={`px-2.5 py-1 rounded-full text-xs font-medium transition shrink-0 flex items-center gap-1.5 border ${
                isActive
                  ? `${def.badgeClass} ring-1 ring-primary/40 font-semibold`
                  : `border-transparent bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground`
              }`}
            >
              <span>{def.shortLabel}</span>
              <span className="text-[10px] opacity-75 font-mono">({count})</span>
            </button>
          );
        })}
        {(() => {
          const reviewCount = files.filter((f) => rowNeedsReview(f)).length;
          const isActive = activeTypeFilter === "NEEDS_REVIEW";
          return (
            <button
              type="button"
              onClick={() => setActiveTypeFilter(isActive ? "ALL" : "NEEDS_REVIEW")}
              className={`px-2.5 py-1 rounded-full text-xs font-medium transition shrink-0 flex items-center gap-1.5 border ${
                isActive
                  ? "bg-amber-500/20 text-amber-500 border-amber-500/40 ring-1 ring-amber-500/40 font-semibold"
                  : reviewCount > 0
                    ? "border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/15 text-amber-600 dark:text-amber-400"
                    : "border-transparent bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground"
              }`}
              title="Documents or extracted lines flagged with <85% confidence for review"
            >
              <AlertTriangle className="size-3 shrink-0" />
              <span>Review Queue</span>
              <span className="text-[10px] opacity-80 font-mono">({reviewCount})</span>
            </button>
          );
        })()}
      </div>

      {/* Breadcrumbs */}
      <div className="flex items-center flex-wrap gap-1 mt-2 mb-3 text-[11px] font-mono uppercase tracking-wider">
        <button
          onClick={() => setCwd(null)}
          className={`hover:text-primary transition ${cwd === null ? "text-foreground" : "text-muted-foreground"}`}
        >
          All documents
        </button>
        {trail.map((t) => (
          <span key={t.id} className="flex items-center gap-1">
            <ChevronRight className="size-3 text-muted-foreground" />
            <button
              onClick={() => setCwd(t.id)}
              className={`hover:text-primary transition ${cwd === t.id ? "text-foreground" : "text-muted-foreground"}`}
            >
              {t.name}
            </button>
          </span>
        ))}
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files?.length) uploadFiles(e.dataTransfer.files);
        }}
        className={`rounded-xl transition ${dragOver ? "ring-2 ring-primary/50 bg-primary/5" : ""}`}
      >
        {isLoading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12 w-full rounded-lg" />
            ))}
          </div>
        ) : children.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center">
            <FolderOpen className="size-8 text-muted-foreground mx-auto mb-3" />
            <p className="text-sm text-muted-foreground">
              {cwd === null
                ? "Nothing here yet. Drag files in, hit Upload, or create a folder to get organized."
                : "This folder is empty. Drag files in or upload to fill it."}
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {[...folders, ...filteredFiles].map((row) => {
              const tag = row.kind === "file" ? getRowDocTag(row) : null;
              const docDef = tag ? getDocTypeDefinition(tag) : null;

              return (
                <li
                  key={row.id}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-border bg-background hover:border-primary/40 transition group/row"
                >
                  <button
                    onClick={() => (row.kind === "folder" ? setCwd(row.id) : openFile(row))}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                  >
                    {row.kind === "folder" ? (
                      row.name.toLowerCase().includes("owner") && row.name.toLowerCase().includes("rep") ? (
                        <div className="h-6 w-6 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
                          <ShieldCheck className="size-3.5" />
                        </div>
                      ) : (
                        <Folder className="size-4 text-accent-amber shrink-0" />
                      )
                    ) : (
                      <FileText className="size-4 text-primary shrink-0" />
                    )}
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="text-sm font-medium truncate">{row.name}</span>
                        {row.kind === "folder" &&
                          row.name.toLowerCase().includes("owner") &&
                          row.name.toLowerCase().includes("rep") && (
                            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-primary/10 text-primary font-medium">
                              Owner's Rep Section
                            </span>
                          )}
                      </span>
                      <span className="block text-[10px] font-mono text-muted-foreground">
                        {row.kind === "folder"
                          ? `${rows.filter((r) => r.parent_id === row.id).length} item(s)`
                          : [formatSize(row.size_bytes), new Date(row.created_at).toLocaleDateString()]
                              .filter(Boolean)
                              .join(" · ")}
                      </span>
                    </span>
                  </button>

                  {/* Cost Code Badge & Confidence / Review Queue Indicators */}
                  {row.kind === "file" && getRowCostCode(row) && (
                    <span
                      className="px-1.5 py-0.5 rounded bg-muted border border-border text-[10px] font-mono font-semibold text-foreground shrink-0"
                      title="Assigned Cost Code"
                    >
                      {getRowCostCode(row)}
                    </span>
                  )}
                  {row.kind === "file" && rowNeedsReview(row) && (
                    <button
                      type="button"
                      onClick={() => setExtractingDoc(row)}
                      className="px-2 py-0.5 rounded-full text-[10px] font-semibold border border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/25 flex items-center gap-1 shrink-0 transition"
                      title="Low confidence classification or extracted lines (<85%) — click to review"
                    >
                      <AlertTriangle className="size-3 shrink-0" />
                      <span>Review Queue</span>
                    </button>
                  )}

                  {/* AI Document Tag Badge */}
                  {row.kind === "file" && !docDef && isInternalReportName(row.name) && (
                    <span
                      className="px-2 py-0.5 rounded-full text-[10px] font-semibold border border-slate-500/30 bg-slate-500/10 text-slate-500 dark:text-slate-300 flex items-center gap-1 shrink-0"
                      title="Generated Foreman / Project Report (Non-Cost Document)"
                    >
                      <FileText className="size-3 shrink-0" />
                      <span>
                        {/\barv\b/i.test(row.name.replace(/[_.-]/g, " "))
                          ? "ARV Report"
                          : /\bfeasibility\b/i.test(row.name.replace(/[_.-]/g, " "))
                            ? "Feasibility Report"
                            : "Project Report"}
                      </span>
                    </span>
                  )}
                  {row.kind === "file" && docDef && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border flex items-center gap-1 shrink-0 transition hover:scale-105 ${docDef.badgeClass}`}
                          title={`AI Document Tag: ${docDef.label}${getRowConfidence(row) != null ? ` (${Math.round(getRowConfidence(row)! * 100)}% confidence)` : ""} (Click to re-classify)`}
                        >
                          <Sparkles className="size-3 shrink-0" />
                          <span>{docDef.shortLabel}</span>
                          {getRowConfidence(row) != null && (
                            <span className="font-mono text-[9px] opacity-80">
                              {Math.round(getRowConfidence(row)! * 100)}%
                            </span>
                          )}
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-64">
                        <DropdownMenuLabel className="text-xs font-semibold">
                          Classify Document Type
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        {(Object.keys(CANONICAL_5_DOC_TYPES) as Canonical5DocType[]).map((tKey) => {
                          const tDef = CANONICAL_5_DOC_TYPES[tKey];
                          const isSelected = tag === tKey;
                          return (
                            <DropdownMenuItem
                              key={tKey}
                              onClick={async () => {
                                saveStoredDocTag(row.id, tKey);
                                setTagVersion((v) => v + 1);
                                toast.success(`Tagged as ${tDef.label}`);

                                if (tKey === "VENDOR_INVOICE" || /bill|invoice|receipt/i.test(row.name)) {
                                  try {
                                    const { data: auth } = await supabase.auth.getUser();
                                    if (auth.user?.id) {
                                      const posted = await autoPostInvoiceToEstimate({
                                        dealId,
                                        docItem: {
                                          id: row.id,
                                          name: row.name,
                                          size: row.size_bytes || 0,
                                          type: row.mime_type || "application/pdf",
                                          category: "Estimates & Invoices",
                                          folder: "Bills & Invoices",
                                          storage_path: row.storage_path || "",
                                          added_at: row.created_at,
                                          url: row.url || undefined,
                                        },
                                        userId: auth.user.id,
                                      });
                                      qc.invalidateQueries({ queryKey: ["deal-activities", dealId] });
                                      qc.invalidateQueries({ queryKey: ["deal_uw_estimate", dealId] });
                                      qc.invalidateQueries({ queryKey: ["deal-activity-estimate-bills", dealId] });
                                      qc.invalidateQueries({ queryKey: ["deal-documents", dealId] });
                                      if (posted) toast.success(`Posted ${row.name} to the estimate.`);
                                      else setExtractingDoc(row);
                                    }
                                  } catch (err) {
                                    console.warn("[DealDocumentVault tag autoPost] note:", err);
                                  }
                                }
                              }}
                              className="text-xs flex items-center justify-between py-1.5 cursor-pointer"
                            >
                              <div className="flex items-center gap-2">
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold ${tDef.badgeClass}`}>
                                  {tDef.shortLabel}
                                </span>
                              </div>
                              {isSelected && <Check className="size-3.5 text-primary shrink-0" />}
                            </DropdownMenuItem>
                          );
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}

                  {/* Extract Lines Quick Action */}
                  {row.kind === "file" && (() => {
                    const isExtractingBg = extractingDocIds.has(row.id);
                    const extraction = getDocExtraction(row);
                    const itemCount = extraction?.items?.length || 0;
                    const attachedBill =
                      attachedBillsByDoc.get(row.name.toLowerCase().trim()) ||
                      (row.storage_path ? attachedBillsByDoc.get(row.storage_path.toLowerCase().trim()) : undefined) ||
                      attachedBillsByDoc.get(row.id);
                    const isAttached = !!attachedBill;

                    if (isExtractingBg) {
                      return (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled
                          className="h-7 px-2.5 text-xs gap-1.5 border-primary/40 bg-primary/5 text-primary shrink-0 font-medium animate-pulse cursor-wait"
                          title="AI is auto-extracting line items in the background…"
                        >
                          <Loader2 className="size-3 animate-spin text-primary" />
                          <span>Extracting…</span>
                        </Button>
                      );
                    }

                    // 1. If document is already matched & attached to an estimate bill:
                    if (isAttached) {
                      return (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setExtractingDoc(row)}
                          className="h-7 px-2.5 text-xs gap-1.5 border-emerald-500/40 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 hover:border-emerald-500 shrink-0 font-medium shadow-sm transition"
                          title={`Matched & Attached inline to estimate line (${attachedBill.amount ? `$${attachedBill.amount.toLocaleString()}` : "Active"})`}
                        >
                          <CheckCircle2 className="size-3 text-emerald-500" />
                          <span>Attached to Line {attachedBill.amount ? `($${attachedBill.amount.toLocaleString()})` : ""}</span>
                        </Button>
                      );
                    }

                    // 2. If extraction has extracted line items:
                    if (extraction && itemCount > 0) {
                      return (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setExtractingDoc(row)}
                          className="h-7 px-2.5 text-xs gap-1.5 border-emerald-500/40 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 hover:border-emerald-500 shrink-0 font-medium shadow-sm transition"
                          title="Auto-extracted line items — click to view & attach to estimate"
                        >
                          <CheckCircle2 className="size-3 text-emerald-500" />
                          <span>View Extracted ({itemCount})</span>
                        </Button>
                      );
                    }

                    // 3. Media / photo files — render clean preview action (never show irrelevant doc)
                    const isMedia = /\.(jfif|jpg|jpeg|png|webp|gif|heic|svg|mp4|mov|avi)$/i.test(row.name);
                    if (isMedia) {
                      return (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openFile(row)}
                          className="h-7 px-2.5 text-xs gap-1.5 border-border hover:border-primary/50 text-muted-foreground hover:text-foreground shrink-0 font-medium transition"
                          title="Preview photo / media"
                        >
                          <Eye className="size-3" />
                          <span>View</span>
                        </Button>
                      );
                    }

                    return (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void triggerBackgroundExtraction(row);
                          setExtractingDoc(row);
                        }}
                        className="h-7 px-2 text-xs gap-1 border-primary/30 hover:border-primary text-primary hover:bg-primary/10 shrink-0 font-medium"
                        title="Extract line items to estimate"
                      >
                        <Sparkles className="size-3" />
                        <span>Extract</span>
                      </Button>
                    );
                  })()}

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition"
                        aria-label={`Actions for ${row.name}`}
                      >
                        <MoreVertical className="size-4" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {row.kind === "file" && (
                        <>
                          <DropdownMenuItem onClick={() => openFile(row)}>
                            <Download className="size-3.5" /> {isOfficeDocument(row.name) ? "Download file" : "Open"}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setExtractingDoc(row)}>
                            <Sparkles className="size-3.5 text-primary" /> {getDocExtraction(row)?.customerAgreement ? "Review customer agreement" : getDocExtraction(row) ? "View Extracted Lines" : "Extract Lines to Estimate"}
                          </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setVersioning(row)}>
                          <History className="size-3.5" /> Versions ({rows.filter((version) => version.parent_id === row.id).length + 1})
                        </DropdownMenuItem>
                        {row.parent_id === rows.find((candidate) => candidate.kind === "folder" && candidate.name.toLowerCase() === "archive" && candidate.parent_id === null)?.id ? (
                          <DropdownMenuItem onClick={() => void restoreFromArchive(row)} disabled={busy}>
                            <RotateCcw className="size-3.5" /> Restore from archive
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem onClick={() => void doArchive(row)} disabled={busy}>
                            <Archive className="size-3.5" /> Archive
                          </DropdownMenuItem>
                        )}
                          <DropdownMenuSeparator />
                        </>
                      )}
                      <DropdownMenuItem
                        onClick={() => {
                          setRenameValue(row.name);
                          setRenaming(row);
                        }}
                      >
                        <Pencil className="size-3.5" /> Rename
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setMoving(row)}>
                        <FolderInput className="size-3.5" /> Move to…
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => setDeleting(row)}
                        className="text-destructive focus:text-destructive"
                      >
                        <Trash2 className="size-3.5" /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Line Item Extraction Modal */}
      {extractingDoc && (
        <DocumentExtractionModal
          open={!!extractingDoc}
          onOpenChange={(o) => {
            if (!o) setExtractingDoc(null);
          }}
          docId={extractingDoc.id}
          docName={extractingDoc.name}
          storagePath={extractingDoc.storage_path || undefined}
          dealId={dealId}
          onSuccess={() => {
            refresh();
          }}
        />
      )}

      <Dialog open={!!versioning} onOpenChange={(open) => !open && setVersioning(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Versions of “{versioning?.name}”</DialogTitle>
            <DialogDescription>Each upload is kept as a separate version so the prior file remains available.</DialogDescription>
          </DialogHeader>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {versioning && [versioning, ...rows.filter((row) => row.parent_id === versioning.id)]
              .sort((a, b) => a.created_at.localeCompare(b.created_at))
              .map((version, index, all) => (
                <div key={version.id} className="flex items-center gap-3 rounded-lg border border-border p-3">
                  <History className="size-4 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">Version {index + 1}{index === all.length - 1 ? " · Current" : ""}</p>
                    <p className="text-xs text-muted-foreground">{new Date(version.created_at).toLocaleString()} · {formatSize(version.size_bytes) || "Unknown size"}</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => void openFile(version)} disabled={!version.storage_path && !version.url}>Open</Button>
                </div>
              ))}
          </div>
          <input
            ref={versionFileRef}
            accept={DOCUMENT_ACCEPT}
            type="file"
            className="hidden"
            onChange={(event) => void uploadNewVersion(event.target.files?.[0])}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => versionFileRef.current?.click()} disabled={uploadingVersion}>
              {uploadingVersion ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Upload className="mr-2 size-4" />}
              {uploadingVersion ? `Uploading ${uploadProgress}%` : "Upload new version"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* HIDDEN: "Delivered by Builtraa" legacy section — user requested removal */}
      {/* {cwd === null && legacy.length > 0 && (
        <div className="mt-6">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
            Delivered by Builtraa
          </div>
          <ul className="space-y-2">
            {legacy.map((d) => (
              <li
                key={d.id}
                className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-border bg-background"
              >
                <FileText className="size-4 text-primary shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{d.name}</div>
                  <div className="text-[10px] font-mono text-muted-foreground">
                    Added {new Date(d.added_at).toLocaleString()}
                  </div>
                </div>
                {d.url && (
                  <a
                    href={d.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-mono uppercase text-primary hover:underline"
                  >
                    Open
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )} */}

      {/* New folder */}
      <Dialog open={newFolderOpen} onOpenChange={setNewFolderOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New folder</DialogTitle>
            <DialogDescription>
              {trail.length > 0 ? `Inside ${trail[trail.length - 1].name}` : "At the top level"}
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={newFolderName}
            placeholder="e.g. Survey & Title"
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && createFolder()}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewFolderOpen(false)}>
              Cancel
            </Button>
            <Button onClick={createFolder} disabled={busy || !newFolderName.trim()}>
              Create folder
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename */}
      <Dialog open={!!renaming} onOpenChange={(o) => !o && setRenaming(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename {renaming?.kind === "folder" ? "folder" : "file"}</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && doRename()}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenaming(null)}>
              Cancel
            </Button>
            <Button onClick={doRename} disabled={busy || !renameValue.trim()}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Move */}
      <Dialog open={!!moving} onOpenChange={(o) => !o && setMoving(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Move “{moving?.name}”</DialogTitle>
            <DialogDescription>Pick the folder it should live in.</DialogDescription>
          </DialogHeader>
          <div className="max-h-72 overflow-y-auto space-y-1">
            <button
              onClick={() => doMove(null)}
              disabled={busy || moving?.parent_id === null}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-border text-sm hover:border-primary/50 transition disabled:opacity-40"
            >
              <FolderOpen className="size-4 text-muted-foreground" /> All documents (top level)
            </button>
            {moveTargets.map((t) => (
              <button
                key={t.id}
                onClick={() => doMove(t.id)}
                disabled={busy || moving?.parent_id === t.id}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-border text-sm hover:border-primary/50 transition disabled:opacity-40"
              >
                <Folder className="size-4 text-accent-amber shrink-0" />
                <span className="truncate">{folderPath(t)}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete */}
      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete “{deleting?.name}”?</DialogTitle>
            <DialogDescription>
              {deleting?.kind === "folder"
                ? "This folder and everything inside it will be permanently removed."
                : "This file will be permanently removed."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={doDelete} disabled={busy}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manual Bill Entry & Estimate Attachment Dialog (Issue #20) */}
      <EstimateUploadBillDialog
        dealId={dealId}
        open={manualBillOpen}
        onOpenChange={setManualBillOpen}
        onUploaded={() => {
          qc.invalidateQueries({ queryKey: ["deal-documents", dealId] });
          qc.invalidateQueries({ queryKey: ["deal", dealId] });
          qc.invalidateQueries({ queryKey: ["estimate-bills"] });
          void refetch();
        }}
      />
    </div>
  );
}
