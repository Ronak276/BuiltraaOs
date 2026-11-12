import { supabase } from "@/integrations/supabase/client";
import { logDealActivity } from "@/lib/activity-logger";

export const OWNERS_REP_FOLDER_NAME = "Owner's Representative";
const STORAGE_BUCKET = "deal-files";
const MODULE_STORAGE_KEY = "owners_rep_module_documents";

export type StoredDocRow = {
  id: string;
  deal_id: string | null;
  owner_id?: string;
  parent_id: string | null;
  kind: "folder" | "file";
  name: string;
  storage_path: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  created_at: string;
  url?: string | null;
};

/**
 * Resiliently synchronizes a document or folder item to both localStorage and deals.documents JSONB (if dealId provided).
 */
async function syncItemToVault(dealId: string | null | undefined, item: StoredDocRow): Promise<void> {
  if (typeof window !== "undefined") {
    // 1. Always sync to module-level storage
    try {
      const rawModule = localStorage.getItem(MODULE_STORAGE_KEY);
      const existingModule: StoredDocRow[] = rawModule ? JSON.parse(rawModule) : [];
      const updatedModule = [...existingModule.filter((d) => d.id !== item.id), item];
      localStorage.setItem(MODULE_STORAGE_KEY, JSON.stringify(updatedModule));
    } catch (e) {
      console.warn("[syncItemToVault] Module storage sync note:", e);
    }

    // 2. If dealId is provided, also sync to deal vault
    if (dealId) {
      try {
        const storageKey = `deal_documents_vault_${dealId}`;
        const raw = localStorage.getItem(storageKey);
        const existing: StoredDocRow[] = raw ? JSON.parse(raw) : [];
        const updated = [...existing.filter((d) => d.id !== item.id), item];
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } catch (e) {
        console.warn("[syncItemToVault] LocalStorage sync note:", e);
      }
    }
  }

  // 3. If dealId exists, sync to deals.documents JSONB
  if (dealId) {
    try {
      const { data: deal } = await supabase
        .from("deals")
        .select("documents")
        .eq("id", dealId)
        .maybeSingle();

      const existingDocs: StoredDocRow[] = Array.isArray(deal?.documents)
        ? (deal.documents as StoredDocRow[])
        : [];

      const merged = [...existingDocs.filter((d) => d.id !== item.id), item];

      await supabase
        .from("deals")
        .update({ documents: merged as never })
        .eq("id", dealId);
    } catch (err) {
      console.warn("[syncItemToVault] deals.documents JSONB update note:", err);
    }
  }
}

/**
 * Ensures the "Owner's Representative" root folder exists.
 * If dealId is provided, checks deal documents; otherwise checks module storage.
 * Returns the folder ID.
 */
export async function ensureOwnersRepFolder(dealId: string | null | undefined, ownerId: string): Promise<string> {
  // Check deal_documents table if dealId is provided
  if (dealId) {
    try {
      const { data: existing, error } = await supabase
        .from("deal_documents")
        .select("id")
        .eq("deal_id", dealId)
        .eq("kind", "folder")
        .is("parent_id", null)
        .eq("name", OWNERS_REP_FOLDER_NAME)
        .maybeSingle();

      if (!error && existing?.id) {
        return existing.id;
      }
    } catch {}
  }

  // Check module storage
  if (typeof window !== "undefined") {
    try {
      const rawModule = localStorage.getItem(MODULE_STORAGE_KEY);
      if (rawModule) {
        const moduleDocs: StoredDocRow[] = JSON.parse(rawModule);
        const found = moduleDocs.find(
          (d) => d.kind === "folder" && !d.parent_id && d.name === OWNERS_REP_FOLDER_NAME,
        );
        if (found) return found.id;
      }

      if (dealId) {
        const storageKey = `deal_documents_vault_${dealId}`;
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const localDocs: StoredDocRow[] = JSON.parse(raw);
          const found = localDocs.find(
            (d) => d.kind === "folder" && !d.parent_id && d.name === OWNERS_REP_FOLDER_NAME,
          );
          if (found) return found.id;
        }
      }
    } catch {}
  }

  // Create folder
  const folderId = crypto.randomUUID();
  const folderRow: StoredDocRow = {
    id: folderId,
    deal_id: dealId ?? null,
    owner_id: ownerId,
    parent_id: null,
    kind: "folder",
    name: OWNERS_REP_FOLDER_NAME,
    storage_path: null,
    mime_type: null,
    size_bytes: null,
    created_at: new Date().toISOString(),
  };

  if (dealId) {
    try {
      await supabase.from("deal_documents").insert(folderRow as never);
    } catch (err) {
      console.warn("[ensureOwnersRepFolder] Table insert note:", err);
    }
  }

  await syncItemToVault(dealId, folderRow);

  return folderId;
}

/**
 * Stores an executed Owner's Representative contract PDF into the
 * "Owner's Representative" folder in this module.
 */
