/**
 * Read-side helpers that turn raw records into API view models. A Snapshot is a
 * single consistent read of the collections a view needs, so list endpoints do
 * not re-read files per item.
 */
import type {
  Collections, FeedAd, FeedAdView, Product, ProductCardView, Review, ReviewView, UgcPost, UgcPostView, User, Vendor, VendorSummary,
} from "../types";
import type { ProcessorContext } from "./context";
import { isOpenAt } from "../utils/time";
import { publicBuyerCount } from "./proof";

export type Snapshot = Pick<Collections, "users" | "vendors" | "products" | "orders" | "reviews" | "ugc_posts" | "feed_ads">;

export function takeSnapshot(ctx: ProcessorContext): Snapshot {
  const s = ctx.store;
  return {
    users: s.read("users"), vendors: s.read("vendors"), products: s.read("products"), orders: s.read("orders"),
    reviews: s.read("reviews"), ugc_posts: s.read("ugc_posts"), feed_ads: s.read("feed_ads"),
  };
}

export class Hydrator {
  private vendorById: Map<string, Vendor>;
  private productById: Map<string, Product>;
  private userById: Map<string, User>;
  private ratingByProduct = new Map<string, { sum: number; n: number }>();

  constructor(public snap: Snapshot, private ctx: ProcessorContext) {
    this.vendorById = new Map(snap.vendors.map((v) => [v.id, v]));
    this.productById = new Map(snap.products.map((p) => [p.id, p]));
    this.userById = new Map(snap.users.map((u) => [u.id, u]));
    for (const r of snap.reviews) {
      if (r.moderation_status !== "visible") continue;
      const agg = this.ratingByProduct.get(r.product_id) ?? { sum: 0, n: 0 };
      agg.sum += r.rating;
      agg.n += 1;
      this.ratingByProduct.set(r.product_id, agg);
    }
  }

  vendor(id: string) { return this.vendorById.get(id); }
  product(id: string) { return this.productById.get(id); }
  user(id: string) { return this.userById.get(id); }

  /** Customer-facing visibility: product visible and its vendor approved + visible. */
  isProductPublic(p: Product | undefined): p is Product {
    if (!p || !p.is_visible || p.locality_id !== this.ctx.settings.localityId) return false;
    const v = this.vendorById.get(p.vendor_id);
    return Boolean(v && v.approval_status === "approved" && v.is_visible);
  }

  vendorSummary(v: Vendor): VendorSummary {
    return {
      id: v.id, name: v.name, category: v.category, image_url: v.image_url, address: v.address,
      opening_hours: v.opening_hours, is_open_now: isOpenAt(v.opening_hours, this.ctx.clock()),
    };
  }

  rating(productId: string): { avg: number | null; count: number } {
    const agg = this.ratingByProduct.get(productId);
    return agg ? { avg: Math.round((agg.sum / agg.n) * 10) / 10, count: agg.n } : { avg: null, count: 0 };
  }

  productCard(p: Product): ProductCardView {
    const vendor = this.vendorById.get(p.vendor_id)!;
    const r = this.rating(p.id);
    return {
      ...p,
      vendor: this.vendorSummary(vendor),
      avg_rating: r.avg,
      review_count: r.count,
      local_buyers_7d: publicBuyerCount(this.snap.orders, p, this.ctx.clock(), this.ctx.settings) ?? 0,
    };
  }

  authorName(userId: string, showName: boolean): string {
    const u = this.userById.get(userId);
    if (!u || !showName) return "A neighbour in Sector 2";
    return u.name.split(" ")[0];
  }

  review(r: Review): ReviewView {
    const u = this.userById.get(r.user_id);
    // Reviews are verified purchases; first name only, never email or order details.
    return { ...r, author_name: u ? `${u.name.split(" ")[0]}${u.name.includes(" ") ? ` ${u.name.split(" ").slice(-1)[0][0]}.` : ""}` : "Verified buyer" };
  }

  post(p: UgcPost): UgcPostView {
    const u = this.userById.get(p.user_id);
    return {
      ...p,
      author_name: this.authorName(p.user_id, p.show_author_name),
      author_avatar: p.show_author_name ? u?.avatar_url ?? null : null,
      products: p.tagged_product_ids
        .map((id) => this.productById.get(id))
        .filter((x): x is Product => this.isProductPublic(x))
        .map((x) => ({
          id: x.id, name: x.name, price_inr: x.price_inr, image_url: x.image_url, stock: x.stock,
          vendor_name: this.vendorById.get(x.vendor_id)?.name ?? "",
        })),
    };
  }

  ad(a: FeedAd, localityName: string): FeedAdView {
    const product = this.productById.get(a.product_id)!;
    const ugcCount = this.snap.ugc_posts.filter(
      (u) => u.moderation_status === "visible" && u.tagged_product_ids.includes(a.product_id),
    ).length;
    return {
      ...a,
      impression_keys: [],
      product: this.productCard(product),
      headline: `Trending in ${localityName}`,
      body: `${a.buyer_count_7d} neighbours purchased this product in the last ${this.ctx.settings.proofWindowDays} days.`,
      ugc_count: ugcCount,
    };
  }
}
