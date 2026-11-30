import { PLAN_CATALOG } from "@/lib/subscription-plans";

/** Resolve product-navigation questions before the deal and order workflows. */
export function getForemanSupportAnswer(message: string): string | null {
  const text = message.toLowerCase().replace(/[’']/g, "");
  const team = /\b(team(?:\s+members?)?|teammates?|staff|employees?|members?)\b/.test(text);
  if (team && /\b(add|invite|onboard)\b/.test(text)) {
    return "Open **Settings → Team Members → Invite Team Member**. Enter the teammate’s email, choose their role and entity access, then send the invitation. The invitation stays pending until they accept it. If the button is missing, ask your company owner or someone with team management access.";
  }
  if (/\b(change|edit|update|assign)\b/.test(text) && /\b(permissions?|roles?|access levels?)\b/.test(text)) {
    return "As the company owner, open **Settings → Team Members**, then select **Edit permissions** beside the teammate. Choose their role, adjust any permission or entity access settings, and select **Save changes**.";
  }
  if (/\b(where|find|view|open|see)\b/.test(text)) {
    if (/\borders\b/.test(text)) return "Open **Settings → Orders** to see accessible Builtraa service orders. For orders tied to one deal, open that deal’s **Services & Orders** tab.";
    if (/\b(documents?|vaults?)\b/.test(text)) return "Open **Settings → Documents** and choose a deal to open its document vault. You can also open **Documents** directly inside the deal.";
    if (/\b(seats?|subscription|plan)\b/.test(text)) {
      const pro = PLAN_CATALOG.find((plan) => plan.id === "pro");
      return `Open **Settings → Subscriptions** to see your plan and included seats.${pro ? ` The ${pro.name} plan includes **${pro.seats.toLowerCase()}**.` : ""}`;
    }
  }
  return null;
}
