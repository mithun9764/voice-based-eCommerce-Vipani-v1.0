/**
 * Admin KPI dashboard (AnalyticsProcessor) and live locality order-as-ad notifications.
 * Every test runs against an isolated copy of the seed data.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { key, login, makeEnv, type TestEnv } from "./helpers";
import { nthOrderPotential } from "../src/utils/growth";
import { MASKED_NAME } from "../src/processors/NotificationProcessor";

let env: TestEnv;
beforeEach(() => { env = makeEnv(); });
afterEach(() => env.cleanup());

type Session = Awaited<ReturnType<typeof login>>;
const buy = (s: Session, product_id: string, share: boolean) =>
  s.post("/api/orders").send({ product_id, qty: 1, channel: "web", share_to_feed: share, confirm: true, idempotency_key: key() });

describe("admin analytics: access", () => {
  it("is admin-only on the server", async () => {
    const guest = await request(env.app).get("/api/admin/analytics").set("x-vipani-client", "web");
    expect(guest.status).toBe(401);
    for (const email of ["ananya@vipani.demo", "urbanbrew@vipani.demo"]) {
      const s = await login(env.app, email);
      expect((await s.get("/api/admin/analytics")).status).toBe(403);
    }
    expect(() => env.c.analytics.getDashboard({ id: "usr_c01", role: "customer", vendor_id: null, status: "active" })).toThrow();
    const admin = await login(env.app, "admin@vipani.demo");
    expect((await admin.get("/api/admin/analytics?range=7d")).status).toBe(200);
  });

  it("rejects bad filters", async () => {
    const admin = await login(env.app, "admin@vipani.demo");
    expect((await admin.get("/api/admin/analytics?vendor_id=ven_nope")).status).toBe(400);
    expect((await admin.get("/api/admin/analytics?conversion_factor=abc")).status).toBe(400);
  });
});

describe("admin analytics: KPIs are computed from the JSON data", () => {
  it("orders, GMV, AOV and channel split match the orders collection", async () => {
    const admin = await login(env.app, "admin@vipani.demo");
    const r = await admin.get("/api/admin/analytics?range=all");
    const done = env.c.store.read("orders").filter((o) => o.status === "completed_demo");
    const gmv = done.reduce((a, o) => a + o.total_inr, 0);
    expect(r.body.summary.orders.value).toBe(done.length);
    expect(r.body.summary.gmv_inr.value).toBe(gmv);
    expect(r.body.summary.aov_inr.value).toBe(Math.round(gmv / done.length));
    const ch = r.body.sales.channel_split;
    expect(ch.voice + ch.web + ch.reorder).toBe(done.length);
    expect(r.body.summary.gmv_inr.delta_pct).toBeNull(); // no previous period for "all"
    const daily = r.body.sales.daily.reduce((a: number, d: { gmv_inr: number }) => a + d.gmv_inr, 0);
    expect(daily).toBe(gmv);
  });

  it("n-th order potential follows the spec formula for every vendor and responds to the conversion factor", async () => {
    const admin = await login(env.app, "admin@vipani.demo");
    const r = await admin.get("/api/admin/analytics?range=30d&conversion_factor=0.5");
    expect(r.body.assumptions.conversion_factor).toBe(0.5);
    const brew = r.body.vendor_rows.find((v: { vendor_id: string }) => v.vendor_id === "ven_brew");
    const orders = env.c.store.read("orders").filter((o) => o.vendor_id === "ven_brew" && o.status === "completed_demo");
    const impressions = env.c.store.read("feed_ads").filter((a) => a.vendor_id === "ven_brew").reduce((a, x) => a + x.qualified_impressions, 0);
    const revs = env.c.store.read("reviews").filter((x) => x.vendor_id === "ven_brew" && x.moderation_status === "visible");
    expect(brew.growth_inputs.impressions_per_order).toBeCloseTo(impressions / orders.length, 2);
    expect(brew.growth_inputs.positive_sentiment_ratio).toBeCloseTo(revs.filter((x) => x.rating >= 4).length / revs.length, 2);
    const base = brew.growth_inputs.base_orders;
    const expected = base * (1 + (brew.growth_inputs.impressions_per_order / 100) * brew.growth_inputs.positive_sentiment_ratio * 0.5);
    expect(brew.growth.projected_orders).toBeCloseTo(expected, 1);
    for (const v of r.body.vendor_rows) expect(v.growth).toEqual(nthOrderPotential(v.growth_inputs, 0.5));
    const lifts = r.body.leaderboard.map((v: { growth: { lift_pct: number } }) => v.growth.lift_pct);
    expect(lifts).toEqual([...lifts].sort((a: number, b: number) => b - a));
    const def = await admin.get("/api/admin/analytics?range=30d");
    expect(def.body.assumptions.conversion_factor).toBe(0.15);
  });

  it("sentiment, ad spend and vendor filter stay consistent", async () => {
    const admin = await login(env.app, "admin@vipani.demo");
    const r = await admin.get("/api/admin/analytics?range=all");
    const s = r.body.feedback.sentiment;
    expect(s.positive + s.neutral + s.negative).toBe(r.body.feedback.reviews);
    expect(r.body.ad_spend.paid_on_vipani_inr).toBe(0);
    const saved = r.body.vendor_rows.reduce((a: number, v: { estimated_ad_spend_saved_inr: number }) => a + v.estimated_ad_spend_saved_inr, 0);
    expect(r.body.ad_spend.estimated_saved_inr).toBeCloseTo(saved, 2);
    const one = await admin.get("/api/admin/analytics?range=all&vendor_id=ven_brew");
    expect(one.body.vendor_rows.map((v: { vendor_id: string }) => v.vendor_id)).toEqual(["ven_brew"]);
    expect(one.body.summary.orders.value).toBe(env.c.store.read("orders").filter((o) => o.vendor_id === "ven_brew" && o.status === "completed_demo").length);
  });

  it("a new voice order moves GMV and the voice channel share", async () => {
    const admin = await login(env.app, "admin@vipani.demo");
    const before = (await admin.get("/api/admin/analytics?range=7d")).body;
    const s = await login(env.app, "rahul@vipani.demo");
    await s.post("/api/orders").send({ product_id: "prd_beans", qty: 1, channel: "voice", share_to_feed: true, confirm: true, idempotency_key: key() });
    const after = (await admin.get("/api/admin/analytics?range=7d")).body;
    expect(after.summary.orders.value).toBe(before.summary.orders.value + 1);
    expect(after.sales.channel_split.voice).toBe(before.sales.channel_split.voice + 1);
    expect(after.community.notifications).toBe(before.community.notifications + 1);
  });
});

describe("locality notifications", () => {
  it("a shared order notifies neighbours (named only on opt-in); a private order does not", async () => {
    const priya = await login(env.app, "priya@vipani.demo"); // opted in to show_name_in_proof
    const ananya = await login(env.app, "ananya@vipani.demo"); // not opted in
    const before = env.c.store.read("notifications").length;

    await buy(ananya, "prd_rice", false);
    expect(env.c.store.read("notifications").length).toBe(before);

    await buy(priya, "prd_coldbrew", true);
    await buy(ananya, "prd_spray", true);
    const all = env.c.store.read("notifications");
    expect(all.length).toBe(before + 2);
    const [pn, an] = all.slice(-2);
    expect(pn).toMatchObject({ recipient_user_id: "all_locality_users", locality_id: "loc_hsr_s2", type: "order_product_ad", buyer_display_name: "Priya N." });
    expect(pn.message).toMatch(/^Priya N\. just bought .+ \(₹[\d,]+\) from .+!$/);
    expect(an.buyer_display_name).toBe(MASKED_NAME);
    expect(an.message).not.toContain("Ananya");

    // Buyers don't get their own purchase; neighbours do.
    const ananyaFeed = (await ananya.get("/api/notifications")).body;
    expect(ananyaFeed.items.some((n: { id: string }) => n.id === an.id)).toBe(false);
    expect(ananyaFeed.items[0].id).toBe(pn.id);
  });

  it("read and click tracking drive the CTR, and cancellation removes the notification", async () => {
    const rahul = await login(env.app, "rahul@vipani.demo");
    const sneha = await login(env.app, "sneha@vipani.demo");
    const order = await buy(rahul, "prd_beans", true);
    const n = env.c.store.read("notifications").at(-1)!;

    const feed = (await sneha.get("/api/notifications")).body;
    expect(feed.items.find((x: { id: string }) => x.id === n.id).read).toBe(false);
    expect(feed.unread).toBeGreaterThan(0);
    const click = await sneha.post(`/api/notifications/${n.id}/click`);
    expect(click.body.product_id).toBe("prd_beans");
    const stored = env.c.store.findById("notifications", n.id)!;
    expect(stored.read_by_user_ids).toContain("usr_c07");
    expect(stored.clicked_by_user_ids).toEqual(["usr_c07"]);
    await sneha.post(`/api/notifications/${n.id}/click`); // idempotent
    expect(env.c.store.findById("notifications", n.id)!.clicked_by_user_ids).toHaveLength(1);

    await sneha.post("/api/notifications/read").send({ ids: "all" });
    expect((await sneha.get("/api/notifications")).body.unread).toBe(0);

    const admin = await login(env.app, "admin@vipani.demo");
    const kpi = (await admin.get("/api/admin/analytics?range=all")).body.community;
    expect(kpi.notification_ctr_pct).toBeCloseTo(Math.round((kpi.notification_clicks / kpi.notification_reads) * 1000) / 10, 5);

    const orderId = order.body.order?.id ?? order.body.orders?.[0]?.id;
    expect((await rahul.post(`/api/orders/${orderId}/cancel`)).status).toBe(200);
    expect((await sneha.get("/api/notifications")).body.items.some((x: { id: string }) => x.id === n.id)).toBe(false);
    expect((await sneha.post(`/api/notifications/${n.id}/click`)).status).toBe(404);
  });

  it("requires sign-in, and the privacy flag is user-controlled", async () => {
    expect((await request(env.app).get("/api/notifications").set("x-vipani-client", "web")).status).toBe(401);
    const s = await login(env.app, "ananya@vipani.demo");
    const r = await s.patch("/api/me/privacy").send({ privacy: { share_purchases_to_feed: true, show_name_in_proof: true } });
    expect(r.status).toBe(200);
    await buy(s, "prd_spray", true);
    const n = env.c.store.read("notifications").at(-1)!;
    expect(n.buyer_display_name).toBe("Ananya R.");
    const rahul = await login(env.app, "rahul@vipani.demo");
    const seen = () => rahul.get("/api/notifications").then((r) => r.body.items.find((x: { id: string }) => x.id === n.id));
    expect((await seen()).message).toMatch(/^Ananya R\. just bought/);
    await s.patch("/api/me/privacy").send({ privacy: { show_name_in_proof: false } });
    const after = await seen();
    expect(after.buyer_display_name).toBe(MASKED_NAME);
    expect(after.message).not.toContain("Ananya");
  });
});

describe("voice: KPIs and neighbour alerts", () => {
  const say = (s: Session, transcript: string, route = "/home") => s.post("/api/voice/intent").send({ transcript, current_route: route });

  it("admin hears KPIs, the n-th order leader and platform ad savings", async () => {
    const admin = await login(env.app, "admin@vipani.demo");
    const kpi = await say(admin, "Read today's HSR Sector 2 KPIs", "/admin/dashboard");
    expect(kpi.body.intent).toBe("kpi_summary");
    expect(kpi.body.ui_action).toMatchObject({ type: "navigate", to: "/admin/dashboard?range=7d" });
    expect(kpi.body.spoken_reply).toMatch(/last 7 days: \d+ orders/);

    const lead = await say(admin, "Which vendor has the highest n-th order potential growth?");
    expect(lead.body.intent).toBe("nth_order_leader");
    const top = env.c.analytics.getDashboard({ id: "usr_admin", role: "admin", vendor_id: null, status: "active" }, { range: "30d" }).leaderboard[0];
    expect(lead.body.spoken_reply).toContain(top.name);

    const saved = await say(admin, "How much ad spend did vendors save?");
    expect(saved.body.intent).toBe("platform_ad_savings");
    expect(saved.body.spoken_reply).toMatch(/paid nothing for ads/);

    const nav = await say(admin, "open the kpi dashboard");
    expect(nav.body.ui_actions.some((a: { to?: string }) => a.to?.startsWith("/admin/dashboard"))).toBe(true);
  });

  it("non-admins are refused the KPI commands", async () => {
    const vendor = await login(env.app, "urbanbrew@vipani.demo");
    const r = await say(vendor, "Read today's HSR Sector 2 KPIs");
    expect(r.body.status).toBe("denied");
  });

  it("customer hears what neighbours just bought, which marks those alerts read", async () => {
    const rahul = await login(env.app, "rahul@vipani.demo");
    await buy(rahul, "prd_beans", true);
    const sneha = await login(env.app, "sneha@vipani.demo");
    const r = await say(sneha, "What did my neighbours just buy?");
    expect(r.body.intent).toBe("neighbour_purchases");
    expect(r.body.spoken_reply).toMatch(/Rahul M\. just bought/);
    expect(r.body.ui_action).toMatchObject({ type: "navigate", to: "/locality/feed" });
    const newest = env.c.store.read("notifications").at(-1)!;
    expect(newest.read_by_user_ids).toContain("usr_c07");
  });

  it("customer can hide their name in purchase alerts by voice", async () => {
    const priya = await login(env.app, "priya@vipani.demo");
    const r = await say(priya, "hide my name in purchase alerts");
    expect(r.body.intent).toBe("privacy_update");
    const u = env.c.store.findById("users", "usr_c03")!;
    expect(u.privacy.show_name_in_proof).toBe(false);
    expect(u.privacy.show_name_on_posts).toBe(true); // posts setting untouched
  });
});
