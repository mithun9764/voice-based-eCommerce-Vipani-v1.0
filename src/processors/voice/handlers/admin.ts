/**
 * Admin voice commands: moderation of neighbour cards, vendor approvals and the
 * daily HSR Layout Sector 2 summary. Hiding cards and approving shops always wait
 * for a spoken "yes"; FeedAdProcessor / VendorProcessor re-check the admin role.
 */
import type { FeedAd } from "../../../types";
import { formatInr } from "../../../utils/catalog";
import { toIst } from "../../../utils/time";
import { isActivePurchase } from "../../proof";
import { bestProduct, bestVendor } from "../match";
import type { VoiceCommand, VoiceDeps, VoiceTurn } from "../types";

const A = ["admin"] as const;

const isToday = (d: VoiceDeps, iso: string) => toIst(new Date(iso)).ymd === toIst(d.ctx.clock()).ymd;

/** "ad_104", "ad 104", "ad underscore 104", "card 104" or "the cold brew ad". */
function findAd(d: VoiceDeps, t: VoiceTurn): FeedAd | undefined {
  const ads = d.ctx.store.read("feed_ads");
  const id = /\b(?:ad|card|id)(?:_| underscore | number | )?(\d{1,6})\b/.exec(t.text)?.[1] ?? /\b(\d{3,6})\b/.exec(t.text)?.[1];
  if (id) return ads.find((a) => a.id === `ad_${id}`) ?? ads.find((a) => a.id.endsWith(id));
  const raw = /\bad_[a-z0-9]+\b/.exec(t.text)?.[0];
  if (raw) return ads.find((a) => a.id === raw);
  const p = bestProduct(t.text.replace(/\b(ad|ads|card|cards|feed)\b/g, " "), d.ctx.store.read("products"));
  return p ? ads.find((a) => a.product_id === p.id) : undefined;
}

const adLabel = (d: VoiceDeps, ad: FeedAd) => `${ad.id} for ${d.ctx.store.findById("products", ad.product_id)?.name ?? "a removed product"}`;

const pctSay = (n: number | null) => (n === null ? null : `${n > 0 ? "up" : n < 0 ? "down" : "flat at"} ${Math.abs(Math.round(n))}%`);

