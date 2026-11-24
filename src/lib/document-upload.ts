import { supabase } from "@/integrations/supabase/client";

export const DOCUMENT_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.gif,.jfif,.heic,.svg,.mp4,.mov,.avi,.doc,.docx,.xls,.xlsx,.csv";
export const DOCUMENT_TYPES_LABEL = "PDF, supported images and videos, Word, Excel, or CSV";

export function acceptsDocument(name: string): boolean {
  const extension = name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0];
  return !!extension && DOCUMENT_ACCEPT.split(",").includes(extension);
}

export function isOfficeDocument(name: string): boolean {
  return /\.(docx?|xlsx?|csv)$/i.test(name);
}

export async function uploadDocumentWithProgress(bucket: string, path: string, file: File, onBytes: (bytes: number) => void) {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session) throw new Error("Sign in again to upload documents.");
  const url = import.meta.env.VITE_SUPABASE_URL;
  const apiKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !apiKey) throw new Error("Document storage is unavailable.");

  const form = new FormData();
  form.append("cacheControl", "3600");
  form.append("", file);
  const encodedPath = [bucket, ...path.split("/")].map(encodeURIComponent).join("/");
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${url.replace(/\/$/, "")}/storage/v1/object/${encodedPath}`);
    xhr.setRequestHeader("apikey", apiKey);
    xhr.setRequestHeader("Authorization", `Bearer ${session.access_token}`);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onBytes(Math.round(file.size * event.loaded / event.total));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onBytes(file.size);
        resolve();
      } else {
        reject(new Error(`Upload failed for "${file.name}" (HTTP ${xhr.status}).`));
      }
    };
    xhr.onerror = () => reject(new Error(`Connection lost while uploading "${file.name}".`));
    xhr.send(form);
  });
}