export async function storeOwnersRepContractInFolder(opts: {
  dealId?: string | null;
  ownerId: string;
  agreementId: string;
  tierLabel: string;
  pdfBlob: Blob;
  signerName: string;
  customFileName?: string;
}): Promise<{ fileId: string; folderId: string; fileName: string; storagePath: string }> {
  const folderId = await ensureOwnersRepFolder(opts.dealId, opts.ownerId);

  const stamp = new Date().toISOString().slice(0, 10);
  const fileName =
    opts.customFileName ||
    `Owner's Rep Agreement — ${opts.tierLabel} (Executed ${stamp}).pdf`;

  const storagePrefix = opts.dealId ? opts.dealId : `module_${opts.ownerId}`;
  const storagePath = `agreements/${storagePrefix}/${opts.agreementId}.pdf`;

  // 1. The executed PDF is part of signing success: never report success if the
  // binary cannot be durably stored.
  const { error: upErr } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, opts.pdfBlob, {
      contentType: "application/pdf",
      upsert: true,
    });

  if (upErr) {
    throw new Error(`Could not store the executed agreement PDF: ${upErr.message}`);
  }

  // 2. Insert record into deal_documents under parent_id = folderId if dealId is provided
  const fileId = crypto.randomUUID();
  const fileDoc: StoredDocRow = {
    id: fileId,
    deal_id: opts.dealId ?? null,
    owner_id: opts.ownerId,
    parent_id: folderId,
    kind: "file",
    name: fileName,
    mime_type: "application/pdf",
    storage_path: storagePath,
    size_bytes: opts.pdfBlob.size,
    created_at: new Date().toISOString(),
  };

  if (opts.dealId) {
    const { error: metadataError } = await supabase.from("deal_documents").insert(fileDoc as never);
    if (metadataError) {
      throw new Error(`The PDF was uploaded but could not be filed in the deal vault: ${metadataError.message}`);
    }
  }

  // 3. Resilient sync to module storage and deal vault
  await syncItemToVault(opts.dealId, fileDoc);

  // 4. Log activity if associated with a deal
  if (opts.dealId) {
    try {
      await logDealActivity({
        deal_id: opts.dealId,
        actor: opts.signerName,
        activity_type: "general",
        title: "Owner's Rep Agreement Filed",
        description: `Signed ${opts.tierLabel} agreement stored in "${OWNERS_REP_FOLDER_NAME}" folder.`,
        file_name: fileName,
        storage_path: storagePath,
        metadata: {
          agreement_id: opts.agreementId,
          tier: opts.tierLabel,
          folder_id: folderId,
          folder_name: OWNERS_REP_FOLDER_NAME,
        },
      });
    } catch (err) {
      console.warn("[storeOwnersRepContractInFolder] Activity log note:", err);
    }
  }

  return {
    fileId,
    folderId,
    fileName,
    storagePath,
  };
}

/**
 * Uploads an arbitrary contract/amendment file directly into the "Owner's Representative" folder.
 */
