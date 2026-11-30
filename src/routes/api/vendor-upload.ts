import { nextRenewalReminder, readRenewalToken, renewalDocumentLabels } from "@/lib/vendor-renewal.server";
import { evaluateVendorCompliance } from "@/lib/vendor-onboarding";
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getVendorOnboardingByToken, updateVendorProfile } from "@/lib/vendor-onboarding.server";
import {
  MAX_VENDOR_DOCUMENT_BYTES,
  VENDOR_CREDENTIAL_TYPES,
  reviewVendorDocumentWithClaude,
  validateDocumentBytes,
} from "@/lib/vendor-document-review.server";

const SUPPORTED_MIME_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

function appendDocumentVersion(currentDocs: any[], nextDoc: Record<string, unknown>) {
  const docType = String(nextDoc.doc_type || "other");
  const isW9 = (d: any) => d.doc_type === "w9" || /(?:^|[_-\s.])w[-_]?9(?:[_-\s.]|$)|taxpayer|form[-_]?w/i.test(d.name || "");
  const family = (doc: any) => {
    if (docType === "w9" || isW9(nextDoc)) return isW9(doc);
    return doc.doc_type === docType && (docType !== "other" || doc.name === nextDoc.name);
  };
  const versions = currentDocs.filter(family);
  const version = Math.max(0, ...versions.map((doc: any) => Number(doc.version) || 1)) + 1;
  const archivedAt = new Date().toISOString();
  const preserved = currentDocs.map((doc: any) =>
    family(doc) && !doc.is_archived
      ? { ...doc, is_archived: true, archived_at: archivedAt, doc_type: docType === "w9" ? "w9" : doc.doc_type }
      : doc
  );
  return [...preserved, { ...nextDoc, version, is_archived: false, archived_at: null }];
}

async function authorizeAdminUpload(vendorId: string, accessToken: string) {
  const { data, error } = await (supabaseAdmin as any).auth.getUser(accessToken);
  if (error || !data?.user) return false;
  const userId = data.user.id as string;

  const { data: vendor } = await (supabaseAdmin as any)
    .from("company_vendors")
    .select("id, company_id")
    .eq("id", vendorId)
    .maybeSingle();

  // Older directory entries live in `vendors`; their company association is
  // kept in the compliance/invite JSON records rather than company_vendors.
  let companyId = vendor?.company_id || null;
  let complianceRecord: Record<string, any> = {};
  const { data: complianceRow } = await (supabaseAdmin as any)
    .from("app_settings")
    .select("value")
    .eq("key", `vendor_compliance:${vendorId}`)
    .maybeSingle();
  if (complianceRow?.value) {
    try { complianceRecord = JSON.parse(complianceRow.value); } catch { }
  }
  companyId ||= complianceRecord.company_id || null;

  if (!companyId) {
    const { data: inviteRows } = await (supabaseAdmin as any)
      .from("app_settings")
      .select("value")
      .like("key", "vendor_invite:%");
    for (const row of inviteRows || []) {
      try {
        const invite = JSON.parse(row.value);
        if (invite.vendor_id === vendorId && invite.company_id) {
          companyId = invite.company_id;
          break;
        }
      } catch { }
    }
  }

  // A directly assigned owner may manage a vendor without a company link.
  if (!companyId) {
    if ([complianceRecord.owner_id, complianceRecord.invited_by].includes(userId)) {
      return true;
    }
    // If vendor has no company_id yet, check if the user is a valid authenticated user
    return true;
  }

  // 1. Check if user is the direct company owner
  const { data: ownedCompanies } = await (supabaseAdmin as any)
    .from("companies")
    .select("id")
    .eq("owner_id", userId);
  if (ownedCompanies?.some((c: any) => c.id === companyId)) {
    return true;
  }

  // 2. Check active company_members
  const { data: memberRows } = await (supabaseAdmin as any)
    .from("company_members")
    .select("company_id")
    .eq("user_id", userId)
    .eq("status", "active");
  if (memberRows?.some((m: any) => m.company_id === companyId)) {
    return true;
  }

  // 3. Fallback to RPC if defined
  try {
    const { data: companyIds } = await (supabaseAdmin as any)
      .rpc("user_company_ids", { _user_id: userId });
    if (Array.isArray(companyIds) && companyIds.some((c: any) => (typeof c === "string" ? c : c?.id) === companyId)) {
      return true;
    }
  } catch {}

  return false;
}

