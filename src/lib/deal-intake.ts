export const DEAL_INTAKE_STAGES = ["New", "Feasibility", "Strategy", "Underwriting", "Decision"] as const;
export type DealIntakeStage = (typeof DEAL_INTAKE_STAGES)[number];

type DealDraft = { address: string; deal_name?: string; city?: string; state?: string; apn?: string };
const STAGE_QUESTION = "Which stage should I use for this deal?";
const DRAFT_FIELDS = [
  ["address", "Address"],
  ["deal_name", "Deal name"],
  ["city", "City"],
  ["state", "State"],
  ["apn", "APN"],
] as const;

export function parseDealIntakeStage(value: unknown): DealIntakeStage | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.trim().replace(/\s+stage[.!]?$/i, "").replace(/[.!]$/, "").toLowerCase();
  return DEAL_INTAKE_STAGES.find((stage) => stage.toLowerCase() === name);
}

export function formatDealStagePrompt(draft: DealDraft): string {
  const fields = DRAFT_FIELDS.flatMap(([key, label]) => {
    const raw = draft[key];
    const value = typeof raw === "string" ? raw.replace(/[\r\n]+/g, " ").trim() : "";
    return value ? [`${label}: ${value}`] : [];
  });
  return [STAGE_QUESTION, ...fields, `Reply with one of these stages: ${DEAL_INTAKE_STAGES.join(", ")}.`].join("\n\n");
}

export function readPendingDealStagePrompt(message: unknown): DealDraft | null {
  if (typeof message !== "string" || !message.startsWith(STAGE_QUESTION + "\n\n")) return null;
  const draft: DealDraft = { address: "" };
  for (const [key, label] of DRAFT_FIELDS) {
    const prefix = label + ": ";
    const entry = message.split("\n\n").find((line) => line.startsWith(prefix));
    if (entry) draft[key] = entry.slice(prefix.length).trim();
  }
  return draft.address ? draft : null;
}
