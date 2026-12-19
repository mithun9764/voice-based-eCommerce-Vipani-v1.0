/**
 * Customer voice commands beyond shopping search: social proof, availability,
 * privacy, verified reviews, feed posts and cart checkout. Each one calls the
 * same processor method the UI uses, so every rule (verified purchase, consent,
 * stock, idempotency) is enforced in exactly one place.
 */
import type { OrderView, PrivacySettings, ProductCardView } from "../../../types";
import { formatInr } from "../../../utils/catalog";
import type { HandlerResult, VoiceCommand, VoiceDeps, VoiceTurn } from "../types";
import { bestProduct } from "../match";

const C = ["customer"] as const;

const card = (d: VoiceDeps, t: VoiceTurn, id?: string): ProductCardView | undefined => {
  if (!id) return undefined;
  try { return d.products.getProductDetail(id, t.actor); } catch { return undefined; }
};

/** Product named in the utterance, else the one in focus ("this"). */
function productFor(d: VoiceDeps, t: VoiceTurn, phrase = t.text): ProductCardView | undefined {
  const named = bestProduct(phrase, d.ctx.store.read("products").filter((p) => p.is_visible));
  return card(d, t, named?.id) ?? card(d, t, t.productId);
}

const noProduct = (intent: string): HandlerResult => ({
  intent, status: "unrecognized",
  reply: "Which product do you mean? Open it, or say its name, like “who liked the cold brew”.",
});

function activeOrders(d: VoiceDeps, t: VoiceTurn): OrderView[] {
  return d.orders.getUserOrders(t.actor!).filter((o) => o.status === "completed_demo");
}

/** Order to review: the open review page, else one for the focus product, else the latest unreviewed. */
function orderToReview(d: VoiceDeps, t: VoiceTurn, phrase: string): OrderView | undefined {
  const orders = activeOrders(d, t);
  if (t.orderId) {
    const o = orders.find((x) => x.id === t.orderId);
    if (o) return o;
  }
  const named = bestProduct(phrase, d.ctx.store.read("products"));
  const pid = named?.id ?? t.productId;
  const unreviewed = orders.filter((o) => !o.reviewed);
  return (pid && unreviewed.find((o) => o.product_id === pid)) || (pid && orders.find((o) => o.product_id === pid)) || unreviewed[0];
}

const quote = (s: string) => s.trim().replace(/^["“]|["”]$/g, "");
/** Text after "saying"/"that"/"with the comment" in the ORIGINAL transcript (keeps punctuation and case). */
function spokenText(raw: string): string | undefined {
  const m = raw.match(/\b(?:saying|that says|which says|with the (?:comment|text|note)|comment|caption)\s*[:,-]?\s*(.+)$/i)
    ?? raw.match(/\bstars?\b[^a-z]*(?:and |, )?(?:say |that )(.+)$/i);
  const text = m ? quote(m[1]) : undefined;
  return text && text.length >= 3 ? text.charAt(0).toUpperCase() + text.slice(1) : undefined;
}

