/**
 * n-th Order Potential Growth — shared by the server (AnalyticsProcessor) and the admin
 * "Growth Simulator" slider, so the browser recalculates with exactly the same formula.
 *
 *   Nth_Order_Potential_Growth(vendor) =
 *     Base_Orders × (1 + (Organic_Ad_Impressions_Per_Order / 100) × Positive_Sentiment_Ratio × Conversion_Factor)
 */
export interface GrowthInputs {
  /** Completed orders in the selected period. */
  base_orders: number;
  /** Qualified organic impressions on the vendor's neighbour cards ÷ the vendor's completed orders. */
  impressions_per_order: number;
  /** Share of verified reviews rated 4★ or higher (0–1). */
  positive_sentiment_ratio: number;
}

export interface GrowthResult {
  /** Projected n-th order lift, in percent. */
  lift_pct: number;
  /** Base_Orders × (1 + lift). */
  projected_orders: number;
  /** Projected extra orders driven by organic proof. */
  organic_orders: number;
}

export const CONVERSION_FACTOR_RANGE = { min: 0.01, max: 1, step: 0.01, default: 0.15 } as const;

export function nthOrderPotential(i: GrowthInputs, conversionFactor: number): GrowthResult {
  const cf = Math.min(Math.max(conversionFactor, 0), 5);
  const lift = (i.impressions_per_order / 100) * i.positive_sentiment_ratio * cf;
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    lift_pct: round(lift * 100),
    projected_orders: round(i.base_orders * (1 + lift)),
    organic_orders: round(i.base_orders * lift),
  };
}