export async function uploadContractToOwnersRepFolder(opts: {
  dealId?: string | null;
  file: File;
  docTitle?: string;
}): Promise<{ fileId: string; folderId: string; fileName: string }> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id || "user";

  const folderId = await ensureOwnersRepFolder(opts.dealId, uid);

  const cleanName = opts.docTitle?.trim()
    ? `${opts.docTitle.trim()}${opts.file.name.endsWith(".pdf") && !opts.docTitle.endsWith(".pdf") ? ".pdf" : ""}`
    : opts.file.name;

  const storagePrefix = opts.dealId ? opts.dealId : `module_${uid}`;
  const storagePath = `agreements/${storagePrefix}/${Date.now()}-${opts.file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;

  const { error: upErr } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, opts.file, {
      contentType: opts.file.type || "application/pdf",
      upsert: true,
    });

  if (upErr) throw upErr;

  const fileId = crypto.randomUUID();
  const fileDoc: StoredDocRow = {
    id: fileId,
    deal_id: opts.dealId ?? null,
    owner_id: uid,
    parent_id: folderId,
    kind: "file",
    name: cleanName,
    mime_type: opts.file.type || "application/pdf",
    storage_path: storagePath,
    size_bytes: opts.file.size,
    created_at: new Date().toISOString(),
  };

  if (opts.dealId) {
    try {
      await supabase.from("deal_documents").insert(fileDoc as never);
    } catch (err) {
      console.warn("[uploadContractToOwnersRepFolder] Table insert note:", err);
    }
  }

  await syncItemToVault(opts.dealId, fileDoc);

  if (opts.dealId) {
    await logDealActivity({
      deal_id: opts.dealId,
      actor: "User",
      activity_type: "general",
      title: "Owner's Rep Document Stored",
      description: `Uploaded "${cleanName}" into "${OWNERS_REP_FOLDER_NAME}" folder.`,
      file_name: cleanName,
      storage_path: storagePath,
      metadata: {
        folder_id: folderId,
        folder_name: OWNERS_REP_FOLDER_NAME,
      },
    });
  }

  return { fileId, folderId, fileName: cleanName };
}

/**
 * Retrieves all stored documents inside the "Owner's Representative" folder.
 * Works seamlessly whether dealId is provided or viewing module-level documents.
 */
export async function getOwnersRepDocuments(dealId?: string | null): Promise<{
  folder: StoredDocRow | null;
  documents: StoredDocRow[];
}> {
  let allRows: StoredDocRow[] = [];

  // 1. Read from deal_documents if dealId exists
  if (dealId) {
    try {
      const { data, error } = await supabase
        .from("deal_documents")
        .select("*")
        .eq("deal_id", dealId);

      if (!error && data) {
        allRows = data as StoredDocRow[];
      }
    } catch {}

    // Fallback to deals.documents
    try {
      const { data: deal } = await supabase
        .from("deals")
        .select("documents")
        .eq("id", dealId)
        .maybeSingle();

      if (deal && Array.isArray(deal.documents)) {
        const jsonDocs = deal.documents as StoredDocRow[];
        const byId = new Map<string, StoredDocRow>(allRows.map((r) => [r.id, r]));
        for (const d of jsonDocs) {
          if (!byId.has(d.id)) byId.set(d.id, d);
        }
        allRows = Array.from(byId.values());
      }
    } catch {}

    // Fallback to deal localStorage
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem(`deal_documents_vault_${dealId}`);
        if (raw) {
          const localDocs: StoredDocRow[] = JSON.parse(raw);
          const byId = new Map<string, StoredDocRow>(allRows.map((r) => [r.id, r]));
          for (const d of localDocs) {
            if (!byId.has(d.id)) byId.set(d.id, d);
          }
          allRows = Array.from(byId.values());
        }
      } catch {}
    }
  }

  // 2. Also read from module localStorage
  if (typeof window !== "undefined") {
    try {
      const rawModule = localStorage.getItem(MODULE_STORAGE_KEY);
      if (rawModule) {
        const moduleDocs: StoredDocRow[] = JSON.parse(rawModule);
        const byId = new Map<string, StoredDocRow>(allRows.map((r) => [r.id, r]));
        for (const d of moduleDocs) {
          if (!byId.has(d.id)) byId.set(d.id, d);
        }
        allRows = Array.from(byId.values());
      }
    } catch {}
  }

  // 3. Read signed agreements from owners_rep_agreements table and populate them as contracts
  try {
    const { data: auth } = await supabase.auth.getUser();
    if (auth.user) {
      let q = supabase
        .from("owners_rep_agreements")
        .select("*")
        .eq("owner_id", auth.user.id)
        .eq("status", "signed");

      if (dealId) {
        q = q.eq("deal_id", dealId);
      }

      const { data: agreements } = await q;
      if (agreements && agreements.length > 0) {
        const folder =
          allRows.find(
            (r) => r.kind === "folder" && !r.parent_id && r.name === OWNERS_REP_FOLDER_NAME,
          ) || {
            id: "virtual_orep_folder",
            deal_id: dealId ?? null,
            parent_id: null,
            kind: "folder" as const,
            name: OWNERS_REP_FOLDER_NAME,
            storage_path: null,
            mime_type: null,
            size_bytes: null,
            created_at: new Date().toISOString(),
          };

        for (const ag of agreements) {
          const stamp = (ag.signed_at || ag.created_at || "").slice(0, 10);
          const agDocName = `Owner's Rep Agreement — ${ag.tier_label || ag.tier} (Executed ${stamp}).pdf`;
          const existing = allRows.find(
            (r) => r.name.includes(ag.id) || r.storage_path?.includes(ag.id) || r.name === agDocName,
          );
          if (!existing) {
            allRows.push({
              id: ag.id,
              deal_id: ag.deal_id || dealId || null,
              owner_id: ag.owner_id,
              parent_id: folder.id,
              kind: "file",
              name: agDocName,
              storage_path: `agreements/${ag.deal_id || "module_" + ag.owner_id}/${ag.id}.pdf`,
              mime_type: "application/pdf",
              size_bytes: 45000,
              created_at: ag.signed_at || ag.created_at || new Date().toISOString(),
            });
          }
        }
      }
    }
  } catch {}

  let folder =
    allRows.find(
      (r) => r.kind === "folder" && !r.parent_id && r.name === OWNERS_REP_FOLDER_NAME,
    ) || null;

  if (!folder && allRows.length > 0) {
    folder = {
      id: "virtual_orep_folder",
      deal_id: dealId ?? null,
      parent_id: null,
      kind: "folder",
      name: OWNERS_REP_FOLDER_NAME,
      storage_path: null,
      mime_type: null,
      size_bytes: null,
      created_at: new Date().toISOString(),
    };
  }

  if (!folder) {
    return {
      folder: {
        id: "virtual_orep_folder",
        deal_id: dealId ?? null,
        parent_id: null,
        kind: "folder",
        name: OWNERS_REP_FOLDER_NAME,
        storage_path: null,
        mime_type: null,
        size_bytes: null,
        created_at: new Date().toISOString(),
      },
      documents: [],
    };
  }

  const documents = allRows.filter(
    (r) => r.kind === "file" && (r.parent_id === folder!.id || r.name.toLowerCase().includes("owner's rep")),
  );

  return { folder, documents };
}
