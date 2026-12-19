/**
 * VendorProcessor — vendor registration & approval, directory, stock, the
 * automatic community-ad toggle, estimated ad value and vendor analytics.
 * Vendors may only act on their own shop; admins may moderate any shop.
 */
import type { FeedAd, OpeningHours, User, Vendor, VendorSummary } from "../types";
import { CATEGORIES } from "../utils/catalog";
import { badRequest, conflict, forbidden, notFound } from "../utils/errors";
import { newId } from "../utils/ids";
import { DAY_MS, isValidHHMM, toIst } from "../utils/time";
import { nowIso, requireActor, requireRole, type Actor, type ProcessorContext } from "./context";
import { Hydrator, takeSnapshot } from "./hydrate";
import { computeProof, estimatedAdValue, isActivePurchase, isAdDisplayable } from "./proof";
import { int, isSafeMediaUrl, str } from "./validation";

export interface VendorInput {
  name?: unknown; category?: unknown; description?: unknown; contact_phone?: unknown; contact_email?: unknown;
  address?: unknown; opening_hours?: unknown; image_url?: unknown;
}

export class VendorProcessor {
  constructor(private ctx: ProcessorContext) {}

  /* ----------------------------------------------------------- registration */

  async registerVendor(actor: Actor, input: VendorInput): Promise<Vendor> {
    const a = requireActor(actor);
    if (a.role !== "vendor") throw forbidden("Choose the vendor role before registering a shop.");
    const fields = this.parseVendorInput(input, true);
    return this.ctx.store.transaction(["users", "vendors"], (d) => {
      const user = d.users.find((u) => u.id === a.id);
      if (!user) throw notFound("User");
      if (user.vendor_id || d.vendors.some((v) => v.owner_user_id === a.id)) throw conflict("You have already registered a shop.");
      if (d.vendors.some((v) => v.name.toLowerCase() === fields.name!.toLowerCase())) throw conflict("A shop with this name already exists in Sector 2.");
      const at = nowIso(this.ctx);
      const vendor: Vendor = {
        id: newId("ven"), owner_user_id: a.id, name: fields.name!, category: fields.category!,
        description: fields.description ?? "", contact_phone: fields.contact_phone!, contact_email: fields.contact_email!,
        address: fields.address!, locality_id: this.ctx.settings.localityId, opening_hours: fields.opening_hours!,
        image_url: fields.image_url ?? null, auto_ads_enabled: true, ad_spend_saved_inr: 0,
        approval_status: "pending", rejection_reason: null, is_visible: true, is_demo: false, created_at: at, updated_at: at,
      };
      d.vendors.push(vendor);
      user.vendor_id = vendor.id;
      user.locality_id = this.ctx.settings.localityId;
      user.onboarding_complete = true;
      user.updated_at = at;
      return vendor;
    });
  }

  async updateVendorProfile(actor: Actor, vendorId: string, input: VendorInput): Promise<Vendor> {
    const a = requireRole(actor, "vendor");
    const fields = this.parseVendorInput(input, false);
    return this.mutateVendor(vendorId, (v) => {
      if (v.owner_user_id !== a.id) throw forbidden("You can only edit your own shop.");
      Object.assign(v, Object.fromEntries(Object.entries(fields).filter(([, x]) => x !== undefined)));
      if (v.approval_status === "rejected") { v.approval_status = "pending"; v.rejection_reason = null; }
    });
  }

  async approveVendor(actor: Actor, vendorId: string): Promise<Vendor> {
    requireRole(actor, "admin");
    return this.mutateVendor(vendorId, (v) => { v.approval_status = "approved"; v.rejection_reason = null; });
  }

  async rejectVendor(actor: Actor, vendorId: string, reason: unknown): Promise<Vendor> {
    requireRole(actor, "admin");
    const why = str(reason ?? "Details could not be verified.", "Reason", { min: 3, max: 300 });
    return this.mutateVendor(vendorId, (v) => { v.approval_status = "rejected"; v.rejection_reason = why; });
  }

