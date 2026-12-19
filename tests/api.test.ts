/**
 * End-to-end API tests mapped to the MVP "definition of done".
 * Each test runs against an isolated temp copy of the seed data.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { key, login, makeEnv, type TestEnv } from "./helpers";
import { createContainer } from "../src/processors";
import { SEED_DIR } from "./helpers";
import path from "node:path";

let env: TestEnv;
beforeEach(() => { env = makeEnv(); });
afterEach(() => env.cleanup());

const buy = (s: Awaited<ReturnType<typeof login>>, product_id: string, qty = 1, share = true, idem = key()) =>
  s.post("/api/orders").send({ product_id, qty, channel: "web", share_to_feed: share, confirm: true, idempotency_key: idem });

describe("auth & roles", () => {
  it("registers a new user via demo OTP, refuses self-assigned admin, onboards a customer", async () => {
    const s = await login(env.app, "new.neighbour@example.com");
    expect(s.user.role).toBeNull();
    expect((await s.post("/api/auth/role").send({ role: "admin" })).status).toBe(403);
    expect((await s.post("/api/auth/role").send({ role: "customer" })).body.user.role).toBe("customer");
    const ob = await s.post("/api/onboarding/customer").send({ name: "Test Neighbour", accept_locality: true, interests: ["Footwear"] });
    expect(ob.status).toBe(200);
    expect(ob.body.user.locality_id).toBe("loc_hsr_s2");
    expect(ob.body.user.privacy.share_purchases_to_feed).toBe(false); // optional sharing defaults off
  });

  it("rejects a wrong OTP and state-changing calls without the client header", async () => {
    const agent = request.agent(env.app);
    await agent.post("/api/auth/request-otp").set("x-vipani-client", "web").send({ email: "ananya@vipani.demo" });
    const bad = await agent.post("/api/auth/verify").set("x-vipani-client", "web").send({ email: "ananya@vipani.demo", otp: "000000" });
    expect(bad.status).toBe(401);
    const noHeader = await agent.post("/api/auth/request-otp").send({ email: "ananya@vipani.demo" });
    expect(noHeader.status).toBe(403);
  });

  it("stores only hashed session tokens and revokes on logout", async () => {
    const s = await login(env.app, "ananya@vipani.demo");
    const sessions = env.c.store.read("sessions");
    expect(sessions).toHaveLength(1);
    expect(sessions[0].token_hash).toMatch(/^[a-f0-9]{64}$/);
    await s.post("/api/auth/logout");
    expect((await s.get("/api/orders")).status).toBe(401);
  });
});

describe("vendor lifecycle", () => {
  it("registers a vendor, waits for approval, then publishes and manages own products only", async () => {
    const v = await login(env.app, "new.shop@example.com");
    await v.post("/api/auth/role").send({ role: "vendor" });
    const reg = await v.post("/api/vendors").send({
      name: "Sector Two Bakery", category: "Coffee & Snacks", contact_phone: "+91 98450 22222", contact_email: "bakery@example.com",
      address: "17th Cross, Sector 2", opening_hours: { open: "08:00", close: "20:00", days: [1, 2, 3, 4, 5] },
    });
    expect(reg.status).toBe(201);
    expect(reg.body.approval_status).toBe("pending");
    const product = { name: "Banana Bread", category: "Coffee & Snacks", price_inr: 180, stock: 5 };
    expect((await v.post("/api/products").send(product)).status).toBe(403);

    const admin = await login(env.app, "admin@vipani.demo");
    expect((await admin.post(`/api/admin/vendors/${reg.body.id}/approve`)).status).toBe(200);

    const created = await v.post("/api/products").send(product);
    expect(created.status).toBe(201);
    // Cannot edit another vendor's product
    expect((await v.patch("/api/products/prd_milk").send({ price_inr: 1 })).status).toBe(403);
    expect((await v.patch("/api/products/prd_milk/stock").send({ stock: 0 })).status).toBe(403);
    expect((await v.patch(`/api/products/${created.body.id}/stock`).send({ delta: 3 })).body.stock).toBe(8);
  });
});

describe("checkout", () => {
  it("persists a confirmed order, decreases stock and rejects duplicates / bad qty / no stock / no confirmation", async () => {
    const s = await login(env.app, "ananya@vipani.demo");
    const before = env.c.store.findById("products", "prd_rice")!.stock;
    const idem = key();
    const r1 = await buy(s, "prd_rice", 2, false, idem);
    expect(r1.status).toBe(201);
    expect(r1.body.orders[0].total_inr).toBe(858);
    expect(env.c.store.findById("products", "prd_rice")!.stock).toBe(before - 2);
    expect(env.c.store.read("orders").some((o) => o.id === r1.body.orders[0].id && o.status === "completed_demo")).toBe(true);

    const dup = await buy(s, "prd_rice", 2, false, idem);
    expect(dup.status).toBe(200);
    expect(dup.body.duplicate).toBe(true);
    expect(env.c.store.findById("products", "prd_rice")!.stock).toBe(before - 2);

    expect((await buy(s, "prd_rice", 0)).status).toBe(400);
    expect((await buy(s, "prd_rice", 2.5)).status).toBe(400);
    expect((await buy(s, "prd_rice", 99)).status).toBe(400);
    expect((await buy(s, "prd_headphones", 9)).status).toBe(409); // stock 8
    const noConfirm = await s.post("/api/orders").send({ product_id: "prd_rice", qty: 1, share_to_feed: false, idempotency_key: key() });
    expect(noConfirm.status).toBe(428);
  });

  it("vendors and admins cannot place customer orders", async () => {
    const v = await login(env.app, "footwear@vipani.demo");
    expect((await buy(v, "prd_rice")).status).toBe(403);
  });

  it("cart checkout is atomic: one unavailable line means nothing is saved", async () => {
    const s = await login(env.app, "ananya@vipani.demo");
    const milk = env.c.store.findById("products", "prd_milk")!.stock;
    const r = await s.post("/api/orders/checkout").send({
      items: [{ product_id: "prd_milk", qty: 1 }, { product_id: "prd_headphones", qty: 10 }],
      share_to_feed: false, confirm: true, idempotency_key: key(),
    });
    expect(r.status).toBe(409);
    expect(env.c.store.findById("products", "prd_milk")!.stock).toBe(milk);
  });

  it("cancel restores stock exactly once and removes purchase proof", async () => {
    const s = await login(env.app, "ananya@vipani.demo");
    const before = env.c.store.findById("products", "prd_spray")!.stock;
    const o = (await buy(s, "prd_spray", 2, true)).body.orders[0];
    expect(env.c.store.read("feed_ads").find((a) => a.product_id === "prd_spray")!.buyer_count_7d).toBe(4);
    expect((await s.post(`/api/orders/${o.id}/cancel`)).status).toBe(200);
    expect((await s.post(`/api/orders/${o.id}/cancel`)).status).toBe(409);
    expect(env.c.store.findById("products", "prd_spray")!.stock).toBe(before);
    expect(env.c.store.read("feed_ads").find((a) => a.product_id === "prd_spray")!.buyer_count_7d).toBe(3);
  });
});

describe("Product-as-Ad engine", () => {
  it("hero: a third consenting buyer makes the RainGrip card visible; buyers are deduplicated and never named", async () => {
    const feedHas = async () => (await request(env.app).get("/api/feed?filter=ads")).body.some((i: any) => i.ad.product_id === "prd_raingrip");
    expect(await feedHas()).toBe(false);

    const s = await login(env.app, "ananya@vipani.demo");
    // A non-consenting purchase does not count.
    await buy(s, "prd_raingrip", 1, false);
    expect(await feedHas()).toBe(false);
    const r = await buy(s, "prd_raingrip", 1, true);
    expect(r.body.ad_updates[0]).toMatchObject({ buyer_count_7d: 3, is_eligible: true, became_visible: true });
    expect(await feedHas()).toBe(true);
    // Repeat purchase by the same buyer does not inflate the count, and no second card is created.
    await buy(s, "prd_raingrip", 1, true);
    const ads = env.c.store.read("feed_ads").filter((a) => a.product_id === "prd_raingrip");
    expect(ads).toHaveLength(1);
    expect(ads[0].buyer_count_7d).toBe(3);

    const card = (await request(env.app).get("/api/feed?filter=ads")).body.find((i: any) => i.ad.product_id === "prd_raingrip").ad;
    expect(card.body).toBe("3 neighbours purchased this product in the last 7 days.");
    expect(JSON.stringify(card)).not.toMatch(/ananya|meera|vikram|usr_c/i);
  });

  it("withdrawing consent and refunds drop the card below threshold", async () => {
    const s = await login(env.app, "ananya@vipani.demo");
    const o = (await buy(s, "prd_raingrip", 1, true)).body.orders[0];
    expect(env.c.store.read("feed_ads").find((a) => a.product_id === "prd_raingrip")!.is_eligible).toBe(true);
    await s.post(`/api/orders/${o.id}/withdraw-consent`);
    expect(env.c.store.read("feed_ads").find((a) => a.product_id === "prd_raingrip")!.is_eligible).toBe(false);

    const vendor = await login(env.app, "urbanbrew@vipani.demo");
    const orders = (await vendor.get("/api/vendor/orders")).body.filter((x: any) => x.product_id === "prd_beans");
    await vendor.post(`/api/orders/${orders[0].id}/refund`);
    expect(env.c.store.read("feed_ads").find((a) => a.product_id === "prd_beans")!.is_eligible).toBe(false);
  });

  it("product and vendor ad toggles hide cards", async () => {
    const v = await login(env.app, "urbanbrew@vipani.demo");
    await v.patch("/api/products/prd_coldbrew").send({ allow_auto_ads: false });
    let feed = (await request(env.app).get("/api/feed?filter=ads")).body;
    expect(feed.some((i: any) => i.ad.product_id === "prd_coldbrew")).toBe(false);
    expect(feed.some((i: any) => i.ad.product_id === "prd_beans")).toBe(true);
    await v.patch("/api/vendor/ads").send({ enabled: false });
    feed = (await request(env.app).get("/api/feed?filter=ads")).body;
    expect(feed.some((i: any) => i.ad.product_id === "prd_beans")).toBe(false);
  });

  it("a qualified impression counts once per customer/card/day and updates estimated value", async () => {
    const ad = env.c.store.read("feed_ads").find((a) => a.product_id === "prd_coldbrew")!;
    const before = env.c.store.findById("vendors", "ven_brew")!.ad_spend_saved_inr;
    const s = await login(env.app, "ananya@vipani.demo");
    expect((await s.post(`/api/feed/ads/${ad.id}/impression`)).body.counted).toBe(true);
    expect((await s.post(`/api/feed/ads/${ad.id}/impression`)).body.counted).toBe(false);
    expect(env.c.store.findById("vendors", "ven_brew")!.ad_spend_saved_inr).toBeCloseTo(before + 0.1, 5);
    // Next day counts again
    // Next day counts again (the 24h session has expired too, so sign in again)
    env.clock.now = new Date(env.clock.now.getTime() + 24 * 3600_000);
    expect((await s.post(`/api/feed/ads/${ad.id}/impression`)).status).toBe(401);
    const s2 = await login(env.app, "ananya@vipani.demo");
    expect((await s2.post(`/api/feed/ads/${ad.id}/impression`)).body.counted).toBe(true);
    // Vendors do not generate qualified impressions
    const v = await login(env.app, "footwear@vipani.demo");
    expect((await v.post(`/api/feed/ads/${ad.id}/impression`)).body.counted).toBe(false);
  });
});

describe("moderation & privacy", () => {
  it("admin moderation persists across a server restart; non-admins cannot moderate", async () => {
    const ad = env.c.store.read("feed_ads").find((a) => a.product_id === "prd_milk")!;
    const cust = await login(env.app, "ananya@vipani.demo");
    expect((await cust.post(`/api/admin/ads/${ad.id}/moderate`).send({ status: "blocked" })).status).toBe(403);
    const vend = await login(env.app, "freshbasket@vipani.demo");
    expect((await vend.post(`/api/admin/ads/${ad.id}/moderate`).send({ status: "blocked" })).status).toBe(403);
    const admin = await login(env.app, "admin@vipani.demo");
    expect((await admin.post(`/api/admin/ads/${ad.id}/moderate`).send({ status: "blocked", note: "test" })).status).toBe(200);

    const restarted = createContainer({ dataDir: path.join(env.dir, "json"), seedDir: SEED_DIR });
    expect(restarted.store.findById("feed_ads", ad.id)!.moderation_status).toBe("blocked");
    expect(restarted.feedAds.listDisplayableAds().some((a) => a.id === ad.id)).toBe(false);
  });

  it("users cannot read another user's orders", async () => {
    const meera = await login(env.app, "meera@vipani.demo");
    const ananya = await login(env.app, "ananya@vipani.demo");
    const mine = (await meera.get("/api/orders")).body;
    expect(mine.length).toBeGreaterThan(0);
    expect((await ananya.get(`/api/orders/${mine[0].id}`)).status).toBe(404);
    expect((await ananya.get("/api/orders")).body.every((o: any) => o.user_id === ananya.user.id)).toBe(true);
    const otherVendor = await login(env.app, "techhub@vipani.demo");
    expect((await otherVendor.post(`/api/orders/${mine[0].id}/refund`)).status).toBe(404);
  });

  it("the /json directory is never served", async () => {
    for (const url of ["/json/users.json", "/users.json", "/uploads/../json/users.json", "/api/../json/sessions.json"]) {
      const r = await request(env.app).get(url);
      expect(r.text ?? "").not.toMatch(/token_hash|@vipani\.demo/);
    }
  });
});

describe("reviews & UGC", () => {
  it("only verified buyers can review, once per order; tagged posts link products", async () => {
    const s = await login(env.app, "ananya@vipani.demo");
    const meeraOrder = env.c.store.read("orders").find((o) => o.user_id === "usr_c05")!;
    expect((await s.post("/api/reviews").send({ order_id: meeraOrder.id, rating: 5, text: "Great!" })).status).toBe(403);
    const o = (await buy(s, "prd_chai", 1, false)).body.orders[0];
    expect((await s.post("/api/reviews").send({ order_id: o.id, rating: 5, text: "Lovely chai" })).status).toBe(201);
    expect((await s.post("/api/reviews").send({ order_id: o.id, rating: 4, text: "Again" })).status).toBe(409);

    const post = await s.post("/api/posts").send({ media_type: "photo", media_url: "https://images.unsplash.com/photo-1544787219-7f47ccb76574", caption: "Evening chai!", tagged_product_ids: ["prd_chai"] });
    expect(post.status).toBe(201);
    expect(post.body.is_verified_purchase).toBe(true);
    expect((await s.post("/api/posts").send({ media_type: "photo", media_url: "javascript:alert(1)", caption: "x x x", tagged_product_ids: ["prd_chai"] })).status).toBe(400);
    expect((await s.post("/api/posts").send({ media_type: "text", caption: "Bad tag", tagged_product_ids: ["prd_nope"] })).status).toBe(400);
    const detail = (await request(env.app).get("/api/products/prd_chai")).body;
    expect(detail.ugc.some((u: any) => u.id === post.body.id)).toBe(true);
    expect(detail.reviews.length).toBe(1);
  });
});

describe("voice", () => {
  it("search returns real persisted products within budget", async () => {
    const r = await request(env.app).post("/api/voice/intent").set("x-vipani-client", "web").send({ transcript: "Show me monsoon footwear under 1200 rupees" });
    expect(r.body.intent).toMatchObject({ intent: "search", category: "Footwear", max_price_inr: 1200, locality_id: "loc_hsr_s2" });
    expect(r.body.products.length).toBeGreaterThan(0);
    const ids = new Set(env.c.store.read("products").map((p) => p.id));
    for (const p of r.body.products) {
      expect(ids.has(p.id)).toBe(true);
      expect(p.price_inr).toBeLessThanOrEqual(1200);
    }
  });

  it("voice buy requires sign-in and returns a confirmation action instead of creating an order", async () => {
    const anon = await request(env.app).post("/api/voice/intent").set("x-vipani-client", "web").send({ transcript: "buy raingrip sandals" });
    expect(anon.body.action).toBeUndefined();
    const s = await login(env.app, "ananya@vipani.demo");
    const count = env.c.store.read("orders").length;
    const r = await s.post("/api/voice/intent").send({ transcript: "buy 2 raingrip sandals" });
    expect(r.body.intent.intent).toBe("buy_product");
    expect(r.body.action).toMatchObject({ type: "confirm_purchase", qty: 2, total_inr: 1998 });
    expect(env.c.store.read("orders").length).toBe(count);
  });

  it("understands Hindi and Kannada keywords", async () => {
    const hi = await request(env.app).post("/api/voice/intent").set("x-vipani-client", "web").send({ transcript: "1200 से कम चप्पल दिखाओ" });
    expect(hi.body.intent).toMatchObject({ language: "hi", category: "Footwear", max_price_inr: 1200 });
    const kn = await request(env.app).post("/api/voice/intent").set("x-vipani-client", "web").send({ transcript: "ಕಾಫಿ ಟ್ರೆಂಡಿಂಗ್" });
    expect(kn.body.intent).toMatchObject({ language: "kn", intent: "trending", category: "Coffee & Snacks" });
  });

  it("who_bought never reveals counts under the threshold", async () => {
    const r = await request(env.app).post("/api/voice/intent").set("x-vipani-client", "web").send({ transcript: "how many neighbours bought raingrip sandals" });
    expect(r.body.intent.intent).toBe("who_bought");
    expect(r.body.reply).toMatch(/Fewer than 3/);
  });
});

describe("reset", () => {
  it("Reset Demo JSON restores every seeded entity and clears sessions", async () => {
    const s = await login(env.app, "ananya@vipani.demo");
    await buy(s, "prd_raingrip", 1, true);
    const admin = await login(env.app, "admin@vipani.demo");
    expect((await admin.post("/api/admin/reset").send({ confirm: "nope" })).status).toBe(400);
    expect((await admin.post("/api/admin/reset").send({ confirm: "RESET" })).status).toBe(200);
    expect(env.c.store.read("sessions")).toEqual([]);
    expect(env.c.store.read("orders").length).toBe(28);
    expect(env.c.store.findById("products", "prd_raingrip")!.stock).toBe(25);
    expect((await s.get("/api/orders")).status).toBe(401);
    expect(env.c.store.read("feed_ads").filter((a) => a.is_eligible).length).toBe(6);
  });
});
