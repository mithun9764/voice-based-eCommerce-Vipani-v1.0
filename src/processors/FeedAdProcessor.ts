/**
 * FeedAdProcessor — the Product-as-Ad engine.
 *
 *  - Only consented, completed purchases generate organic proof.
 *  - Exactly one aggregate card per (locality, product, vendor); purchases update it.
 *  - Distinct buyers over the last 7 days; shown only at ≥ 3 buyers; never names a buyer.
 *  - Refunds, cancellations, withdrawn consent, product/vendor ad settings and admin
 *    moderation are all respected.
 *  - Qualified impressions: once per signed-in customer, card and (IST) day.
 *    Estimated value = qualified impressions × CPM ÷ 1000 (illustrative CPM).
 */
import type { Collections, FeedAd, FeedAdView, FeedItem, Order } from "../types";
import { badRequest, forbidden, notFound } from "../utils/errors";
import { DAY_MS, toIst } from "../utils/time";
import { nowIso, requireActor, requireRole, type Actor, type ProcessorContext } from "./context";
import { Hydrator, takeSnapshot } from "./hydrate";
import { computeProof, isAdDisplayable } from "./proof";
import type { VendorProcessor } from "./VendorProcessor";

type ProofDraft = Pick<Collections, "orders" | "products" | "feed_ads" | "vendors">;

export interface AdUpdate {
  product_id: string;
  ad_id: string | null;
  buyer_count_7d: number;
  is_eligible: boolean;
  became_visible: boolean;
}

export class FeedAdProcessor {
  constructor(private ctx: ProcessorContext, private vendors: VendorProcessor) {}

  /* ------------------------------------------------------- proof maintenance */

  /**
   * Recompute (and create if needed) the single aggregate card for a product, on a
   * transaction draft. Never creates a second card for the same product & vendor.
   */
  applyProofOnDraft(d: ProofDraft, productId: string, opts: { allowCreate: boolean }): AdUpdate | null {
    const product = d.products.find((p) => p.id === productId);
    if (!product) return null;
    const now = this.ctx.clock();
    const proof = computeProof(d.orders, product.id, product.vendor_id, now, this.ctx.settings);
    let ad = d.feed_ads.find((a) => a.product_id === product.id && a.vendor_id === product.vendor_id && a.locality_id === this.ctx.settings.localityId);
    const wasEligible = ad?.is_eligible ?? false;
    if (!ad) {
      if (!opts.allowCreate || proof.buyerCount === 0 || !product.allow_auto_ads) {
        return { product_id: productId, ad_id: null, buyer_count_7d: proof.buyerCount, is_eligible: false, became_visible: false };
      }
      const at = now.toISOString();
      ad = {
        id: nextAdId(d.feed_ads), locality_id: this.ctx.settings.localityId, product_id: product.id, vendor_id: product.vendor_id,
        ad_type: "organic_purchase_proof", buyer_count_7d: 0, is_eligible: false, moderation_status: "active",
        moderation_note: null, qualified_impressions: 0, source_order_ids: [], impression_keys: [], created_at: at, updated_at: at,
      };
      d.feed_ads.push(ad);
    }
    const changed = ad.buyer_count_7d !== proof.buyerCount || ad.is_eligible !== proof.eligible ||
      ad.source_order_ids.join() !== proof.orderIds.join();
    ad.buyer_count_7d = proof.buyerCount;
    ad.is_eligible = proof.eligible;
    ad.source_order_ids = proof.orderIds;
    if (changed) ad.updated_at = now.toISOString();
    const vendor = d.vendors.find((v) => v.id === product.vendor_id);
    return {
      product_id: productId, ad_id: ad.id, buyer_count_7d: proof.buyerCount, is_eligible: proof.eligible,
      became_visible: !wasEligible && proof.eligible && isAdDisplayable(ad, product, vendor),
    };
  }

  /** Called by OrderProcessor inside the order transaction. */
  createAutoPurchaseAd(d: ProofDraft, order: Order): AdUpdate | null {
    const product = d.products.find((p) => p.id === order.product_id);
    if (!product) return null;
    // Only an explicitly consented purchase of an ad-enabled product may *create* a card.
    return this.applyProofOnDraft(d, order.product_id, { allowCreate: order.share_to_feed && product.allow_auto_ads });
  }

  async recomputePurchaseProof(productId: string): Promise<AdUpdate | null> {
    return this.ctx.store.transaction(["orders", "products", "feed_ads", "vendors"], (d) =>
      this.applyProofOnDraft(d, productId, { allowCreate: true }),
    );
  }

  /** Recompute every card (e.g. after reset or as a daily job to age out the 7-day window). */
  async recomputeAll(): Promise<number> {
    return this.ctx.store.transaction(["orders", "products", "feed_ads", "vendors"], (d) => {
      const ids = new Set(d.orders.map((o) => o.product_id));
      for (const a of d.feed_ads) ids.add(a.product_id);
      for (const id of ids) this.applyProofOnDraft(d, id, { allowCreate: true });
      return ids.size;
    });
  }

