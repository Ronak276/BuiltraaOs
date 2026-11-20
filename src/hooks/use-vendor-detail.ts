import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface VendorEstimateItemAssignment {
  id: string;
  estimate_id: string;
  estimate_name: string;
  deal_id: string | null;
  deal_address: string | null;
  project_id?: string | null;
  description: string;
  category_name: string;
  quantity: number;
  unit_cost: number;
  total_amount: number;
  is_complete: boolean;
}

export interface VendorScheduleTaskAssignment {
  id: string;
  schedule_id: string;
  schedule_title: string;
  deal_id: string | null;
  deal_address: string | null;
  project_id?: string | null;
  name: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  amount: number | null;
}

export interface VendorBillItem {
  id: string;
  source: "estimate_bill" | "order";
  reference: string | null;
  amount: number;
  bill_date: string | null;
  due_date?: string | null;
  payment_terms?: string | null;
  net_days?: number | null;
  deposit_pct?: number | null;
  status: string;
  estimate_id?: string | null;
  deal_id?: string | null;
  project_title?: string | null;
  project_id?: string | null;
  line_item_name?: string | null;
  category_name?: string | null;
  document_file_name?: string | null;
  document_storage_path?: string | null;
  document_url?: string | null;
  notes?: string | null;
  created_at: string;
}

/**
 * Live assignments query for a specific vendor:
 * Queries estimate_items (and local items) + schedule_tasks (and local tasks).
 */
