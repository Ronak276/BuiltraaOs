/**
 * Builtraa Standard Formatters (US Locale Enforced)
 *
 * Guarantees that numbers, currencies, dates, and timestamps are always
 * formatted according to US standards ('en-US'), regardless of client
 * browser location or operating system language settings.
 */

export const US_LOCALE = "en-US";

/**
 * Format a number as USD currency ($1,234.56 or $1,235)
 */
export function formatUSD(
  amount: number | null | undefined,
  opts?: {
    decimals?: number;
    sign?: boolean;
    compact?: boolean;
    fallback?: string;
  }
): string {
  if (amount == null || isNaN(Number(amount))) {
    return opts?.fallback ?? "$0.00";
  }

  const num = Number(amount);
  const decimals = opts?.decimals ?? 2;

  if (opts?.compact) {
    const abs = Math.abs(num);
    const sign = num < 0 ? "-" : opts?.sign && num > 0 ? "+" : "";
    if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(1)}B`;
    if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
    if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}K`;
    return `${sign}$${abs.toFixed(decimals)}`;
  }

  const abs = Math.abs(num).toLocaleString(US_LOCALE, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  if (num < 0) return `-$${abs}`;
  return opts?.sign && num > 0 ? `+$${abs}` : `$${abs}`;
}

/**
 * Format a number with standard US 3-digit comma grouping (1,234,567)
 */
export function formatNumber(
  val: number | null | undefined,
  decimals = 0,
  fallback = "0"
): string {
  if (val == null || isNaN(Number(val))) return fallback;
  return Number(val).toLocaleString(US_LOCALE, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * Format square footage (e.g. "2,450 SF")
 */
export function formatSF(val: number | null | undefined, fallback = "—"): string {
  if (val == null || isNaN(Number(val)) || Number(val) === 0) return fallback;
  return `${formatNumber(val)} SF`;
}

/**
 * Format percentage (e.g. "12.5%")
 */
export function formatPercent(
  val: number | null | undefined,
  decimals = 1,
  fallback = "0%"
): string {
  if (val == null || isNaN(Number(val))) return fallback;
  return `${Number(val).toFixed(decimals)}%`;
}

/**
 * Format a date in US standard format
 * - 'short': MM/DD/YYYY (e.g. 10/05/2026)
 * - 'medium': MMM D, YYYY (e.g. Oct 5, 2026)
 * - 'long': MMMM D, YYYY (e.g. October 5, 2026)
 */
export function formatDateUS(
  d: Date | string | number | null | undefined,
  format: "short" | "medium" | "long" = "short",
  fallback = "—"
): string {
  if (!d) return fallback;
  const date = typeof d === "string" || typeof d === "number" ? new Date(d) : d;
  if (isNaN(date.getTime())) return fallback;

  if (format === "short") {
    return date.toLocaleDateString(US_LOCALE);
  }
  if (format === "medium") {
    return date.toLocaleDateString(US_LOCALE, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
  return date.toLocaleDateString(US_LOCALE, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Format date & time in US standard format (e.g. "Oct 5, 2026, 2:30 PM")
 */
export function formatDateTimeUS(
  d: Date | string | number | null | undefined,
  fallback = "—"
): string {
  if (!d) return fallback;
  const date = typeof d === "string" || typeof d === "number" ? new Date(d) : d;
  if (isNaN(date.getTime())) return fallback;

  return date.toLocaleString(US_LOCALE, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
