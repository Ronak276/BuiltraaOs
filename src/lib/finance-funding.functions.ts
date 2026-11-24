import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const plannedDrawSchema = z.object({
  id: z.string().uuid().optional(),
  scheduleTaskId: z.string().uuid().nullable().optional(),
  loanId: z.string().uuid().nullable().optional(),
  drawNumber: z.number().int().positive(),
  description: z.string().nullable().optional(),
  triggerLabel: z.string().nullable().optional(),
  amountRequested: z.number(),
  amountApproved: z.number().nullable().optional(),
  amountFunded: z.number().min(0).max(999999999999.99).nullable().optional(),
  dateExpected: z.string().nullable().optional(),
  dateRequested: z.string().nullable().optional(),
  dateSubmitted: z.string().nullable().optional(),
  fundingNoticeReference: z.string().trim().max(200).nullable().optional(),
  dateFunded: z.string().nullable().optional(),
  status: z.enum(["funded", "partially_funded", "requested", "next", "future"]),
  note: z.string().nullable().optional(),
});

const isHistoricalDraw = (status: string) =>
  status === "funded" || status === "partially_funded" || status === "requested";

const loanSchema = z.object({
  id: z.string().uuid().optional(),
  lenderName: z.string().nullable().optional(),
  label: z.string(),
  budgetTotal: z.number(),
  budgetLines: z.array(z.object({ label: z.string(), amount: z.number() })).optional(),
  holdbackAmount: z.number(),
  drawCadence: z.string().nullable().optional(),
  reimbursementPct: z.number(),
  daysToFund: z.number().int(),
  status: z.string(),
});

