/**
 * OrderProcessor — simulated ("completed_demo") checkout. No payment is collected.
 *
 * Every order is created inside ONE journaled transaction spanning products,
 * orders, feed_ads and vendors: stock deduction, the order record and the
 * purchase-proof update either all persist or none do.
 */
import type { Order, OrderChannel, OrderView } from "../types";
import { AppError, badRequest, conflict, forbidden, notFound } from "../utils/errors";
import { newId } from "../utils/ids";
import { nowIso, requireActor, requireRole, type Actor, type ProcessorContext } from "./context";
import type { AdUpdate, FeedAdProcessor } from "./FeedAdProcessor";
import { Hydrator, takeSnapshot } from "./hydrate";
import { isActivePurchase } from "./proof";
import type { NotificationProcessor } from "./NotificationProcessor";

export interface CheckoutItem { product_id: unknown; qty: unknown }
export interface CheckoutOptions {
  channel?: unknown;
  share_to_feed?: unknown;
  confirm?: unknown;
  idempotency_key?: unknown;
}
export interface CheckoutResult {
  orders: Order[];
  duplicate: boolean;
  total_inr: number;
  ad_updates: AdUpdate[];
}

const CHANNELS: OrderChannel[] = ["web", "voice", "reorder"];
const KEY_RE = /^[A-Za-z0-9:_-]{8,100}$/;
const CUSTOMER_CANCEL_WINDOW_MS = 24 * 3600_000;

export class OrderProcessor {
  /** Wired by the container; emits live order-as-ad notifications for shared orders. */
  notifications?: NotificationProcessor;

  constructor(private ctx: ProcessorContext, private feedAds: FeedAdProcessor) {}

  /** Spec signature: one product. Delegates to checkout() so both paths share every rule. */
  async createOrder(
    actor: Actor, productId: string, qty: unknown, channel: unknown, shareToFeed: unknown,
    opts: { confirm?: unknown; idempotency_key?: unknown } = {},
  ): Promise<CheckoutResult> {
    return this.checkout(actor, [{ product_id: productId, qty }], { channel, share_to_feed: shareToFeed, ...opts });
  }

  /** Atomic multi-line checkout (cart). Each line becomes one order record. */
  async checkout(actor: Actor, items: CheckoutItem[], opts: CheckoutOptions): Promise<CheckoutResult> {
    const a = requireRole(actor, "customer");
    if (opts.confirm !== true) throw new AppError(428, "confirmation_required", "Please confirm the purchase before placing the order.");
    if (typeof opts.idempotency_key !== "string" || !KEY_RE.test(opts.idempotency_key)) {
      throw badRequest("A valid idempotency key is required to prevent duplicate orders.");
    }
    const channel = (opts.channel ?? "web") as OrderChannel;
    if (!CHANNELS.includes(channel)) throw badRequest("Invalid order channel.");
    if (typeof opts.share_to_feed !== "boolean") throw badRequest("Choose whether to share this purchase (share_to_feed).");
    if (!Array.isArray(items) || items.length < 1 || items.length > 20) throw badRequest("Your cart must contain 1–20 items.");

    // Merge duplicate lines and validate quantities before touching storage.
    const max = this.ctx.settings.maxQtyPerOrder;
    const lines = new Map<string, number>();
    for (const it of items) {
      if (typeof it?.product_id !== "string") throw badRequest("Each item needs a product_id.");
      const q = it.qty;
      if (typeof q !== "number" || !Number.isInteger(q) || q < 1 || q > max) throw badRequest(`Quantity must be a whole number from 1 to ${max}.`);
      lines.set(it.product_id, (lines.get(it.product_id) ?? 0) + q);
    }
    for (const [, q] of lines) if (q > max) throw badRequest(`You can buy at most ${max} of one product per order.`);

    const baseKey = opts.idempotency_key;
    const shareToFeed = opts.share_to_feed;

    return this.ctx.store.transaction(["users", "products", "vendors", "orders", "feed_ads", "notifications"], (d) => {
      const user = d.users.find((u) => u.id === a.id);
      if (!user || user.role !== "customer" || user.status !== "active") throw forbidden("Only active customer accounts can place orders.");
      if (!user.onboarding_complete || user.locality_id !== this.ctx.settings.localityId) {
        throw forbidden("Complete onboarding for HSR Layout Sector 2 before ordering.");
      }

      // Idempotency: the same key from the same user returns the original orders.
      const keyed = [...lines.keys()].map((pid) => ({ pid, key: `${baseKey}:${pid}` }));
      const existing = keyed.map((k) => d.orders.find((o) => o.user_id === a.id && o.idempotency_key === k.key));
      if (existing.every(Boolean)) {
        const orders = existing as Order[];
        return { orders, duplicate: true, total_inr: orders.reduce((s, o) => s + o.total_inr, 0), ad_updates: [] };
      }
      if (existing.some(Boolean)) throw conflict("This checkout was already partly submitted with a different cart. Refresh and try again.");
      if (d.orders.some((o) => o.user_id === a.id && o.idempotency_key.startsWith(`${baseKey}:`))) {
        throw conflict("This checkout key was already used for a different cart. Refresh and try again.");
      }

      const at = nowIso(this.ctx);
      const created: Order[] = [];
      for (const { pid, key } of keyed) {
        const qty = lines.get(pid)!;
        const product = d.products.find((p) => p.id === pid);
        const vendor = product && d.vendors.find((v) => v.id === product.vendor_id);
        if (!product || !product.is_visible || !vendor || vendor.approval_status !== "approved" || !vendor.is_visible ||
          product.locality_id !== this.ctx.settings.localityId) {
          throw new AppError(422, "unavailable", `${product?.name ?? "A product in your cart"} is no longer available.`);
        }
        if (product.stock < qty) {
          throw new AppError(409, "insufficient_stock",
            product.stock === 0 ? `${product.name} is out of stock.` : `Only ${product.stock} × ${product.name} left in stock.`,
            { product_id: pid, available: product.stock });
        }
        product.stock -= qty;
        product.updated_at = at;
        const order: Order = {
          id: newId("ord"), user_id: a.id, product_id: product.id, vendor_id: vendor.id, locality_id: this.ctx.settings.localityId,
          qty, unit_price_inr: product.price_inr, total_inr: product.price_inr * qty, channel, share_to_feed: shareToFeed,
          status: "completed_demo", idempotency_key: key, stock_restored: false, is_demo: false, created_at: at, updated_at: at,
        };
        d.orders.push(order);
        created.push(order);
      }
      const adUpdates = created
        .map((o) => this.feedAds.createAutoPurchaseAd(d, o))
        .filter((x): x is AdUpdate => Boolean(x));
      for (const o of created) this.notifications?.createForOrder(d, o);
      return { orders: created, duplicate: false, total_inr: created.reduce((s, o) => s + o.total_inr, 0), ad_updates: adUpdates };
    });
  }

