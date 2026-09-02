import { supabase } from "@/integrations/supabase/client";

/**
 * Delete an estimate and everything that hangs off it (line items, uploaded
 * files, signature requests). Schedules/projects that referenced the estimate
 * keep working — they just lose the link.
 */
export async function deleteEstimateCascade(estimateId: string) {
  await supabase.from("schedules").update({ estimate_id: null }).eq("estimate_id", estimateId);
  await supabase.from("projects").update({ estimate_id: null }).eq("estimate_id", estimateId);
  await supabase.from("estimate_signatures").delete().eq("estimate_id", estimateId);
  await supabase.from("estimate_files").delete().eq("estimate_id", estimateId);
  await supabase.from("estimate_items").delete().eq("estimate_id", estimateId);
  const { error } = await supabase.from("estimates").delete().eq("id", estimateId);
  if (error) throw new Error(error.message);
}

/** Delete a schedule and all of its tasks. */
export async function deleteScheduleCascade(scheduleId: string) {
  const { error: taskErr } = await supabase
    .from("schedule_tasks")
    .delete()
    .eq("schedule_id", scheduleId);
  if (taskErr) throw new Error(taskErr.message);
  const { error } = await supabase.from("schedules").delete().eq("id", scheduleId);
  if (error) throw new Error(error.message);
}
