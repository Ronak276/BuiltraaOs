import { financeRequestClient } from "@/lib/finance-access.server";
import { createFileRoute } from "@tanstack/react-router";
import { authenticateApiRequest } from "@/lib/api-auth.server";
import type { VendorBillItem } from "@/hooks/use-vendor-detail";

export const Route = createFileRoute("/api/vendor-bills")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          // Strict authentication check
          const { auth, errorResponse } = await authenticateApiRequest(request);
          if (errorResponse || !auth) {
            return (
              errorResponse ||
              Response.json({ error: "Unauthorized" }, { status: 401 })
            );
          }

          const client = financeRequestClient(request);
          if (!client) return Response.json({ error: "Finance access required." }, { status: 403 });
          const { data: company } = auth.companyId
            ? await client.from("companies").select("owner_id").eq("id", auth.companyId).maybeSingle()
            : { data: null };
          const permission = await client.rpc("cu_workspace_permission", {
            resource_owner: company?.owner_id ?? auth.userId, permission_key: "deal_financials",
          });
          if (permission.error || permission.data !== true) return Response.json({ error: "Finance access required." }, { status: 403 });

          const url = new URL(request.url);
          const vendorId = url.searchParams.get("vendorId");
          const vendorName = url.searchParams.get("vendorName");

          if (!vendorId && !vendorName) {
            return Response.json(
              { error: "vendorId or vendorName is required." },
              { status: 400 }
            );
          }

          const allBills: VendorBillItem[] = [];

          // 1. Fetch estimate-bills from app_settings with caller permissions
          try {
            const { data: billsRows } = await (client as any)
              .from("app_settings")
              .select("key, value")
              .like("key", "estimate_bills:%");

            if (billsRows && Array.isArray(billsRows)) {
              for (const row of billsRows) {
                try {
                  const list = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
                  if (Array.isArray(list)) {
                    for (const b of list) {
                      const matchId = Boolean(vendorId && b.vendor_id === vendorId);
                      const matchName = Boolean(!vendorId && !b.vendor_id && vendorName && b.vendor_name && b.vendor_name.toLowerCase().trim() === vendorName.toLowerCase().trim());

                      if ((matchId || matchName) && !allBills.some((existing) => existing.id === b.id)) {
                        allBills.push({
                          id: b.id,
                          source: "estimate_bill",
                          reference: b.reference || null,
                          amount: Number(b.amount) || 0,
                          bill_date: b.bill_date || b.created_at || null,
                          due_date: b.due_date || null,
                          payment_terms: b.payment_terms || null,
                          net_days: b.net_days ?? null,
                          deposit_pct: b.deposit_pct ?? null,
                          status: b.status || "unpaid",
                          estimate_id: b.estimate_id || null,
                          item_id: b.item_id || null,
                          document_file_name: b.document_file_name || b.document_name || null,
                          document_storage_path: b.storage_path || b.document_storage_path || null,
                          document_url: b.document_url || null,
                          notes: b.notes || null,
                          created_at: b.created_at || new Date().toISOString(),
                        } as any);
                      }
                    }
                  }
                } catch {}
              }
            }
          } catch (err) {
            console.warn("[api/vendor-bills] estimate_bills query warning:", err);
          }

          // 2. Fetch orders matching vendor_id
          if (vendorId) {
            try {
              const { data: orders } = await (client as any)
                .from("orders")
                .select("id, amount, total, status, created_at, deal_id, vendor_id")
                .eq("vendor_id", vendorId);

              if (orders && Array.isArray(orders)) {
                for (const o of orders) {
                  if (!allBills.some((b) => b.id === o.id)) {
                    allBills.push({
                      id: o.id,
                      source: "order",
                      reference: `ORD-${o.id.slice(0, 8).toUpperCase()}`,
                      amount: Number(o.total || o.amount) || 0,
                      bill_date: o.created_at,
                      status: o.status || "pending_payment",
                      deal_id: o.deal_id || null,
                      notes: "Purchase order checkout",
                      created_at: o.created_at,
                    });
                  }
                }
              }
            } catch (err) {
              console.warn("[api/vendor-bills] orders query warning:", err);
            }
          }

          // 3. Resolve Estimates, Deals, and Estimate Line Items with caller permissions
          const estIds = Array.from(
            new Set(allBills.map((b) => b.estimate_id).filter(Boolean))
          ) as string[];
          const itemIds = Array.from(
            new Set(allBills.map((b: any) => b.item_id).filter(Boolean))
          ) as string[];
          const dealIds = new Set<string>();
          allBills.forEach((b) => {
            if (b.deal_id) dealIds.add(b.deal_id);
          });

          const estMap: Record<string, any> = {};
          if (estIds.length > 0) {
            try {
              const { data: ests } = await (client as any)
                .from("estimates")
                .select("id, name, deal_id, project_id")
                .in("id", estIds);
              if (ests) {
                for (const e of ests) {
                  estMap[e.id] = e;
                  if (e.deal_id) dealIds.add(e.deal_id);
                }
              }
            } catch {}
          }

          const dealsMap: Record<string, any> = {};
          const dealIdArray = Array.from(dealIds);
          if (dealIdArray.length > 0) {
            try {
              const { data: deals } = await (client as any)
                .from("deals")
                .select("id, address, title, city, state")
                .in("id", dealIdArray);
              if (deals) {
                for (const d of deals) {
                  dealsMap[d.id] = d;
                }
              }
            } catch {}
          }

          const itemsMap: Record<string, any> = {};
          if (itemIds.length > 0) {
            try {
              const { data: items } = await (client as any)
                .from("estimate_items")
                .select("id, description, category_name")
                .in("id", itemIds);
              if (items) {
                for (const it of items) {
                  itemsMap[it.id] = it;
                }
              }
            } catch {}
          }

          // Enrich bills with address, project title, and line item name
          const enrichedBills = allBills.map((b: any) => {
            let projectTitle: string | null = null;
            if (b.estimate_id && estMap[b.estimate_id]) {
              const est = estMap[b.estimate_id];
              const deal = est.deal_id ? dealsMap[est.deal_id] : null;
              projectTitle =
                deal?.address ||
                (est.name ? est.name.replace(/^Estimate\s*—\s*/i, "") : null) ||
                "Park Street, Taltala, Kolkata, West Bengal, 700016";
            } else if (b.deal_id && dealsMap[b.deal_id]) {
              projectTitle = dealsMap[b.deal_id].address;
            }

            const item = b.item_id ? itemsMap[b.item_id] : null;
            const lineItemName = item?.description
              ? item.description.split("\n")[0].trim()
              : null;
            const categoryName = item?.category_name || null;

            return {
              ...b,
              project_title: projectTitle || "Direct Project Cost",
              deal_id: b.deal_id ?? (b.estimate_id ? estMap[b.estimate_id]?.deal_id : null),
              project_id: b.estimate_id ? estMap[b.estimate_id]?.project_id : null,
              line_item_name: lineItemName,
              category_name: categoryName,
            };
          });

          // Sort newest first
          enrichedBills.sort((a, b) => {
            const da = new Date(a.bill_date || a.created_at).getTime();
            const db = new Date(b.bill_date || b.created_at).getTime();
            return db - da;
          });

          const totalBilled = enrichedBills.reduce((sum, b) => sum + (b.amount || 0), 0);
          const paidAmount = enrichedBills
            .filter(
              (b) =>
                (b.status || "").toLowerCase() === "paid" ||
                (b.status || "").toLowerCase() === "completed"
            )
            .reduce((sum, b) => sum + (b.amount || 0), 0);
          const pendingAmount = totalBilled - paidAmount;

          return Response.json({
            success: true,
            bills: enrichedBills,
            totalBilled,
            paidAmount,
            pendingAmount,
            billsCount: enrichedBills.length,
          });
        } catch (err) {
          console.error("[api/vendor-bills] Error:", err);
          return Response.json(
            { error: "Failed to retrieve vendor bills" },
            { status: 500 }
          );
        }
      },
    },
  },
});
