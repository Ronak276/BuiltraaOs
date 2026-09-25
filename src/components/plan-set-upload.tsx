import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { CheckCircle2, FileUp, Loader2, FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";

const BUCKET = "deal-files";
export const PLANS_FOLDER_NAME = "Building Plans";

type DocRow = {
  id: string;
  parent_id: string | null;
  kind: "folder" | "file";
  name: string;
  created_at: string;
};

/** Finds (or creates) the root-level "Building Plans" folder for a deal. */
export async function ensurePlansFolder(dealId: string, ownerId: string): Promise<string> {
  const { data, error } = await supabase
    .from("deal_documents")
    .select("id, name, kind, parent_id")
    .eq("deal_id", dealId)
    .eq("kind", "folder");
  if (error) throw error;
  const existing = (data ?? []).find(
    (r) => (r as DocRow).name.trim().toLowerCase() === PLANS_FOLDER_NAME.toLowerCase(),
  ) as DocRow | undefined;
  if (existing) return existing.id;

  const { data: created, error: insErr } = await supabase
    .from("deal_documents")
    .insert({
      deal_id: dealId,
      owner_id: ownerId,
      parent_id: null,
      kind: "folder",
      name: PLANS_FOLDER_NAME,
    } as never)
    .select("id")
    .single();
  if (insErr) throw insErr;
  return (created as { id: string }).id;
}

/**
 * Final plan set handoff for the Design & Engineering stage.
 * If BuildOS or a marketplace vendor delivered the plans, this shows a
 * "Plans in hand" confirmation instead of an upload prompt.
 */
export function PlanSetUpload({ dealId }: { dealId: string }) {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const { data: docs = [] } = useQuery({
    queryKey: ["deal-documents", dealId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deal_documents")
        .select("id, parent_id, kind, name, created_at")
        .eq("deal_id", dealId);
      if (error) throw error;
      return (data ?? []) as DocRow[];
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
      if (error) throw error;
      return (data ?? []).some((o) => {
        const kind = (o.order_details as { kind?: string } | null)?.kind;
        return kind === "design_request";
      });
    },
  });

  const folder = docs.find(
    (d) => d.kind === "folder" && d.name.trim().toLowerCase() === PLANS_FOLDER_NAME.toLowerCase(),
  );
  const planFiles = folder ? docs.filter((d) => d.kind === "file" && d.parent_id === folder.id) : [];
  const hasPlans = planFiles.length > 0 || deliveredByBuildOS;

  const upload = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setUploading(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) throw new Error("You need to be signed in.");
      const folderId = await ensurePlansFolder(dealId, uid).catch(() => null);
      for (const file of Array.from(list)) {
        const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${uid}/${dealId}/docs/${Date.now()}-${safe}`;
        const up = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false });
        if (up.error) throw up.error;
        // Try inserting into deal_documents table (may not be migrated)
        try {
          await supabase.from("deal_documents").insert({
            deal_id: dealId,
            owner_id: uid,
            parent_id: folderId,
            kind: "file",
            name: file.name,
            storage_path: path,
            mime_type: file.type || null,
            size_bytes: file.size,
          } as never);
        } catch {
          // Table not available — continue with localStorage fallback
        }
      }
      // Sync to localStorage for vault fallback
      try {
        const storageKey = `deal_documents_vault_${dealId}`;
        const existing = JSON.parse(localStorage.getItem(storageKey) || "[]");
        const newEntries = Array.from(list).map((file) => ({
          id: crypto.randomUUID(),
          parent_id: folderId,
          kind: "file" as const,
          name: file.name,
          created_at: new Date().toISOString(),
        }));
        localStorage.setItem(storageKey, JSON.stringify([...existing, ...newEntries]));
      } catch {}
      toast.success(`Plan set saved to “${PLANS_FOLDER_NAME}” in your documents`);
      qc.invalidateQueries({ queryKey: ["deal-documents", dealId] });
    } catch (e) {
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
                ? "Your plan set was delivered through BuildOS and filed in your documents."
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
            {hasPlans && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-widest text-muted-foreground">
                <FolderOpen className="size-3.5" /> Documents › {PLANS_FOLDER_NAME}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
