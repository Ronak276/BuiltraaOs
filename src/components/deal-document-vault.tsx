import { useRef, useState } from "react";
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
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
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
};

/** Legacy JSONB documents delivered by fulfilled orders. */
type LegacyDoc = { id: string; name: string; url?: string; added_at: string };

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
}: {
  dealId: string;
  legacyDocuments?: unknown;
}) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [cwd, setCwd] = useState<string | null>(null); // current folder id
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renaming, setRenaming] = useState<DocRow | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [moving, setMoving] = useState<DocRow | null>(null);
  const [deleting, setDeleting] = useState<DocRow | null>(null);
  const [busy, setBusy] = useState(false);

  const legacy: LegacyDoc[] = Array.isArray(legacyDocuments)
    ? (legacyDocuments as LegacyDoc[])
    : [];

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["deal-documents", dealId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deal_documents")
        .select("*")
        .eq("deal_id", dealId)
        .order("kind", { ascending: true })
        .order("name", { ascending: true });
      if (error) throw error;
      return (data ?? []) as DocRow[];
    },
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ["deal-documents", dealId] });

  const byId = new Map(rows.map((r) => [r.id, r]));
  const children = rows.filter((r) => r.parent_id === cwd);
  const folders = children.filter((r) => r.kind === "folder");
  const files = children.filter((r) => r.kind === "file");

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
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id;
    if (!uid) {
      setBusy(false);
      return toast.error("You need to be signed in.");
    }
    const { error } = await supabase.from("deal_documents").insert({
      deal_id: dealId,
      owner_id: uid,
      parent_id: cwd,
      kind: "folder",
      name,
    } as never);
    setBusy(false);
    if (error) return toast.error(error.message);
    setNewFolderOpen(false);
    setNewFolderName("");
    toast.success("Folder created");
    refresh();
  };

  const uploadFiles = async (list: FileList | File[]) => {
    const arr = Array.from(list);
    if (arr.length === 0) return;
    setUploading(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) throw new Error("You need to be signed in.");
      for (const file of arr) {
        const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${uid}/${dealId}/docs/${Date.now()}-${safe}`;
        const up = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false });
        if (up.error) throw up.error;
        const { error } = await supabase.from("deal_documents").insert({
          deal_id: dealId,
          owner_id: uid,
          parent_id: cwd,
          kind: "file",
          name: file.name,
          storage_path: path,
          mime_type: file.type || null,
          size_bytes: file.size,
        } as never);
        if (error) throw error;
      }
      toast.success(arr.length === 1 ? "File uploaded" : `${arr.length} files uploaded`);
      refresh();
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
    const { error } = await supabase
      .from("deal_documents")
      .update({ name } as never)
      .eq("id", renaming.id);
    setBusy(false);
    if (error) return toast.error(error.message);
    setRenaming(null);
    toast.success("Renamed");
    refresh();
  };

  const doMove = async (targetId: string | null) => {
    if (!moving) return;
    setBusy(true);
    const { error } = await supabase
      .from("deal_documents")
      .update({ parent_id: targetId } as never)
      .eq("id", moving.id);
    setBusy(false);
    if (error) return toast.error(error.message);
    setMoving(null);
    toast.success("Moved");
    refresh();
  };

  const doDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      // Collect storage paths for the item and everything nested under it.
      const paths: string[] = [];
      const walk = (id: string) => {
        for (const r of rows.filter((x) => x.parent_id === id)) {
          if (r.kind === "file" && r.storage_path) paths.push(r.storage_path);
          else if (r.kind === "folder") walk(r.id);
        }
      };
      if (deleting.kind === "file" && deleting.storage_path) paths.push(deleting.storage_path);
      else walk(deleting.id);

      if (paths.length > 0) await supabase.storage.from(BUCKET).remove(paths);
      const { error } = await supabase.from("deal_documents").delete().eq("id", deleting.id);
      if (error) throw error;
      if (deleting.id === cwd) setCwd(deleting.parent_id);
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
    if (!row.storage_path) return;
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(row.storage_path, 60 * 10);
    if (error || !data?.signedUrl) return toast.error(error?.message ?? "Could not open file");
    window.open(data.signedUrl, "_blank", "noopener");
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

  /* ---------------------------------- view ---------------------------------- */

  return (
    <div className="bg-card border border-border rounded-2xl p-6 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-1">
        <div>
          <h2 className="font-display font-bold text-lg mb-1">Document Vault</h2>
          <p className="text-sm text-muted-foreground">
            Feasibility reports, plans, and other deliverables for this deal. Create folders to keep
            them organized.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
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
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-[11px] font-display font-bold uppercase tracking-wider text-primary-foreground hover:bg-primary/90 transition disabled:opacity-60"
          >
            {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            {uploading ? "Uploading" : "Upload"}
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => e.target.files && uploadFiles(e.target.files)}
          />
        </div>
      </div>

      {/* Breadcrumbs */}
      <div className="flex items-center flex-wrap gap-1 mt-4 mb-3 text-[11px] font-mono uppercase tracking-wider">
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
            {[...folders, ...files].map((row) => (
              <li
                key={row.id}
                className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-border bg-background hover:border-primary/40 transition"
              >
                <button
                  onClick={() => (row.kind === "folder" ? setCwd(row.id) : openFile(row))}
                  className="flex items-center gap-3 flex-1 min-w-0 text-left"
                >
                  {row.kind === "folder" ? (
                    <Folder className="size-4 text-accent-amber shrink-0" />
                  ) : (
                    <FileText className="size-4 text-primary shrink-0" />
                  )}
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium truncate">{row.name}</span>
                    <span className="block text-[10px] font-mono text-muted-foreground">
                      {row.kind === "folder"
                        ? `${rows.filter((r) => r.parent_id === row.id).length} item(s)`
                        : [formatSize(row.size_bytes), new Date(row.created_at).toLocaleDateString()]
                            .filter(Boolean)
                            .join(" · ")}
                    </span>
                  </span>
                </button>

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
                      <DropdownMenuItem onClick={() => openFile(row)}>
                        <Download className="size-3.5" /> Open
                      </DropdownMenuItem>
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
            ))}
          </ul>
        )}
      </div>

      {/* Delivered files from fulfilled orders (read-only legacy list) */}
      {cwd === null && legacy.length > 0 && (
        <div className="mt-6">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
            Delivered by BuildOS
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
      )}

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
    </div>
  );
}
