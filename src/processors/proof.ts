/**
 * Purchase-proof rules (the heart of the Product-as-Ad engine), as pure functions
 * so they can run inside storage transactions and be unit-tested in isolation.
 */
import type { FeedAd, Order, Product, Vendor } from "../types";
import type { Settings } from "./context";
import { DAY_MS } from "../utils/time";

/** A completed demo purchase that has not been cancelled or refunded. */
export const isActivePurchase = (o: Order) => o.status === "completed_demo";

/** Orders that may contribute to *public* proof: active + explicit per-order consent + inside window. */
export function eligibleProofOrders(orders: Order[], productId: string, vendorId: string, now: Date, s: Settings): Order[] {
  const since = now.getTime() - s.proofWindowDays * DAY_MS;
  return orders.filter(
    (o) =>
      o.product_id === productId &&
      o.vendor_id === vendorId &&
      o.locality_id === s.localityId &&
      isActivePurchase(o) &&
      o.share_to_feed &&
      Date.parse(o.created_at) >= since &&
      Date.parse(o.created_at) <= now.getTime(),
  );
}

export interface ProofResult {
  buyerCount: number;
  orderIds: string[];
  eligible: boolean;
}

/** Distinct buyers, deduplicated: one buyer counts once however often they buy. */
export function computeProof(orders: Order[], productId: string, vendorId: string, now: Date, s: Settings): ProofResult {
  const eligible = eligibleProofOrders(orders, productId, vendorId, now, s);
  const buyers = new Set(eligible.map((o) => o.user_id));
  return {
    buyerCount: buyers.size,
    orderIds: eligible.map((o) => o.id).sort(),
    eligible: buyers.size >= s.proofThreshold,
  };
}

/** Public count shown on product pages / voice — null when under the threshold. */
export function publicBuyerCount(orders: Order[], product: Product, now: Date, s: Settings): number | null {
  const p = computeProof(orders, product.id, product.vendor_id, now, s);
  return p.eligible ? p.buyerCount : null;
}

/** Whether an ad card may be displayed in the community feed right now. */
export function isAdDisplayable(ad: FeedAd, product: Product | undefined, vendor: Vendor | undefined): boolean {
  return Boolean(
    ad.is_eligible &&
      ad.moderation_status === "active" &&
      product &&
      product.is_visible &&
      product.allow_auto_ads &&
      vendor &&
      vendor.approval_status === "approved" &&
      vendor.is_visible &&
      vendor.auto_ads_enabled,
  );
}

/** Estimated advertising value = qualified impressions × CPM ÷ 1000, rounded to paise. */
export function estimatedAdValue(qualifiedImpressions: number, cpmInr: number): number {
  return Math.round(qualifiedImpressions * cpmInr * 100 / 1000) / 100;
}