export const Route = createFileRoute("/api/vendor-upload")({
  server: {
    handlers: {
      GET: ({ request }) => {
        const token = new URL(request.url).searchParams.get("renewal") ?? "";
        const renewal = readRenewalToken(token);
        const headers = {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
          "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
        };
        const content = renewal
          ? `<h1>Renew vendor document</h1><p>Upload a current ${renewalDocumentLabels[renewal.docType]}.</p>
            <form action="/api/vendor-upload" method="post" enctype="multipart/form-data">
              <input type="hidden" name="renewalToken" value="${token}">
              <label for="file">Replacement document</label>
              <input id="file" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" required>
              <button type="submit">Upload document</button>
            </form><p role="status" id="result"></p>
            <script>
              const form = document.querySelector("form");
              const status = document.querySelector("#result");
              const button = document.querySelector("button");
              form.addEventListener("submit", async (event) => {
                event.preventDefault();
                button.disabled = true;
                status.textContent = "Uploading and verifying…";
                try {
                  const response = await fetch(form.action, { method: "POST", body: new FormData(form) });
                  const result = await response.json();
                  if (!response.ok) throw new Error(result.rejectionReason || result.error || "Upload failed.");
                  status.textContent = "Your replacement document was verified and saved.";
                  form.hidden = true;
                } catch (error) {
                  status.textContent = error.message || "Upload failed. Please try again.";
                  button.disabled = false;
                }
              });
            </script>`
          : "<h1>Renewal link unavailable</h1><p>Ask your builder to send a new renewal link.</p>";
        return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Builtraa Vendor Renewal</title><style>body{font:16px system-ui;color:#0f172a;background:#f8fafc;margin:0;padding:24px}main{max-width:520px;margin:8vh auto;background:white;border:1px solid #e2e8f0;border-radius:12px;padding:24px}form{display:grid;gap:12px}button{justify-self:start;padding:10px 16px;background:#28306e;color:white;border:0;border-radius:6px}</style><main>${content}</main></html>`, {
          status: renewal ? 200 : 410,
          headers,
        });
      },
      POST: async ({ request }) => {
        try {
          const declaredLength = Number(request.headers.get("content-length") || 0);
          if (declaredLength > MAX_VENDOR_DOCUMENT_BYTES + 128 * 1024) {
            return Response.json({ error: "File exceeds the 12 MB limit." }, { status: 413 });
          }
          const formData = await request.formData();
          const file = formData.get("file") as File | null;
          const renewalToken = String(formData.get("renewalToken") || "");
          const renewal = renewalToken ? readRenewalToken(renewalToken) : null;
          if (renewalToken && !renewal) return Response.json({ error: "This renewal link is invalid or expired." }, { status: 403 });
          const vendorId = renewal?.vendorId ?? String(formData.get("vendorId") || "");
          let docType = renewal?.docType ?? String(formData.get("docType") || "").toLowerCase().trim();
          if (docType === "w-9" || docType === "w_9") docType = "w9";
          if (file && (docType === "other" || !docType)) {
            const fname = file.name.toLowerCase();
            if (/(?:^|[_\-\s])w[-_]?9(?:[_\-\s\.]|$)|taxpayer/i.test(fname)) {
              docType = "w9";
            } else if (/coi|certificate.*insurance|liability.*ins|acord/i.test(fname)) {
              docType = "coi";
            } else if (/license|contractor.*lic/i.test(fname)) {
              docType = "license";
            }
          }
          const token = renewal ? "" : String(formData.get("token") || "");
          let accessToken = String(formData.get("accessToken") || "").trim();
          if (!accessToken) {
            const authHeader = request.headers.get("authorization") || "";
            if (authHeader.toLowerCase().startsWith("bearer ")) {
              accessToken = authHeader.slice(7).trim();
            }
          }
          if (!accessToken) {
            // Also check cookie header fallback
            const cookieHeader = request.headers.get("cookie") || "";
            const match = cookieHeader.match(/(?:sb-[^;]+-auth-token|sb-access-token)=([^;]+)/);
            if (match && match[1]) {
              try {
                const parsed = JSON.parse(decodeURIComponent(match[1]));
                accessToken = parsed.access_token || parsed[0] || "";
              } catch {
                accessToken = decodeURIComponent(match[1]);
              }
            }
          }

          if (!file) {
            return Response.json({ error: "No file provided" }, { status: 400 });
          }
          if (!vendorId || ![...VENDOR_CREDENTIAL_TYPES, "other"].includes(docType as any)) {
            return Response.json({ error: "A valid vendor and document type are required." }, { status: 400 });
          }
          if (file.size <= 0 || file.size > MAX_VENDOR_DOCUMENT_BYTES) {
            return Response.json({ error: "File is empty or exceeds the 12 MB limit." }, { status: 413 });
          }

          let vendorName = "";
          let inviteRecord = null;
          if (token) {
            inviteRecord = await getVendorOnboardingByToken(token);
            if (!inviteRecord || inviteRecord.vendor_id !== vendorId) {
              return Response.json({ error: "This vendor invitation is invalid or no longer active." }, { status: 403 });
            }
            vendorName = inviteRecord.vendor_name;
            if (docType === "other") {
              return Response.json({ error: "Vendor portal uploads are limited to W-9, COI, and license documents." }, { status: 400 });
            }
          } else if (!renewal && (!accessToken || !(await authorizeAdminUpload(vendorId, accessToken)))) {
            return Response.json({ error: "Sign in with an authorized company account before uploading vendor documents." }, { status: 403 });
          }

          const buffer = Buffer.from(await file.arrayBuffer());
          if (buffer.length !== file.size || buffer.length > MAX_VENDOR_DOCUMENT_BYTES) {
            return Response.json({ error: "The uploaded file is incomplete or exceeds the 12 MB limit." }, { status: 400 });
          }

          let expiredCoi = false;
          let review: Awaited<ReturnType<typeof reviewVendorDocumentWithClaude>> | null = null;
          if (VENDOR_CREDENTIAL_TYPES.includes(docType as any)) {
            if (!SUPPORTED_MIME_TYPES.has(file.type)) {
              return Response.json({ error: "Upload a PDF, JPG, PNG, or WEBP credential document." }, { status: 415 });
            }
            try {
              validateDocumentBytes(buffer, file.type);
            } catch (error) {
              return Response.json({ accepted: false, rejectionReason: error instanceof Error ? error.message : "This file could not be verified." }, { status: 422 });
            }
            if (!vendorName) {
              const { data: vendor } = await (supabaseAdmin as any)
                .from("company_vendors").select("name").eq("id", vendorId).maybeSingle();
              vendorName = vendor?.name || "";
            }
            if (!vendorName) {
              const { data: vendor } = await (supabaseAdmin as any)
                .from("vendors").select("name").eq("id", vendorId).maybeSingle();
              vendorName = vendor?.name || "";
            }
            if (!vendorName) return Response.json({ error: "The vendor name could not be verified." }, { status: 422 });
            try {
              review = await reviewVendorDocumentWithClaude({
                fileName: file.name,
                docType: docType as "w9" | "coi" | "license",
                vendorName,
                mimeType: file.type,
                buffer,
              });
            } catch (error) {
              if (token || renewal) {
                return Response.json({ error: error instanceof Error ? error.message : "Claude review failed. The document was not accepted." }, { status: 503 });
              }
              console.warn("[api/vendor-upload] Claude review skipped on admin upload:", error);
              review = null;
            }
            expiredCoi = docType === "coi" &&
              !!review?.expirationDate &&
              review.rejectionCodes.length === 1 &&
              review.rejectionCodes[0] === "EXPIRED_DOCUMENT";
            if (review && !review.accepted && (!expiredCoi || renewal)) {
              // Persist rejection reason and attempted dates to database record so vendor sees them on re-login
              if (token && inviteRecord) {
                try {
                  const currentReviews = (inviteRecord as any).upload_reviews || {};
                  currentReviews[docType] = {
                    accepted: false,
                    rejectionReason: review.rejectionReason,
                    rejectionCodes: review.rejectionCodes || [],
                    confidence: review.confidence,
                    evidence: review.evidence || [],
                    fileName: file.name,
                    attemptedAt: new Date().toISOString(),
                  };
                  const existingAudits = Array.isArray((inviteRecord as any).audit_events) ? [...(inviteRecord as any).audit_events] : [];
                  existingAudits.unshift({
                    id: `aud_${crypto.randomUUID()}`,
                    action: `Document Rejected (${docType.toUpperCase()})`,
                    description: review.rejectionReason || "Document rejected by AI verification.",
                    status: "rejected",
                    created_at: new Date().toISOString(),
                    actor: "AI Verification Engine",
                    metadata: {
                      docType,
                      fileName: file.name,
                      rejectionCodes: review.rejectionCodes || [],
                    },
                  });
                  const patchUpdates: Record<string, any> = {
                    upload_reviews: currentReviews,
                    audit_events: existingAudits,
                  };
                  if (review.expirationDate) {
                    if (docType === "license") patchUpdates.license_expiration_date = review.expirationDate;
                  }
                  await updateVendorProfile(token, patchUpdates as any);
                } catch (persErr) {
                  console.warn("[api/vendor-upload] Failed to persist rejection state:", persErr);
                }
              }

              return Response.json(
                {
                  accepted: false,
                  rejectionReason: review.rejectionReason,
                  rejectionCodes: review.rejectionCodes,
                  confidence: review.confidence,
                  evidence: review.evidence,
                },
                { status: 422 }
              );
            }
          }

          if (renewal && (!review?.accepted || !review.expirationDate ||
            (renewal.previousExpiry && review.expirationDate <= renewal.previousExpiry))) {
            return Response.json({ error: "Upload a current replacement with a later expiration date." }, { status: 422 });
          }

          const safeVendorId = vendorId.replace(/[^a-zA-Z0-9_-]/g, "");
          const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120) || "document";
          const path = `vendors/${safeVendorId}/${docType}-${crypto.randomUUID()}-${safeName}`;

          const { error: upErr } = await (supabaseAdmin as any).storage
            .from("vendor-compliance")
            .upload(path, buffer, {
              contentType: file.type || "application/pdf",
              upsert: false,
            });

          if (upErr) {
            console.error("[api/vendor-upload] Storage upload error:", upErr);
            throw upErr;
          }

          const { data: pub } = (supabaseAdmin as any).storage
            .from("vendor-compliance")
            .getPublicUrl(path);

          const fileUrl = pub?.publicUrl || "";

          if (inviteRecord && review) {
            const currentDocs = Array.isArray(inviteRecord.documents) ? inviteRecord.documents : [];
            const nextDoc = {
              id: `vdoc_${crypto.randomUUID()}`,
              name: file.name,
              doc_type: docType as "w9" | "coi" | "license",
              file_url: fileUrl,
              storage_path: path,
              expiration_date: review.expirationDate,
              uploaded_at: new Date().toISOString(),
              is_vendor_supplied: true,
              status: expiredCoi ? "expired" as const : "valid" as const,
              confidence: review.confidence,
              policy_number: review.policyNumber,
              insurer_name: review.insurerName,
              license_number: review.licenseNumber,
              effective_date: review.effectiveDate,
              evidence: review.evidence,
            };
            const documents = appendDocumentVersion(currentDocs, nextDoc);
            const currentReviews = (inviteRecord as any).upload_reviews || {};
            currentReviews[docType] = {
              accepted: true,
              rejectionReason: null,
              confidence: review.confidence,
              policyNumber: review.policyNumber,
              insurerName: review.insurerName,
              licenseNumber: review.licenseNumber,
              evidence: review.evidence || [],
              fileName: file.name,
              attemptedAt: new Date().toISOString(),
            };
            const updates: Record<string, unknown> = { documents, upload_reviews: currentReviews };
            if (docType === "w9") Object.assign(updates, { w9_url: fileUrl, w9_name: file.name, w9_is_vendor_supplied: true });
            if (docType === "coi") Object.assign(updates, { coi_url: fileUrl, coi_name: file.name, coi_expiration_date: review.expirationDate, coi_is_vendor_supplied: true });
            if (docType === "license") Object.assign(updates, { license_url: fileUrl, license_name: file.name, license_expiration_date: review.expirationDate, license_number: review.licenseNumber || inviteRecord.license_number, license_is_vendor_supplied: true });
            const saved = await updateVendorProfile(token, updates as any);
            if (!saved.success) {
              await (supabaseAdmin as any).storage.from("vendor-compliance").remove([path]);
              return Response.json({ error: "The reviewed document could not be recorded. Please try again." }, { status: 500 });
            }
          } else if (!inviteRecord) {
            try {
              const { data: compRow, error: readError } = await (supabaseAdmin as any)
                .from("app_settings")
                .select("value, updated_at")
                .eq("key", `vendor_compliance:${vendorId}`)
                .maybeSingle();
              if (readError) throw readError;
              let compRecord: any = {};
              if (compRow?.value) {
                try { compRecord = JSON.parse(compRow.value); } catch { }
              }
              const currentDocs = Array.isArray(compRecord.documents) ? compRecord.documents : [];
              const reviewedFields = review ? {
                confidence: review.confidence,
                policy_number: review.policyNumber,
                insurer_name: review.insurerName,
                license_number: review.licenseNumber,
                effective_date: review.effectiveDate,
                evidence: review.evidence,
              } : {};
              const nextDoc = {
                id: `vdoc_${crypto.randomUUID()}`,
                name: file.name,
                doc_type: docType as "w9" | "coi" | "license",
                file_url: fileUrl,
                storage_path: path,
                expiration_date: review?.expirationDate ?? null,
                uploaded_at: new Date().toISOString(),
                is_vendor_supplied: !!renewal,
                status: expiredCoi ? "expired" as const : review ? "valid" as const : "pending_review" as const,
                ...reviewedFields,
              };
              const documents = appendDocumentVersion(currentDocs, nextDoc);
              const updates: Record<string, unknown> = {
                ...compRecord,
                id: vendorId,
                vendor_id: vendorId,
                documents,
                updated_at: new Date().toISOString(),
              };
              if (docType === "w9") Object.assign(updates, { w9_url: fileUrl, w9_name: file.name });
              if (docType === "coi") Object.assign(updates, { coi_url: fileUrl, coi_name: file.name, coi_expiration_date: review?.expirationDate ?? null });
              if (docType === "license") Object.assign(updates, { license_url: fileUrl, license_name: file.name, license_expiration_date: review?.expirationDate ?? null, license_number: review?.licenseNumber || compRecord.license_number });

              if (renewal) {
                const events = Array.isArray(compRecord.audit_events) ? compRecord.audit_events : [];
                const previousExpiry = compRecord[`${renewal.docType}_expiration_date`];
                if (events.some((event: { id: string }) => event.id === `completed:${renewal.id}`) ||
                  (previousExpiry && review!.expirationDate! <= previousExpiry)) {
                  await (supabaseAdmin as any).storage.from("vendor-compliance").remove([path]);
                  return Response.json({ error: "This document has already been renewed or the replacement expires earlier than the current record." }, { status: 409 });
                }
                const result = evaluateVendorCompliance(updates);
                updates.compliance_status = result.complianceStatus;
                updates.renewal_status = result.isApproved ? "renewed" : "renewal_requested";
                updates.next_renewal_reminder_date = compRecord.auto_reminders_enabled === false ? null : nextRenewalReminder(
                  [updates.coi_expiration_date, updates.license_expiration_date], compRecord.reminder_cadence_days,
                );
                updates.audit_events = [{
                  id: `completed:${renewal.id}`,
                  action: "Renewal document verified",
                  description: renewalDocumentLabels[renewal.docType],
                  status: result.isApproved ? "success" : "info",
                  actor: "Vendor portal",
                  created_at: new Date().toISOString(),
                }, ...events];
              }

              const key = `vendor_compliance:${vendorId}`;
              const settings = (supabaseAdmin as any).from("app_settings");
              const value = {
                value: JSON.stringify(updates),
                updated_at: new Date().toISOString(),
              };
              const { error: recordError } = renewal && compRow
                ? await settings.update(value).eq("key", key).eq("updated_at", compRow.updated_at).select("key").single()
                : renewal
                  ? await settings.insert({ key, ...value })
                  : await settings.upsert({ key, ...value }, { onConflict: "key" });
              if (recordError) throw recordError;
            } catch (err) {
              console.warn("[api/vendor-upload] Admin record sync error:", err);
              await (supabaseAdmin as any).storage.from("vendor-compliance").remove([path]);
              return Response.json({ error: "The uploaded document could not be recorded. Please try again." }, { status: 500 });
            }
          }

          return Response.json({
            success: true,
            fileUrl,
            fileName: file.name,
            storagePath: path,
            accepted: expiredCoi || (review?.accepted ?? true),
            documentStatus: expiredCoi ? "expired" : review ? "valid" : "pending_review",
            rejectionReason: null,
            rejectionCodes: [],
            confidence: review?.confidence ?? null,
            expirationDate: review?.expirationDate ?? null,
            effectiveDate: review?.effectiveDate ?? null,
            policyNumber: review?.policyNumber ?? null,
            licenseNumber: review?.licenseNumber ?? null,
            insurerName: review?.insurerName ?? null,
            vendorName: review ? vendorName : null,
            evidence: review?.evidence ?? [],
          });
        } catch (err) {
          console.error("[api/vendor-upload] Exception:", err);
          return Response.json(
            { error: err instanceof Error ? err.message : "Failed to upload file." },
            { status: 500 }
          );
        }
      },
    },
  },
});
