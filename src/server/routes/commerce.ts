/** Orders (demo checkout), reviews, community posts, feed and impressions. */
import { Router } from "express";
import type { Container } from "../../processors";
import { mustActor, requireAuth, requireRoles } from "../middleware/auth";
import { rateLimit } from "../middleware/security";

export function commerceRoutes(c: Container) {
  const r = Router();

  /* ----- locality order-as-ad notifications (any signed-in locality member) ----- */
  r.get("/notifications", requireAuth, (req, res) => res.json(c.notifications.listForUser(mustActor(req), { limit: Number(req.query.limit) || undefined, since: req.query.since })));
  r.post("/notifications/read", requireAuth, async (req, res) => res.json(await c.notifications.markRead(mustActor(req), req.body?.ids)));
  r.post("/notifications/:id/click", requireAuth, async (req, res) => res.json(await c.notifications.markClicked(mustActor(req), String(req.params.id))));

  /* ----- orders ----- */
  r.post("/orders/checkout", requireRoles("customer"), rateLimit({ windowMs: 60_000, max: 30 }), async (req, res) => {
    const b = req.body ?? {};
    const result = await c.orders.checkout(mustActor(req), b.items, b);
    res.status(result.duplicate ? 200 : 201).json(result);
  });
  r.post("/orders", requireRoles("customer"), rateLimit({ windowMs: 60_000, max: 30 }), async (req, res) => {
    const b = req.body ?? {};
    const result = await c.orders.createOrder(mustActor(req), b.product_id, b.qty, b.channel, b.share_to_feed, b);
    res.status(result.duplicate ? 200 : 201).json(result);
  });
  r.get("/orders", requireAuth, (req, res) => res.json(c.orders.getUserOrders(mustActor(req))));
  r.get("/orders/:id", requireAuth, (req, res) => res.json(c.orders.getOrder(mustActor(req), String(req.params.id))));
  r.post("/orders/:id/reorder", requireRoles("customer"), async (req, res) => {
    const result = await c.orders.reorder(mustActor(req), String(req.params.id), req.body ?? {});
    res.status(result.duplicate ? 200 : 201).json(result);
  });
  r.post("/orders/:id/cancel", requireRoles("customer", "admin"), async (req, res) => res.json(await c.orders.cancelOrder(mustActor(req), String(req.params.id))));
  r.post("/orders/:id/refund", requireRoles("vendor", "admin"), async (req, res) => res.json(await c.orders.refundOrder(mustActor(req), String(req.params.id))));
  r.post("/orders/:id/withdraw-consent", requireRoles("customer"), async (req, res) => {
    res.json(await c.feedAds.withdrawPurchaseConsent(mustActor(req).id, String(req.params.id)));
  });

  /* ----- reviews ----- */
  r.post("/reviews", requireRoles("customer"), async (req, res) => res.status(201).json(await c.reviews.addVerifiedReview(mustActor(req), req.body ?? {})));
  r.patch("/reviews/:id", requireRoles("customer"), async (req, res) => res.json(await c.reviews.updateReview(mustActor(req), String(req.params.id), req.body ?? {})));
  r.get("/me/reviews", requireRoles("customer"), (req, res) => res.json(c.reviews.listMine(mustActor(req))));

  /* ----- community ----- */
  r.get("/feed", (req, res) => {
    const f = req.query.filter;
    const filter = f === "posts" || f === "ads" || f === "videos" ? f : "all";
    res.json(c.feedAds.listLocalityFeed({ filter }));
  });
  r.get("/feed/ads", (_req, res) => res.json(c.feedAds.listDisplayableAds()));
  r.post("/feed/ads/:id/impression", requireAuth, rateLimit({ windowMs: 60_000, max: 120 }), async (req, res) => {
    res.json(await c.feedAds.recordImpression(mustActor(req), String(req.params.id)));
  });
  r.post("/posts", requireRoles("customer"), rateLimit({ windowMs: 60_000, max: 10 }), async (req, res) => {
    res.status(201).json(await c.ugc.createUgcPost(mustActor(req), req.body ?? {}));
  });
  r.delete("/posts/:id", requireAuth, async (req, res) => {
    await c.ugc.deletePost(mustActor(req), String(req.params.id));
    res.json({ ok: true });
  });
  r.get("/me/posts", requireAuth, (req, res) => res.json(c.ugc.listMine(mustActor(req))));

  return r;
}
