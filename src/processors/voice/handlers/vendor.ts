/**
 * Vendor voice commands: stock, price, auto-ad toggles and shop insights. Product
 * names are matched only against the speaker's OWN catalogue, and every write goes
 * through VendorProcessor / ProductProcessor, which re-check ownership.
 */
import type { Product } from "../../../types";
import { formatInr } from "../../../utils/catalog";
import { DAY_MS, toIst } from "../../../utils/time";
import { bestProduct } from "../match";
import type { HandlerResult, VoiceCommand, VoiceDeps, VoiceTurn } from "../types";

const V = ["vendor"] as const;

function shop(d: VoiceDeps, t: VoiceTurn) {
  return d.vendors.getVendorForOwner(t.actor!);
}

function analytics(d: VoiceDeps, t: VoiceTurn) {
  const v = shop(d, t);
  return v ? d.vendors.getVendorAnalytics(t.actor!, v.id) : null;
}

const noShop: HandlerResult = { intent: "vendor_no_shop", actions: [{ type: "navigate", to: "/vendor" }], reply: "Set up your shop first, then I can manage it by voice." };

function ownProduct(d: VoiceDeps, t: VoiceTurn, phrase: string): Product | undefined {
  const v = shop(d, t);
  if (!v) return undefined;
  const mine = d.ctx.store.read("products").filter((p) => p.vendor_id === v.id);
  return bestProduct(phrase, mine) ?? (t.productId ? mine.find((p) => p.id === t.productId) : undefined);
}

const whichProduct = (intent: string): HandlerResult => ({
  intent, status: "unrecognized",
  reply: "Which of your products? Say its name, for example “update stock for cold brew to 15”.",
});

/** Common words vendors use when describing customer feedback, for a light-touch summary. */
const THEMES: Array<[string, RegExp]> = [
  ["fresh", /\bfresh/i], ["packaging", /\bpack(ag|ed|ing)/i], ["taste", /\b(taste|tasty|delicious|flavou?r)/i],
  ["value for money", /\b(value|worth|price|cheap|afford)/i], ["quick delivery", /\b(quick|fast|on time|delivery|pickup)/i],
  ["comfort", /\b(comfort|soft|cushion)/i], ["quality", /\b(quality|sturdy|durable|well made)/i], ["friendly service", /\b(friendly|helpful|service|staff)/i],
];