export function useVendorAssignments(vendorId?: string | null, vendorName?: string | null) {
  return useQuery({
    queryKey: ["vendor-assignments", vendorId, vendorName],
    enabled: !!vendorId || !!vendorName,
    queryFn: async () => {
      if (!vendorId && !vendorName) {
        return {
          estimateItems: [] as VendorEstimateItemAssignment[],
          scheduleTasks: [] as VendorScheduleTaskAssignment[],
          totalAssignmentsCount: 0,
          uniqueProjectsCount: 0,
        };
      }

      const normalizedName = vendorName?.trim().toLowerCase();

      // Try server endpoint first (bypasses RLS and enriches with deal addresses & estimates)
      try {
        const queryParams = new URLSearchParams();
        if (vendorId) queryParams.set("vendorId", vendorId);
        if (vendorName) queryParams.set("vendorName", vendorName);
        const { data: { session } } = await supabase.auth.getSession();
        const headers: Record<string, string> = {};
        if (session?.access_token) {
          headers["Authorization"] = `Bearer ${session.access_token}`;
        }
        const res = await fetch(`/api/vendor-assignments?${queryParams.toString()}`, { headers });
        if (res.ok) {
          const json = await res.json();
          if (json.success && Array.isArray(json.estimateItems)) {
            return {
              estimateItems: json.estimateItems as VendorEstimateItemAssignment[],
              scheduleTasks: (json.scheduleTasks || []) as VendorScheduleTaskAssignment[],
              totalAssignmentsCount: Number(json.totalAssignmentsCount) || 0,
              uniqueProjectsCount: Number(json.uniqueProjectsCount) || 0,
            };
          }
        }
      } catch (apiErr) {
        console.warn("[useVendorAssignments] Server API notice, falling back to direct query:", apiErr);
      }

      // 1. Fetch estimate items assigned to this vendor from database (app_settings)
      let rawEstimateItems: any[] = [];
      if (vendorId) {
        try {
          const { data: estVendorSettings } = await (supabase as any)
            .from("app_settings")
            .select("key, value")
            .like("key", "estimate_item_vendors:%");

          if (estVendorSettings && Array.isArray(estVendorSettings)) {
            const dbItemIds: string[] = [];
            for (const row of estVendorSettings) {
              try {
                const parsed = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
                if (parsed && typeof parsed === "object") {
                  for (const [itemId, vId] of Object.entries(parsed)) {
                    if (vId === vendorId && !rawEstimateItems.some((it) => it.id === itemId)) {
                      dbItemIds.push(itemId);
                    }
                  }
                }
              } catch {}
            }

            if (dbItemIds.length > 0) {
              const { data } = await supabase
                .from("estimate_items")
                .select("id, estimate_id, category_name, category, description, quantity, unit_cost, markup_pct")
                .in("id", dbItemIds);
              if (data) {
                for (const it of data) {
                  if (!rawEstimateItems.some((existing) => existing.id === it.id)) {
                    rawEstimateItems.push(it);
                  }
                }
              }
            }
          }
        } catch (err) {
          console.warn("[useVendorAssignments] estimate_item_vendors DB query warning:", err);
        }
      }

      // 2. Fetch schedule tasks assigned to this vendor directly from database
      let rawTasks: any[] = [];

      // Query schedule_tasks directly from PostgreSQL by assignee_member_id (vendor ID)
      if (vendorId) {
        try {
          const { data, error } = await supabase
            .from("schedule_tasks")
            .select("id, schedule_id, name, status, start_date, end_date, amount, assignee_kind, assignee_member_id")
            .eq("assignee_member_id", vendorId);
          if (!error && data) {
            for (const item of data) {
              if (!rawTasks.some((t) => t.id === item.id)) {
                rawTasks.push(item);
              }
            }
          }
        } catch (err) {
          console.warn("[useVendorAssignments] schedule_tasks direct DB query error:", err);
        }
      }

      // Query app_settings table in database for schedule_task_assignees (database backup)
      try {
        const { data: dbAssigneeRows } = await (supabase as any)
          .from("app_settings")
          .select("key, value")
          .like("key", "schedule_task_assignees:%");

        if (dbAssigneeRows && Array.isArray(dbAssigneeRows)) {
          const dbMatchedTaskIds: string[] = [];
          for (const row of dbAssigneeRows) {
            try {
              const parsed = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
              if (parsed && typeof parsed === "object") {
                for (const [taskId, assignData] of Object.entries(parsed)) {
                  const a = assignData as any;
                  const isIdMatch = vendorId && (a?.vendor_id === vendorId || a?.assignee_member_id === vendorId);
                  const isNameMatch = normalizedName && (
                    (typeof a?.assignee === "string" && a.assignee.toLowerCase().includes(normalizedName)) ||
                    (typeof a === "string" && a.toLowerCase().includes(normalizedName))
                  );
                  if ((isIdMatch || isNameMatch) && !dbMatchedTaskIds.includes(taskId) && !rawTasks.some((t) => t.id === taskId)) {
                    dbMatchedTaskIds.push(taskId);
                  }
                }
              }
            } catch {}
          }

          if (dbMatchedTaskIds.length > 0) {
            const { data: extraTasks } = await supabase
              .from("schedule_tasks")
              .select("id, schedule_id, name, status, start_date, end_date, amount, assignee_kind, assignee_member_id")
              .in("id", dbMatchedTaskIds);
            if (extraTasks) {
              for (const item of extraTasks) {
                if (!rawTasks.some((t) => t.id === item.id)) {
                  rawTasks.push(item);
                }
              }
            }
          }
        }
      } catch (err) {
        console.warn("[useVendorAssignments] app_settings DB query warning:", err);
      }

      // 3. Resolve parent Estimates, Schedules, and Deals
      const estimateIds = Array.from(new Set(rawEstimateItems.map((it) => it.estimate_id).filter(Boolean)));
      const scheduleIds = Array.from(new Set(rawTasks.map((t) => t.schedule_id).filter(Boolean)));

      const estimatesMap: Record<string, any> = {};
      const schedulesMap: Record<string, any> = {};
      const dealIds = new Set<string>();

      if (estimateIds.length > 0) {
        try {
          const { data: ests } = await supabase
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
          const { data: scheds } = await supabase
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
          const { data: deals } = await supabase
            .from("deals")
            .select("id, address, city, state")
            .in("id", dealIdArray);
          if (deals) {
            for (const d of deals) {
              dealsMap[d.id] = d;
            }
          }
        } catch {}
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

      return {
        estimateItems,
        scheduleTasks,
        totalAssignmentsCount: estimateItems.length + scheduleTasks.length,
        uniqueProjectsCount: projectKeys.size,
      };
    },
  });
}

/**
 * Live bills & invoices query for a specific vendor:
 * Queries estimate_item_bills + orders + local browser bills.
 */
export function useVendorBills(vendorId?: string | null, vendorName?: string | null) {
  return useQuery({
    queryKey: ["vendor-bills", vendorId, vendorName],
    enabled: !!vendorId,
    queryFn: async () => {
      if (!vendorId) {
        return {
          bills: [] as VendorBillItem[],
          totalBilled: 0,
          paidAmount: 0,
          pendingAmount: 0,
          billsCount: 0,
        };
      }

      // Try server endpoint first (bypasses RLS and enriches with deal addresses & line item scopes)
      try {
        const queryParams = new URLSearchParams({ vendorId });
        if (vendorName) queryParams.set("vendorName", vendorName);
        const { data: { session } } = await supabase.auth.getSession();
        const headers: Record<string, string> = {};
        if (session?.access_token) {
          headers["Authorization"] = `Bearer ${session.access_token}`;
        }
        const res = await fetch(`/api/vendor-bills?${queryParams.toString()}`, { headers });
        if (res.ok) {
          const json = await res.json();
          if (json.success && Array.isArray(json.bills)) {
            return {
              bills: json.bills as VendorBillItem[],
              totalBilled: Number(json.totalBilled) || 0,
              paidAmount: Number(json.paidAmount) || 0,
              pendingAmount: Number(json.pendingAmount) || 0,
              billsCount: Number(json.billsCount) || 0,
            };
          }
        }
      } catch (apiErr) {
        console.warn("[useVendorBills] Server API notice, falling back to direct query:", apiErr);
      }

      const allBills: VendorBillItem[] = [];

      // 1. Fetch estimate-bills from database (app_settings)
      try {
        const { data: billsRows } = await (supabase as any)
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
                  const matchName = Boolean(!vendorId && !b.vendor_id && vendorName && b.vendor_name?.toLowerCase() === vendorName.toLowerCase());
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
                      status: b.status || "pending",
                      estimate_id: b.estimate_id,
                      document_file_name: b.document_file_name || b.document_name || null,
                      document_storage_path: b.storage_path || b.document_storage_path || null,
                      document_url: b.document_url || null,
                      notes: b.notes || null,
                      created_at: b.created_at || new Date().toISOString(),
                    });
                  }
                }
              }
            } catch {}
          }
        }
      } catch (err) {
        console.warn("[useVendorBills] estimate_bills DB query warning:", err);
      }

      // 2. Fetch orders matching vendor_id
      try {
        const { data: orders, error: oErr } = await supabase
          .from("orders")
          .select("id, amount, total, status, created_at, deal_id, vendor_id")
          .eq("vendor_id", vendorId);

        if (!oErr && orders) {
          for (const o of orders as any[]) {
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
        console.warn("[useVendorBills] orders query warning:", err);
      }

      // 3. Resolve project context (Deals / Estimates) for bills
      const estIds = Array.from(new Set(allBills.map((b) => b.estimate_id).filter(Boolean))) as string[];
      const dealIds = new Set<string>();
      allBills.forEach((b) => {
        if (b.deal_id) dealIds.add(b.deal_id);
      });

      const estMap: Record<string, any> = {};
      if (estIds.length > 0) {
        try {
          const { data: ests } = await supabase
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
          const { data: deals } = await supabase
            .from("deals")
            .select("id, address, city, state")
            .in("id", dealIdArray);
          if (deals) {
            for (const d of deals) {
              dealsMap[d.id] = d;
            }
          }
        } catch {}
      }

      // Enrich bills with address/project title
      const enrichedBills = allBills.map((b) => {
        let projectTitle: string | null = null;
        if (b.estimate_id && estMap[b.estimate_id]) {
          const est = estMap[b.estimate_id];
          const deal = est.deal_id ? dealsMap[est.deal_id] : null;
          projectTitle = deal?.address || est.name || "Active Estimate";
        } else if (b.deal_id && dealsMap[b.deal_id]) {
          projectTitle = dealsMap[b.deal_id].address;
        }

        return {
          ...b,
          project_title: projectTitle,
          deal_id: b.deal_id ?? (b.estimate_id ? estMap[b.estimate_id]?.deal_id : null),
          project_id: b.estimate_id ? estMap[b.estimate_id]?.project_id : null,
        };
      });

      // Sort newest first
      enrichedBills.sort((a, b) => {
        const da = a.bill_date ? new Date(a.bill_date).getTime() : 0;
        const db = b.bill_date ? new Date(b.bill_date).getTime() : 0;
        return db - da;
      });

      // Aggregate calculations
      let totalBilled = 0;
      let paidAmount = 0;
      let pendingAmount = 0;

      for (const b of enrichedBills) {
        totalBilled += b.amount;
        const s = b.status.toLowerCase();
        if (s === "paid" || s === "completed" || s === "approved") {
          paidAmount += b.amount;
        } else {
          pendingAmount += b.amount;
        }
      }

      return {
        bills: enrichedBills,
        totalBilled,
        paidAmount,
        pendingAmount,
        billsCount: enrichedBills.length,
      };
    },
  });
}
