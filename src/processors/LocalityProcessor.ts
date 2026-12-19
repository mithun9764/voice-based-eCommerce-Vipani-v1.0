/**
 * LocalityProcessor — the fixed MVP locality, live locality statistics,
 * trending products and the "Local Pulse" / "Demand Radar" demand signals.
 * Every number is derived from persisted records.
 */
import type { Locality, ProductCardView } from "../types";
import { notFound } from "../utils/errors";
import type { ProcessorContext } from "./context";
import { takeSnapshot, Hydrator } from "./hydrate";
import { isActivePurchase, isAdDisplayable } from "./proof";
import { DAY_MS } from "../utils/time";
import type { ProductProcessor } from "./ProductProcessor";

export interface LocalPulse {
  window_days: number;
  categories: Array<{ category: string; orders: number; units: number; buyers: number; prev_orders: number; change_pct: number | null }>;
  busiest_hours: Array<{ hour: number; orders: number }>;
  rising_products: Array<{ product: ProductCardView; orders_7d: number; orders_prev_7d: number }>;
  new_reviews_7d: number;
  new_posts_7d: number;
}

export class LocalityProcessor {
  constructor(private ctx: ProcessorContext, private products: ProductProcessor) {}

  getFixedLocality(): Locality {
    const loc = this.ctx.store.findById("localities", this.ctx.settings.localityId);
    if (!loc) throw notFound("Locality");
    return loc;
  }

  getLocalityStats() {
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    const since = this.ctx.clock().getTime() - 7 * DAY_MS;
    const recent = snap.orders.filter((o) => isActivePurchase(o) && Date.parse(o.created_at) >= since);
    return {
      locality: this.getFixedLocality(),
      neighbours: snap.users.filter((u) => u.role === "customer" && u.status === "active").length,
      approved_vendors: snap.vendors.filter((v) => v.approval_status === "approved" && v.is_visible).length,
      open_now: snap.vendors.filter((v) => v.approval_status === "approved" && v.is_visible && h.vendorSummary(v).is_open_now).length,
      active_products: snap.products.filter((p) => h.isProductPublic(p)).length,
      purchases_7d: recent.length,
      community_posts: snap.ugc_posts.filter((p) => p.moderation_status === "visible").length,
      live_proof_cards: snap.feed_ads.filter((a) => isAdDisplayable(a, h.product(a.product_id), h.vendor(a.vendor_id))).length,
    };
  }

  getTrendingProducts(limit = 8, category?: string): ProductCardView[] {
    return this.products.getTrendingProducts(limit, category);
  }

  /** Vipani Local Pulse + Demand Radar: aggregate, anonymous demand signals. */
  getLocalPulse(): LocalPulse {
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    const now = this.ctx.clock().getTime();
    const w = 7 * DAY_MS;
    const active = snap.orders.filter(isActivePurchase);
    const cur = active.filter((o) => Date.parse(o.created_at) >= now - w);
    const prev = active.filter((o) => Date.parse(o.created_at) < now - w && Date.parse(o.created_at) >= now - 2 * w);

    const cat = new Map<string, { orders: number; units: number; buyers: Set<string>; prev: number }>();
    const bucket = (c: string) => {
      if (!cat.has(c)) cat.set(c, { orders: 0, units: 0, buyers: new Set(), prev: 0 });
      return cat.get(c)!;
    };
    for (const o of cur) {
      const p = h.product(o.product_id);
      if (!p) continue;
      const b = bucket(p.category);
      b.orders += 1; b.units += o.qty; b.buyers.add(o.user_id);
    }
    for (const o of prev) {
      const p = h.product(o.product_id);
      if (p) bucket(p.category).prev += 1;
    }
    const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0 }));
    for (const o of cur) {
      const ist = new Date(Date.parse(o.created_at) + 330 * 60_000);
      hours[ist.getUTCHours()].orders += 1;
    }
    const perProduct = (list: typeof cur) => list.reduce((m, o) => m.set(o.product_id, (m.get(o.product_id) ?? 0) + 1), new Map<string, number>());
    const curP = perProduct(cur);
    const prevP = perProduct(prev);
    const rising = [...curP.entries()]
      .map(([id, n]) => ({ id, n, prev: prevP.get(id) ?? 0 }))
      .filter((x) => h.isProductPublic(h.product(x.id)))
      .sort((a, b) => b.n - b.prev - (a.n - a.prev) || b.n - a.n)
      .slice(0, 5)
      .map((x) => ({ product: h.productCard(h.product(x.id)!), orders_7d: x.n, orders_prev_7d: x.prev }));

    return {
      window_days: 7,
      categories: [...cat.entries()]
        .map(([category, b]) => ({
          category, orders: b.orders, units: b.units, buyers: b.buyers.size, prev_orders: b.prev,
          change_pct: b.prev ? Math.round(((b.orders - b.prev) / b.prev) * 100) : null,
        }))
        .sort((a, b) => b.orders - a.orders),
      busiest_hours: hours.filter((x) => x.orders > 0),
      rising_products: rising,
      new_reviews_7d: snap.reviews.filter((r) => r.moderation_status === "visible" && Date.parse(r.created_at) >= now - w).length,
      new_posts_7d: snap.ugc_posts.filter((p) => p.moderation_status === "visible" && Date.parse(p.created_at) >= now - w).length,
    };
  }
}