export const vendorCommands: VoiceCommand[] = [
  {
    name: "update_stock",
    roles: [...V],
    patterns: [
      /\b(?:update|set|change|make|put)\b.*\bstock\b(?: (?:of|for|on))? ?(?<name>.*?) (?:to|as|at) (?<qty>\d+)/,
      /\b(?:update|set|change)\b (?<name>.+?) stock (?:to|at|as) (?<qty>\d+)/,
      /\brestock (?<name>.+?) (?:with|by) (?<delta>\d+)/,
      /\badd (?<delta>\d+) (?:more )?(?:units? |pieces? |packs? )?(?:to|of) (?:the )?(?<name>.+?) stock\b/,
    ],
    handler: async (d, t, m) => {
      const g = m.groups ?? {};
      const isAdd = g.delta !== undefined;
      const phrase = g.name || t.text;
      const qty = Number(isAdd ? g.delta : g.qty);
      const p = ownProduct(d, t, phrase);
      if (!p) return whichProduct("update_stock");
      const updated = await d.vendors.updateVendorStock(t.actor!, p.id, isAdd ? { delta: qty } : { stock: qty });
      return {
        intent: "update_stock", mutated: true, remember: { productId: p.id },
        actions: [{ type: "navigate", to: "/vendor?tab=products" }, { type: "highlight", target: `vproduct-${p.id}` }, { type: "refresh" }],
        reply: `Done. ${p.name} now has ${updated.stock} in stock${updated.stock <= 5 ? ", which is running low" : ""}.`,
      };
    },
  },
  {
    name: "update_price",
    roles: [...V],
    patterns: [/\b(?:update|set|change|make|drop|raise|lower)\b.*\bprice\b(?: (?:of|for|on))? ?(.*?) (?:to|as|at) (?:rs )?(\d+)/, /\b(?:update|set|change)\b (.+?) price (?:to|at|as) (?:rs )?(\d+)/],
    handler: (d, t, m) => {
      const p = ownProduct(d, t, m[1] || t.text);
      if (!p) return whichProduct("update_price");
      const price = Number(m[2]);
      if (price > p.mrp_inr) {
        return { intent: "update_price", reply: `${formatInr(price)} is above the MRP of ${formatInr(p.mrp_inr)} for ${p.name}. Update the MRP on your products tab first.` };
      }
      return {
        intent: "update_price", remember: { productId: p.id },
        reply: `Change ${p.name} from ${formatInr(p.price_inr)} to ${formatInr(price)}? Say yes to confirm.`,
        confirm: {
          prompt: `${p.name}: ${formatInr(p.price_inr)} → ${formatInr(price)}`,
          run: async () => {
            await d.products.updateProduct(t.actor!, p.id, { price_inr: price });
            return {
              intent: "update_price", status: "confirmed", mutated: true,
              actions: [{ type: "navigate", to: "/vendor?tab=products" }, { type: "highlight", target: `vproduct-${p.id}` }, { type: "refresh" }],
              reply: `${p.name} is now ${formatInr(price)}.`,
            };
          },
        },
      };
    },
  },
  {
    name: "toggle_auto_ad",
    roles: [...V],
    patterns: [
      /\b(?:toggle|turn|switch|set)\b.*\bauto ?ads?\b/,
      /\b(?:enable|disable|pause|resume|stop|start)\b.*\bauto ?ads?\b/,
      /\b(?:turn|switch) (?:on|off)\b.*\b(?:ads?|cards?)\b/,
    ],
    handler: async (d, t) => {
      const v = shop(d, t);
      if (!v) return noShop;
      const on = /\b(on|enable|resume|start)\b/.test(t.text) ? true : /\b(off|disable|pause|stop)\b/.test(t.text) ? false : undefined;
      const forPart = /\bfor (.+)$/.exec(t.text)?.[1];
      const p = forPart ? ownProduct(d, t, forPart) : undefined;
      if (forPart && !p) return whichProduct("toggle_auto_ad");
      if (p) {
        const next = on ?? !p.allow_auto_ads;
        await d.products.updateProduct(t.actor!, p.id, { allow_auto_ads: next });
        return {
          intent: "toggle_auto_ad", mutated: true, remember: { productId: p.id },
          actions: [{ type: "navigate", to: "/vendor?tab=products" }, { type: "highlight", target: `vproduct-${p.id}` }, { type: "refresh" }],
          reply: next ? `Auto-ads are on for ${p.name}; it gets a neighbour card once ${d.ctx.settings.proofThreshold} buyers share it in a week.` : `Auto-ads are off for ${p.name}. Its neighbour card is paused.`,
        };
      }
      const next = on ?? !v.auto_ads_enabled;
      await d.vendors.updateAdToggle(t.actor!, v.id, next);
      return {
        intent: "toggle_auto_ad", mutated: true, actions: [{ type: "refresh" }, { type: "highlight", target: "auto-ads" }],
        reply: next ? "Automatic neighbour cards are on for your whole shop." : "Automatic neighbour cards are paused for your whole shop.",
      };
    },
  },
  {
    name: "my_ad_savings",
    roles: [...V],
    patterns: [/\b(ad|ads|advertising|marketing) (spend|money|budget|value|cost)\b/, /\b(did|have|has) (i|we|my shop) saved?\b/, /\bhow much.*\bsaved?\b/],
    handler: (d, t) => {
      const a = analytics(d, t);
      if (!a) return noShop;
      const weekly = /\b(week|weekly|7 days)\b/.test(t.text);
      return {
        intent: "my_ad_savings", actions: [{ type: "navigate", to: "/vendor" }, { type: "highlight", target: "ad-value" }],
        reply: `Your neighbour cards have earned an estimated ${formatInr(Math.round(a.totals.estimated_ad_value_inr))} in ad value so far, from ${a.totals.organic_impressions} qualified views at ₹${a.cpm_inr} per thousand.` +
          (weekly ? " I don't split it by week yet, so that's the running total." : ` ${a.totals.live_cards} card${a.totals.live_cards === 1 ? " is" : "s are"} live now.`),
      };
    },
  },
  {
    name: "top_product",
    roles: [...V],
    weak: true,
    patterns: [/\b(which|what)\b.*\b(product|item)\b.*\b(most|best|top)\b/, /\b(most|top) (neighbour |neighbor )?(orders|ordered|sold|bought|selling)\b/, /\b(best ?seller|top product|top seller)\b/],
    handler: (d, t) => {
      if (/\b(summari[sz]e|feedback|reviews?)\b/.test(t.text)) return null;
      const a = analytics(d, t);
      if (!a) return noShop;
      const top = [...a.products].sort((x, y) => y.orders - x.orders || y.revenue_inr - x.revenue_inr)[0];
      if (!top || !top.orders) return { intent: "top_product", reply: "You don't have any orders yet." };
      return {
        intent: "top_product", remember: { productId: top.product_id },
        actions: [{ type: "navigate", to: "/vendor?tab=products" }, { type: "highlight", target: `vproduct-${top.product_id}` }],
        reply: `${top.name} leads with ${top.orders} neighbour orders worth ${formatInr(top.revenue_inr)}, and ${top.consenting_buyers_7d} sharing buyers this week.`,
      };
    },
  },
  {
    name: "read_reviews",
    roles: [...V],
    weak: true,
    patterns: [/\b(read|show|tell me|what are|any)\b.*\b(reviews?|feedback|ratings?)\b/, /^(my )?(latest |recent |new )?(customer )?(reviews|feedback)$/],
    handler: (d, t) => {
      if (/\bsummari[sz]e\b/.test(t.text)) return null;
      const a = analytics(d, t);
      if (!a) return noShop;
      const list = a.feedback.slice(0, 2);
      if (!list.length) return { intent: "read_reviews", reply: "No customer reviews yet." };
      return {
        intent: "read_reviews", data: { reviews: a.feedback.slice(0, 5) },
        actions: [{ type: "navigate", to: "/vendor?tab=feedback" }],
        reply: list.map((r) => `${r.author_name} gave ${r.product_name} ${r.rating} stars: “${r.text.slice(0, 80)}”`).join(". ") + ".",
      };
    },
  },
  {
    name: "summarize_feedback",
    roles: [...V],
    patterns: [/\bsummari[sz]e\b.*\b(feedback|reviews?)\b/, /\bfeedback summary\b/],
    handler: (d, t) => {
      const a = analytics(d, t);
      if (!a) return noShop;
      const named = ownProduct(d, t, /\b(?:on|for|of|about) (.+)$/.exec(t.text)?.[1] ?? "");
      const target = named
        ? a.products.find((p) => p.product_id === named.id)
        : [...a.products].sort((x, y) => y.orders - x.orders)[0];
      if (!target) return { intent: "summarize_feedback", reply: "You don't have any products yet." };
      const reviews = d.reviews.listByProduct(target.product_id);
      if (!reviews.length) return { intent: "summarize_feedback", reply: `${target.name} has no reviews yet.` };
      const avg = Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10;
      const themes = THEMES.filter(([, re]) => reviews.some((r) => re.test(r.text))).map(([n]) => n).slice(0, 3);
      const low = reviews.filter((r) => r.rating <= 3).length;
      return {
        intent: "summarize_feedback", data: { reviews: reviews.slice(0, 5) }, remember: { productId: target.product_id },
        actions: [{ type: "navigate", to: "/vendor?tab=feedback" }],
        reply: `${target.name}: ${reviews.length} review${reviews.length > 1 ? "s" : ""} averaging ${avg} stars${themes.length ? `, mostly mentioning ${themes.join(", ")}` : ""}. ${low ? `${low} rated it 3 stars or lower.` : "No low ratings so far."}`,
      };
    },
  },
  {
    name: "low_stock",
    roles: [...V],
    weak: true,
    patterns: [/\b(low (on )?stock|running low|out of stock|needs? restock|restock list)\b/],
    handler: (d, t) => {
      const a = analytics(d, t);
      if (!a) return noShop;
      const low = a.products.filter((p) => p.stock <= 5).sort((x, y) => x.stock - y.stock);
      return {
        intent: "low_stock", actions: [{ type: "navigate", to: "/vendor?tab=products" }],
        reply: low.length ? `${low.length} running low: ${low.slice(0, 4).map((p) => `${p.name} (${p.stock})`).join(", ")}.` : "Nothing is running low. Every product has more than 5 in stock.",
      };
    },
  },
  {
    name: "vendor_sales",
    roles: [...V],
    weak: true,
    patterns: [/\b(how many|my|today s|todays|this week s) (orders|sales)\b/, /\b(sales|orders|revenue) (today|this week)\b/, /\bhow (am i|is my shop|are we) doing\b/],
    handler: (d, t) => {
      const a = analytics(d, t);
      if (!a) return noShop;
      const today = toIst(d.ctx.clock()).ymd;
      const todayRow = a.daily.find((x) => x.day === today);
      const since = d.ctx.clock().getTime() - 7 * DAY_MS;
      const week = a.daily.filter((x) => Date.parse(`${x.day}T00:00:00+05:30`) >= since);
      const wOrders = week.reduce((s, x) => s + x.orders, 0);
      const wRev = week.reduce((s, x) => s + x.revenue_inr, 0);
      return {
        intent: "vendor_sales", actions: [{ type: "navigate", to: "/vendor?tab=orders" }],
        reply: `Today: ${todayRow?.orders ?? 0} orders worth ${formatInr(todayRow?.revenue_inr ?? 0)}. This week: ${wOrders} orders and ${formatInr(wRev)}.`,
      };
    },
  },
];
