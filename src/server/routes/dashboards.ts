/** Vendor dashboard and admin console APIs. All checks are repeated inside processors. */
import { Router } from "express";
import type { Container } from "../../processors";
import { mustActor, requireRoles } from "../middleware/auth";
import { badRequest, notFound } from "../../utils/errors";
import { isActivePurchase, isAdDisplayable } from "../../processors/proof";

export function vendorRoutes(c: Container) {
  const r = Router();
  r.use(requireRoles("vendor"));
  const myVendor = (req: Parameters<typeof mustActor>[0]) => {
    const v = c.vendors.getVendorForOwner(mustActor(req));
    if (!v) throw notFound("Shop (register your shop first)");
    return v;
  };

  r.get("/", (req, res) => res.json(c.vendors.getVendorForOwner(mustActor(req))));
  r.patch("/", async (req, res) => res.json(await c.vendors.updateVendorProfile(mustActor(req), myVendor(req).id, req.body ?? {})));
  r.patch("/ads", async (req, res) => res.json(await c.vendors.updateAdToggle(mustActor(req), myVendor(req).id, req.body?.enabled)));
  r.get("/analytics", (req, res) => res.json(c.vendors.getVendorAnalytics(mustActor(req), myVendor(req).id)));
  r.get("/products", (req, res) => res.json(c.products.listVendorProducts(mustActor(req), myVendor(req).id)));
  r.get("/orders", (req, res) => res.json(c.orders.getVendorOrders(mustActor(req), myVendor(req).id)));
  r.get("/demand", (_req, res) => res.json(c.locality.getLocalPulse()));
  return r;
}

export function adminRoutes(c: Container, opts: { clearUploads: () => void }) {
  const r = Router();
  r.use(requireRoles("admin"));

  r.get("/metrics", (_req, res) => {
    const s = c.store;
    const users = s.read("users"), vendors = s.read("vendors"), products = s.read("products"), orders = s.read("orders");
    const posts = s.read("ugc_posts"), ads = s.read("feed_ads"), reviews = s.read("reviews"), sessions = s.read("sessions");
    const vById = new Map(vendors.map((v) => [v.id, v]));
    const pById = new Map(products.map((p) => [p.id, p]));
    const now = c.ctx.clock().getTime();
    const completed = orders.filter(isActivePurchase);
    res.json({
      users: { total: users.length, customers: users.filter((u) => u.role === "customer").length, vendors: users.filter((u) => u.role === "vendor").length, admins: users.filter((u) => u.role === "admin").length, suspended: users.filter((u) => u.status === "suspended").length },
      vendors: { active: vendors.filter((v) => v.approval_status === "approved" && v.is_visible).length, pending: vendors.filter((v) => v.approval_status === "pending").length, rejected: vendors.filter((v) => v.approval_status === "rejected").length, hidden: vendors.filter((v) => !v.is_visible).length },
      products: { active: products.filter((p) => p.is_visible && vById.get(p.vendor_id)?.approval_status === "approved" && vById.get(p.vendor_id)?.is_visible).length, total: products.length, out_of_stock: products.filter((p) => p.stock === 0).length },
      orders: { completed_demo: completed.length, cancelled: orders.filter((o) => o.status === "cancelled").length, refunded: orders.filter((o) => o.status === "refunded").length, gmv_inr: completed.reduce((t, o) => t + o.total_inr, 0), consented: completed.filter((o) => o.share_to_feed).length },
      community: { posts: posts.length, visible_posts: posts.filter((p) => p.moderation_status === "visible").length, reviews: reviews.length },
      organic_ads: { total: ads.length, live: ads.filter((a) => isAdDisplayable(a, pById.get(a.product_id), vById.get(a.vendor_id))).length, blocked: ads.filter((a) => a.moderation_status === "blocked").length, qualified_impressions: ads.reduce((t, a) => t + a.qualified_impressions, 0), estimated_value_inr: Math.round(vendors.reduce((t, v) => t + v.ad_spend_saved_inr, 0) * 100) / 100 },
      sessions: { active: sessions.filter((x) => !x.revoked_at && Date.parse(x.expires_at) > now).length },
    });
  });

  r.get("/vendors", (req, res) => res.json(c.vendors.listVendors({ includeAll: true, actor: mustActor(req) })));
  r.post("/vendors/:id/approve", async (req, res) => res.json(await c.vendors.approveVendor(mustActor(req), String(req.params.id))));
  r.post("/vendors/:id/reject", async (req, res) => res.json(await c.vendors.rejectVendor(mustActor(req), String(req.params.id), req.body?.reason)));
  r.post("/vendors/:id/visibility", async (req, res) => {
    if (typeof req.body?.visible !== "boolean") throw badRequest("visible must be true or false.");
    res.json(await c.vendors.setVendorVisibility(mustActor(req), String(req.params.id), req.body.visible));
  });
  r.get("/products", (req, res) => res.json(c.products.listAllProducts(mustActor(req))));
  r.get("/ads", (req, res) => res.json(c.feedAds.listAllAds(mustActor(req))));
  r.post("/ads/:id/moderate", async (req, res) => res.json(await c.feedAds.moderateAd(mustActor(req), String(req.params.id), req.body?.status, req.body?.note)));
  r.post("/ads/recompute", async (_req, res) => res.json({ products_recomputed: await c.feedAds.recomputeAll() }));
  r.get("/posts", (req, res) => res.json(c.ugc.listAll(mustActor(req))));
  r.post("/posts/:id/moderate", async (req, res) => res.json(await c.ugc.moderatePost(mustActor(req), String(req.params.id), req.body?.status)));
  r.get("/reviews", (req, res) => res.json(c.reviews.listAll(mustActor(req))));
  r.post("/reviews/:id/moderate", async (req, res) => res.json(await c.reviews.moderate(mustActor(req), String(req.params.id), req.body?.status)));
  r.get("/users", (_req, res) => {
    res.json(c.users.listUsers().map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, is_demo: u.is_demo, created_at: u.created_at, onboarding_complete: u.onboarding_complete })));
  });
  r.post("/users/:id/status", async (req, res) => {
    const u = await c.users.setUserStatus(String(req.params.id), req.body?.status);
    res.json({ id: u.id, status: u.status });
  });
  /** KPI & analytics dashboard (role re-checked inside AnalyticsProcessor). */
  r.get("/analytics", (req, res) => res.json(c.analytics.getDashboard(mustActor(req), {
    range: req.query.range, vendor_id: req.query.vendor_id, conversion_factor: req.query.conversion_factor,
  })));
  r.get("/voice-logs", (req, res) => res.json({
    logs: c.voiceLogs.list(mustActor(req), { limit: Number(req.query.limit) || undefined, status: req.query.status, role: req.query.role, q: req.query.q }),
    stats: c.voiceLogs.stats(mustActor(req)),
  }));
  r.get("/orders", (_req, res) => res.json(c.store.read("orders").sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 200)));

  /** Reset Demo JSON: restores every seeded entity, clears sessions (including this one) and uploads. */
  r.post("/reset", async (req, res) => {
    if (req.body?.confirm !== "RESET") throw badRequest('Type RESET to confirm.');
    await c.resetDemo();
    opts.clearUploads();
    res.clearCookie("vipani_sid", { path: "/" });
    res.json({ ok: true, message: "Demo data restored. All sessions were signed out." });
  });

  return r;
}
