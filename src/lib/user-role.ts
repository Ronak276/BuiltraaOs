// Coarse account-type spine shared across signup, the blocking re-pick gate,
// settings, and every UI surface that branches on homeowner vs. pro.
// Backed by profiles.user_role (text + CHECK) — see the add_user_role_spine
// migration. Keep this the single source of truth for the two options + copy.

export type UserRole = "homeowner" | "pro";

export const ROLE_INFO =
  "Choose Homeowner if you're building or rebuilding for yourself; choose Pro if you develop, invest, or work in the industry — this sets which dashboard and tools you see. You can change it later in Settings via support.";

export const ROLE_OPTIONS: { value: UserRole; title: string; blurb: string }[] = [
  {
    value: "homeowner",
    title: "I own property / I'm planning a project",
    blurb: "You're building or rebuilding for yourself.",
  },
  {
    value: "pro",
    title: "I'm a developer, investor, or industry professional",
    blurb: "You develop, invest, or work in the industry.",
  },
];

export function isUserRole(v: unknown): v is UserRole {
  return v === "homeowner" || v === "pro";
}

export const ROLE_LABEL: Record<UserRole, string> = {
  homeowner: "Homeowner",
  pro: "Pro",
};