export const saveFundingSetup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({
      dealId: z.string().uuid(),
      estimateId: z.string().uuid().nullable(),
      scheduleId: z.string().uuid().nullable(),
      mode: z.enum(["loan", "contract", "self_funded"]),
      daysToFund: z.number().int().min(0),
      notes: z.string().nullable(),
      loans: z.array(loanSchema),
      draws: z.array(plannedDrawSchema),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const db = supabaseAdmin;
    const { data: deal, error: dealError } = await context.supabase.from("deals").select("id,owner_id").eq("id", data.dealId).maybeSingle();
    if (dealError || !deal) throw new Error(dealError?.message ?? "Project not found");
    const { data: canEdit } = await context.supabase.rpc("cu_workspace_permission", { resource_owner: deal.owner_id, permission_key: "edit" });
    if (!canEdit) throw new Error("Funding edit permission required.");

    const { data: funding, error: fundingError } = await db
      .from("project_funding")
      .upsert(
        { deal_id: data.dealId, owner_id: userId, mode: data.mode, days_to_fund: data.daysToFund, notes: data.notes },
        { onConflict: "deal_id" },
      )
      .select("id")
      .single();
    if (fundingError) throw new Error(fundingError.message);

    const retainedLoanIds: string[] = [];
    for (const loan of data.mode === "loan" ? data.loans : []) {
      const payload = {
        funding_id: funding.id,
        owner_id: userId,
        lender_name: loan.lenderName ?? null,
        label: loan.label || "Loan",
        budget_total: loan.budgetTotal,
        budget_lines: loan.budgetLines ?? [],
        holdback_amount: loan.holdbackAmount,
        draw_cadence: loan.drawCadence ?? null,
        reimbursement_pct: loan.reimbursementPct,
        days_to_fund: loan.daysToFund,
        status: loan.status,
      };
      const query = loan.id
        ? db.from("funding_loans").update(payload).eq("id", loan.id).eq("funding_id", funding.id).select("id").single()
        : db.from("funding_loans").insert(payload).select("id").single();
      const { data: savedLoan, error } = await query;
      if (error) throw new Error(error.message);
      retainedLoanIds.push(savedLoan.id);
    }
    const existingLoans = await db.from("funding_loans").select("id").eq("funding_id", funding.id);
    if (existingLoans.error) throw new Error(existingLoans.error.message);
    const removedLoanIds = (existingLoans.data ?? []).map((row) => row.id).filter((id) => !retainedLoanIds.includes(id));
    if (removedLoanIds.length) {
      const { error } = await db.from("funding_loans").delete().in("id", removedLoanIds);
      if (error) throw new Error(error.message);
    }

    const retainedDrawIds: string[] = [];
    const syncedDraws: Array<{ number: number; name: string; milestone: string; percent: number; amount: number; description: string }> = [];
    const totalRequested = data.draws.reduce((sum, draw) => sum + draw.amountRequested, 0);
    for (const [index, draw] of data.draws.entries()) {
      let scheduleTaskId = draw.scheduleTaskId ?? null;
      if (data.scheduleId) {
        const taskPayload = {
          schedule_id: data.scheduleId,
          owner_id: userId,
          phase: draw.triggerLabel || draw.description || "Draw",
          name: draw.description || `Draw Request #${draw.drawNumber}`,
          task_type: "draw_request" as const,
          start_date: draw.dateExpected || new Date().toISOString().slice(0, 10),
          end_date: draw.dateExpected || new Date().toISOString().slice(0, 10),
          duration_days: 1,
          sort_order: 9000 + index,
          status: (draw.amountFunded ?? 0) > 0 && (draw.amountFunded ?? 0) >= draw.amountRequested ? "Complete" : "Open",
          amount: draw.amountRequested,
        };
        const taskQuery = scheduleTaskId
          ? db.from("schedule_tasks").update(taskPayload).eq("id", scheduleTaskId).eq("schedule_id", data.scheduleId).select("id").single()
          : db.from("schedule_tasks").insert(taskPayload).select("id").single();
        const { data: task, error } = await taskQuery;
        if (error) throw new Error(error.message);
        scheduleTaskId = task.id;
      }

      const payload = {
        funding_id: funding.id,
        owner_id: userId,
        loan_id: data.mode === "loan" ? draw.loanId ?? retainedLoanIds[0] ?? null : null,
        schedule_task_id: scheduleTaskId,
        draw_number: draw.drawNumber,
        description: draw.description ?? null,
        trigger_label: draw.triggerLabel ?? null,
        amount_requested: draw.amountRequested,
        amount_approved: draw.amountApproved ?? null,
        amount_funded: draw.amountFunded ?? null,
        date_expected: draw.dateExpected || null,
        date_requested: draw.dateRequested || null,
        date_submitted: draw.dateSubmitted || null,
        funding_notice_reference: draw.fundingNoticeReference || null,
        date_funded: draw.dateFunded || null,
        status: draw.status,
        note: draw.note ?? null,
      };
      const drawQuery = draw.id
        ? db.from("funding_draws").update(payload).eq("id", draw.id).eq("funding_id", funding.id).select("id").single()
        : db.from("funding_draws").insert(payload).select("id").single();
      const { data: savedDraw, error } = await drawQuery;
      if (error) throw new Error(error.message);
      retainedDrawIds.push(savedDraw.id);
      syncedDraws.push({
        number: draw.drawNumber,
        name: draw.description || `Draw ${draw.drawNumber}`,
        milestone: draw.triggerLabel || draw.description || "Scheduled draw",
        percent: totalRequested > 0 ? Number(((draw.amountRequested / totalRequested) * 100).toFixed(2)) : 0,
        amount: draw.amountRequested,
        description: draw.note || draw.description || "Scheduled draw",
      });
    }
    const existingDraws = await db.from("funding_draws").select("id, schedule_task_id").eq("funding_id", funding.id);
    if (existingDraws.error) throw new Error(existingDraws.error.message);
    const removedDraws = (existingDraws.data ?? []).filter((row) => !retainedDrawIds.includes(row.id));
    if (removedDraws.length) {
      const { error } = await db.from("funding_draws").delete().in("id", removedDraws.map((row) => row.id));
      if (error) throw new Error(error.message);
      const taskIds = removedDraws.map((row: any) => row.schedule_task_id).filter((id): id is string => !!id);
      if (taskIds.length && data.scheduleId) {
        await db.from("schedule_tasks").delete().in("id", taskIds);
      }
    }

    if (data.estimateId) {
      const { error } = await db.from("estimates").update({ draw_schedule: { draws: syncedDraws, notes: data.notes } }).eq("id", data.estimateId);
      if (error) throw new Error(error.message);
    }
    return { fundingId: funding.id };
  });

