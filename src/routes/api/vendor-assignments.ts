import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { authenticateApiRequest } from "@/lib/api-auth.server";
import type {
  VendorEstimateItemAssignment,
  VendorScheduleTaskAssignment,
} from "@/hooks/use-vendor-detail";

export const Route = createFileRoute("/api/vendor-assignments")({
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

          const url = new URL(request.url);
          const vendorId = url.searchParams.get("vendorId");
          const vendorName = url.searchParams.get("vendorName");

          if (!vendorId && !vendorName) {
            return Response.json(
              { error: "vendorId or vendorName is required." },
              { status: 400 },
            );
          }

          const normalizedName = vendorName?.trim().toLowerCase();
          const rawEstimateItems: any[] = [];
          const rawEstimateItemIds = new Set<string>();

          // 1a. Query estimate_items directly by vendor_id using supabaseAdmin (bypasses RLS)
          if (vendorId) {
            try {
              const { data: directItems, error: itemsError } = await (supabaseAdmin as any)
                .from("estimate_items")
                .select("id, estimate_id, category_name, category, description, quantity, unit_cost, markup_pct, is_complete, vendor_id, vendor")
                .eq("vendor_id", vendorId);

              if (!itemsError && Array.isArray(directItems)) {
                for (const it of directItems) {
                  if (!rawEstimateItemIds.has(it.id)) {
                    rawEstimateItemIds.add(it.id);
                    rawEstimateItems.push(it);
                  }
                }
              }
            } catch (err) {
              console.warn("[api/vendor-assignments] direct estimate_items query warning:", err);
            }
          }

          // 1b. Query app_settings for both estimate_item_vendors and estimate_vendor_assignments
          if (vendorId) {
            try {
              const { data: settingRows } = await (supabaseAdmin as any)
                .from("app_settings")
                .select("key, value")
                .or("key.like.estimate_item_vendors:%,key.like.estimate_vendor_assignments:%");

              if (settingRows && Array.isArray(settingRows)) {
                const matchedItemIds: string[] = [];
                for (const row of settingRows) {
                  try {
                    const parsed = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
                    if (parsed && typeof parsed === "object") {
                      for (const [itemId, vId] of Object.entries(parsed)) {
                        if (vId === vendorId && !rawEstimateItemIds.has(itemId)) {
                          matchedItemIds.push(itemId);
                        }
                      }
                    }
                  } catch {}
                }

                if (matchedItemIds.length > 0) {
                  const { data: matchedDbItems } = await (supabaseAdmin as any)
                    .from("estimate_items")
                    .select("id, estimate_id, category_name, category, description, quantity, unit_cost, markup_pct, is_complete, vendor_id, vendor")
                    .in("id", matchedItemIds);

                  if (matchedDbItems && Array.isArray(matchedDbItems)) {
                    for (const it of matchedDbItems) {
                      if (!rawEstimateItemIds.has(it.id)) {
                        rawEstimateItemIds.add(it.id);
                        rawEstimateItems.push(it);
                      }
                    }
                  }
                }
              }
            } catch (err) {
              console.warn("[api/vendor-assignments] app_settings estimate items query warning:", err);
            }
          }

          // 2. Fetch schedule tasks assigned to this vendor
          const rawTasks: any[] = [];
          const rawTaskIds = new Set<string>();

          if (vendorId) {
            try {
              const { data: tasks, error: tasksError } = await (supabaseAdmin as any)
                .from("schedule_tasks")
                .select("id, schedule_id, name, status, start_date, end_date, amount, assignee_kind, assignee_member_id")
                .eq("assignee_member_id", vendorId);

              if (!tasksError && Array.isArray(tasks)) {
                for (const t of tasks) {
                  if (!rawTaskIds.has(t.id)) {
                    rawTaskIds.add(t.id);
                    rawTasks.push(t);
                  }
                }
              }
            } catch (err) {
              console.warn("[api/vendor-assignments] direct schedule_tasks query warning:", err);
            }
          }

          // Also check app_settings for schedule_task_assignees
          try {
            const { data: dbAssigneeRows } = await (supabaseAdmin as any)
              .from("app_settings")
              .select("key, value")
              .like("key", "schedule_task_assignees:%");

            if (dbAssigneeRows && Array.isArray(dbAssigneeRows)) {
              const matchedTaskIds: string[] = [];
              for (const row of dbAssigneeRows) {
                try {
                  const parsed = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
                  if (parsed && typeof parsed === "object") {
                    for (const [taskId, assignData] of Object.entries(parsed)) {
                      const a = assignData as any;
                      const isIdMatch = vendorId && (a?.vendor_id === vendorId || a?.assignee_member_id === vendorId);
                      const isNameMatch =
                        normalizedName &&
                        ((typeof a?.assignee === "string" && a.assignee.toLowerCase().includes(normalizedName)) ||
                          (typeof a === "string" && a.toLowerCase().includes(normalizedName)));
                      if ((isIdMatch || isNameMatch) && !rawTaskIds.has(taskId)) {
                        matchedTaskIds.push(taskId);
                      }
                    }
                  }
                } catch {}
              }

              if (matchedTaskIds.length > 0) {
                const { data: matchedDbTasks } = await (supabaseAdmin as any)
                  .from("schedule_tasks")
                  .select("id, schedule_id, name, status, start_date, end_date, amount, assignee_kind, assignee_member_id")
                  .in("id", matchedTaskIds);

                if (matchedDbTasks && Array.isArray(matchedDbTasks)) {
                  for (const t of matchedDbTasks) {
                    if (!rawTaskIds.has(t.id)) {
                      rawTaskIds.add(t.id);
                      rawTasks.push(t);
                    }
                  }
                }
              }
            }
          } catch (err) {
            console.warn("[api/vendor-assignments] app_settings schedule tasks query warning:", err);
          }

          // 3. Resolve parent Estimates, Schedules, and Deals
          const estimateIds = Array.from(new Set(rawEstimateItems.map((it) => it.estimate_id).filter(Boolean))) as string[];
          const scheduleIds = Array.from(new Set(rawTasks.map((t) => t.schedule_id).filter(Boolean))) as string[];

          const estimatesMap: Record<string, any> = {};
          const schedulesMap: Record<string, any> = {};
          const dealIds = new Set<string>();

          if (estimateIds.length > 0) {
            try {
              const { data: ests } = await (supabaseAdmin as any)
                .from("estimates")
                .select("id, name, deal_id, project_id")
                .in("id", estimateIds);
              if (ests) {
                for (const e of ests) {
                  estimatesMap[e.id] = e;
                  if (e.deal_id) dealIds.add(e.deal_id);
                }
              }
            } catch {}
          }

          if (scheduleIds.length > 0) {
            try {
              const { data: scheds } = await (supabaseAdmin as any)
                .from("schedules")
                .select("id, title, deal_id, project_id")
                .in("id", scheduleIds);
              if (scheds) {
                for (const s of scheds) {
                  schedulesMap[s.id] = s;
                  if (s.deal_id) dealIds.add(s.deal_id);
                }
              }
            } catch {}
          }

          const dealsMap: Record<string, any> = {};
          const dealIdArray = Array.from(dealIds);
          if (dealIdArray.length > 0) {
            try {
              const { data: deals } = await (supabaseAdmin as any)
                .from("deals")
                .select("id, address, city, state")
                .in("id", dealIdArray);
              if (deals) {
                for (const d of deals) {
                  dealsMap[d.id] = d;
                }
              }
            } catch (dealErr) {
              console.warn("[api/vendor-assignments] deals query warning:", dealErr);
            }
          }

          // 4. Transform into clean typed assignment items
          const estimateItems: VendorEstimateItemAssignment[] = rawEstimateItems.map((it) => {
            const est = estimatesMap[it.estimate_id];
            const deal = est?.deal_id ? dealsMap[est.deal_id] : null;
            const dealAddress = deal
              ? [deal.address, deal.city, deal.state].filter(Boolean).join(", ")
              : null;
            const qty = Number(it.quantity) || 1;
            const unit = Number(it.unit_cost) || 0;
            const total = qty * unit;

            return {
              id: it.id,
              estimate_id: it.estimate_id,
              estimate_name: est?.name || "Construction Estimate",
              deal_id: est?.deal_id || null,
              project_id: est?.project_id ?? null,
              deal_address: dealAddress,
              description: it.description || "Estimate Line Item",
              category_name: it.category_name || it.category || "General",
              quantity: qty,
              unit_cost: unit,
              total_amount: total,
              is_complete: !!it.is_complete,
            };
          });

          const scheduleTasks: VendorScheduleTaskAssignment[] = rawTasks.map((t) => {
            const sched = schedulesMap[t.schedule_id];
            const deal = sched?.deal_id ? dealsMap[sched.deal_id] : null;
            const dealAddress = deal
              ? [deal.address, deal.city, deal.state].filter(Boolean).join(", ")
              : null;

            return {
              id: t.id,
              schedule_id: t.schedule_id,
              schedule_title: sched?.title || "Master Build Schedule",
              deal_id: sched?.deal_id || null,
              project_id: sched?.project_id ?? null,
              deal_address: dealAddress,
              name: t.name || "Schedule Task",
              status: t.status || "not_started",
              start_date: t.start_date || null,
              end_date: t.end_date || null,
              amount: t.amount != null ? Number(t.amount) : null,
            };
          });

          const projectKeys = new Set<string>();
          estimateItems.forEach((it) => {
            if (it.deal_address) projectKeys.add(it.deal_address);
            else projectKeys.add(it.estimate_id);
          });
          scheduleTasks.forEach((t) => {
            if (t.deal_address) projectKeys.add(t.deal_address);
            else projectKeys.add(t.schedule_id);
          });

          return Response.json({
            success: true,
            estimateItems,
            scheduleTasks,
            totalAssignmentsCount: estimateItems.length + scheduleTasks.length,
            uniqueProjectsCount: projectKeys.size,
          });
        } catch (err) {
          console.error("[api/vendor-assignments GET] Error:", err);
          return Response.json({ error: "Failed to fetch vendor assignments" }, { status: 500 });
        }
      },
    },
  },
});
