/** Project rows as shown in attach/create pickers. */
export type ProjectPickerRow = {
  id: string;
  name: string;
  status?: string | null;
  deal_id?: string | null;
  source_deal_id?: string | null;
  created_at?: string | null;
  parent_project_id?: string | null;
  is_parent?: boolean | null;
  lot_number?: string | null;
};

/**
 * Collapse noisy address variants so deal-shadow projects and converted
 * construction projects don't both appear in "pick a project" lists.
 * Lot children stay distinct (#1 vs #3).
 */
export function normalizeProjectLabel(name: string): string {
  let s = name.trim().toLowerCase().replace(/\s+/g, " ");
  s = s.replace(/,?\s*united states of america\s*$/i, "");
  s = s.replace(/,?\s*\busa\b\s*$/i, "");
  s = s.replace(/,?\s*\bus\b\s*$/i, "");
  const parts = s.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const last = parts[parts.length - 1];
    if (parts.slice(0, -1).some((p) => p === last || p.startsWith(`${last} `))) {
      parts.pop();
    }
  }
  return parts.join(", ");
}

function linkedDealId(p: ProjectPickerRow): string | null {
  return p.deal_id || p.source_deal_id || null;
}

function pickerIdentity(p: ProjectPickerRow): string {
  const lot = (p.lot_number || "").trim().toLowerCase();
  const parent = p.parent_project_id || "";
  if (parent || lot) {
    return `lot:${parent}:${lot || normalizeProjectLabel(p.name)}`;
  }
  const deal = linkedDealId(p);
  if (deal) return `deal:${deal}`;
  return `name:${normalizeProjectLabel(p.name)}`;
}

function isBetterPickerRow(candidate: ProjectPickerRow, current: ProjectPickerRow): boolean {
  const candLot = Boolean(candidate.parent_project_id || candidate.lot_number);
  const curLot = Boolean(current.parent_project_id || current.lot_number);
  if (candLot !== curLot) return candLot;
  if (Boolean(candidate.is_parent) !== Boolean(current.is_parent)) {
    return !candidate.is_parent;
  }
  const candTs = candidate.created_at ? Date.parse(candidate.created_at) : 0;
  const curTs = current.created_at ? Date.parse(current.created_at) : 0;
  return candTs >= curTs;
}

/** Unique projects for task/schedule pickers — never mix in deals. */
export function dedupeProjectsForPicker<T extends ProjectPickerRow>(rows: T[]): T[] {
  const byIdentity = new Map<string, T>();
  for (const p of rows) {
    const key = pickerIdentity(p);
    const existing = byIdentity.get(key);
    if (!existing || isBetterPickerRow(p, existing)) byIdentity.set(key, p);
  }

  const byName = new Map<string, T>();
  for (const p of byIdentity.values()) {
    const nameKey = normalizeProjectLabel(p.name);
    const existing = byName.get(nameKey);
    if (!existing || isBetterPickerRow(p, existing)) byName.set(nameKey, p);
  }

  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}
