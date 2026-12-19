/**
 * ProductProcessor — vendor catalogue management and customer discovery.
 * Product details hydrate vendor info, stock, verified reviews, tagged
 * shoppable posts and anonymous, thresholded local purchase statistics.
 */
import type { Order, Product, ProductCardView, ProductDetailView, User } from "../types";
import { CATEGORIES } from "../utils/catalog";
import { badRequest, forbidden, notFound } from "../utils/errors";
import { newId } from "../utils/ids";
import { DAY_MS } from "../utils/time";
import { nowIso, requireRole, type Actor, type ProcessorContext } from "./context";
import { Hydrator, takeSnapshot } from "./hydrate";
import { computeProof, isActivePurchase } from "./proof";
import { int, isSafeMediaUrl, str, stringList } from "./validation";

export interface ProductInput {
  name?: unknown; description?: unknown; category?: unknown; tags?: unknown; use_cases?: unknown;
  price_inr?: unknown; mrp_inr?: unknown; stock?: unknown; unit?: unknown; image_url?: unknown;
  allow_auto_ads?: unknown; is_visible?: unknown;
}

export interface SearchQuery {
  q?: string;
  category?: string;
  min_price_inr?: number;
  max_price_inr?: number;
  tags?: string[];
  vendor_id?: string;
  in_stock?: boolean;
  use_case?: string;
  sort_by?: "relevance" | "local_popularity" | "price_asc" | "price_desc" | "rating" | "newest";
  limit?: number;
}

const BUDGET_CAP: Record<NonNullable<User["budget_band"]>, number> = { budget: 500, mid: 1500, premium: Infinity };

export class ProductProcessor {
  constructor(private ctx: ProcessorContext) {}

  /* ---------------------------------------------------------- vendor CRUD */

  async createProduct(actor: Actor, input: ProductInput): Promise<Product> {
    const a = requireRole(actor, "vendor");
    const fields = this.parseInput(input, true);
    return this.ctx.store.transaction(["products", "vendors"], (d) => {
      const vendor = d.vendors.find((v) => v.owner_user_id === a.id);
      if (!vendor) throw forbidden("Register your shop first.");
      if (vendor.approval_status !== "approved") throw forbidden("Your shop must be approved by an admin before you can publish products.");
      const at = nowIso(this.ctx);
      const product: Product = {
        id: newId("prd"), vendor_id: vendor.id, locality_id: this.ctx.settings.localityId,
        name: fields.name!, description: fields.description ?? "", category: fields.category!, tags: fields.tags ?? [],
        use_cases: fields.use_cases ?? [], price_inr: fields.price_inr!, mrp_inr: fields.mrp_inr ?? fields.price_inr!,
        stock: fields.stock ?? 0, unit: fields.unit || "1 unit", image_url: fields.image_url ?? null,
        allow_auto_ads: fields.allow_auto_ads ?? true, is_visible: fields.is_visible ?? true, is_demo: false,
        created_at: at, updated_at: at,
      };
      if (product.mrp_inr < product.price_inr) throw badRequest("MRP cannot be lower than the selling price.");
      d.products.push(product);
      return product;
    });
  }

