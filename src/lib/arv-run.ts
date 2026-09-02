import { supabase } from "@/integrations/supabase/client";
import { runPlatformArv } from "@/lib/arv.functions";
import { deliverArvReport, FOREMAN_FOLDER_NAME, type ArvResult } from "@/lib/arv-report";

export { FOREMAN_FOLDER_NAME };

/**
 * Run the platform ARV pass for a deal, then deliver the PDF report into the
 * deal's "Foreman Deliverables" folder. Returns the result plus the file name
 * so the caller can tell the user where it landed.
 */
export async function runArvAndDeliver(dealId: string): Promise<{
  result: ArvResult;
  fileName: string | null;
  deliveryError: string | null;
}> {
  const result = (await runPlatformArv({ data: { dealId } })) as ArvResult;

  const { data: deal } = await supabase
    .from("deals")
    .select("address, city, state, subject_program")
    .eq("id", dealId)
    .maybeSingle();

  const address = [deal?.address, deal?.city, deal?.state].filter(Boolean).join(", ");

  try {
    const { fileName } = await deliverArvReport({
      dealId,
      address,
      program: (deal?.subject_program ?? {}) as Record<string, unknown>,
      result,
    });
    return { result, fileName, deliveryError: null };
  } catch (e) {
    return {
      result,
      fileName: null,
      deliveryError: e instanceof Error ? e.message : "Could not file the report.",
    };
  }
}