export const syncCalculatedDraws = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({
      dealId: z.string().uuid(),
      estimateId: z.string().uuid(),
      scheduleId: z.string().uuid(),
      draws: z.array(z.object({ phase: z.string(), date: z.string(), amount: z.number() })),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const finance = await supabase.from("project_funding").select("id, mode").eq("deal_id", data.dealId).maybeSingle();
    if (finance.error) throw new Error(finance.error.message);
    const existingFinanceDraws = finance.data
      ? await supabase.from("funding_draws").select("*").eq("funding_id", finance.data.id).order("draw_number")
      : { data: [], error: null };
    if (existingFinanceDraws.error) throw new Error(existingFinanceDraws.error.message);

    const currentTasks = await supabase.from("schedule_tasks").select("id").eq("schedule_id", data.scheduleId).eq("task_type", "draw_request").order("sort_order");
    if (currentTasks.error) throw new Error(currentTasks.error.message);
    const tasks = currentTasks.data ?? [];
    const taskIds: string[] = [];
    for (const [index, draw] of data.draws.entries()) {
      const priorDraw = existingFinanceDraws.data?.[index];
      const historical = priorDraw && isHistoricalDraw(priorDraw.status);
      if (historical && priorDraw.schedule_task_id) {
        taskIds.push(priorDraw.schedule_task_id);
        continue;
      }
      const payload = {
        schedule_id: data.scheduleId,
        owner_id: userId,
        phase: draw.phase,
        name: `Draw Request #${index + 1} — ${draw.phase}`,
        task_type: "draw_request" as const,
        start_date: draw.date,
        end_date: draw.date,
        duration_days: 1,
        sort_order: 9000 + index,
        status: "Open",
        amount: Math.round(draw.amount),
      };
      const query = tasks[index]?.id
        ? supabase.from("schedule_tasks").update(payload).eq("id", tasks[index].id).select("id").single()
        : supabase.from("schedule_tasks").insert(payload).select("id").single();
      const { data: task, error } = await query;
      if (error) throw new Error(error.message);
      taskIds.push(task.id);
    }
    const protectedTaskIds = new Set(
      (existingFinanceDraws.data ?? [])
        .filter((draw) => isHistoricalDraw(draw.status))
        .map((draw) => (draw as any).schedule_task_id)
        .filter((id): id is string => !!id),
    );
    const extraTaskIds = tasks.slice(data.draws.length).map((task) => task.id).filter((id) => !protectedTaskIds.has(id));
    if (extraTaskIds.length) await supabase.from("schedule_tasks").delete().in("id", extraTaskIds);

    if (finance.data) {
      for (const [index, draw] of data.draws.entries()) {
        const prior = existingFinanceDraws.data?.[index];
        if (prior && isHistoricalDraw(prior.status)) continue;
        const payload = {
          funding_id: finance.data.id,
          owner_id: userId,
          schedule_task_id: taskIds[index] ?? null,
          draw_number: index + 1,
          description: `Draw Request #${index + 1} — ${draw.phase}`,
          trigger_label: draw.phase,
          amount_requested: Math.round(draw.amount),
          date_expected: draw.date,
          status: prior?.status === "next" ? "next" : "future",
          loan_id: prior?.loan_id ?? null,
        };
        const query = prior
          ? supabase.from("funding_draws").update(payload).eq("id", prior.id)
          : supabase.from("funding_draws").insert(payload);
        const { error } = await query;
        if (error) throw new Error(error.message);
      }
    }
    const estimateDraws = data.draws.map((draw, index) => {
      const prior = existingFinanceDraws.data?.[index];
      const historical = prior && isHistoricalDraw(prior.status);
      const amount = historical ? Number(prior.amount_requested) || 0 : draw.amount;
      const phase = historical ? prior.trigger_label || prior.description || draw.phase : draw.phase;
      return {
        number: index + 1,
        name: historical ? prior.description || `Draw ${index + 1}` : `Draw ${index + 1} — ${draw.phase}`,
        milestone: phase,
        percent: 0,
        amount,
        description: historical ? `${prior.status} draw` : "Scheduled draw",
      };
    });
    const estimateTotal = estimateDraws.reduce((sum, draw) => sum + draw.amount, 0);
    for (const draw of estimateDraws) draw.percent = estimateTotal > 0 ? Number(((draw.amount / estimateTotal) * 100).toFixed(2)) : 0;
    const estimateUpdate = await supabase.from("estimates").update({ draw_schedule: { draws: estimateDraws, notes: "Synchronized with the Build Schedule and Finance Funding Setup." } }).eq("id", data.estimateId);
    if (estimateUpdate.error) throw new Error(estimateUpdate.error.message);
    return { ok: true };
  });