export const customerCommands: VoiceCommand[] = [
  {
    name: "neighbour_purchases",
    roles: [...C],
    patterns: [
      /\bwhat (did|have|are) (my )?(neighbours?|neighbors?|people( nearby)?)\b.*\b(buy|bought|buying)\b/,
      /\b(read|check|any|show|open)\b.*\b(my )?(notifications?|alerts?)\b/,
      /\bwhat s new (in|around) (sector 2|hsr|the locality|my locality|here)\b/,
      /\b(who|what) just bought\b/,
    ],
    handler: async (d, t) => {
      const { items, unread } = d.notifications.listForUser(t.actor, { limit: 3 });
      const actions = [{ type: "navigate" as const, to: "/locality/feed" }];
      if (!items.length) return { intent: "neighbour_purchases", actions, reply: "No neighbour purchases have been shared yet. I'll show them here as they happen." };
      // Reading them aloud counts as seeing them.
      await d.notifications.markRead(t.actor, items.map((n) => n.id));
      const said = items.map((n) => n.message.replace(/!$/, "")).join(". ");
      return {
        intent: "neighbour_purchases", actions, mutated: true,
        reply: `${unread ? `${unread} new. ` : ""}${said}.`,
      };
    },
  },
  {
    name: "who_liked",
    roles: [...C, "guest"],
    patterns: [
      /\b(who|anyone|people|neighbours?|neighbors?)\b.*\b(liked?|loved?|reviewed|rated|recommends?)\b/,
      /\b(read|show|tell me|what are)( me)?( the)? (reviews?|ratings?)\b/,
      /\bwhat do (people|neighbours|neighbors|others) (say|think)\b/,
      /^(reviews?|ratings?)( for| of| on)?\b/,
    ],
    handler: (d, t) => {
      if (/\bbought\b/.test(t.text)) return null; // "who bought or liked" → shopping parser covers both
      const p = productFor(d, t);
      if (!p) return noProduct("who_liked");
      const reviews = d.reviews.listByProduct(p.id);
      const rating = d.reviews.calculateAverageRating(p.id);
      const recommend = reviews.filter((r) => r.recommends).length;
      const latest = reviews[0];
      return {
        intent: "who_liked", data: { products: [p], reviews: reviews.slice(0, 3) }, remember: { productId: p.id },
        actions: [{ type: "navigate", to: `/product/${p.id}#reviews` }, { type: "highlight", target: "reviews" }],
        reply: rating.count
          ? `${rating.count} verified neighbour${rating.count > 1 ? "s" : ""} rated ${p.name} ${rating.average} stars and ${recommend} recommend it. ${latest ? `${latest.author_name} said: “${latest.text.slice(0, 110)}”` : ""}`.trim()
          : `No verified neighbour has reviewed ${p.name} yet${p.local_buyers_7d ? `, though ${p.local_buyers_7d} bought it this week` : ""}.`,
      };
    },
  },
  {
    name: "availability",
    roles: [...C, "guest"],
    weak: true,
    patterns: [/\b(available|in stock|out of stock|have stock|still selling)\b/, /\bcan i (get|buy) (it|this) (now|today)\b/],
    handler: (d, t) => {
      const p = productFor(d, t);
      if (!p) return noProduct("availability");
      const qty = Number(/\b(\d{1,2})\b/.exec(t.text)?.[1] ?? 1);
      const a = d.products.checkAvailability(p.id, qty);
      const open = p.vendor.is_open_now ? `${p.vendor.name} is open now` : `${p.vendor.name} is closed right now and opens at ${p.vendor.opening_hours.open}`;
      return {
        intent: "availability", data: { products: [p] }, remember: { productId: p.id },
        actions: [{ type: "highlight", target: "stock-status" }],
        reply: a.available ? `Yes, ${a.stock} ${p.name} in stock, and ${open}.` : `${a.reason ?? "Not available right now."} ${open}.`,
      };
    },
  },
  {
    name: "vendor_ad_savings",
    roles: [...C, "guest"],
    patterns: [/\b(ad|ads|advertising|marketing) (spend|money|budget|value|cost)\b.*\b(vendor|shop|seller|they|this|store)\b/, /\b(vendor|shop|seller|store)\b.*\bsaved?\b/],
    handler: (d, t) => {
      const p = productFor(d, t);
      const vid = p?.vendor_id ?? t.memory.vendorId;
      const v = vid ? d.vendors.listVendors().find((x) => x.id === vid) : undefined;
      if (!v) return { intent: "vendor_ad_savings", status: "unrecognized", reply: "Which shop? Open one of its products first, then ask again." };
      const full = d.ctx.store.findById("vendors", v.id)!;
      return {
        intent: "vendor_ad_savings", remember: { vendorId: v.id },
        reply: full.ad_spend_saved_inr > 0
          ? `Neighbour cards have earned ${v.name} an estimated ${formatInr(Math.round(full.ad_spend_saved_inr))} in ad value so far, at an assumed ₹${d.ctx.settings.cpmInr} per thousand views. It's an estimate, not money spent or refunded.`
          : `${v.name} hasn't earned any organic ad value yet; that starts once a product has ${d.ctx.settings.proofThreshold} sharing buyers in a week.`,
      };
    },
  },
  {
    name: "privacy_help",
    roles: [...C, "guest"],
    weak: true,
    patterns: [/\bhow (do|can|could) i\b.*\b(turn off|hide|stop|disable|remove|not show|don t show)\b/, /\b(privacy|is my name (shown|visible)|can neighbours see)\b/],
    handler: (_d, t) => ({
      intent: "privacy_help",
      actions: t.role === "customer" ? [{ type: "navigate", to: "/profile" }, { type: "highlight", target: "privacy" }] : [],
      reply: "Shared purchases show neighbours “A neighbour in Sector 2 just bought…” unless you choose to show your first name, and proof cards only show an anonymous count. " +
        (t.role === "customer" ? "Say “stop sharing my purchases” or “hide my name in purchase alerts” and I'll change it now." : "Sign in to change your sharing settings."),
    }),
  },
  {
    name: "privacy_update",
    roles: [...C],
    patterns: [
      /\b(turn off|hide|stop showing|don t show|do not show|disable|remove) my name\b/,
      /\b(show|turn on|enable) my name\b/,
      /\b(stop|turn off|disable|pause|don t|do not) (sharing|share) my (purchases?|orders?)\b/,
      /\b(start|turn on|enable|resume) (sharing|share) my (purchases?|orders?)\b/,
      /\b(withdraw|remove|delete) (all )?my (past|previous|old|earlier) (purchases?|orders?)\b/,
    ],
    handler: async (d, t) => {
      const u = t.user!;
      const p: PrivacySettings = { ...u.privacy };
      if (/\b(withdraw|remove|delete) (all )?my (past|previous|old|earlier)/.test(t.text)) {
        return {
          intent: "privacy_withdraw",
          reply: "Remove all your past purchases from neighbour counts and stop sharing new ones? Say yes to confirm.",
          confirm: {
            prompt: "Withdraw past purchase sharing",
            run: async () => {
              await d.users.updatePrivacySettings(u.id, { ...p, share_purchases_to_feed: false }, true);
              return { intent: "privacy_withdraw", status: "confirmed", mutated: true, actions: [{ type: "refresh" }], reply: "Done. None of your purchases count towards neighbour cards any more." };
            },
          },
        };
      }
      let reply: string;
      if (/\bname\b/.test(t.text) && /\b(alerts?|notifications?|proof|purchases?|orders?|bought)\b/.test(t.text)) {
        p.show_name_in_proof = /\b(show|turn on|enable) my name\b/.test(t.text);
        reply = p.show_name_in_proof
          ? "Purchases you share will now show your first name and initial to neighbours."
          : "Done. Purchase alerts will say “A neighbour in Sector 2”, including earlier ones.";
      } else if (/\bname\b/.test(t.text)) {
        p.show_name_on_posts = /\b(show|turn on|enable) my name\b/.test(t.text);
        reply = p.show_name_on_posts ? "Your first name will now appear on posts you create." : "Done. Your posts will now say “A neighbour” instead of your name.";
      } else {
        p.share_purchases_to_feed = /\b(start|turn on|enable|resume)\b/.test(t.text);
        reply = p.share_purchases_to_feed
          ? "New purchases will be shared anonymously with neighbours by default."
          : "Done. New purchases won't be shared by default. Say “withdraw my past purchases” to remove earlier ones too.";
      }
      await d.users.updatePrivacySettings(u.id, p, false);
      return { intent: "privacy_update", mutated: true, reply, actions: [{ type: "toast", message: "Privacy settings updated", tone: "success" }, { type: "refresh" }] };
    },
  },
  {
    name: "write_review",
    roles: [...C],
    patterns: [/\b([1-5]) ?stars?\b/, /\b(rate|rating of|give it|give this)( it| this)? ([1-5])\b(?! (packs?|units?))/],
    handler: (d, t) => {
      const rating = Number(/\b([1-5]) ?stars?\b/.exec(t.text)?.[1] ?? /\b(?:rate|rating of|give it|give this)(?: it| this)? ([1-5])\b/.exec(t.text)?.[1]);
      const order = orderToReview(d, t, t.text);
      if (!order) return { intent: "write_review", reply: "You can review products you've bought. I couldn't find a completed order to review yet." };
      if (order.reviewed) {
        return { intent: "write_review", actions: [{ type: "navigate", to: "/orders" }], reply: `You've already reviewed ${order.product?.name ?? "that order"}. You can add a Then & Now update from your orders page.` };
      }
      const text = spokenText(t.transcript) ?? `Rated ${rating} stars.`;
      const name = order.product?.name ?? "this product";
      return {
        intent: "write_review", remember: { productId: order.product_id, orderId: order.id },
        reply: `Post a ${rating}-star verified review of ${name} saying “${text.slice(0, 120)}”? Say yes to post it.`,
        confirm: {
          prompt: `${rating}★ review of ${name}`,
          run: async () => {
            await d.reviews.addVerifiedReview(t.actor!, { order_id: order.id, rating, text, recommends: rating >= 4 });
            return {
              intent: "write_review", status: "confirmed", mutated: true,
              actions: [{ type: "toast", message: "Review posted", tone: "success" }, { type: "navigate", to: `/product/${order.product_id}#reviews` }, { type: "refresh" }],
              reply: `Thanks! Your ${rating}-star review of ${name} is live for neighbours. Say “post this purchase to the feed” to share it too.`,
            };
          },
        },
      };
    },
  },
  {
    name: "feedback_last_order",
    roles: [...C],
    patterns: [/\b(feedback|review)\b.*\b(last|latest|recent|previous) (order|purchase)\b/, /\b(review|rate) (my )?(last|latest) (order|purchase|one)\b/],
    handler: (d, t) => {
      const orders = activeOrders(d, t);
      const o = orders.find((x) => !x.reviewed) ?? orders[0];
      if (!o) return { intent: "feedback_last_order", reply: "You haven't completed an order yet, so there's nothing to review." };
      if (o.reviewed) return { intent: "feedback_last_order", actions: [{ type: "navigate", to: "/orders" }], reply: `You've reviewed your recent orders. Your latest was ${o.product?.name}.` };
      return {
        intent: "feedback_last_order", remember: { orderId: o.id, productId: o.product_id },
        actions: [{ type: "navigate", to: `/review/${o.id}` }],
        reply: `Opening feedback for ${o.product?.name}. Say a star rating and what you thought, like “5 stars saying the packaging was great”.`,
      };
    },
  },
  {
    name: "post_to_feed",
    roles: [...C],
    patterns: [
      /\b(post|share)\b.*\b(to|on|with|in) (the |my )?(locality |community |neighbourhood |neighborhood |sector 2 )?(feed|community|neighbours|neighbors)\b/,
      /\b(post|share) (this|my|the) (purchase|order|experience)\b/,
    ],
    handler: (d, t) => {
      const orders = activeOrders(d, t);
      const named = bestProduct(t.text, d.ctx.store.read("products"));
      const pid = named?.id ?? t.productId;
      const o = (t.orderId && orders.find((x) => x.id === t.orderId)) || (pid && orders.find((x) => x.product_id === pid)) || orders[0];
      if (!o || !o.product) return { intent: "post_to_feed", reply: "You can post about products you've bought here. I couldn't find a purchase to share yet." };
      const caption = spokenText(t.transcript) ?? `Just picked up ${o.product.name} from ${o.vendor_name}, right here in Sector 2.`;
      const product = o.product;
      return {
        intent: "post_to_feed", remember: { productId: o.product_id, orderId: o.id },
        reply: `Post to the Sector 2 feed: “${caption.slice(0, 120)}”, tagged with ${product.name}? Say yes to post.`,
        confirm: {
          prompt: `Feed post about ${product.name}`,
          run: async () => {
            const post = await d.ugc.createUgcPost(t.actor!, { media_type: "text", caption, tagged_product_ids: [o.product_id], order_id: o.id });
            return {
              intent: "post_to_feed", status: "confirmed", mutated: true,
              actions: [{ type: "navigate", to: "/community?filter=posts" }, { type: "highlight", target: `post-${post.id}` }, { type: "refresh" }],
              reply: `Posted! Neighbours can now see your verified post about ${product.name}.`,
            };
          },
        },
      };
    },
  },
  {
    name: "checkout_cart",
    roles: [...C],
    patterns: [/\b(checkout|check out|place|buy|order|pay for)( everything in)? (my |the )?(cart|basket)\b/, /^(checkout|check out)$/],
    handler: (d, t) => {
      const lines = t.cart.filter((l) => typeof l.product_id === "string" && typeof l.qty === "number");
      if (!lines.length) return { intent: "checkout_cart", actions: [{ type: "navigate", to: "/cart" }], reply: "Your cart is empty. Say “add this to cart” on any product first." };
      const items = lines.map((l) => ({ p: card(d, t, l.product_id as string), qty: l.qty as number }));
      const missing = items.find((x) => !x.p);
      if (missing) return { intent: "checkout_cart", actions: [{ type: "navigate", to: "/cart" }], reply: "Something in your cart is no longer available. Please check your cart." };
      const total = items.reduce((s, x) => s + x.p!.price_inr * x.qty, 0);
      const units = items.reduce((s, x) => s + x.qty, 0);
      const share = t.user?.privacy.share_purchases_to_feed ?? true;
      return {
        intent: "checkout_cart", data: { products: items.map((x) => x.p!) },
        reply: `Confirm order for ${formatInr(total)}: ${units} item${units > 1 ? "s" : ""} from your cart? Say yes to place it.`,
        confirm: {
          prompt: `Cart checkout — ${formatInr(total)}`,
          run: async (o) => {
            const res = await d.orders.checkout(t.actor!, lines, { channel: "voice", share_to_feed: o.share ?? share, confirm: true, idempotency_key: `voice:${t.turnId}:cart` });
            const live = res.ad_updates.find((u) => u.became_visible && u.ad_id);
            return {
              intent: "checkout_cart", status: "confirmed", mutated: true,
              actions: [
                { type: "clear_cart" }, { type: "toast", message: `Demo order placed — ${formatInr(res.total_inr)}`, tone: "success" }, { type: "refresh" },
                ...(live ? [{ type: "navigate" as const, to: "/community?filter=ads" }, { type: "highlight" as const, target: `ad-${live.ad_id}` }] : [{ type: "navigate" as const, to: "/orders" }]),
              ],
              reply: live
                ? `Order placed for ${formatInr(res.total_inr)}, and one of your products just became a neighbour-trending card!`
                : `Order placed for ${formatInr(res.total_inr)}. It's a demo order, so no payment was taken.`,
            };
          },
        },
      };
    },
  },
];
