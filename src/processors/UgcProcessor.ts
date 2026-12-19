/**
 * UgcProcessor — shoppable community posts (photo, short video or text) with
 * product tags. Tags must reference live products; a post is marked as a
 * verified purchase only when the author has an active order for a tagged product.
 */
import type { UgcMediaType, UgcPost, UgcPostView } from "../types";
import { badRequest, forbidden, notFound } from "../utils/errors";
import { newId } from "../utils/ids";
import { nowIso, requireActor, requireRole, type Actor, type ProcessorContext } from "./context";
import { Hydrator, takeSnapshot } from "./hydrate";
import { isActivePurchase } from "./proof";
import { isSafeMediaUrl, str } from "./validation";

export interface UgcInput {
  media_type?: unknown; media_url?: unknown; caption?: unknown; tagged_product_ids?: unknown; order_id?: unknown;
}

export class UgcProcessor {
  constructor(private ctx: ProcessorContext) {}

  /** Validate product tags: 1–5 ids, each a live product from an approved shop. */
  validateShopTags(ids: unknown): { product_ids: string[]; vendor_ids: string[] } {
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 5) throw badRequest("Tag between 1 and 5 products from Sector 2 shops.");
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    const product_ids = [...new Set(ids)].map((id) => {
      if (typeof id !== "string") throw badRequest("Invalid product tag.");
      const p = h.product(id);
      if (!h.isProductPublic(p)) throw badRequest("One of the tagged products is not available in Sector 2.");
      return p.id;
    });
    const vendor_ids = [...new Set(product_ids.map((id) => h.product(id)!.vendor_id))];
    return { product_ids, vendor_ids };
  }

  async createUgcPost(actor: Actor, input: UgcInput): Promise<UgcPost> {
    const a = requireRole(actor, "customer");
    const mediaType = (input.media_type ?? "photo") as UgcMediaType;
    if (!["photo", "video", "text"].includes(mediaType)) throw badRequest("media_type must be photo, video or text.");
    let mediaUrl: string | null = null;
    if (mediaType !== "text") {
      if (!isSafeMediaUrl(input.media_url, mediaType === "video" ? "video" : "image")) {
        throw badRequest(`Upload a ${mediaType} or provide an https URL.`);
      }
      mediaUrl = input.media_url as string;
    }
    const caption = str(input.caption, "Caption", { min: 3, max: 500 });
    const tags = this.validateShopTags(input.tagged_product_ids);

    return this.ctx.store.transaction(["ugc_posts", "users", "orders"], (d) => {
      const user = d.users.find((u) => u.id === a.id);
      if (!user || !user.onboarding_complete) throw forbidden("Complete onboarding before posting.");
      const myOrders = d.orders.filter((o) => o.user_id === a.id && isActivePurchase(o) && tags.product_ids.includes(o.product_id));
      let orderId: string | null = null;
      if (input.order_id !== undefined && input.order_id !== null) {
        const o = myOrders.find((x) => x.id === input.order_id);
        if (!o) throw badRequest("That order does not match a tagged product you purchased.");
        orderId = o.id;
      }
      const at = nowIso(this.ctx);
      const post: UgcPost = {
        id: newId("ugc"), user_id: a.id, locality_id: this.ctx.settings.localityId, media_type: mediaType, media_url: mediaUrl,
        caption, tagged_product_ids: tags.product_ids, tagged_vendor_ids: tags.vendor_ids, order_id: orderId ?? myOrders[0]?.id ?? null,
        is_verified_purchase: myOrders.length > 0, show_author_name: user.privacy.show_name_on_posts,
        moderation_status: "visible", is_demo: false, created_at: at, updated_at: at,
      };
      d.ugc_posts.push(post);
      return post;
    });
  }

  listLocalityFeed(opts: { media?: UgcMediaType } = {}): UgcPostView[] {
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    return snap.ugc_posts
      .filter((p) => p.moderation_status === "visible" && p.locality_id === this.ctx.settings.localityId && (!opts.media || p.media_type === opts.media))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((p) => h.post(p));
  }

  getPostsByProduct(productId: string): UgcPostView[] {
    return this.listLocalityFeed().filter((p) => p.tagged_product_ids.includes(productId));
  }

  listMine(actor: Actor): UgcPostView[] {
    const a = requireActor(actor);
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    return snap.ugc_posts.filter((p) => p.user_id === a.id).map((p) => h.post(p));
  }

  async deletePost(actor: Actor, postId: string): Promise<void> {
    const a = requireActor(actor);
    await this.ctx.store.transaction(["ugc_posts"], (d) => {
      const i = d.ugc_posts.findIndex((p) => p.id === postId);
      if (i < 0 || (d.ugc_posts[i].user_id !== a.id && a.role !== "admin")) throw notFound("Post");
      d.ugc_posts.splice(i, 1);
    });
  }

  listAll(actor: Actor): UgcPostView[] {
    requireRole(actor, "admin");
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    return snap.ugc_posts.sort((a, b) => b.created_at.localeCompare(a.created_at)).map((p) => h.post(p));
  }

  async moderatePost(actor: Actor, postId: string, status: unknown): Promise<UgcPost> {
    requireRole(actor, "admin");
    if (status !== "visible" && status !== "hidden") throw badRequest("Status must be visible or hidden.");
    return this.ctx.store.transaction(["ugc_posts"], (d) => {
      const p = d.ugc_posts.find((x) => x.id === postId);
      if (!p) throw notFound("Post");
      p.moderation_status = status;
      p.updated_at = nowIso(this.ctx);
      return p;
    });
  }
}
