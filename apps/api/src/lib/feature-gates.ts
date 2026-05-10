import type { BillingStatus } from "@orvia/db";

/** Maps Stripe Price IDs (env) to internal plan keys for feature gating. */
export function resolveBillingPlanKeyFromStripePriceIds(priceIds: string[]): string | null {
  const platform = process.env.STRIPE_PRICE_PLATFORM_TIER;
  const growth = process.env.STRIPE_PRICE_GROWTH_TIER;
  if (platform && priceIds.includes(platform)) return "platform";
  if (growth && priceIds.includes(growth)) return "growth";
  return priceIds.length ? "custom" : null;
}

export type FeatureKey =
  | "pos_sync"
  | "marketing_send"
  | "advanced_promos"
  | "api_bulk_import";

const PLAN_FEATURES: Record<string, FeatureKey[]> = {
  platform: ["pos_sync", "marketing_send"],
  growth: ["pos_sync", "marketing_send", "advanced_promos", "api_bulk_import"],
  custom: ["pos_sync", "marketing_send", "advanced_promos", "api_bulk_import"],
};

export function tenantHasFeature(
  billingPlanKey: string | null | undefined,
  billingStatus: BillingStatus,
  feature: FeatureKey
): boolean {
  if (billingStatus === "canceled") return false;
  const key = billingPlanKey ?? "platform";
  const feats = PLAN_FEATURES[key] ?? PLAN_FEATURES.platform ?? [];
  return feats.includes(feature);
}
