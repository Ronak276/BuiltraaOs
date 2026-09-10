/**
 * L8: Launch Surface Freeze
 * Controls reachable surfaces for the initial launch release.
 * Incomplete or half-built surfaces are flagged off so launch users
 * stay on reliable, fully-tested paths. Flagged, not deleted.
 */

export const LAUNCH_FLAGS = {
  /**
   * Portfolio roll-up reporting and aggregated health summaries.
   * Kept disabled for launch so users focus on direct project delivery.
   */
  PORTFOLIO_ROLLUP: false,

  /**
   * Incomplete draw schedule status cards and placeholders.
   */
  DRAW_STATUSES: false,

  /**
   * Document extraction review queue alerts and unverified review workflows.
   */
  REVIEW_QUEUE: false,
} as const;

export type LaunchFeature = keyof typeof LAUNCH_FLAGS;

export function isFeatureEnabled(feature: LaunchFeature): boolean {
  return LAUNCH_FLAGS[feature] ?? false;
}

/**
 * Plans & pricing marketing route flag (flagged off for initial closed release)
 */
export const PLANS_ENABLED = false;

