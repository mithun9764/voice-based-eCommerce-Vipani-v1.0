/** Locality, vendor directory and product discovery (public reads + vendor writes). */
import { Router, type Request } from "express";
import type { Container } from "../../processors";
import { actorOf, mustActor, requireAuth, requireRoles } from "../middleware/auth";
import { badRequest, forbidden } from "../../utils/errors";
import type { SearchQuery } from "../../processors/ProductProcessor";

const qs = (req: Request, k: string): string | undefined => {
  const v = req.query[k];
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
};
const qn = (req: Request, k: string): number | undefined => {
  const v = qs(req, k);
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw badRequest(`${k} must be a positive number.`);
  return n;
};

export function catalogRoutes(c: Container) {
  const r = Router();

  /* ----- locality ----- */
  r.get("/locality", (_req, res) => res.json(c.locality.getFixedLocality()));
  r.get("/locality/stats", (_req, res) => res.json(c.locality.getLocalityStats()));
  r.get("/locality/trending", (req, res) => res.json(c.locality.getTrendingProducts(Math.min(qn(req, "limit") ?? 8, 24), qs(req, "category"))));
  r.get("/locality/pulse", (_req, res) => res.json(c.locality.getLocalPulse()));

  /* ----- vendors ----- */
  r.get("/vendors", (req, res) => {
    res.json(c.vendors.filterByCategoryOrOpenNow({ category: qs(req, "category"), openNow: qs(req, "open_now") === "true", q: qs(req, "q") }));
  });
  r.get("/vendors/:id", (req, res) => res.json(c.vendors.getVendorById(String(req.params.id), actorOf(req))));
  r.post("/vendors", requireAuth, async (req, res) => {
    res.status(201).json(await c.vendors.registerVendor(mustActor(req), req.body ?? {}));
  });

  /* ----- products ----- */
  r.get("/products", (req, res) => {
    const sort = qs(req, "sort_by") as SearchQuery["sort_by"];
    res.json(c.products.searchProducts({
      q: qs(req, "q"), category: qs(req, "category"), max_price_inr: qn(req, "max_price_inr"), min_price_inr: qn(req, "min_price_inr"),
      tags: qs(req, "tags")?.split(",").map((t) => t.trim()).filter(Boolean), vendor_id: qs(req, "vendor_id"),
      in_stock: qs(req, "in_stock") === "true", use_case: qs(req, "use_case"), sort_by: sort, limit: Math.min(qn(req, "limit") ?? 60, 100),
    }));
  });
  r.get("/products/:id", (req, res) => res.json(c.products.getProductDetail(String(req.params.id), actorOf(req))));
  r.get("/products/:id/availability", (req, res) => res.json(c.products.checkAvailability(String(req.params.id), Number(qs(req, "qty") ?? 1))));
  r.get("/products/:id/reviews", (req, res) => res.json({ reviews: c.reviews.listByProduct(String(req.params.id)), summary: c.reviews.calculateAverageRating(String(req.params.id)) }));
  r.post("/products", requireRoles("vendor"), async (req, res) => {
    res.status(201).json(await c.products.createProduct(mustActor(req), req.body ?? {}));
  });
  r.patch("/products/:id", requireRoles("vendor", "admin"), async (req, res) => {
    res.json(await c.products.updateProduct(mustActor(req), String(req.params.id), req.body ?? {}));
  });
  r.patch("/products/:id/stock", requireRoles("vendor"), async (req, res) => {
    res.json(await c.vendors.updateVendorStock(mustActor(req), String(req.params.id), req.body ?? {}));
  });

  /* ----- personal ----- */
  r.get("/me/recommendations", requireAuth, (req, res) => {
    const u = mustActor(req);
    if (u.role !== "customer") throw forbidden("Recommendations are for customer accounts.");
    res.json(c.products.getRecommendations(c.users.getUser(u.id)));
  });

  return r;
}