  async setVendorVisibility(actor: Actor, vendorId: string, visible: boolean): Promise<Vendor> {
    requireRole(actor, "admin");
    return this.mutateVendor(vendorId, (v) => { v.is_visible = visible; });
  }

  /* -------------------------------------------------------------- directory */

  /** Public directory: approved and visible shops. Admins may request every shop. */
  listVendors(opts: { includeAll?: boolean; actor?: Actor | null } = {}): Array<Vendor & VendorSummary & { product_count: number }> {
    if (opts.includeAll) requireRole(opts.actor, "admin");
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    return snap.vendors
      .filter((v) => opts.includeAll || (v.approval_status === "approved" && v.is_visible))
      .map((v) => ({
        ...v,
        ...h.vendorSummary(v),
        product_count: snap.products.filter((p) => p.vendor_id === v.id && (opts.includeAll || h.isProductPublic(p))).length,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  filterByCategoryOrOpenNow(opts: { category?: string; openNow?: boolean; q?: string }) {
    const q = opts.q?.toLowerCase().trim();
    return this.listVendors().filter(
      (v) =>
        (!opts.category || v.category.toLowerCase() === opts.category.toLowerCase()) &&
        (!opts.openNow || v.is_open_now) &&
        (!q || v.name.toLowerCase().includes(q) || v.category.toLowerCase().includes(q) || v.description.toLowerCase().includes(q)),
    );
  }

  /** Public view of an approved shop; owners and admins can always see their shop. */
  getVendorById(vendorId: string, actor?: Actor | null) {
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    const v = h.vendor(vendorId);
    const privileged = actor && (actor.role === "admin" || (actor.role === "vendor" && v?.owner_user_id === actor.id));
    if (!v || (!privileged && (v.approval_status !== "approved" || !v.is_visible))) throw notFound("Shop");
    const products = snap.products.filter((p) => p.vendor_id === v.id && (privileged || h.isProductPublic(p))).map((p) => h.productCard(p));
    const reviews = snap.reviews.filter((r) => r.vendor_id === v.id && r.moderation_status === "visible");
    const avg = reviews.length ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10 : null;
    const { contact_phone, contact_email, ...publicFields } = v;
    return {
      ...(privileged ? v : publicFields),
      ...h.vendorSummary(v),
      contact_phone: v.approval_status === "approved" ? contact_phone : privileged ? contact_phone : "",
      contact_email: privileged ? contact_email : undefined,
      products,
      avg_rating: avg,
      review_count: reviews.length,
    };
  }

  getVendorForOwner(actor: Actor): Vendor | null {
    const a = requireRole(actor, "vendor");
    return this.ctx.store.read("vendors").find((v) => v.owner_user_id === a.id) ?? null;
  }

  /* ---------------------------------------------------------- stock & ads */

  async updateVendorStock(actor: Actor, productId: string, input: { stock?: unknown; delta?: unknown }) {
    const a = requireRole(actor, "vendor");
    return this.ctx.store.transaction(["products", "vendors"], (d) => {
      const p = d.products.find((x) => x.id === productId);
      if (!p) throw notFound("Product");
      const v = d.vendors.find((x) => x.id === p.vendor_id);
      if (!v || v.owner_user_id !== a.id) throw forbidden("You can only manage stock for your own products.");
      if (input.stock !== undefined) p.stock = int(input.stock, "Stock", { min: 0, max: 100000 });
      else if (input.delta !== undefined) {
        const next = p.stock + int(input.delta, "Stock change", { min: -100000, max: 100000 });
        if (next < 0) throw badRequest("Stock cannot go below zero.");
        p.stock = next;
      } else throw badRequest("Provide stock or delta.");
      p.updated_at = nowIso(this.ctx);
      return p;
    });
  }

  /** Vendor-level switch for automatic organic purchase cards. Applied at display time. */
  async updateAdToggle(actor: Actor, vendorId: string, enabled: unknown): Promise<Vendor> {
    const a = requireRole(actor, "vendor");
    if (typeof enabled !== "boolean") throw badRequest("enabled must be true or false.");
    return this.mutateVendor(vendorId, (v) => {
      if (v.owner_user_id !== a.id) throw forbidden("You can only change your own shop settings.");
      v.auto_ads_enabled = enabled;
    });
  }

  /**
   * Recompute a vendor's estimated advertising value from all of its cards' qualified
   * impressions. Recomputing (not incrementing) avoids floating-point drift. Runs on a draft.
   */
  addAdSavings(vendor: Vendor, ads: FeedAd[]): void {
    const total = ads.filter((a) => a.vendor_id === vendor.id).reduce((s, a) => s + a.qualified_impressions, 0);
    vendor.ad_spend_saved_inr = estimatedAdValue(total, this.ctx.settings.cpmInr);
  }

  /* ------------------------------------------------------------- analytics */

  getVendorAnalytics(actor: Actor, vendorId: string) {
    const a = requireActor(actor);
    const snap = takeSnapshot(this.ctx);
    const h = new Hydrator(snap, this.ctx);
    const vendor = h.vendor(vendorId);
    if (!vendor) throw notFound("Shop");
    if (!(a.role === "admin" || (a.role === "vendor" && vendor.owner_user_id === a.id))) throw forbidden();

    const now = this.ctx.clock();
    const products = snap.products.filter((p) => p.vendor_id === vendorId);
    const orders = snap.orders.filter((o) => o.vendor_id === vendorId);
    const active = orders.filter(isActivePurchase);
    const days = Array.from({ length: 14 }, (_, i) => {
      const day = toIst(new Date(now.getTime() - (13 - i) * DAY_MS)).ymd;
      return { day, revenue_inr: 0, orders: 0, units: 0 };
    });
    const byDay = new Map(days.map((d) => [d.day, d]));
    for (const o of active) {
      const d = byDay.get(toIst(new Date(o.created_at)).ymd);
      if (d) { d.revenue_inr += o.total_inr; d.orders += 1; d.units += o.qty; }
    }
    const ads = snap.feed_ads.filter((ad) => ad.vendor_id === vendorId);
    const reviews = snap.reviews.filter((r) => r.vendor_id === vendorId && r.moderation_status === "visible");
    const trending = this.trendingRanks(snap, h);

    const productPerf = products.map((p) => {
      const po = active.filter((o) => o.product_id === p.id);
      const ad = ads.find((x) => x.product_id === p.id);
      const proof = computeProof(snap.orders, p.id, vendorId, now, this.ctx.settings);
      return {
        product_id: p.id, name: p.name, image_url: p.image_url, stock: p.stock, price_inr: p.price_inr,
        is_visible: p.is_visible, allow_auto_ads: p.allow_auto_ads,
        orders: po.length, units: po.reduce((s, o) => s + o.qty, 0), revenue_inr: po.reduce((s, o) => s + o.total_inr, 0),
        consenting_buyers_7d: proof.buyerCount, proof_threshold: this.ctx.settings.proofThreshold,
        card_status: !ad ? "none" : isAdDisplayable(ad, p, vendor) ? "live" : ad.moderation_status === "blocked" ? "blocked" : !ad.is_eligible ? "below_threshold" : "paused",
        qualified_impressions: ad?.qualified_impressions ?? 0,
        estimated_value_inr: estimatedAdValue(ad?.qualified_impressions ?? 0, this.ctx.settings.cpmInr),
        trending_rank: trending.get(p.id) ?? null,
        avg_rating: h.rating(p.id).avg,
      };
    }).sort((x, y) => y.revenue_inr - x.revenue_inr);

    const impressions = ads.reduce((s, x) => s + x.qualified_impressions, 0);
    return {
      vendor,
      cpm_inr: this.ctx.settings.cpmInr,
      totals: {
        revenue_inr: active.reduce((s, o) => s + o.total_inr, 0),
        orders: active.length,
        units: active.reduce((s, o) => s + o.qty, 0),
        cancelled_or_refunded: orders.length - active.length,
        distinct_customers: new Set(active.map((o) => o.user_id)).size,
        products: products.length,
        low_stock: products.filter((p) => p.stock <= 5).length,
        organic_impressions: impressions,
        estimated_ad_value_inr: vendor.ad_spend_saved_inr,
        live_cards: ads.filter((ad) => isAdDisplayable(ad, h.product(ad.product_id), vendor)).length,
        avg_rating: reviews.length ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10 : null,
        review_count: reviews.length,
      },
      daily: days,
      products: productPerf,
      feedback: reviews
        .sort((x, y) => y.created_at.localeCompare(x.created_at))
        .slice(0, 20)
        .map((r) => ({ ...h.review(r), product_name: h.product(r.product_id)?.name ?? "" })),
    };
  }

  /** Rank of every product in the locality by distinct active buyers over 7 days. */
  private trendingRanks(snap: ReturnType<typeof takeSnapshot>, h: Hydrator): Map<string, number> {
    const since = this.ctx.clock().getTime() - 7 * DAY_MS;
    const buyers = new Map<string, Set<string>>();
    for (const o of snap.orders) {
      if (!isActivePurchase(o) || Date.parse(o.created_at) < since || !h.isProductPublic(h.product(o.product_id))) continue;
      if (!buyers.has(o.product_id)) buyers.set(o.product_id, new Set());
      buyers.get(o.product_id)!.add(o.user_id);
    }
    return new Map([...buyers.entries()].sort((a, b) => b[1].size - a[1].size).map(([id], i) => [id, i + 1]));
  }

  /* ---------------------------------------------------------------- helpers */

  private async mutateVendor(vendorId: string, fn: (v: Vendor) => void): Promise<Vendor> {
    return this.ctx.store.transaction(["vendors"], (d) => {
      const v = d.vendors.find((x) => x.id === vendorId);
      if (!v) throw notFound("Shop");
      fn(v);
      v.updated_at = nowIso(this.ctx);
      return v;
    });
  }

  private parseVendorInput(input: VendorInput, requireAll: boolean): Partial<Vendor> {
    const out: Partial<Vendor> = {};
    const has = (k: keyof VendorInput) => requireAll || input[k] !== undefined;
    if (has("name")) out.name = str(input.name, "Shop name", { min: 3, max: 60 });
    if (has("category")) {
      if (!CATEGORIES.includes(input.category as never)) throw badRequest(`Category must be one of: ${CATEGORIES.join(", ")}.`);
      out.category = input.category as string;
    }
    if (input.description !== undefined) out.description = str(input.description, "Description", { min: 0, max: 400, optional: true });
    if (has("contact_phone")) {
      const p = str(input.contact_phone, "Business phone", { min: 10, max: 16 });
      if (!/^\+?[\d\s-]{10,16}$/.test(p)) throw badRequest("Enter a valid business phone number.");
      out.contact_phone = p;
    }
    if (has("contact_email")) {
      const e = str(input.contact_email, "Business email", { min: 5, max: 120 });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw badRequest("Enter a valid business email.");
      out.contact_email = e.toLowerCase();
    }
    if (has("address")) out.address = str(input.address, "Shop address", { min: 5, max: 160 });
    if (has("opening_hours")) out.opening_hours = parseHours(input.opening_hours);
    if (input.image_url !== undefined && input.image_url !== null && input.image_url !== "") {
      if (!isSafeMediaUrl(input.image_url, "image")) throw badRequest("Shop image must be an uploaded image or an https URL.");
      out.image_url = input.image_url as string;
    }
    return out;
  }
}

function parseHours(v: unknown): OpeningHours {
  const h = v as Partial<OpeningHours> | null;
  if (!h || !isValidHHMM(h.open) || !isValidHHMM(h.close)) throw badRequest("Opening hours need open and close times as HH:MM.");
  if (h.open === h.close) throw badRequest("Opening and closing time cannot be the same.");
  const days = Array.isArray(h.days) ? [...new Set(h.days)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
  if (!days.length) throw badRequest("Select at least one operating day.");
  return { open: h.open!, close: h.close!, days: days.sort() };
}

export type { User };