  /** Withdraw purchase-sharing consent for one order or all of a user's orders. */
  async withdrawPurchaseConsent(userId: string, orderId: string | "all"): Promise<{ orders_updated: number }> {
    return this.ctx.store.transaction(["orders", "products", "feed_ads", "vendors"], (d) => {
      const targets = d.orders.filter((o) => o.user_id === userId && (orderId === "all" || o.id === orderId));
      if (orderId !== "all" && !targets.length) throw notFound("Order");
      const touched = new Set<string>();
      let n = 0;
      for (const o of targets) {
        if (o.share_to_feed) { o.share_to_feed = false; o.updated_at = nowIso(this.ctx); n++; touched.add(o.product_id); }
      }
      for (const pid of touched) this.applyProofOnDraft(d, pid, { allowCreate: false });
      return { orders_updated: n };
    });
  }

  /* ------------------------------------------------------------------- feed */

  /** Community feed: visible posts plus displayable organic cards, newest activity first. */
  listLocalityFeed(opts: { limit?: number; filter?: "all" | "posts" | "ads" | "videos" } = {}): FeedItem[] {
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    const loc = this.ctx.store.findById("localities", this.ctx.settings.localityId)?.name ?? "your locality";
    const filter = opts.filter ?? "all";
    const items: FeedItem[] = [];
    if (filter !== "ads") {
      for (const p of snap.ugc_posts) {
        if (p.moderation_status !== "visible" || p.locality_id !== this.ctx.settings.localityId) continue;
        if (filter === "videos" && p.media_type !== "video") continue;
        items.push({ kind: "ugc", at: p.created_at, post: h.post(p) });
      }
    }
    if (filter === "all" || filter === "ads") {
      for (const a of snap.feed_ads) {
        if (!isAdDisplayable(a, h.product(a.product_id), h.vendor(a.vendor_id))) continue;
        items.push({ kind: "ad", at: a.updated_at, ad: h.ad(a, loc) });
      }
    }
    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, opts.limit ?? 100);
  }

  listDisplayableAds(limit = 20): FeedAdView[] {
    return this.listLocalityFeed({ filter: "ads", limit }).flatMap((i) => (i.kind === "ad" ? [i.ad] : []));
  }

  /* ------------------------------------------------------------ impressions */

  async recordImpression(actor: Actor | null, adId: string): Promise<{ counted: boolean; reason?: string; qualified_impressions: number }> {
    const a = requireActor(actor);
    if (a.role !== "customer") return { counted: false, reason: "Only signed-in customers generate qualified impressions.", qualified_impressions: 0 };
    return this.ctx.store.transaction(["feed_ads", "vendors", "products"], (d) => {
      const ad = d.feed_ads.find((x) => x.id === adId);
      if (!ad) throw notFound("Card");
      const product = d.products.find((p) => p.id === ad.product_id);
      const vendor = d.vendors.find((v) => v.id === ad.vendor_id);
      if (!isAdDisplayable(ad, product, vendor)) return { counted: false, reason: "Card is not currently displayable.", qualified_impressions: ad.qualified_impressions };
      const today = toIst(this.ctx.clock()).ymd;
      const key = `${a.id}:${ad.id}:${today}`;
      if (ad.impression_keys.includes(key)) return { counted: false, reason: "Already counted today.", qualified_impressions: ad.qualified_impressions };
      // Keep dedupe keys bounded: anything older than 2 days can never collide again.
      const cutoff = toIst(new Date(this.ctx.clock().getTime() - 2 * DAY_MS)).ymd;
      ad.impression_keys = ad.impression_keys.filter((k) => k.slice(-10) >= cutoff);
      ad.impression_keys.push(key);
      ad.qualified_impressions += 1;
      this.vendors.addAdSavings(vendor!, d.feed_ads);
      vendor!.updated_at = nowIso(this.ctx);
      return { counted: true, qualified_impressions: ad.qualified_impressions };
    });
  }

  /* ------------------------------------------------------------- moderation */

  async moderateAd(actor: Actor | null, adId: string, status: unknown, note?: unknown): Promise<FeedAd> {
    requireRole(actor, "admin");
    if (status !== "active" && status !== "blocked") throw badRequest("Status must be active or blocked.");
    return this.ctx.store.transaction(["feed_ads"], (d) => {
      const ad = d.feed_ads.find((x) => x.id === adId);
      if (!ad) throw notFound("Card");
      ad.moderation_status = status;
      ad.moderation_note = typeof note === "string" && note.trim() ? note.trim().slice(0, 300) : null;
      ad.updated_at = nowIso(this.ctx);
      return ad;
    });
  }

  /** Admin view of every card, including blocked and below-threshold ones. */
  listAllAds(actor: Actor | null) {
    requireRole(actor, "admin");
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    return snap.feed_ads
      .map((a) => ({
        ...a,
        impression_keys: [],
        impression_key_count: a.impression_keys.length,
        product_name: h.product(a.product_id)?.name ?? "(deleted)",
        vendor_name: h.vendor(a.vendor_id)?.name ?? "(deleted)",
        displayable: isAdDisplayable(a, h.product(a.product_id), h.vendor(a.vendor_id)),
      }))
      .sort((x, y) => y.updated_at.localeCompare(x.updated_at));
  }

  assertNotAdmin(actor: Actor) {
    if (actor.role === "admin") throw forbidden();
  }
}

/** Short, sequential card ids ("ad_104") so admins can say them out loud. */
export function nextAdId(ads: FeedAd[]): string {
  const max = ads.reduce((m, a) => Math.max(m, Number(/^ad_(\d+)$/.exec(a.id)?.[1] ?? 0)), 100);
  return `ad_${max + 1}`;
}
