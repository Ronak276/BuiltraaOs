import { RequestBids } from "@/components/bid-workflow";
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { CheckCircle2, FileUp, Loader2, FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { logDealActivity } from "@/lib/activity-logger";

const BUCKET = "deal-files";
export const PLANS_FOLDER_NAME = "Plans and Engineering";

type DocRow = {
  id: string;
  deal_id?: string;
  parent_id: string | null;
  kind: "folder" | "file";
  name: string;
  created_at: string;
  folder?: string | null;
  storage_path?: string | null;
  url?: string | null;
  mime_type?: string | null;
  size_bytes?: number | null;
};

/** Checks if a folder name matches any variant of Plans & Engineering or legacy Building Plans. */
export function isPlansFolder(name?: string | null): boolean {
  if (!name) return false;
  const n = name.trim().toLowerCase();
  return (
    n === "plans and engineering" ||
    n === "plans & engineering" ||
    n === "plans and engineering drawings" ||
    n === "building plans"
  );
}

/** Finds (or creates) the root-level "Plans and Engineering" folder for a deal across deals.documents and deal_documents table. */
export async function ensurePlansFolder(dealId: string, ownerId: string): Promise<string> {
  // 1. Check in deals.documents (primary vault source)
  try {
    const { data: deal } = await supabase
      .from("deals")
      .select("documents")
      .eq("id", dealId)
      .maybeSingle();

    const existingDocs = Array.isArray(deal?.documents) ? (deal.documents as any[]) : [];
    const found = existingDocs.find(
      (d: any) => d.kind === "folder" && isPlansFolder(d.name)
    );
    if (found) return found.id;

    // Create the folder in deals.documents
    const newFolderId = `folder_plans_${Date.now()}`;
    const newFolder = {
      id: newFolderId,
      deal_id: dealId,
      parent_id: null,
      kind: "folder",
      name: PLANS_FOLDER_NAME,
      created_at: new Date().toISOString(),
    };

    await supabase
      .from("deals")
      .update({ documents: [newFolder, ...existingDocs] as never })
      .eq("id", dealId);

    // Also attempt to insert in deal_documents table if available
    try {
      await supabase.from("deal_documents").insert({
        id: newFolderId,
        deal_id: dealId,
        owner_id: ownerId,
        parent_id: null,
        kind: "folder",
        name: PLANS_FOLDER_NAME,
      } as never);
    } catch {}

    return newFolderId;
  } catch (err) {
    console.warn("ensurePlansFolder check failed, falling back to deal_documents query:", err);
  }

  // 2. Fallback check in deal_documents table
  try {
    const { data } = await supabase
      .from("deal_documents")
      .select("id, name, kind, parent_id")
      .eq("deal_id", dealId)
      .eq("kind", "folder");

    const existing = (data ?? []).find((r) => isPlansFolder((r as DocRow).name));
    if (existing) return (existing as DocRow).id;

    const newFolderId = `folder_plans_${Date.now()}`;
    await supabase.from("deal_documents").insert({
      id: newFolderId,
      deal_id: dealId,
      owner_id: ownerId,
      parent_id: null,
      kind: "folder",
      name: PLANS_FOLDER_NAME,
    } as never);

    return newFolderId;
  } catch {
    return `folder_plans_${Date.now()}`;
  }
}

/**
 * Final plan set handoff for the Design & Engineering stage.
 * If Builtraa or a marketplace vendor delivered the plans, this shows a
 * "Plans in hand" confirmation instead of an upload prompt.
 */
export function PlanSetUpload({
  dealId,
  onNavigateToDocumentsFolder,
  onBidDraftSaved,
}: {
  dealId: string;
  onBidDraftSaved?: () => void;
  onNavigateToDocumentsFolder?: (folderName: string) => void;
}) {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  // Read documents comprehensively from deal_documents, deals.documents, and local cache
  const { data: docs = [] } = useQuery({
    queryKey: ["deal-documents", dealId],
    queryFn: async () => {
      const byId = new Map<string, DocRow>();

      // Read from deal_documents table
      try {
        const { data, error } = await supabase
          .from("deal_documents")
          .select("id, parent_id, kind, name, created_at, storage_path, mime_type, size_bytes")
          .eq("deal_id", dealId);
        if (!error && data) {
          for (const d of data as DocRow[]) byId.set(d.id, d);
        }
      } catch {}

      // Read from deals.documents JSON column (primary store)
      try {
        const { data: deal } = await supabase
          .from("deals")
          .select("documents")
          .eq("id", dealId)
          .maybeSingle();

        if (deal && Array.isArray(deal.documents)) {
          for (const d of deal.documents as any[]) {
            const id = d.id || crypto.randomUUID();
            byId.set(id, {
              id,
              deal_id: dealId,
              parent_id: d.parent_id ?? null,
              kind: d.kind || "file",
              name: d.name || "Untitled",
              folder: d.folder || null,
              storage_path: d.storage_path || null,
              created_at: d.created_at || new Date().toISOString(),
              url: d.url || null,
              mime_type: d.mime_type || null,
              size_bytes: d.size_bytes || null,
            });
          }
        }
      } catch {}

      // LocalStorage cache fallback
      try {
        const storageKey = `deal_documents_vault_${dealId}`;
        const local = JSON.parse(localStorage.getItem(storageKey) || "[]");
        if (Array.isArray(local)) {
          for (const d of local) {
            if (d.id && !byId.has(d.id)) {
              byId.set(d.id, d);
            }
          }
        }
      } catch {}

      return Array.from(byId.values());
    },
  });

  const { data: deliveredByBuildOS = false } = useQuery({
    queryKey: ["design-order-delivered", dealId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("status, order_details")
        .eq("deal_id", dealId)
        .eq("status", "Delivered");
      if (error) return false;
      return (data ?? []).some((o) => {
        const kind = (o.order_details as { kind?: string } | null)?.kind;
        return kind === "design_request";
      });
    },
  });

  const folder = docs.find((d) => d.kind === "folder" && isPlansFolder(d.name));
  const planFiles = docs.filter(
    (d) =>
      d.kind === "file" &&
      ((folder && d.parent_id === folder.id) || isPlansFolder(d.folder))
  );

  const hasPlans = planFiles.length > 0 || deliveredByBuildOS;

  const upload = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setUploading(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id || "anon";
      const folderId = await ensurePlansFolder(dealId, uid);

      // Read current deals.documents to merge into
      const { data: dealData } = await supabase
        .from("deals")
        .select("documents")
        .eq("id", dealId)
        .maybeSingle();

      const existingDocs: any[] = Array.isArray(dealData?.documents) ? [...dealData.documents] : [];

      // Ensure the Plans and Engineering folder entry is in existingDocs
      const folderExists = existingDocs.some(
        (d: any) => d.kind === "folder" && (d.id === folderId || isPlansFolder(d.name))
      );
      if (!folderExists) {
        existingDocs.unshift({
          id: folderId,
          deal_id: dealId,
          parent_id: null,
          kind: "folder",
          name: PLANS_FOLDER_NAME,
          created_at: new Date().toISOString(),
        });
      }

      const newUploadedEntries: DocRow[] = [];

      for (const file of Array.from(list)) {
        const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${uid}/${dealId}/docs/${Date.now()}-${safe}`;

        const up = await supabase.storage.from(BUCKET).upload(path, file, { upsert: true });
        if (up.error) {
          console.warn("Storage upload warning:", up.error);
        }

        let fileUrl: string | null = null;
        try {
          const { data: pub } = supabase.storage.from(BUCKET).getPublicUrl(path);
          if (pub?.publicUrl) fileUrl = pub.publicUrl;
        } catch {}

        const newDocId = `doc_plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const docRecord: DocRow = {
          id: newDocId,
          deal_id: dealId,
          parent_id: folderId,
          kind: "file",
          name: file.name,
          folder: PLANS_FOLDER_NAME,
          storage_path: path,
          mime_type: file.type || "application/pdf",
          size_bytes: file.size,
          created_at: new Date().toISOString(),
          url: fileUrl,
        };

        // Try inserting into deal_documents table as well
        try {
          await supabase.from("deal_documents").insert({
            ...docRecord,
            owner_id: uid,
          } as never);
        } catch {}

        newUploadedEntries.push(docRecord);

        // Log deal activity
        try {
          await logDealActivity({
            deal_id: dealId,
            actor: "Foreman AI",
            activity_type: "document_categorized",
            title: `Foreman filed plan set "${file.name}"`,
            description: `Architectural plan set filed automatically under "${PLANS_FOLDER_NAME}" folder in Document Vault.`,
            file_name: file.name,
            file_url: fileUrl || undefined,
            storage_path: path,
          });
        } catch {}
      }

      // Merge and save directly to deals.documents
      const merged = [...existingDocs, ...newUploadedEntries];
      try {
        await supabase
          .from("deals")
          .update({ documents: merged as never })
          .eq("id", dealId);
      } catch (err) {
        console.warn("Could not sync to deals.documents:", err);
      }

      // Sync to localStorage
      try {
        const storageKey = `deal_documents_vault_${dealId}`;
        localStorage.setItem(storageKey, JSON.stringify(merged));
      } catch {}

      toast.success(`✨ Plan set saved to “${PLANS_FOLDER_NAME}” in your documents`);
      qc.invalidateQueries({ queryKey: ["deal-documents", dealId] });
      qc.invalidateQueries({ queryKey: ["deal", dealId] });
      qc.invalidateQueries({ queryKey: ["deals"] });
      qc.invalidateQueries({ queryKey: ["deal-activities", dealId] });
    } catch (e: any) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div
      className={`mt-5 rounded-2xl border p-4 ${
        hasPlans
          ? "border-emerald-500/30 bg-emerald-500/[0.04]"
          : "border-primary/30 bg-primary/[0.04]"
      }`}
    >
      <div className="flex items-start gap-3">
        <div
          className={`size-9 rounded-lg flex items-center justify-center shrink-0 ${
            hasPlans
              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
              : "bg-primary/15 text-primary"
          }`}
        >
          {hasPlans ? <CheckCircle2 className="size-4" /> : <FileUp className="size-4" />}
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="font-display font-bold text-sm text-foreground">
            {hasPlans ? "Plans in hand" : "Upload your final plan set"}
          </h4>
          <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
            {hasPlans
              ? deliveredByBuildOS && planFiles.length === 0
                ? "Your plan set was delivered through Builtraa and filed in your documents."
                : `${planFiles.length} file${planFiles.length === 1 ? "" : "s"} filed under “${PLANS_FOLDER_NAME}” in your documents.`
              : `Add the permit-ready drawings from your architect. We'll file them under “${PLANS_FOLDER_NAME}” in your documents automatically.`}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => upload(e.target.files)}
            />
            <Button
              size="sm"
              variant={hasPlans ? "outline" : "default"}
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
            >
              {uploading ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" /> Uploading…
                </>
              ) : (
                <>
                  <FileUp className="size-3.5" /> {hasPlans ? "Add more plan files" : "Upload plan set"}
                </>
              )}
            </Button>
            {hasPlans && <RequestBids source={{ dealId }} onSaved={onBidDraftSaved} />}
            {hasPlans && (
              onNavigateToDocumentsFolder ? (
                <button
                  type="button"
                  onClick={() => onNavigateToDocumentsFolder(PLANS_FOLDER_NAME)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-widest text-primary hover:underline cursor-pointer transition"
                  title={`Open ${PLANS_FOLDER_NAME} in Documents`}
                >
                  <FolderOpen className="size-3.5" /> Documents › {PLANS_FOLDER_NAME}
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-widest text-muted-foreground">
                  <FolderOpen className="size-3.5" /> Documents › {PLANS_FOLDER_NAME}
                </span>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
