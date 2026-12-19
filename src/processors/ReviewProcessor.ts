/**
 * ReviewProcessor — verified-purchase reviews only. One review per order;
 * a later "Then & Now" follow-up can be attached to the same review.
 */
import type { Review, ReviewView } from "../types";
import { badRequest, conflict, forbidden, notFound } from "../utils/errors";
import { newId } from "../utils/ids";
import { nowIso, requireRole, type Actor, type ProcessorContext } from "./context";
import { Hydrator, takeSnapshot } from "./hydrate";
import { isActivePurchase } from "./proof";
import { int, isSafeMediaUrl, str } from "./validation";

export interface ReviewInput { order_id?: unknown; rating?: unknown; text?: unknown; photo_urls?: unknown; recommends?: unknown }

function parsePhotos(v: unknown): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 4) throw badRequest("Add up to 4 photos.");
  for (const u of v) if (!isSafeMediaUrl(u, "image")) throw badRequest("Photos must be uploaded images or https URLs.");
  return v as string[];
}

export class ReviewProcessor {
  constructor(private ctx: ProcessorContext) {}

  async addVerifiedReview(actor: Actor, input: ReviewInput): Promise<Review> {
    const a = requireRole(actor, "customer");
    if (typeof input.order_id !== "string") throw badRequest("order_id is required.");
    const rating = int(input.rating, "Rating", { min: 1, max: 5 });
    const text = str(input.text, "Review", { min: 3, max: 1000 });
    const photos = parsePhotos(input.photo_urls);
    if (input.recommends !== undefined && typeof input.recommends !== "boolean") throw badRequest("recommends must be true or false.");
    return this.ctx.store.transaction(["orders", "reviews"], (d) => {
      const order = d.orders.find((o) => o.id === input.order_id);
      if (!order || order.user_id !== a.id) throw forbidden("You can only review products you purchased.");
      if (!isActivePurchase(order)) throw conflict("Cancelled or refunded orders cannot be reviewed.");
      if (d.reviews.some((r) => r.order_id === order.id)) throw conflict("You have already reviewed this purchase. Edit your review or add a follow-up instead.");
      const at = nowIso(this.ctx);
      const review: Review = {
        id: newId("rev"), order_id: order.id, product_id: order.product_id, vendor_id: order.vendor_id, user_id: a.id,
        rating, text, photo_urls: photos, recommends: input.recommends === true, is_verified_purchase: true,
        follow_up: null, is_illustrative: false, moderation_status: "visible", is_demo: false, created_at: at, updated_at: at,
      };
      d.reviews.push(review);
      return review;
    });
  }

  /** Edit your review, or attach a "Then & Now" follow-up (`follow_up: {rating,text,photo_urls}`). */
  async updateReview(actor: Actor, reviewId: string, input: ReviewInput & { follow_up?: unknown }): Promise<Review> {
    const a = requireRole(actor, "customer");
    return this.ctx.store.transaction(["reviews"], (d) => {
      const r = d.reviews.find((x) => x.id === reviewId);
      if (!r || r.user_id !== a.id) throw notFound("Review");
      if (input.rating !== undefined) r.rating = int(input.rating, "Rating", { min: 1, max: 5 });
      if (input.text !== undefined) r.text = str(input.text, "Review", { min: 3, max: 1000 });
      if (input.photo_urls !== undefined) r.photo_urls = parsePhotos(input.photo_urls);
      if (input.recommends !== undefined) {
        if (typeof input.recommends !== "boolean") throw badRequest("recommends must be true or false.");
        r.recommends = input.recommends;
      }
      if (input.follow_up !== undefined) {
        const f = input.follow_up as { rating?: unknown; text?: unknown; photo_urls?: unknown } | null;
        r.follow_up = f === null ? null : {
          rating: int(f.rating, "Follow-up rating", { min: 1, max: 5 }),
          text: str(f.text, "Follow-up", { min: 3, max: 1000 }),
          photo_urls: parsePhotos(f.photo_urls),
          created_at: nowIso(this.ctx),
        };
      }
      r.updated_at = nowIso(this.ctx);
      return r;
    });
  }

  listByProduct(productId: string): ReviewView[] {
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    return snap.reviews
      .filter((r) => r.product_id === productId && r.moderation_status === "visible")
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((r) => h.review(r));
  }

  listMine(actor: Actor): Review[] {
    const a = requireRole(actor, "customer");
    return this.ctx.store.read("reviews").filter((r) => r.user_id === a.id);
  }

  calculateAverageRating(productId: string): { average: number | null; count: number; distribution: Record<1 | 2 | 3 | 4 | 5, number> } {
    const reviews = this.ctx.store.read("reviews").filter((r) => r.product_id === productId && r.moderation_status === "visible");
    const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<1 | 2 | 3 | 4 | 5, number>;
    for (const r of reviews) distribution[r.rating as 1 | 2 | 3 | 4 | 5] += 1;
    const average = reviews.length ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10 : null;
    return { average, count: reviews.length, distribution };
  }

  listAll(actor: Actor) {
    requireRole(actor, "admin");
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    return snap.reviews
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((r) => ({ ...h.review(r), product_name: h.product(r.product_id)?.name ?? "" }));
  }

  async moderate(actor: Actor, reviewId: string, status: unknown): Promise<Review> {
    requireRole(actor, "admin");
    if (status !== "visible" && status !== "hidden") throw badRequest("Status must be visible or hidden.");
    return this.ctx.store.transaction(["reviews"], (d) => {
      const r = d.reviews.find((x) => x.id === reviewId);
      if (!r) throw notFound("Review");
      r.moderation_status = status;
      r.updated_at = nowIso(this.ctx);
      return r;
    });
  }
}
