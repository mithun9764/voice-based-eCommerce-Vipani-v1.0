/**
 * AnalyticsProcessor — admin KPI suite for HSR Layout Sector 2, computed on every request
 * from the JSON collections (no stored or hard-coded chart values).
 *
 * Period filter: 7d | 30d | all. Trend deltas compare against the immediately preceding
 * period of the same length (none for "all"). The vendor filter narrows order, review and
 * vendor KPIs; community KPIs always describe the whole locality.
 *
 * Honesty notes (also shown in the UI):
 *  - Qualified impressions are cumulative (they are not stored per day), so impression-based
 *    metrics use all-time totals.
 *  - "Estimated ad spend saved" = qualified impressions × CPM ÷ 1000 (assumed CPM).
 *  - "Traditional ad spend" = what the same orders would cost through a paid-ads funnel at an
 *    assumed CTR and conversion rate. Both are illustrative estimates, not money that moved.
 *  - Vendors pay ₹0 for ads on Vipani, so Revenue ÷ paid spend is unbounded; the efficiency
 *    ratio is therefore reported against the traditional-spend equivalent.
 */
import type { Order, Review } from "../types";
import { badRequest } from "../utils/errors";
import { nthOrderPotential, type GrowthInputs } from "../utils/growth";
import { DAY_MS, toIst } from "../utils/time";
import { requireRole, type Actor, type ProcessorContext } from "./context";
import { estimatedAdValue, isActivePurchase } from "./proof";

export type AnalyticsRange = "7d" | "30d" | "all";
const RANGES: Record<AnalyticsRange, number | null> = { "7d": 7, "30d": 30, all: null };

export interface AnalyticsQuery { range?: unknown; vendor_id?: unknown; conversion_factor?: unknown }

const pct = (num: number, den: number) => (den ? Math.round((num / den) * 1000) / 10 : 0);
const delta = (cur: number, prev: number | null) => (prev === null ? null : prev === 0 ? (cur > 0 ? null : 0) : Math.round(((cur - prev) / prev) * 1000) / 10);
const round2 = (n: number) => Math.round(n * 100) / 100;

export class AnalyticsProcessor {
  constructor(private ctx: ProcessorContext) {}