  /** Vendors edit their own products. Admins may only change visibility (moderation). */
  async updateProduct(actor: Actor, productId: string, input: ProductInput): Promise<Product> {
    const a = requireRole(actor, "vendor", "admin");
    const fields = a.role === "admin" ? this.parseAdminInput(input) : this.parseInput(input, false);
    return this.ctx.store.transaction(["products", "vendors"], (d) => {
      const p = d.products.find((x) => x.id === productId);
      if (!p) throw notFound("Product");
      if (a.role === "vendor") {
        const vendor = d.vendors.find((v) => v.id === p.vendor_id);
        if (!vendor || vendor.owner_user_id !== a.id) throw forbidden("You can only edit your own products.");
        if (vendor.approval_status !== "approved") throw forbidden("Your shop must be approved to publish product changes.");
      }
      Object.assign(p, Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)));
      if (p.mrp_inr < p.price_inr) throw badRequest("MRP cannot be lower than the selling price.");
      p.updated_at = nowIso(this.ctx);
      return p;
    });
  }

  listVendorProducts(actor: Actor, vendorId: string): ProductCardView[] {
    const a = requireRole(actor, "vendor", "admin");
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    const v = h.vendor(vendorId);
    if (!v) throw notFound("Shop");
    if (a.role === "vendor" && v.owner_user_id !== a.id) throw forbidden();
    return snap.products.filter((p) => p.vendor_id === vendorId).map((p) => h.productCard(p));
  }

  listAllProducts(actor: Actor): ProductCardView[] {
    requireRole(actor, "admin");
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    return snap.products.map((p) => h.productCard(p));
  }

  /* -------------------------------------------------------------- discovery */

  searchProducts(query: SearchQuery): ProductCardView[] {
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    const terms = (query.q ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 1);
    const tags = (query.tags ?? []).map((t) => t.toLowerCase());
    const popularity = this.popularity(snap.orders);

    const scored = snap.products
      .filter((p) => h.isProductPublic(p))
      .filter((p) => !query.category || p.category.toLowerCase() === query.category.toLowerCase())
      .filter((p) => query.max_price_inr === undefined || p.price_inr <= query.max_price_inr)
      .filter((p) => query.min_price_inr === undefined || p.price_inr >= query.min_price_inr)
      .filter((p) => !query.vendor_id || p.vendor_id === query.vendor_id)
      .filter((p) => !query.in_stock || p.stock > 0)
      .filter((p) => !query.use_case || p.use_cases.includes(query.use_case.toLowerCase()))
      .filter((p) => !tags.length || tags.some((t) => p.tags.includes(t)))
      .map((p) => {
        const hay = `${p.name} ${p.description} ${p.category} ${p.tags.join(" ")} ${h.vendor(p.vendor_id)?.name ?? ""}`.toLowerCase();
        const name = p.name.toLowerCase();
        const score = terms.reduce((s, t) => s + (name.includes(t) ? 3 : hay.includes(t) ? 1 : 0), 0);
        return { p, score };
      })
      .filter((x) => !terms.length || x.score > 0);

    const sort = query.sort_by ?? (terms.length ? "relevance" : "local_popularity");
    scored.sort((a, b) => {
      switch (sort) {
        case "price_asc": return a.p.price_inr - b.p.price_inr;
        case "price_desc": return b.p.price_inr - a.p.price_inr;
        case "rating": return (h.rating(b.p.id).avg ?? 0) - (h.rating(a.p.id).avg ?? 0);
        case "newest": return b.p.created_at.localeCompare(a.p.created_at);
        case "local_popularity": return (popularity.get(b.p.id) ?? 0) - (popularity.get(a.p.id) ?? 0) || b.score - a.score;
        default: return b.score - a.score || (popularity.get(b.p.id) ?? 0) - (popularity.get(a.p.id) ?? 0);
      }
    });
    return scored.slice(0, query.limit ?? 60).map((x) => h.productCard(x.p));
  }

  getProductDetail(productId: string, viewer?: Actor | null): ProductDetailView {
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    const p = h.product(productId);
    const isOwner = viewer?.role === "vendor" && p && h.vendor(p.vendor_id)?.owner_user_id === viewer.id;
    if (!p || (!h.isProductPublic(p) && !isOwner && viewer?.role !== "admin")) throw notFound("Product");
    const now = this.ctx.clock();
    const proof = computeProof(snap.orders, p.id, p.vendor_id, now, this.ctx.settings);
    const since30 = now.getTime() - 30 * DAY_MS;
    const units30 = snap.orders
      .filter((o) => o.product_id === p.id && isActivePurchase(o) && Date.parse(o.created_at) >= since30)
      .reduce((s, o) => s + o.qty, 0);
    const reviewedOrders = new Set(snap.reviews.map((r) => r.order_id));
    return {
      ...h.productCard(p),
      reviews: snap.reviews
        .filter((r) => r.product_id === p.id && r.moderation_status === "visible")
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((r) => h.review(r)),
      ugc: snap.ugc_posts
        .filter((u) => u.moderation_status === "visible" && u.tagged_product_ids.includes(p.id))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((u) => h.post(u)),
      purchase_stats: {
        local_buyers_7d: proof.eligible ? proof.buyerCount : 0,
        shown: proof.eligible,
        threshold: this.ctx.settings.proofThreshold,
        // Aggregate unit volume is only shown once the buyer threshold is met (k-anonymity).
        total_units_30d: proof.eligible ? units30 : null,
      },
      can_review_order_ids: viewer
        ? snap.orders
            .filter((o) => o.user_id === viewer.id && o.product_id === p.id && isActivePurchase(o) && !reviewedOrders.has(o.id))
            .map((o) => o.id)
        : [],
    };
  }

  /** Personal recommendations from interests, past purchases and (opt-in) People Like Me. */
  getRecommendations(user: User, limit = 8): Array<ProductCardView & { reason: string }> {
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    const myOrders = snap.orders.filter((o) => o.user_id === user.id && isActivePurchase(o));
    const boughtIds = new Set(myOrders.map((o) => o.product_id));
    const myCats = new Set(myOrders.map((o) => h.product(o.product_id)?.category).filter(Boolean) as string[]);
    const interestWords = user.interests.join(" ").toLowerCase();
    const cap = user.budget_band ? BUDGET_CAP[user.budget_band] : Infinity;

    // People Like Me: anonymous co-purchase signal from neighbours sharing ≥1 interest (opt-in only).
    const peers = user.privacy.allow_people_like_me
      ? new Set(snap.users.filter((u) => u.id !== user.id && u.privacy.allow_people_like_me && u.interests.some((i) => user.interests.includes(i))).map((u) => u.id))
      : new Set<string>();
    const peerCount = new Map<string, Set<string>>();
    for (const o of snap.orders) {
      if (!peers.has(o.user_id) || !isActivePurchase(o)) continue;
      if (!peerCount.has(o.product_id)) peerCount.set(o.product_id, new Set());
      peerCount.get(o.product_id)!.add(o.user_id);
    }
    const pop = this.popularity(snap.orders);

    return snap.products
      .filter((p) => h.isProductPublic(p) && p.stock > 0 && !boughtIds.has(p.id) && p.price_inr <= cap)
      .map((p) => {
        const peerN = peerCount.get(p.id)?.size ?? 0;
        const interestHit = p.tags.some((t) => interestWords.includes(t)) || p.use_cases.some((u) => interestWords.includes(u)) ||
          interestWords.includes(p.category.split(" ")[0].toLowerCase());
        const score = (peerN >= 2 ? 4 + peerN : 0) + (interestHit ? 3 : 0) + (myCats.has(p.category) ? 2 : 0) + (pop.get(p.id) ?? 0) * 0.3;
        const reason = peerN >= 2 ? "Popular with neighbours who share your interests"
          : interestHit ? "Matches your interests"
          : myCats.has(p.category) ? `Because you shop ${p.category}`
          : "Popular in Sector 2";
        return { card: h.productCard(p), score, reason };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((x) => ({ ...x.card, reason: x.reason }));
  }

  /** Trending = most distinct buyers among recent active (completed, not cancelled/refunded) purchases. */
  getTrendingProducts(limit = 8, category?: string): ProductCardView[] {
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    const pop = this.popularity(snap.orders);
    return [...pop.entries()]
      .map(([id, score]) => ({ p: h.product(id), score }))
      .filter((x): x is { p: Product; score: number } => h.isProductPublic(x.p))
      .filter((x) => !category || x.p.category.toLowerCase() === category.toLowerCase())
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((x) => h.productCard(x.p));
  }

  checkAvailability(productId: string, qty: number): { available: boolean; stock: number; reason?: string } {
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    const p = h.product(productId);
    if (!h.isProductPublic(p)) return { available: false, stock: 0, reason: "This product is not currently available." };
    if (!Number.isInteger(qty) || qty < 1 || qty > this.ctx.settings.maxQtyPerOrder) {
      return { available: false, stock: p.stock, reason: `Quantity must be between 1 and ${this.ctx.settings.maxQtyPerOrder}.` };
    }
    if (p.stock < qty) return { available: false, stock: p.stock, reason: p.stock === 0 ? "Out of stock." : `Only ${p.stock} left in stock.` };
    return { available: true, stock: p.stock };
  }

  /* ---------------------------------------------------------------- helpers */

  /** Distinct active buyers in the last 7 days, with a small unit-volume tiebreak. */
  private popularity(orders: Order[]): Map<string, number> {
    const since = this.ctx.clock().getTime() - 7 * DAY_MS;
    const buyers = new Map<string, Set<string>>();
    const units = new Map<string, number>();
    for (const o of orders) {
      if (!isActivePurchase(o) || Date.parse(o.created_at) < since) continue;
      if (!buyers.has(o.product_id)) buyers.set(o.product_id, new Set());
      buyers.get(o.product_id)!.add(o.user_id);
      units.set(o.product_id, (units.get(o.product_id) ?? 0) + o.qty);
    }
    return new Map([...buyers.entries()].map(([id, s]) => [id, s.size + (units.get(id) ?? 0) * 0.01]));
  }

  private parseInput(input: ProductInput, requireAll: boolean): Partial<Product> {
    const out: Partial<Product> = {};
    const has = (k: keyof ProductInput) => requireAll || input[k] !== undefined;
    if (has("name")) out.name = str(input.name, "Product name", { min: 3, max: 80 });
    if (input.description !== undefined) out.description = str(input.description, "Description", { min: 0, max: 600, optional: true });
    if (has("category")) {
      if (!CATEGORIES.includes(input.category as never)) throw badRequest(`Category must be one of: ${CATEGORIES.join(", ")}.`);
      out.category = input.category as string;
    }
    if (input.tags !== undefined) out.tags = stringList(input.tags, "tags", 10, 30);
    if (input.use_cases !== undefined) out.use_cases = stringList(input.use_cases, "use cases", 8, 40);
    if (has("price_inr")) out.price_inr = int(input.price_inr, "Price (₹)", { min: 1, max: 500000 });
    if (input.mrp_inr !== undefined && input.mrp_inr !== "") out.mrp_inr = int(input.mrp_inr, "MRP (₹)", { min: 1, max: 500000 });
    if (input.stock !== undefined) out.stock = int(input.stock, "Stock", { min: 0, max: 100000 });
    if (input.unit !== undefined) out.unit = str(input.unit, "Unit", { min: 0, max: 30, optional: true });
    if (input.image_url !== undefined) {
      if (input.image_url === null || input.image_url === "") out.image_url = null;
      else if (!isSafeMediaUrl(input.image_url, "image")) throw badRequest("Product image must be an uploaded image or an https URL.");
      else out.image_url = input.image_url as string;
    }
    if (input.allow_auto_ads !== undefined) {
      if (typeof input.allow_auto_ads !== "boolean") throw badRequest("allow_auto_ads must be true or false.");
      out.allow_auto_ads = input.allow_auto_ads;
    }
    if (input.is_visible !== undefined) {
      if (typeof input.is_visible !== "boolean") throw badRequest("is_visible must be true or false.");
      out.is_visible = input.is_visible;
    }
    return out;
  }

  private parseAdminInput(input: ProductInput): Partial<Product> {
    const keys = Object.keys(input).filter((k) => (input as Record<string, unknown>)[k] !== undefined);
    if (keys.some((k) => k !== "is_visible")) throw forbidden("Admins can only change product visibility.");
    if (typeof input.is_visible !== "boolean") throw badRequest("is_visible must be true or false.");
    return { is_visible: input.is_visible };
  }
}
