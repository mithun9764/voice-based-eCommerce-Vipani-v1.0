/**
 * Hands-free voice layer: role-aware routing, spoken confirmations, audit logs and
 * the ElevenLabs proxy. Every test runs against an isolated copy of the seed data.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { login, makeEnv, type TestEnv } from "./helpers";

let env: TestEnv;
beforeEach(() => { env = makeEnv(); });
afterEach(() => env.cleanup());

type Session = Awaited<ReturnType<typeof login>>;
const guestSay = (transcript: string, extra: Record<string, unknown> = {}) =>
  request(env.app).post("/api/voice/intent").set("x-vipani-client", "web").send({ transcript, ...extra });
const say = (s: Session, transcript: string, extra: Record<string, unknown> = {}) =>
  s.post("/api/voice/intent").send({ transcript, current_route: "/home", ...extra });

describe("voice: discovery", () => {
  it("search returns real persisted products within budget and a filter action", async () => {
    const r = await guestSay("Show me monsoon footwear under 1200 rupees");
    expect(r.status).toBe(200);
    expect(r.body.intent).toBe("search");
    expect(r.body.data.parsed).toMatchObject({ category: "Footwear", max_price_inr: 1200, locality_id: "loc_hsr_s2" });
    expect(r.body.ui_action).toMatchObject({ type: "filter" });
    expect(r.body.ui_action.to).toContain("/shop?");
    const ids = new Set(env.c.store.read("products").map((p) => p.id));
    expect(r.body.data.products.length).toBeGreaterThan(0);
    for (const p of r.body.data.products) {
      expect(ids.has(p.id)).toBe(true);
      expect(p.price_inr).toBeLessThanOrEqual(1200);
    }
    expect(r.body.spoken_reply.split(/[.!?](\s|$)/).filter((x: string) => x?.trim()).length).toBeLessThanOrEqual(3);
  });

  it("understands Hindi and Kannada keywords", async () => {
    const hi = await guestSay("1200 से कम चप्पल दिखाओ");
    expect(hi.body.language).toBe("hi");
    expect(hi.body.data.parsed).toMatchObject({ category: "Footwear", max_price_inr: 1200 });
    const kn = await guestSay("ಕಾಫಿ ಟ್ರೆಂಡಿಂಗ್");
    expect(kn.body).toMatchObject({ language: "kn", intent: "trending" });
  });

  it("finds open bakeries through product tags", async () => {
    const r = await guestSay("open bakeries");
    expect(r.body.intent).toBe("find_vendor");
    for (const v of r.body.data.vendors) expect(["ven_brew", "ven_green"]).toContain(v.id);
  });

  it("who bought never reveals counts under the threshold, and resolves 'this' from the page", async () => {
    const r = await guestSay("who bought or liked this?", { current_route: "/product/prd_raingrip" });
    expect(r.body.intent).toBe("who_bought");
    expect(r.body.spoken_reply).toMatch(/Fewer than 3/);
    const hot = await guestSay("who bought this", { active_product_id: "prd_coldbrew" });
    expect(hot.body.spoken_reply).toMatch(/4 neighbours/);
  });
});

describe("voice: spoken confirmations", () => {
  it("hero demo: search → who bought → buy hands-free → 'yes and share' → live neighbour card", async () => {
    const s = await login(env.app, "ananya@vipani.demo");
    const search = await say(s, "raingrip sandals under 1200");
    expect(search.body.data.products[0].id).toBe("prd_raingrip");
    const who = await say(s, "who bought or liked this?");
    expect(who.body.spoken_reply).toContain("RainGrip");

    const before = env.c.store.read("orders").length;
    const ask = await say(s, "buy this hands-free");
    expect(ask.body.status).toBe("needs_confirmation");
    expect(ask.body.spoken_reply).toMatch(/Confirm order for ₹999/);
    expect(ask.body.confirmation.token).toBeTruthy();
    expect(ask.body.ui_actions.some((a: any) => a.type === "modal")).toBe(true);
    expect(env.c.store.read("orders").length).toBe(before); // nothing placed yet

    const yes = await say(s, "Yes, and share it", { confirm_token: ask.body.confirmation.token });
    expect(yes.body).toMatchObject({ status: "confirmed", mutated: true });
    expect(env.c.store.read("orders").length).toBe(before + 1);
    const order = env.c.store.read("orders").at(-1)!;
    expect(order).toMatchObject({ product_id: "prd_raingrip", channel: "voice", share_to_feed: true });
    expect(yes.body.ui_actions).toContainEqual({ type: "navigate", to: "/community?filter=ads" });
    expect(yes.body.ui_actions).toContainEqual({ type: "highlight", target: "ad-ad_107" });
    const feed = (await request(env.app).get("/api/feed?filter=ads")).body;
    expect(feed.some((i: any) => i.ad?.product_id === "prd_raingrip")).toBe(true);

    // A second "yes" cannot place a duplicate order.
    const again = await say(s, "yes");
    expect(again.body.intent).toBe("confirm_none");
    expect(env.c.store.read("orders").length).toBe(before + 1);
  });

  it("'no' cancels, stale tokens and expired prompts change nothing", async () => {
    const s = await login(env.app, "ananya@vipani.demo");
    const before = env.c.store.read("orders").length;
    await say(s, "buy cold brew");
    expect((await say(s, "no")).body.status).toBe("cancelled");

    await say(s, "buy cold brew");
    expect((await say(s, "yes", { confirm_token: "vc_wrong" })).body.status).toBe("error");

    await say(s, "buy cold brew");
    env.clock.now = new Date(env.clock.now.getTime() + 3 * 60_000);
    expect((await say(s, "yes")).body.spoken_reply).toMatch(/timed out/);
    expect(env.c.store.read("orders").length).toBe(before);
  });

  it("voice review on the review page, then a feed post", async () => {
    const s = await login(env.app, "ananya@vipani.demo");
    const ask = await say(s, "Give a 5-star review saying the packaging was great", { current_route: "/review/ord_s26" });
    expect(ask.body.status).toBe("needs_confirmation");
    const yes = await say(s, "yes", { confirm_token: ask.body.confirmation.token });
    expect(yes.body.status).toBe("confirmed");
    const review = env.c.store.read("reviews").find((r) => r.order_id === "ord_s26")!;
    expect(review).toMatchObject({ rating: 5, text: "The packaging was great", user_id: "usr_c01" });

    const post = await say(s, "post this purchase to the locality feed");
    expect(post.body.status).toBe("needs_confirmation");
    await say(s, "yes", { confirm_token: post.body.confirmation.token });
    const created = env.c.store.read("ugc_posts").at(-1)!;
    expect(created).toMatchObject({ user_id: "usr_c01", tagged_product_ids: ["prd_cookies"], is_verified_purchase: true });
  });

  it("privacy can be changed by voice", async () => {
    const s = await login(env.app, "ananya@vipani.demo");
    const r = await say(s, "hide my name on posts");
    expect(r.body).toMatchObject({ intent: "privacy_update", mutated: true });
    expect(env.c.store.findById("users", "usr_c01")!.privacy.show_name_on_posts).toBe(false);
    const help = await say(s, "How do I turn off showing my name in neighbour proof?");
    expect(help.body.spoken_reply).toMatch(/A neighbour in Sector 2/);
  });
});

describe("voice: roles", () => {
  it("customers and guests cannot run vendor or admin commands", async () => {
    const s = await login(env.app, "ananya@vipani.demo");
    const r = await say(s, "update stock for cold brew to 15");
    expect(r.body.status).toBe("denied");
    expect(env.c.store.findById("products", "prd_coldbrew")!.stock).toBe(30);
    const g = await guestSay("hide ad 104");
    expect(g.body.status).toBe("denied");
    expect(env.c.store.findById("feed_ads", "ad_104")!.moderation_status).toBe("active");
  });

  it("vendor: stock, price (confirmed), auto-ad toggle and honest ad-value wording", async () => {
    const v = await login(env.app, "urbanbrew@vipani.demo");
    const stock = await say(v, "Update stock for cold brew to fifteen", { current_route: "/vendor" });
    expect(stock.body).toMatchObject({ intent: "update_stock", mutated: true });
    expect(env.c.store.findById("products", "prd_coldbrew")!.stock).toBe(15);

    const price = await say(v, "change price of cold brew to 170");
    expect(price.body.status).toBe("needs_confirmation");
    expect(env.c.store.findById("products", "prd_coldbrew")!.price_inr).toBe(180);
    await say(v, "yes");
    expect(env.c.store.findById("products", "prd_coldbrew")!.price_inr).toBe(170);

    const toggle = await say(v, "Toggle auto-ad off for millet cookies");
    expect(toggle.body.intent).toBe("toggle_auto_ad");
    expect(env.c.store.findById("products", "prd_cookies")!.allow_auto_ads).toBe(false);

    const saved = await say(v, "How much ad spend did I save this week?");
    expect(saved.body.spoken_reply).toMatch(/estimated/);
    const top = await say(v, "Which product has the most neighbour orders?");
    expect(top.body.intent).toBe("top_product");
    expect((await say(v, "Summarize feedback on my top product")).body.intent).toBe("summarize_feedback");
    expect((await say(v, "Read my latest customer reviews")).body.intent).toBe("read_reviews");

    // Vendors cannot touch another shop's products.
    await say(v, "update stock for raingrip sandals to 1");
    expect(env.c.store.findById("products", "prd_raingrip")!.stock).toBe(25);
  });

  it("admin: hide an ad by spoken id, approve pending shops, daily summary", async () => {
    const a = await login(env.app, "admin@vipani.demo");
    const hide = await say(a, "Hide ad ID ad_104");
    expect(hide.body.status).toBe("needs_confirmation");
    await say(a, "yes", { confirm_token: hide.body.confirmation.token });
    expect(env.c.store.findById("feed_ads", "ad_104")!.moderation_status).toBe("blocked");

    const approve = await say(a, "Approve pending vendor listings");
    expect(approve.body.spoken_reply).toMatch(/Stationery/);
    await say(a, "yes");
    expect(env.c.store.findById("vendors", "ven_stat")!.approval_status).toBe("approved");

    const summary = await say(a, "Give me today's HSR Layout Sector 2 summary");
    expect(summary.body.intent).toBe("daily_summary");
    expect(summary.body.data.facts.length).toBeGreaterThan(3);
    expect((await say(a, "How many organic purchase ads were created today?")).body.intent).toBe("ads_created_today");
  });
});

describe("voice: audit log & speech proxy", () => {
  it("logs every turn with redaction, readable only by admins", async () => {
    await guestSay("my email is ananya at vipani dot demo", { current_route: "/login" }).then((r) => {
      expect(r.body.ui_actions).toContainEqual({ type: "auth_request_otp", email: "ananya@vipani.demo" });
    });
    const s = await login(env.app, "ananya@vipani.demo");
    await say(s, "update stock for cold brew to 15");
    expect((await s.get("/api/admin/voice-logs")).status).toBe(403);

    const admin = await login(env.app, "admin@vipani.demo");
    const res = await admin.get("/api/admin/voice-logs");
    expect(res.status).toBe(200);
    const logs = res.body.logs;
    expect(logs.length).toBeGreaterThanOrEqual(2);
    expect(Object.keys(logs[0]).sort()).toEqual(["created_at", "detected_intent", "id", "role", "route", "spoken_reply", "status", "transcript", "user_id"]);
    const email = logs.find((l: any) => l.detected_intent === "auth_email");
    expect(email.transcript).toContain("[email]");
    expect(email.transcript).not.toContain("ananya");
    expect(logs.find((l: any) => l.status === "denied")).toMatchObject({ role: "customer", user_id: "usr_c01" });
    expect(env.c.store.read("voice_logs").length).toBe(logs.length);
  });

  it("/api/voice/speak refuses without a server key (503 → browser fallback) and validates voice ids", async () => {
    const r = await request(env.app).post("/api/voice/speak").set("x-vipani-client", "web").send({ text: "Hello", role: "customer" });
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("voice_unavailable");
    const bad = await request(env.app).post("/api/voice/speak").set("x-vipani-client", "web").send({ text: "Hello", voice_id: "../../etc" });
    expect(bad.status).toBe(400);
    expect((await request(env.app).get("/api/voice/status")).body.enabled).toBe(false);
  });
});
