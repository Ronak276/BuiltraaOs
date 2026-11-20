import { mayWriteEstimateBills } from "@/lib/finance-access.server";
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { CompanyVendor } from "@/hooks/use-company-vendors";
import { evaluateVendorCompliance, resolveVendorDocType } from "@/lib/vendor-onboarding";
import { authenticateApiRequest } from "@/lib/api-auth.server";

const ALLOWED_DB_CATEGORIES = ["survey", "surveyor", "geotech", "environmental", "general"];

function sanitizeDbCategory(cat?: string | null): string {
  if (!cat) return "general";
  const lower = cat.toLowerCase().trim();
  return ALLOWED_DB_CATEGORIES.includes(lower) ? lower : "general";
}

export const Route = createFileRoute("/api/vendor-save")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          // Strict authentication check
          const { auth, errorResponse } = await authenticateApiRequest(request);
          if (errorResponse || !auth) {
            return (
              errorResponse ||
              new Response(JSON.stringify({ error: "Unauthorized" }), {
                status: 401,
                headers: { "Content-Type": "application/json" },
              })
            );
          }

          const url = new URL(request.url);
          const activeOnly = url.searchParams.get("activeOnly") === "true";
          const userCompanyId = auth.companyId;
          const currentUserId = auth.userId;

          // 1. Fetch from vendors table with admin client (bypasses RLS)
          let q = (supabaseAdmin as any)
            .from("vendors")
            .select("*")
            .order("created_at", { ascending: false });
          if (activeOnly) q = q.eq("is_active", true);
          const { data: vdata, error: verror } = await q;

          if (verror) {
            console.warn("[api/vendor-save GET] vendors query warning:", verror);
          }

          // 1b. Fetch from company_vendors table
          const { data: cvData } = await (supabaseAdmin as any)
            .from("company_vendors")
            .select("*");
          const cvMapByVendorId: Record<string, any> = {};
          if (cvData && Array.isArray(cvData)) {
            for (const cv of cvData) {
              cvMapByVendorId[cv.id] = cv;
            }
          }

          // 2. Fetch extended payloads from app_settings with admin client
          const { data: sdata } = await (supabaseAdmin as any)
            .from("app_settings")
            .select("key, value")
            .like("key", "vendor_compliance:%");

          // Also fetch invite records — they carry company_id which compliance records may lack
          const { data: idata } = await (supabaseAdmin as any)
            .from("app_settings")
            .select("key, value")
            .like("key", "vendor_invite:%");

          // Build invite map keyed by vendor_id → most recent invite with company_id
          const inviteByVendorId: Record<string, any> = {};
          if (idata && Array.isArray(idata)) {
            for (const row of idata) {
              try {
                const parsed = JSON.parse(row.value);
                const vid = parsed.vendor_id;
                if (vid && parsed.company_id) {
                  // Keep the most recent (last) invite record that has company_id
                  inviteByVendorId[vid] = parsed;
                }
              } catch { }
            }
          }

          const complianceMap: Record<string, any> = {};
          if (sdata && Array.isArray(sdata)) {
            for (const row of sdata) {
              try {
                const parsed = JSON.parse(row.value);
                const vId = row.key.replace("vendor_compliance:", "");
                // Merge company_id from invite records if missing
                if (!parsed.company_id && inviteByVendorId[vId]?.company_id) {
                  parsed.company_id = inviteByVendorId[vId].company_id;
                }
                complianceMap[vId] = parsed;
                if (parsed.vendor_id) complianceMap[parsed.vendor_id] = parsed;
              } catch { }
            }
          }

          const vendors: CompanyVendor[] = (vdata || []).map((v: any) => {
            const comp = complianceMap[v.id] || {};
            const cv = cvMapByVendorId[v.id] || {};
            // Check company_vendors table, compliance map, and invite map for company_id and owner_id
            const companyId = cv.company_id || comp.company_id || inviteByVendorId[v.id]?.company_id || null;
            const ownerId = cv.owner_id || comp.owner_id || comp.invited_by || inviteByVendorId[v.id]?.invited_by || null;
            return {
              id: v.id,
              owner_id: ownerId,
              company_id: companyId,
              name: comp.name || comp.vendor_name || v.name,
              category: comp.category || comp.trade_category || v.category,
              legal_name: comp.legal_name || null,
              dba: comp.dba || null,
              ein: comp.ein || null,
              service_area: comp.service_area || null,
              contacts: Array.isArray(comp.contacts) ? comp.contacts : [],
              marketplace_source_id: comp.marketplace_source_id ?? null,
              marketplace_listed: comp.marketplace_listed !== undefined ? Boolean(comp.marketplace_listed) : false,
              is_vetted_partner: comp.is_vetted_partner !== undefined ? Boolean(comp.is_vetted_partner) : false,
              contact_name: comp.contact_name || null,
              email: comp.email || null,
              phone: comp.phone || null,
              address: comp.address || null,
              city: comp.city || v.city || null,
              state: comp.state || v.state || null,
              website: comp.website || null,
              license_number: comp.license_number || null,
              payment_terms:
                comp.payment_terms !== undefined && comp.payment_terms !== null
                  ? comp.payment_terms
                  : cv.payment_terms ?? null,
              deposit_pct:
                comp.deposit_pct !== undefined && comp.deposit_pct !== null
                  ? Number(comp.deposit_pct)
                  : cv.deposit_pct !== undefined && cv.deposit_pct !== null
                    ? Number(cv.deposit_pct)
                    : null,
              net_days:
                comp.net_days !== undefined && comp.net_days !== null
                  ? Number(comp.net_days)
                  : cv.net_days !== undefined && cv.net_days !== null
                    ? Number(cv.net_days)
                    : null,
              notes: comp.notes || v.blurb || null,
              is_active: comp.is_active !== undefined ? comp.is_active : (v.is_active ?? true),
              created_at: v.created_at,
              updated_at: comp.updated_at || v.updated_at,
              coi_expiration_date: comp.coi_expiration_date || null,
              license_expiration_date: comp.license_expiration_date || null,
              deposit_policy_note: comp.deposit_policy_note || null,
              retainage_pct: comp.retainage_pct !== undefined && comp.retainage_pct !== null ? Number(comp.retainage_pct) : null,
              retainage_release_trigger: comp.retainage_release_trigger || null,
              billing_cadence: comp.billing_cadence || null,
              invoice_cutoff_day: comp.invoice_cutoff_day !== undefined && comp.invoice_cutoff_day !== null ? Number(comp.invoice_cutoff_day) : null,
              lien_waiver_required: comp.lien_waiver_required !== undefined ? Boolean(comp.lien_waiver_required) : null,
              prior_unconditional_required: comp.prior_unconditional_required !== undefined ? Boolean(comp.prior_unconditional_required) : null,
              require_superintendent_signoff: comp.require_superintendent_signoff !== undefined ? Boolean(comp.require_superintendent_signoff) : null,
              require_photos: comp.require_photos !== undefined ? Boolean(comp.require_photos) : null,
              preferred_payment_method: comp.preferred_payment_method || null,
              early_pay_discount_pct: comp.early_pay_discount_pct !== undefined && comp.early_pay_discount_pct !== null ? Number(comp.early_pay_discount_pct) : null,
              early_pay_discount_days: comp.early_pay_discount_days !== undefined && comp.early_pay_discount_days !== null ? Number(comp.early_pay_discount_days) : null,
              // 5.24 Renewals & Reminder Settings
              auto_reminders_enabled: comp.auto_reminders_enabled !== undefined ? Boolean(comp.auto_reminders_enabled) : true,
              reminder_cadence_days: Array.isArray(comp.reminder_cadence_days) ? comp.reminder_cadence_days : [60, 30, 15, 7, 0],
              reminder_recipient_type: comp.reminder_recipient_type || "vendor_and_company",
              audit_events: comp.audit_events,
              next_renewal_reminder_date: comp.next_renewal_reminder_date ?? null,
              renewal_status: comp.renewal_status || "current",
              last_renewal_notice_sent_at: comp.last_renewal_notice_sent_at || comp.reminder_sent_at || null,
              renewal_reminder_count: comp.renewal_reminder_count !== undefined && comp.renewal_reminder_count !== null ? Number(comp.renewal_reminder_count) : 0,
              // 5.25 Non-Compliance Enforcement Settings
              block_payments_on_expiry: comp.block_payments_on_expiry !== undefined ? Boolean(comp.block_payments_on_expiry) : true,
              block_task_assignment: comp.block_task_assignment !== undefined ? Boolean(comp.block_task_assignment) : false,
              compliance_enforcement_mode: comp.compliance_enforcement_mode || "hard_stop",
              grace_period_days: comp.grace_period_days !== undefined && comp.grace_period_days !== null ? Number(comp.grace_period_days) : 0,
              non_compliance_override_reason: comp.non_compliance_override_reason || null,
              ...(() => {
                const normalizedDocs = (Array.isArray(comp.documents) ? comp.documents : []).map((d: any) => ({
                  ...d,
                  doc_type: resolveVendorDocType(d),
                }));
                const activeW9 = normalizedDocs.find((d: any) => d.doc_type === "w9" && !d.is_archived);
                const computedW9Url = comp.w9_url || activeW9?.file_url || null;
                const evalResult = evaluateVendorCompliance({
                  w9_url: computedW9Url,
                  coi_url: comp.coi_url,
                  coi_expiration_date: comp.coi_expiration_date,
                  license_url: comp.license_url,
                  license_number: comp.license_number,
                  license_expiration_date: comp.license_expiration_date,
                  documents: normalizedDocs,
                });
                return {
                  w9_url: computedW9Url,
                  coi_url: comp.coi_url || null,
                  license_url: comp.license_url || null,
                  invited_at: comp.invited_at || null,
                  invited_by: comp.invited_by || null,
                  invited_by_name: comp.invited_by_name || null,
                  reminder_sent_at: comp.reminder_sent_at || null,
                  reminder_sent_by: comp.reminder_sent_by || null,
                  reminder_sent_by_name: comp.reminder_sent_by_name || null,
                  documents: normalizedDocs,
                  compliance_status: evalResult.complianceStatus,
                  onboarding_status: evalResult.isApproved
                    ? "approved"
                    : comp.onboarding_status === "approved"
                      ? "action_required"
                      : comp.onboarding_status || "pending",
                };
              })()
            };
          });

          // Strictly filter vendors: Only show vendors belonging to this user or user's company.
          // Never trust client query parameters to view another company's vendors.
          const filteredVendors = vendors.filter((v) => {
            if (userCompanyId && v.company_id === userCompanyId) return true;
            if (currentUserId && v.owner_id === currentUserId) return true;
            return false;
          });

          return Response.json({ success: true, vendors: filteredVendors });
        } catch (err) {
          console.error("[api/vendor-save GET] Error:", err);
          return Response.json({ error: "Failed to list vendors" }, { status: 500 });
        }
      },

      POST: async ({ request }) => {
        try {
          // Strict authentication check
          const { auth, errorResponse } = await authenticateApiRequest(request);
          if (errorResponse || !auth) {
            return (
              errorResponse ||
              new Response(JSON.stringify({ error: "Unauthorized" }), {
                status: 401,
                headers: { "Content-Type": "application/json" },
              })
            );
          }

          const currentUserId = auth.userId;
          const userCompanyId = auth.companyId;

          const body = (await request.json()) as any;
          const { action, id, patch } = body;

          if (action === "marketplace_add_to_directory" && typeof id === "string") {
            if (!userCompanyId) return Response.json({ error: "Company access is required." }, { status: 403 });
            const [source, details, existing] = await Promise.all([
              supabaseAdmin.from("vendors").select("id,name,category,city,state,is_active").eq("id", id).maybeSingle(),
              (supabaseAdmin as any).from("app_settings").select("value").eq("key", `vendor_compliance:${id}`).maybeSingle(),
              supabaseAdmin.from("company_vendors").select("id,email,company_id").eq("id", id).maybeSingle(),
            ]);
            if (source.error || details.error || existing.error) throw source.error || details.error || existing.error;
            const value = details.data?.value;
            const record = typeof value === "string" ? JSON.parse(value) : value ?? {};
            if (!source.data?.is_active || record.marketplace_listed !== true || record.is_vetted_partner !== true || !existing.data?.email) {
              return Response.json({ error: "This listed vendor is unavailable for bid requests." }, { status: 422 });
            }
            if (existing.data.company_id === userCompanyId) return Response.json({ success: true, vendorId: id });
            const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`marketplace-directory:${userCompanyId}:${id}`));
            const hex = Array.from(new Uint8Array(raw).slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
            const directoryId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
            const base = { id: directoryId, name: source.data.name, category: source.data.category, city: source.data.city, state: source.data.state, is_active: true };
            const master = await supabaseAdmin.from("vendors").upsert(base, { onConflict: "id", ignoreDuplicates: true });
            if (master.error) throw master.error;
            const directory = await supabaseAdmin.from("company_vendors").upsert({
              ...base, company_id: userCompanyId, owner_id: currentUserId, email: existing.data.email,
            }, { onConflict: "id", ignoreDuplicates: true });
            if (directory.error) throw directory.error;
            const settings = await (supabaseAdmin as any).from("app_settings").upsert({
              key: `vendor_compliance:${directoryId}`,
              value: JSON.stringify({ ...base, company_id: userCompanyId, owner_id: currentUserId, email: existing.data.email, marketplace_source_id: id }),
            }, { onConflict: "key", ignoreDuplicates: true });
            if (settings.error) throw settings.error;
            return Response.json({ success: true, vendorId: directoryId });
          }

          if (action === "marketplace_submit" && typeof id === "string") {
            if (!userCompanyId) return Response.json({ error: "Company access is required." }, { status: 403 });
            const { data: vendor, error: vendorError } = await supabaseAdmin.from("company_vendors")
              .select("id,name,email,category,city,state,is_active").eq("id", id).eq("company_id", userCompanyId).maybeSingle();
            if (vendorError) throw vendorError;
            if (!vendor?.is_active || !vendor.email) {
              return Response.json({ error: "An active company vendor and contact email are required." }, { status: 422 });
            }
            const settings = (supabaseAdmin as any).from("app_settings");
            const { data: stored, error: readError } = await settings.select("value").eq("key", `vendor_compliance:${id}`).maybeSingle();
            if (readError) throw readError;
            const record = typeof stored?.value === "string" ? JSON.parse(stored.value) : stored?.value ?? {};
            const documents = Array.isArray(record.documents) ? record.documents : [];
            const verified = (type: "w9" | "coi") => documents.some((doc: any) =>
              doc.doc_type === type && !doc.is_archived && doc.status === "valid" && doc.storage_path && Number(doc.confidence) >= 0.7,
            );
            const compliance = evaluateVendorCompliance({ ...record, category: record.category || vendor.category });
            const listed = verified("w9") && verified("coi") && compliance.isApproved;
            if (!listed) {
              return Response.json({ error: "A verified W-9, current COI, and all other required credentials are needed before listing." }, { status: 422 });
            }
            const { data: catalog, error: catalogError } = await supabaseAdmin.from("vendors").select("id").eq("id", id).maybeSingle();
            if (catalogError) throw catalogError;
            if (!catalog) {
              const { error } = await supabaseAdmin.from("vendors").insert({
                id, name: vendor.name, category: vendor.category ?? "general", city: vendor.city, state: vendor.state, is_active: true,
              });
              if (error) throw error;
            }
            const { error } = await settings.upsert({
              key: `vendor_compliance:${id}`,
              value: JSON.stringify({ ...record, marketplace_listed: true, is_vetted_partner: true, marketplace_listed_at: new Date().toISOString() }),
            }, { onConflict: "key" });
            if (error) throw error;
            return Response.json({ success: true, vendorId: id });
          }

          if (action === "save_schedule_assignees") {
            const { scheduleId, assignees } = body;
            if (scheduleId && assignees) {
              await (supabaseAdmin as any).from("app_settings").upsert(
                {
                  key: `schedule_task_assignees:${scheduleId}`,
                  value: typeof assignees === "string" ? assignees : JSON.stringify(assignees),
                  updated_at: new Date().toISOString(),
                },
                { onConflict: "key" },
              );
              return Response.json({ success: true });
            }
            return Response.json({ error: "Missing scheduleId or assignees" }, { status: 400 });
          }

          if (action === "save_estimate_vendors") {
            const { estimateId, vendorsMap } = body;
            if (estimateId && vendorsMap) {
              const strVal = typeof vendorsMap === "string" ? vendorsMap : JSON.stringify(vendorsMap);
              const parsedMap = typeof vendorsMap === "string" ? JSON.parse(vendorsMap) : vendorsMap;

              await (supabaseAdmin as any).from("app_settings").upsert(
                [
                  {
                    key: `estimate_item_vendors:${estimateId}`,
                    value: strVal,
                    updated_at: new Date().toISOString(),
                  },
                  {
                    key: `estimate_vendor_assignments:${estimateId}`,
                    value: strVal,
                    updated_at: new Date().toISOString(),
                  },
                ],
                { onConflict: "key" },
              );

              // Also persist vendor_id and vendor name directly on estimate_items in DB
              if (parsedMap && typeof parsedMap === "object") {
                for (const [itemId, vId] of Object.entries(parsedMap)) {
                  let vName: string | null = null;
                  if (vId) {
                    const { data: v } = await (supabaseAdmin as any)
                      .from("vendors")
                      .select("name")
                      .eq("id", vId)
                      .maybeSingle();
                    if (v?.name) {
                      vName = v.name;
                    } else {
                      const { data: cv } = await (supabaseAdmin as any)
                        .from("company_vendors")
                        .select("name")
                        .eq("id", vId)
                        .maybeSingle();
                      if (cv?.name) vName = cv.name;
                    }
                  }
                  await (supabaseAdmin as any)
                    .from("estimate_items")
                    .update({
                      vendor_id: vId || null,
                      vendor: vName || null,
                    })
                    .eq("id", itemId)
                    .eq("estimate_id", estimateId);
                }
              }

              return Response.json({ success: true });
            }
            return Response.json({ error: "Missing estimateId or vendorsMap" }, { status: 400 });
          }

          if (["save_estimate_bills", "save_unlinked_bills", "save_estimate_bills_dismissed"].includes(action) &&
            !(await mayWriteEstimateBills(request, body.estimateId))) {
            return Response.json({ error: "Bill editing access required." }, { status: 403 });
          }

          if (action === "save_estimate_bills") {
            const { estimateId, bills } = body;
            if (estimateId && bills) {
              await (supabaseAdmin as any).from("app_settings").upsert(
                {
                  key: `estimate_bills:${estimateId}`,
                  value: typeof bills === "string" ? bills : JSON.stringify(bills),
                  updated_at: new Date().toISOString(),
                },
                { onConflict: "key" },
              );
              return Response.json({ success: true });
            }
            return Response.json({ error: "Missing estimateId or bills" }, { status: 400 });
          }

          if (action === "save_unlinked_bills") {
            const { estimateId, unlinked } = body;
            if (estimateId && unlinked) {
              await (supabaseAdmin as any).from("app_settings").upsert(
                {
                  key: `estimate_unlinked_bills:${estimateId}`,
                  value: typeof unlinked === "string" ? unlinked : JSON.stringify(unlinked),
                  updated_at: new Date().toISOString(),
                },
                { onConflict: "key" },
              );
              return Response.json({ success: true });
            }
            return Response.json({ error: "Missing estimateId or unlinked" }, { status: 400 });
          }

          if (action === "save_estimate_bills_dismissed") {
            const { estimateId, dismissed } = body;
            if (estimateId && dismissed) {
              await (supabaseAdmin as any).from("app_settings").upsert(
                {
                  key: `estimate_bills_dismissed:${estimateId}`,
                  value: typeof dismissed === "string" ? dismissed : JSON.stringify(dismissed),
                  updated_at: new Date().toISOString(),
                },
                { onConflict: "key" },
              );
              return Response.json({ success: true });
            }
            return Response.json({ error: "Missing estimateId or dismissed" }, { status: 400 });
          }

          if (action === "create") {
            const vendorId = id || crypto.randomUUID();
            const name = patch?.name || "New vendor";
            const category = patch?.category || "general";
            const dbCat = sanitizeDbCategory(category);

            // Scope strictly to authenticated user's company and ID
            const targetCompanyId = userCompanyId || patch?.company_id || null;
            const targetOwnerId = currentUserId;

            // 1. Insert into vendors table
            let insertedId = vendorId;
            try {
              const { data: vdata } = await (supabaseAdmin as any)
                .from("vendors")
                .insert({
                  name,
                  category: dbCat,
                  city: patch?.city || null,
                  state: patch?.state || null,
                  is_active: patch?.is_active ?? true,
                })
                .select("id")
                .single();
              if (vdata?.id) insertedId = vdata.id;
            } catch (err) {
              console.warn("[api/vendor-save create] vendors insert notice:", err);
            }

            // Also insert into company_vendors with enforced company_id / owner_id
            try {
              await (supabaseAdmin as any).from("company_vendors").insert({
                id: insertedId,
                name,
                category: dbCat,
                company_id: targetCompanyId,
                owner_id: targetOwnerId,
                contact_name: patch?.contact_name || null,
                email: patch?.email || null,
                phone: patch?.phone || null,
                address: patch?.address || null,
                city: patch?.city || null,
                state: patch?.state || null,
                website: patch?.website || null,
                license_number: patch?.license_number || null,
                notes: patch?.notes || null,
                is_active: patch?.is_active ?? true,
              });
            } catch (cvErr) {
              console.warn("[api/vendor-save create] company_vendors insert notice:", cvErr);
            }

            // 2. Persist full extended payload to app_settings
            const fullRecord: Partial<CompanyVendor> = {
              ...patch,
              id: insertedId,
              company_id: targetCompanyId,
              owner_id: targetOwnerId,
              name,
              category,
              is_active: patch?.is_active ?? true,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };

            const createEval = evaluateVendorCompliance(fullRecord);
            fullRecord.compliance_status = createEval.complianceStatus;
            fullRecord.onboarding_status = createEval.isApproved ? "approved" : "pending";

            await (supabaseAdmin as any).from("app_settings").upsert(
              {
                key: `vendor_compliance:${insertedId}`,
                value: JSON.stringify(fullRecord),
                description: `Extended vendor record for ${name}`,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "key" },
            );

            return Response.json({ success: true, vendor: fullRecord });
          }

          if (action === "update" && id) {
            // Verify caller owns this vendor or belongs to the vendor's company
            let existing: Partial<CompanyVendor> = {};
            try {
              const { data } = await (supabaseAdmin as any)
                .from("app_settings")
                .select("value")
                .eq("key", `vendor_compliance:${id}`)
                .maybeSingle();
              if (data?.value) existing = JSON.parse(data.value);
            } catch { }

            // If not found in app_settings, check company_vendors
            let cvRecord: any = null;
            try {
              const { data } = await (supabaseAdmin as any)
                .from("company_vendors")
                .select("*")
                .eq("id", id)
                .maybeSingle();
              cvRecord = data;
            } catch { }

            const vendorCompanyId = cvRecord?.company_id || existing.company_id || null;
            const vendorOwnerId = cvRecord?.owner_id || existing.owner_id || (existing as any).invited_by || null;

            // Enforce company scoping if companyId is set on either side
            const hasCompanyMatch = userCompanyId && vendorCompanyId && userCompanyId === vendorCompanyId;
            const hasOwnerMatch = currentUserId && vendorOwnerId && currentUserId === vendorOwnerId;
            if (vendorCompanyId || vendorOwnerId) {
              if (!hasCompanyMatch && !hasOwnerMatch) {
                return Response.json(
                  { error: "Forbidden: vendor belongs to a different company" },
                  { status: 403 }
                );
              }
            }

            // 1. Update basic fields in vendors table (with safe category)
            try {
              const updatePayload: Record<string, any> = {
                updated_at: new Date().toISOString(),
              };
              if (patch?.name !== undefined) updatePayload.name = patch.name;
              if (patch?.category !== undefined)
                updatePayload.category = sanitizeDbCategory(patch.category);
              if (patch?.city !== undefined) updatePayload.city = patch.city;
              if (patch?.state !== undefined) updatePayload.state = patch.state;
              if (patch?.is_active !== undefined) updatePayload.is_active = patch.is_active;

              await (supabaseAdmin as any).from("vendors").update(updatePayload).eq("id", id);
            } catch (err) {
              console.warn("[api/vendor-save update] vendors update notice:", err);
            }

            // Also update company_vendors if row exists
            try {
              const cvUpdatePayload: Record<string, any> = {};
              if (patch?.name !== undefined) cvUpdatePayload.name = patch.name;
              if (patch?.category !== undefined)
                cvUpdatePayload.category = sanitizeDbCategory(patch.category);
              if (patch?.contact_name !== undefined) cvUpdatePayload.contact_name = patch.contact_name;
              if (patch?.email !== undefined) cvUpdatePayload.email = patch.email;
              if (patch?.phone !== undefined) cvUpdatePayload.phone = patch.phone;
              if (patch?.address !== undefined) cvUpdatePayload.address = patch.address;
              if (patch?.city !== undefined) cvUpdatePayload.city = patch.city;
              if (patch?.state !== undefined) cvUpdatePayload.state = patch.state;
              if (patch?.website !== undefined) cvUpdatePayload.website = patch.website;
              if (patch?.license_number !== undefined) cvUpdatePayload.license_number = patch.license_number;
              if (patch?.notes !== undefined) cvUpdatePayload.notes = patch.notes;
              if (patch?.is_active !== undefined) cvUpdatePayload.is_active = patch.is_active;

              if (Object.keys(cvUpdatePayload).length > 0) {
                await (supabaseAdmin as any).from("company_vendors").update(cvUpdatePayload).eq("id", id);
              }
            } catch (cvErr) {
              console.warn("[api/vendor-save update] company_vendors update notice:", cvErr);
            }

            const merged = {
              ...existing,
              ...patch,
              id,
              vendor_id: id,
              name:
                patch?.name !== undefined
                  ? patch.name
                  : existing.name || (existing as any).vendor_name || "Vendor",
              vendor_name:
                patch?.name !== undefined
                  ? patch.name
                  : (existing as any).vendor_name || existing.name || "Vendor",
              category:
                patch?.category !== undefined
                  ? patch.category
                  : existing.category || (existing as any).trade_category || "general",
              trade_category:
                patch?.category !== undefined
                  ? patch.category
                  : (existing as any).trade_category || existing.category || "general",
              updated_at: new Date().toISOString(),
            };

            const updateEval = evaluateVendorCompliance({
              w9_url: merged.w9_url,
              coi_url: merged.coi_url,
              coi_expiration_date: merged.coi_expiration_date,
              license_url: merged.license_url,
              license_number: merged.license_number,
              license_expiration_date: merged.license_expiration_date,
              documents: merged.documents || [],
            });
            merged.compliance_status = updateEval.complianceStatus;
            merged.onboarding_status = updateEval.isApproved
              ? "approved"
              : (merged as any).onboarding_status === "approved"
                ? "action_required"
                : (merged as any).onboarding_status || "pending";

            const { error: complianceSaveError } = await (supabaseAdmin as any).from("app_settings").upsert(
              {
                key: `vendor_compliance:${id}`,
                value: JSON.stringify(merged),
                description: `Extended vendor record for ${merged.name || id}`,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "key" },
            );
            if (complianceSaveError) throw complianceSaveError;

            if ((merged as any).token) {
              const { error: inviteSaveError } = await (supabaseAdmin as any).from("app_settings").upsert(
                {
                  key: `vendor_invite:${(merged as any).token}`,
                  value: JSON.stringify(merged),
                  description: `Extended vendor invite token for ${merged.name || id}`,
                  updated_at: new Date().toISOString(),
                },
                { onConflict: "key" },
              );
              if (inviteSaveError) throw inviteSaveError;
            }

            return Response.json({ success: true, vendor: merged });
          }

          if (action === "delete" && id) {
            // Verify caller owns this vendor or belongs to the vendor's company
            let existing: Partial<CompanyVendor> = {};
            try {
              const { data } = await (supabaseAdmin as any)
                .from("app_settings")
                .select("value")
                .eq("key", `vendor_compliance:${id}`)
                .maybeSingle();
              if (data?.value) existing = JSON.parse(data.value);
            } catch { }

            let cvRecord: any = null;
            try {
              const { data } = await (supabaseAdmin as any)
                .from("company_vendors")
                .select("*")
                .eq("id", id)
                .maybeSingle();
              cvRecord = data;
            } catch { }

            const vendorCompanyId = cvRecord?.company_id || existing.company_id || null;
            const vendorOwnerId = cvRecord?.owner_id || existing.owner_id || (existing as any).invited_by || null;

            const hasCompanyMatch = userCompanyId && vendorCompanyId && userCompanyId === vendorCompanyId;
            const hasOwnerMatch = currentUserId && vendorOwnerId && currentUserId === vendorOwnerId;
            if (vendorCompanyId || vendorOwnerId) {
              if (!hasCompanyMatch && !hasOwnerMatch) {
                return Response.json(
                  { error: "Forbidden: vendor belongs to a different company" },
                  { status: 403 }
                );
              }
            }

            try {
              await (supabaseAdmin as any).from("vendors").delete().eq("id", id);
            } catch { }
            try {
              await (supabaseAdmin as any).from("company_vendors").delete().eq("id", id);
            } catch { }
            try {
              await (supabaseAdmin as any)
                .from("app_settings")
                .delete()
                .eq("key", `vendor_compliance:${id}`);
            } catch { }

            // Cascade delete all associated vendor_invite tokens from app_settings
            try {
              const { data: inviteRows } = await (supabaseAdmin as any)
                .from("app_settings")
                .select("key, value")
                .like("key", "vendor_invite:%");

              if (inviteRows && Array.isArray(inviteRows)) {
                for (const row of inviteRows) {
                  try {
                    const parsed = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
                    if (parsed?.vendor_id === id || parsed?.id === id) {
                      await (supabaseAdmin as any)
                        .from("app_settings")
                        .delete()
                        .eq("key", row.key);
                    }
                  } catch { }
                }
              }
            } catch { }

            return Response.json({ success: true, id });
          }

          return Response.json({ error: "Invalid action or parameters" }, { status: 400 });
        } catch (err) {
          console.error("[api/vendor-save] Error:", err);
          return Response.json(
            { error: err instanceof Error ? err.message : "Failed to execute vendor action" },
            { status: 500 },
          );
        }
      },
    },
  },
});
