/**
 * NotificationProcessor — live "order-as-ad" notifications for HSR Layout Sector 2.
 *
 * Every completed order whose buyer ticked "share with neighbours" (share_to_feed)
 * creates ONE notification addressed to all locality users, inside the same journaled
 * transaction as the order. The buyer is named ("Priya N.") only if they opted in via
 * privacy.show_name_in_proof; otherwise neighbours see "A neighbour in Sector 2".
 *
 * Notifications are filtered at read time against the live order, so a cancellation,
 * refund or withdrawn consent removes them everywhere without rewriting history.
 * Per-user read/click state powers the notification CTR KPI.
 */
import type { Collections, LocalityNotification, NotificationView, Order, User } from "../types";
import { formatInr } from "../utils/catalog";
import { notFound } from "../utils/errors";
import { newId } from "../utils/ids";
import { requireActor, type Actor, type ProcessorContext } from "./context";
import { isActivePurchase } from "./proof";

const MAX_KEEP = 500;
export const MASKED_NAME = "A neighbour in Sector 2";

type Draft = Pick<Collections, "users" | "products" | "vendors" | "notifications">;

/** "Priya Nair" → "Priya N." */
export function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
}

export function displayNameFor(user: Pick<User, "name" | "privacy"> | undefined): string {
  return user?.privacy.show_name_in_proof ? shortName(user.name) : MASKED_NAME;
}

export class NotificationProcessor {
  constructor(private ctx: ProcessorContext) {}

  /** Runs on a transaction draft. Returns the new record, or null when the order isn't shared. */
  createForOrder(d: Draft, order: Order): LocalityNotification | null {
    if (!order.share_to_feed || order.status !== "completed_demo") return null;
    const product = d.products.find((p) => p.id === order.product_id);
    const vendor = d.vendors.find((v) => v.id === order.vendor_id);
    if (!product || !vendor) return null;
    const buyer = displayNameFor(d.users.find((u) => u.id === order.user_id));
    const n: LocalityNotification = {
      id: newId("notif"),
      recipient_user_id: "all_locality_users",
      locality_id: this.ctx.settings.localityId,
      type: "order_product_ad",
      order_id: order.id,
      product_id: product.id,
      vendor_id: vendor.id,
      buyer_display_name: buyer,
      product_title: product.name,
      product_image_url: product.image_url,
      price_inr: order.unit_price_inr,
      message: `${buyer} just bought ${product.name} (${formatInr(order.unit_price_inr)}) from ${vendor.name}!`,
      read_by_user_ids: [],
      clicked_by_user_ids: [],
      created_at: order.created_at,
    };
    d.notifications.push(n);
    if (d.notifications.length > MAX_KEEP) d.notifications.splice(0, d.notifications.length - MAX_KEEP);
    return n;
  }

  /** Notifications that are still backed by an active, consented order. */
  live(): LocalityNotification[] {
    const orders = new Map(this.ctx.store.read("orders").map((o) => [o.id, o]));
    return this.ctx.store.read("notifications").filter((n) => {
      const o = orders.get(n.order_id);
      return n.locality_id === this.ctx.settings.localityId && o && isActivePurchase(o) && o.share_to_feed;
    });
  }

  /** What one user sees: newest first, excluding their own purchases. */
  listForUser(actor: Actor | null, opts: { limit?: number; since?: unknown } = {}): { items: NotificationView[]; unread: number } {
    const a = requireActor(actor);
    const vendors = new Map(this.ctx.store.read("vendors").map((v) => [v.id, v.name]));
    const orders = new Map(this.ctx.store.read("orders").map((o) => [o.id, o]));
    const users = new Map(this.ctx.store.read("users").map((u) => [u.id, u]));
    // Names are re-checked on every read: switching show_name_in_proof off hides it on past alerts too.
    const masked = (n: LocalityNotification) => {
      const buyer = users.get(orders.get(n.order_id)?.user_id ?? "");
      if (n.buyer_display_name === MASKED_NAME || buyer?.privacy.show_name_in_proof) return { name: n.buyer_display_name, message: n.message };
      const message = n.message.startsWith(n.buyer_display_name) ? MASKED_NAME + n.message.slice(n.buyer_display_name.length) : n.message;
      return { name: MASKED_NAME, message };
    };
    const mine = this.live()
      .filter((n) => orders.get(n.order_id)?.user_id !== a.id)
      .sort((x, y) => y.created_at.localeCompare(x.created_at));
    const since = typeof opts.since === "string" && !Number.isNaN(Date.parse(opts.since)) ? opts.since : null;
    const limit = Math.min(Math.max(Number(opts.limit) || 30, 1), 100);
    const items = mine
      .filter((n) => !since || n.created_at > since)
      .slice(0, limit)
      .map((n): NotificationView => ({
        ...((m) => ({ buyer_display_name: m.name, message: m.message }))(masked(n)),
        id: n.id, type: n.type, order_id: n.order_id, product_id: n.product_id, vendor_id: n.vendor_id,
        vendor_name: vendors.get(n.vendor_id) ?? "", product_title: n.product_title,
        product_image_url: n.product_image_url, price_inr: n.price_inr,
        read: n.read_by_user_ids.includes(a.id), clicked: n.clicked_by_user_ids.includes(a.id), created_at: n.created_at,
      }));
    return { items, unread: mine.filter((n) => !n.read_by_user_ids.includes(a.id)).length };
  }

  /** Mark notifications as seen ("all", or a list of ids). Idempotent. */
  async markRead(actor: Actor | null, ids: unknown): Promise<{ updated: number }> {
    const a = requireActor(actor);
    const wanted = ids === "all" ? null : new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string").slice(0, 200) : []);
    if (wanted && !wanted.size) return { updated: 0 };
    const liveIds = new Set(this.live().map((n) => n.id));
    return this.ctx.store.transaction(["notifications"], (d) => {
      let updated = 0;
      for (const n of d.notifications) {
        if (!liveIds.has(n.id) || (wanted && !wanted.has(n.id)) || n.read_by_user_ids.includes(a.id)) continue;
        n.read_by_user_ids.push(a.id);
        updated++;
      }
      return { updated };
    });
  }

  /** Record a click-through (also counts as read). Idempotent per user. */
  async markClicked(actor: Actor | null, id: string): Promise<{ product_id: string }> {
    const a = requireActor(actor);
    if (!this.live().some((n) => n.id === id)) throw notFound("Notification");
    return this.ctx.store.transaction(["notifications"], (d) => {
      const n = d.notifications.find((x) => x.id === id)!;
      if (!n.read_by_user_ids.includes(a.id)) n.read_by_user_ids.push(a.id);
      if (!n.clicked_by_user_ids.includes(a.id)) n.clicked_by_user_ids.push(a.id);
      return { product_id: n.product_id };
    });
  }
}
