export const PREDEVELOPMENT = "Predevelopment";

export function projectPhaseLabel(value: string): string {
  return /^(?:pre[\s-]?construction|predevelopment)$/i.test(value.trim())
    ? PREDEVELOPMENT
    : value;
}