export const adminCommands: VoiceCommand[] = [
  {
    name: "kpi_summary",
    roles: [...A],
    patterns: [/\bkpis?\b/, /\bkey (metrics|numbers)\b/, /\b(read|tell me|give me)\b.*\b(metrics|analytics)\b/, /\b(analytics|kpi) dashboard\b/],
    handler: (d, t) => {
      const k = d.analytics.getDashboard(t.actor, { range: "7d" });
      const s = k.summary;
      const today = k.sales.daily.at(-1);
      const gmvTrend = pctSay(s.gmv_inr.delta_pct);
      return {
        intent: "kpi_summary",
        actions: [{ type: "navigate", to: "/admin/dashboard?range=7d" }, { type: "highlight", target: "kpis" }],
        data: { facts: [
          { label: "Orders (7d)", value: String(s.orders.value) }, { label: "GMV (7d)", value: formatInr(s.gmv_inr.value) },
          { label: "Avg order", value: formatInr(s.aov_inr.value) }, { label: "Avg rating", value: s.avg_rating.value?.toFixed(1) ?? "—" },
          { label: "Orders today", value: String(today?.orders ?? 0) }, { label: "Notification CTR", value: `${k.community.notification_ctr_pct}%` },
        ] },
        reply: `HSR Sector 2, last 7 days: ${s.orders.value} orders and ${formatInr(s.gmv_inr.value)} GMV${gmvTrend ? `, ${gmvTrend}` : ""}, ${formatInr(s.aov_inr.value)} average order and ${s.avg_rating.value?.toFixed(1) ?? "no"} star rating, with ${today?.orders ?? 0} orders today. ` +
          `Notification click-through is ${k.community.notification_ctr_pct}% and voice drives ${k.sales.voice_share_pct}% of orders.`,
      };
    },
  },
  {
    name: "nth_order_leader",
    roles: [...A],
    patterns: [/\b(n ?th|nth|end) order\b/, /\b(compounding|growth potential|potential growth)\b/, /\bwhich (vendor|shop)\b.*\b(grow|growth|potential)\b/],
    handler: (d, t) => {
      const k = d.analytics.getDashboard(t.actor, { range: "30d" });
      const [top, next] = k.leaderboard;
      const actions = [{ type: "navigate" as const, to: "/admin/dashboard" }, { type: "highlight" as const, target: "leaderboard" }];
      if (!top || top.growth.lift_pct <= 0) return { intent: "nth_order_leader", actions, reply: "No vendor has organic proof impressions yet, so there's no n-th order lift to project." };
      return {
        intent: "nth_order_leader", actions,
        reply: `${top.name} has the highest n-th order potential: +${top.growth.lift_pct.toFixed(2)}%, projecting ${top.growth.projected_orders.toFixed(1)} orders from ${top.growth_inputs.base_orders} at a ${k.assumptions.conversion_factor} conversion factor.` +
          (next ? ` ${next.name} is next at +${next.growth.lift_pct.toFixed(2)}%.` : ""),
      };
    },
  },
  {
    name: "platform_ad_savings",
    roles: [...A],
    patterns: [/\b(ad|ads|advertising|marketing) (spend|money|budget|cost)\b/, /\bhow much\b.*\bsaved?\b/, /\b(vendors?|shops?)\b.*\bsaved?\b/],
    handler: (d, t) => {
      const k = d.analytics.getDashboard(t.actor, { range: "all" });
      const a = k.ad_spend;
      const impressions = k.vendor_rows.reduce((s, v) => s + v.qualified_impressions, 0);
      return {
        intent: "platform_ad_savings",
        actions: [{ type: "navigate", to: "/admin/dashboard?range=all" }, { type: "highlight", target: "ad-spend" }],
        reply: `Vendors saved an estimated ${formatInr(Math.round(a.estimated_saved_inr))} in ad spend from ${impressions} organic impressions at ₹${k.assumptions.cpm_inr} per thousand, and paid nothing for ads. ` +
          `Buying the same ${k.summary.orders.value} orders through paid ads would have cost about ${formatInr(a.traditional_inr)}.`,
      };
    },
  },
  {
    name: "flagged_ads",
    roles: [...A],
    patterns: [/\b(flagged|blocked|reported|hidden|paused|problem|suspicious)\b.*\b(ads?|cards?)\b/, /\b(ads?|cards?)\b.*\b(need|needing) (attention|review)\b/],
    handler: (d, t) => {
      const all = d.feedAds.listAllAds(t.actor);
      const flagged = all.filter((a) => a.moderation_status === "blocked" || (a.is_eligible && !a.displayable));
      const actions = [{ type: "navigate" as const, to: "/admin?tab=moderation" }];
      if (!flagged.length) {
        const live = all.filter((a) => a.displayable).length;
        return { intent: "flagged_ads", actions, reply: `No flagged cards right now. ${live} neighbour cards are live; say “hide ad” and its number to block one.` };
      }
      return {
        intent: "flagged_ads", actions,
        reply: `${flagged.length} card${flagged.length > 1 ? "s" : ""} need attention: ${flagged.slice(0, 3).map((a) => `${a.id}, ${a.product_name}, ${a.moderation_status === "blocked" ? "blocked" : "paused by the shop"}`).join("; ")}.`,
      };
    },
  },
  {
    name: "hide_ad",
    roles: [...A],
    patterns: [/\b(hide|block|remove|take down|pull)\b.*\b(ad|ads|card|cards)\b/, /\b(hide|block) (ad|card)_?\d+/],
    handler: (d, t) => {
      const ad = findAd(d, t);
      if (!ad) return { intent: "hide_ad", status: "unrecognized", actions: [{ type: "navigate", to: "/admin?tab=moderation" }], reply: "Which card? Say its number, like “hide ad 104”." };
      if (ad.moderation_status === "blocked") return { intent: "hide_ad", reply: `${adLabel(d, ad)} is already hidden.` };
      return {
        intent: "hide_ad",
        reply: `Hide card ${adLabel(d, ad)} from the Sector 2 feed? Say yes to confirm.`,
        confirm: {
          prompt: `Hide ${ad.id}`,
          run: async () => {
            await d.feedAds.moderateAd(t.actor, ad.id, "blocked", "Hidden by admin via voice");
            return {
              intent: "hide_ad", status: "confirmed", mutated: true,
              actions: [{ type: "navigate", to: "/admin?tab=moderation" }, { type: "highlight", target: `adrow-${ad.id}` }, { type: "refresh" }],
              reply: `${ad.id} is hidden. Say “restore ${ad.id.replace("_", " ")}” to bring it back.`,
            };
          },
        },
      };
    },
  },
  {
    name: "restore_ad",
    roles: [...A],
    patterns: [/\b(restore|unhide|unblock|reinstate|bring back)\b.*\b(ad|card)\b/],
    handler: async (d, t) => {
      const ad = findAd(d, t);
      if (!ad) return { intent: "restore_ad", status: "unrecognized", reply: "Which card should I restore? Say its number." };
      await d.feedAds.moderateAd(t.actor, ad.id, "active");
      return {
        intent: "restore_ad", mutated: true, actions: [{ type: "navigate", to: "/admin?tab=moderation" }, { type: "highlight", target: `adrow-${ad.id}` }, { type: "refresh" }],
        reply: `${adLabel(d, ad)} is active again; it shows whenever it meets the neighbour threshold.`,
      };
    },
  },
  {
    name: "approve_vendors",
    roles: [...A],
    patterns: [/\bapprove\b/, /\b(pending|new) (vendor|shop|seller)s? ?(listings|applications|registrations|requests)?\b/],
    handler: (d, t) => {
      const pending = d.vendors.listVendors({ includeAll: true, actor: t.actor }).filter((v) => v.approval_status === "pending");
      const actions = [{ type: "navigate" as const, to: "/admin?tab=approvals" }];
      if (!pending.length) return { intent: "approve_vendors", actions, reply: "There are no pending shop listings." };
      const named = bestVendor(t.text.replace(/\b(approve|pending|vendor|vendors|listing|listings|shop|shops)\b/g, " "), pending);
      const targets = named ? [named] : pending;
      if (!/\bapprove\b/.test(t.text)) {
        return { intent: "pending_vendors", actions, reply: `${pending.length} shop${pending.length > 1 ? "s" : ""} waiting: ${pending.map((v) => `${v.name} (${v.category})`).join(", ")}. Say “approve pending listings” to approve.` };
      }
      return {
        intent: "approve_vendors", actions,
        reply: `Approve ${targets.length === 1 ? targets[0].name : `${targets.length} shops: ${targets.map((v) => v.name).join(", ")}`}? Say yes to publish ${targets.length === 1 ? "it" : "them"} in Sector 2.`,
        confirm: {
          prompt: `Approve ${targets.map((v) => v.name).join(", ")}`,
          run: async () => {
            for (const v of targets) await d.vendors.approveVendor(t.actor!, v.id);
            return {
              intent: "approve_vendors", status: "confirmed", mutated: true, actions: [...actions, { type: "refresh" }],
              reply: `Approved ${targets.map((v) => v.name).join(", ")}. ${targets.length === 1 ? "It's" : "They're"} now visible to neighbours.`,
            };
          },
        },
      };
    },
  },
  {
    name: "daily_summary",
    roles: [...A],
    patterns: [/\b(today s|todays|daily|today) (hsr |sector 2 |locality )*(layout )?(sector 2 )?(summary|report|overview|stats|numbers)\b/, /\b(summary|report|overview)\b.*\btoday\b/, /\bhow (is|was) (sector 2|the locality|hsr)\b/],
    handler: (d, t) => {
      const stats = d.locality.getLocalityStats();
      const orders = d.ctx.store.read("orders").filter((o) => isActivePurchase(o) && isToday(d, o.created_at));
      const revenue = orders.reduce((s, o) => s + o.total_inr, 0);
      const cardsToday = d.ctx.store.read("feed_ads").filter((a) => isToday(d, a.created_at)).length;
      const pending = d.ctx.store.read("vendors").filter((v) => v.approval_status === "pending").length;
      const voice = d.logs.stats(t.actor, new Date(d.ctx.clock().getTime() - 24 * 3600_000).toISOString());
      return {
        intent: "daily_summary", actions: [{ type: "navigate", to: "/admin" }],
        data: { facts: [
          { label: "Orders today", value: String(orders.length) }, { label: "Demo GMV today", value: formatInr(revenue) },
          { label: "Live neighbour cards", value: String(stats.live_proof_cards) }, { label: "New cards today", value: String(cardsToday) },
          { label: "Pending shops", value: String(pending) }, { label: "Voice commands (24h)", value: String(voice.total) },
        ] },
        reply: `Today in HSR Layout Sector 2: ${orders.length} orders worth ${formatInr(revenue)}, ${stats.live_proof_cards} live neighbour cards and ${cardsToday} new today. ${pending} shop${pending === 1 ? " awaits" : "s await"} approval and ${stats.open_now} of ${stats.approved_vendors} shops are open now.`,
      };
    },
  },
  {
    name: "ads_created_today",
    roles: [...A],
    patterns: [/\bhow many\b.*\b(ads?|cards?)\b/, /\b(new|organic)\b.*\b(ads?|cards?)\b.*\btoday\b/],
    handler: (d, t) => {
      const all = d.feedAds.listAllAds(t.actor);
      const today = all.filter((a) => isToday(d, a.created_at));
      const liveToday = today.filter((a) => a.displayable).length;
      return {
        intent: "ads_created_today", actions: [{ type: "navigate", to: "/admin?tab=moderation" }],
        reply: `${today.length} organic purchase card${today.length === 1 ? " was" : "s were"} created today, ${liveToday} of them live. ${all.filter((a) => a.displayable).length} cards are live in total.`,
      };
    },
  },
  {
    name: "voice_logs",
    roles: [...A],
    patterns: [/\bvoice (logs?|history|audit|commands)\b/],
    handler: (d, t) => {
      const s = d.logs.stats(t.actor, new Date(d.ctx.clock().getTime() - 24 * 3600_000).toISOString());
      return {
        intent: "voice_logs", actions: [{ type: "navigate", to: "/admin?tab=voice" }],
        reply: `${s.total} voice commands in the last 24 hours: ${s.by_status.success + s.by_status.confirmed} completed, ${s.by_status.denied} denied and ${s.by_status.unrecognized} not understood.`,
      };
    },
  },
];