  getDashboard(actor: Actor | null, q: AnalyticsQuery = {}) {
    requireRole(actor, "admin");
    const range = (typeof q.range === "string" && q.range in RANGES ? q.range : "30d") as AnalyticsRange;
    const s = this.ctx.settings;
    const cf = q.conversion_factor === undefined || q.conversion_factor === "" ? s.conversionFactor : Number(q.conversion_factor);
    if (!Number.isFinite(cf) || cf < 0 || cf > 5) throw badRequest("conversion_factor must be between 0 and 5.");

    const st = this.ctx.store;
    const users = st.read("users");
    const vendors = st.read("vendors");
    const products = st.read("products");
    const allOrders = st.read("orders");
    const reviews = st.read("reviews").filter((r) => r.moderation_status === "visible");
    const posts = st.read("ugc_posts").filter((p) => p.moderation_status === "visible");
    const ads = st.read("feed_ads");
    const sessions = st.read("sessions");
    const voiceLogs = st.read("voice_logs");
    const notifications = st.read("notifications");

    const vendorId = typeof q.vendor_id === "string" && q.vendor_id ? q.vendor_id : null;
    if (vendorId && !vendors.some((v) => v.id === vendorId)) throw badRequest("Unknown vendor.");

    const now = this.ctx.clock().getTime();
    const days = RANGES[range];
    const start = days ? now - days * DAY_MS : Number.NEGATIVE_INFINITY;
    const prevStart = days ? start - days * DAY_MS : null;
    const inCur = (iso: string) => Date.parse(iso) >= start && Date.parse(iso) <= now;
    const inPrev = (iso: string) => prevStart !== null && Date.parse(iso) >= prevStart && Date.parse(iso) < start;

    const forVendor = <T extends { vendor_id: string }>(xs: T[]) => (vendorId ? xs.filter((x) => x.vendor_id === vendorId) : xs);
    const active = forVendor(allOrders.filter(isActivePurchase));
    const cur = active.filter((o) => inCur(o.created_at));
    const prev = prevStart === null ? null : active.filter((o) => inPrev(o.created_at));
    const gmv = (xs: Order[]) => xs.reduce((sum, o) => sum + o.total_inr, 0);
    const aov = (xs: Order[]) => (xs.length ? Math.round(gmv(xs) / xs.length) : 0);

    /* -------------------------------------------------- orders & sales */
    const buyersCur = new Map<string, number>();
    for (const o of cur) buyersCur.set(o.user_id, (buyersCur.get(o.user_id) ?? 0) + 1);
    const repeatBuyers = [...buyersCur.values()].filter((n) => n >= 2).length;
    const firstDay = days ? now - (days - 1) * DAY_MS : Math.min(now, ...active.map((o) => Date.parse(o.created_at)));
    const nDays = Math.min(120, Math.max(1, Math.round((now - firstDay) / DAY_MS) + 1));
    const series = Array.from({ length: nDays }, (_, i) => ({ day: toIst(new Date(now - (nDays - 1 - i) * DAY_MS)).ymd, gmv_inr: 0, orders: 0, units: 0 }));
    const byDay = new Map(series.map((d) => [d.day, d]));
    for (const o of cur) {
      const d = byDay.get(toIst(new Date(o.created_at)).ymd);
      if (d) { d.gmv_inr += o.total_inr; d.orders += 1; d.units += o.qty; }
    }
    const channel = { voice: 0, web: 0, reorder: 0 };
    for (const o of cur) channel[o.channel] += 1;

    /* -------------------------------------------------- feedback */
    const reviewsScoped = forVendor(reviews);
    const reviewsCur = reviewsScoped.filter((r) => inCur(r.created_at));
    const sentiment = (xs: Review[]) => ({
      positive: xs.filter((r) => r.rating >= 4).length,
      neutral: xs.filter((r) => r.rating === 3).length,
      negative: xs.filter((r) => r.rating <= 2).length,
    });
    const avgRating = (xs: Review[]) => (xs.length ? round2(xs.reduce((a, r) => a + r.rating, 0) / xs.length) : null);
    const mediaOrderIds = new Set<string>([
      ...reviews.filter((r) => r.photo_urls.length > 0).map((r) => r.order_id),
      ...posts.filter((p) => p.order_id && p.media_type !== "text").map((p) => p.order_id as string),
    ]);
    const productName = new Map(products.map((p) => [p.id, p.name]));
    const vendorName = new Map(vendors.map((v) => [v.id, v.name]));
    const perProduct = new Map<string, Review[]>();
    for (const r of reviewsScoped) perProduct.set(r.product_id, [...(perProduct.get(r.product_id) ?? []), r]);
    const productRatings = [...perProduct.entries()].map(([pid, rs]) => {
      const sm = sentiment(rs);
      return {
        product_id: pid, name: productName.get(pid) ?? "(removed)", vendor_name: vendorName.get(rs[0].vendor_id) ?? "",
        avg_rating: avgRating(rs)!, reviews: rs.length, positive_ratio: round2(sm.positive / rs.length), negative: sm.negative,
      };
    });
    const topRated = productRatings.filter((p) => p.avg_rating >= 4).sort((a, b) => b.avg_rating - a.avg_rating || b.reviews - a.reviews).slice(0, 5);
    const atRisk = productRatings.filter((p) => p.avg_rating < 3.5 || p.positive_ratio < 0.6).sort((a, b) => a.avg_rating - b.avg_rating).slice(0, 5);

    /* -------------------------------------------------- community */
    const locUsers = users.filter((u) => u.locality_id === s.localityId);
    const activeLoggedIn = new Set(sessions.filter((x) => !x.revoked_at && Date.parse(x.expires_at) > now && inCur(x.last_seen_at)).map((x) => x.user_id));
    const allCur = allOrders.filter((o) => isActivePurchase(o) && inCur(o.created_at));
    const transacting = new Set(allCur.map((o) => o.user_id));
    const sharers = new Set(allCur.filter((o) => o.share_to_feed).map((o) => o.user_id));
    const namedSharers = [...sharers].filter((id) => users.find((u) => u.id === id)?.privacy.show_name_in_proof);
    const orderById = new Map(allOrders.map((o) => [o.id, o]));
    const notifCur = notifications.filter((n) => {
      const o = orderById.get(n.order_id);
      return o && isActivePurchase(o) && o.share_to_feed && inCur(n.created_at) && (!vendorId || n.vendor_id === vendorId);
    });
    const reads = notifCur.reduce((a, n) => a + n.read_by_user_ids.length, 0);
    const clicks = notifCur.reduce((a, n) => a + n.clicked_by_user_ids.length, 0);
    const voiceCur = voiceLogs.filter((l) => inCur(l.created_at));
    const voiceUsers = new Set(voiceCur.filter((l) => l.user_id).map((l) => l.user_id as string));
    const activeMembers = new Set([...activeLoggedIn, ...transacting, ...voiceUsers]);

    /* -------------------------------------------------- vendors */
    const costPerPaidOrder = (s.cpmInr / 1000) / ((s.paidCtrPct / 100) * (s.paidCvrPct / 100));
    const vendorRows = forVendor(vendors.filter((v) => v.approval_status === "approved").map((v) => ({ ...v, vendor_id: v.id }))).map((v) => {
      const vAllOrders = allOrders.filter((o) => o.vendor_id === v.id && isActivePurchase(o));
      const vCur = vAllOrders.filter((o) => inCur(o.created_at));
      const vPrev = prevStart === null ? null : vAllOrders.filter((o) => inPrev(o.created_at));
      const impressions = ads.filter((a) => a.vendor_id === v.id).reduce((a, x) => a + x.qualified_impressions, 0);
      const vReviews = reviews.filter((r) => r.vendor_id === v.id);
      const inputs: GrowthInputs = {
        base_orders: vCur.length,
        impressions_per_order: vAllOrders.length ? round2(impressions / vAllOrders.length) : 0,
        positive_sentiment_ratio: vReviews.length ? round2(vReviews.filter((r) => r.rating >= 4).length / vReviews.length) : 0,
      };
      const revenue = gmv(vCur);
      const traditional = Math.round(vCur.length * costPerPaidOrder);
      return {
        vendor_id: v.id, name: v.name, category: v.category,
        revenue_inr: revenue, orders: vCur.length, revenue_growth_pct: vPrev ? delta(revenue, gmv(vPrev)) : null,
        qualified_impressions: impressions,
        estimated_ad_spend_saved_inr: estimatedAdValue(impressions, s.cpmInr),
        traditional_ad_spend_inr: traditional,
        paid_ad_spend_inr: 0,
        efficiency_ratio: traditional ? round2(revenue / traditional) : null,
        reviews: vReviews.length, avg_rating: avgRating(vReviews),
        growth_inputs: inputs,
        growth: nthOrderPotential(inputs, cf),
      };
    }).sort((a, b) => b.revenue_inr - a.revenue_inr);
    const leaderboard = [...vendorRows].sort((a, b) => b.growth.lift_pct - a.growth.lift_pct || b.growth.projected_orders - a.growth.projected_orders);
    const totalSaved = round2(vendorRows.reduce((a, v) => a + v.estimated_ad_spend_saved_inr, 0));
    const totalTraditional = vendorRows.reduce((a, v) => a + v.traditional_ad_spend_inr, 0);

    const curGmv = gmv(cur);
    const prevGmv = prev ? gmv(prev) : null;
    return {
      range, vendor_id: vendorId, generated_at: new Date(now).toISOString(),
      period: { start: Number.isFinite(start) ? new Date(start).toISOString() : null, end: new Date(now).toISOString(), compare_start: prevStart ? new Date(prevStart).toISOString() : null },
      assumptions: {
        conversion_factor: cf, default_conversion_factor: s.conversionFactor, cpm_inr: s.cpmInr,
        paid_ctr_pct: s.paidCtrPct, paid_cvr_pct: s.paidCvrPct, cost_per_paid_order_inr: Math.round(costPerPaidOrder),
      },
      vendors: vendors.filter((v) => v.approval_status === "approved").map((v) => ({ id: v.id, name: v.name })),
      summary: {
        orders: { value: cur.length, delta_pct: prev ? delta(cur.length, prev.length) : null },
        gmv_inr: { value: curGmv, delta_pct: delta(curGmv, prevGmv) },
        aov_inr: { value: aov(cur), delta_pct: prev ? delta(aov(cur), aov(prev)) : null },
        avg_rating: { value: avgRating(reviewsScoped), delta_pct: null },
        sale_growth_rate_pct: prev ? delta(curGmv, prevGmv) : null,
        estimated_ad_spend_saved_inr: totalSaved,
      },
      sales: {
        daily: series,
        channel_split: channel,
        voice_share_pct: pct(channel.voice, cur.length),
        repeat_purchase_rate_pct: pct(repeatBuyers, buyersCur.size),
        buyers: buyersCur.size,
        previous: prev ? { orders: prev.length, gmv_inr: prevGmv } : null,
      },
      feedback: {
        avg_rating: avgRating(reviewsScoped), reviews: reviewsScoped.length, reviews_in_period: reviewsCur.length,
        sentiment: sentiment(reviewsScoped),
        ugc_attach_rate_pct: pct(cur.filter((o) => mediaOrderIds.has(o.id)).length, cur.length),
        top_rated: topRated, at_risk: atRisk,
      },
      community: {
        community_size: locUsers.length,
        customers: locUsers.filter((u) => u.role === "customer").length,
        active_logged_in: activeLoggedIn.size,
        transacting_members: transacting.size,
        proof_opt_in_rate_pct: pct(sharers.size, transacting.size),
        name_in_proof_opt_in_rate_pct: pct(namedSharers.length, transacting.size),
        notifications: notifCur.length,
        notification_reads: reads,
        notification_clicks: clicks,
        notification_ctr_pct: pct(clicks, reads),
      },
      voice: {
        commands: voiceCur.length,
        users: voiceUsers.size,
        adoption_rate_pct: pct(voiceUsers.size, activeMembers.size),
        completed_pct: pct(voiceCur.filter((l) => l.status === "success" || l.status === "confirmed").length, voiceCur.length),
      },
      ad_spend: {
        estimated_saved_inr: totalSaved,
        traditional_inr: totalTraditional,
        paid_on_vipani_inr: 0,
        efficiency_ratio: totalTraditional ? round2(vendorRows.reduce((a, v) => a + v.revenue_inr, 0) / totalTraditional) : null,
      },
      vendor_rows: vendorRows,
      leaderboard,
    };
  }
}

export type AnalyticsDashboard = ReturnType<AnalyticsProcessor["getDashboard"]>;