  getUserOrders(actor: Actor): OrderView[] {
    const a = requireActor(actor);
    const snap = takeSnapshot(this.ctx);
    return this.toViews(snap, snap.orders.filter((o) => o.user_id === a.id));
  }

  getOrder(actor: Actor, orderId: string): OrderView {
    const a = requireActor(actor);
    const snap = takeSnapshot(this.ctx);
    const o = snap.orders.find((x) => x.id === orderId);
    const vendor = o && snap.vendors.find((v) => v.id === o.vendor_id);
    const allowed = o && (o.user_id === a.id || a.role === "admin" || (a.role === "vendor" && vendor?.owner_user_id === a.id));
    if (!o || !allowed) throw notFound("Order");
    return this.toViews(snap, [o])[0];
  }

  /** Vendor sees orders for their own shop only (buyer shown by first name). */
  getVendorOrders(actor: Actor, vendorId: string) {
    const a = requireRole(actor, "vendor", "admin");
    const snap = takeSnapshot(this.ctx);
    const vendor = snap.vendors.find((v) => v.id === vendorId);
    if (!vendor) throw notFound("Shop");
    if (a.role === "vendor" && vendor.owner_user_id !== a.id) throw forbidden("You can only view your own shop's orders.");
    const h = new Hydrator(snap, this.ctx);
    return this.toViews(snap, snap.orders.filter((o) => o.vendor_id === vendorId)).map((o) => ({
      ...o,
      buyer_name: h.user(o.user_id)?.name.split(" ")[0] ?? "Customer",
      share_to_feed: undefined,
    }));
  }

  async reorder(actor: Actor, orderId: string, opts: { qty?: unknown; share_to_feed?: unknown; confirm?: unknown; idempotency_key?: unknown }) {
    const a = requireRole(actor, "customer");
    const prev = this.ctx.store.findById("orders", orderId);
    if (!prev || prev.user_id !== a.id) throw notFound("Order");
    return this.createOrder(a, prev.product_id, opts.qty ?? prev.qty, "reorder", opts.share_to_feed, opts);
  }

  /** Customer cancels their own order within 24h. Stock is restored exactly once. */
  async cancelOrder(actor: Actor, orderId: string) {
    const a = requireRole(actor, "customer", "admin");
    return this.reverse(orderId, "cancelled", (o) => {
      if (a.role === "customer") {
        if (o.user_id !== a.id) throw notFound("Order");
        if (this.ctx.clock().getTime() - Date.parse(o.created_at) > CUSTOMER_CANCEL_WINDOW_MS) {
          throw conflict("Orders can only be cancelled within 24 hours. Ask the shop for a refund instead.");
        }
      }
    });
  }

  /** The selling vendor (or an admin) refunds an order. Stock is restored exactly once. */
  async refundOrder(actor: Actor, orderId: string) {
    const a = requireRole(actor, "vendor", "admin");
    return this.reverse(orderId, "refunded", (o, vendorOwner) => {
      if (a.role === "vendor" && vendorOwner !== a.id) throw notFound("Order");
    });
  }

  private reverse(orderId: string, to: "cancelled" | "refunded", authorize: (o: Order, vendorOwner: string | undefined) => void) {
    return this.ctx.store.transaction(["orders", "products", "feed_ads", "vendors"], (d) => {
      const o = d.orders.find((x) => x.id === orderId);
      if (!o) throw notFound("Order");
      authorize(o, d.vendors.find((v) => v.id === o.vendor_id)?.owner_user_id);
      if (!isActivePurchase(o)) throw conflict(`This order is already ${o.status}.`);
      o.status = to;
      o.updated_at = nowIso(this.ctx);
      if (!o.stock_restored) {
        const p = d.products.find((x) => x.id === o.product_id);
        if (p) { p.stock += o.qty; p.updated_at = o.updated_at; }
        o.stock_restored = true;
      }
      const ad = this.feedAds.applyProofOnDraft(d, o.product_id, { allowCreate: false });
      return { order: o, ad_update: ad };
    });
  }

  private toViews(snap: ReturnType<typeof takeSnapshot>, orders: Order[]): OrderView[] {
    const reviewed = new Set(snap.reviews.map((r) => r.order_id));
    return orders
      .map((o) => {
        const p = snap.products.find((x) => x.id === o.product_id);
        return {
          ...o,
          product: p ? { id: p.id, name: p.name, image_url: p.image_url, price_inr: p.price_inr, stock: p.stock, is_visible: p.is_visible } : null,
          vendor_name: snap.vendors.find((v) => v.id === o.vendor_id)?.name ?? "",
          reviewed: reviewed.has(o.id),
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
}
