/**
 * Shopping intents (search, trending, compare, who bought, community videos,
 * shops, cart, buy, reorder). The parser turns a transcript into a structured,
 * validated VoiceIntent; the handler executes it through the normal processors.
 * It never invents products, prices, stock or activity, and purchases always
 * wait for a spoken confirmation.
 */
import type { OrderView, ProductCardView, VoiceIntent, VoiceIntentName, VoiceUiAction } from "../../types";
import { CATEGORIES, formatInr } from "../../utils/catalog";
import type { SearchQuery } from "../ProductProcessor";
import { detectLanguage, type Lang } from "./language";
import { MATCH_STOPWORDS, bestProduct, bestVendor, rankProducts } from "./match";
import type { HandlerResult, VoiceDeps, VoiceTurn } from "./types";

const CATEGORY_WORDS: Record<string, string[]> = {
  "Footwear": ["footwear", "shoe", "shoes", "sandal", "sandals", "slipper", "slippers", "sneaker", "sneakers", "chappals"],
  "Grocery & Essentials": ["grocery", "groceries", "essentials", "milk", "rice", "fruit", "fruits", "apple", "apples", "vegetable", "vegetables", "carrot", "carrots"],
  "Household": ["household", "home", "cleaner", "cleaning", "candle", "candles", "sofa", "bathroom"],
  "Coffee & Snacks": ["coffee", "chai", "tea", "cookie", "cookies", "snack", "snacks", "brew", "cafe"],
  "Organic": ["organic", "olive", "sourdough"],
  "Electronics & Accessories": ["electronics", "gadget", "gadgets", "headphone", "headphones", "earbuds", "charger", "mouse", "tech"],
  "Stationery & Books": ["stationery", "books", "notebook", "pens"],
};
/** Words that mean "shops selling products with this tag" rather than a category. */
const TAG_WORDS: Record<string, string> = { bakery: "bakery", bakeries: "bakery", baker: "bakery", bakers: "bakery", baked: "bakery", bread: "bakery", breads: "bakery" };

const T = {
  en: {
    found: (n: number, what: string) => `I found ${n} ${what} in HSR Layout Sector 2.`,
    top: (p: ProductCardView) => `Top pick: ${p.name} for ${formatInr(p.price_inr)} from ${p.vendor.name}.`,
    none: (what: string) => `I couldn't find ${what} in Sector 2 right now. Try a different budget or category.`,
    trending: "Trending in Sector 2 this week:",
    signIn: "Please sign in as a customer to do that.",
    whichProduct: "Which product do you mean? Say its name, for example “buy RainGrip sandals”.",
  },
  hi: {
    found: (n: number, what: string) => `HSR लेआउट सेक्टर 2 में मुझे ${n} ${what} मिले।`,
    top: (p: ProductCardView) => `सबसे अच्छा विकल्प: ${p.vendor.name} से ${p.name}, ${formatInr(p.price_inr)}।`,
    none: (what: string) => `अभी सेक्टर 2 में ${what} नहीं मिला। कोई और बजट या कैटेगरी आज़माएँ।`,
    trending: "इस हफ़्ते सेक्टर 2 में ट्रेंडिंग:",
    signIn: "इसके लिए कृपया ग्राहक के रूप में साइन इन करें।",
    whichProduct: "कौन सा प्रोडक्ट? उसका नाम बोलें, जैसे “RainGrip sandals खरीदो”।",
  },
  kn: {
    found: (n: number, what: string) => `HSR ಲೇಔಟ್ ಸೆಕ್ಟರ್ 2 ರಲ್ಲಿ ${n} ${what} ಸಿಕ್ಕಿವೆ.`,
    top: (p: ProductCardView) => `ಉತ್ತಮ ಆಯ್ಕೆ: ${p.vendor.name} ನಿಂದ ${p.name}, ${formatInr(p.price_inr)}.`,
    none: (what: string) => `ಈಗ ಸೆಕ್ಟರ್ 2 ರಲ್ಲಿ ${what} ಸಿಗಲಿಲ್ಲ. ಬೇರೆ ಬಜೆಟ್ ಅಥವಾ ವರ್ಗ ಪ್ರಯತ್ನಿಸಿ.`,
    trending: "ಈ ವಾರ ಸೆಕ್ಟರ್ 2 ರಲ್ಲಿ ಟ್ರೆಂಡಿಂಗ್:",
    signIn: "ಇದಕ್ಕಾಗಿ ಗ್ರಾಹಕರಾಗಿ ಸೈನ್ ಇನ್ ಮಾಡಿ.",
    whichProduct: "ಯಾವ ಉತ್ಪನ್ನ? ಅದರ ಹೆಸರು ಹೇಳಿ, ಉದಾ: “RainGrip sandals ಖರೀದಿಸು”.",
  },
} satisfies Record<Lang, unknown>;

const REFERS_TO_THIS = /(?:^|\s)(this|that|it|this one|these|the same)(?:\s|$)/;

/** Parse an already-normalised transcript into a shopping intent. */
export function parseShopping(d: VoiceDeps, transcript: string, t: string, langHint?: string): VoiceIntent {
  const language = detectLanguage(transcript, langHint);
  const raw = transcript.toLowerCase();
  const has = (...words: string[]) => words.some((w) => new RegExp(`(^|\\s)${w}(\\s|$)`).test(t));

  let intent: VoiceIntentName = "search";
  if (has("reorder", "order again", "buy again", "again", "repeat", "same again", "usual")) intent = "reorder";
  else if (has("compare", "vs", "versus", "difference between")) intent = "compare_products";
  else if (has("who bought", "how many bought", "how many neighbours", "how many people", "anyone bought", "neighbours bought", "neighbors bought", "who all bought")) intent = "who_bought";
  else if (has("video", "videos", "play", "experiences", "posts", "reels", "unboxing")) intent = "play_ugc";
  else if (has("add", "cart", "basket")) intent = "add_to_cart";
  else if (has("buy", "order", "purchase", "get me", "hands free")) intent = "buy_product";
  else if (has("trending", "popular", "hot", "what s hot", "whats hot", "most bought")) intent = "trending";
  else if (has("shop", "shops", "store", "stores", "vendor", "vendors", "where can i", "bakery", "bakeries") || (has("open") && !has("open the", "open this"))) intent = "find_vendor";

  const out: VoiceIntent = { intent, locality_id: d.ctx.settings.localityId, language };

  const max = t.match(/(?:under|below|less than|within|upto|up to|max(?:imum)?|budget(?: of)?|cheaper than)\s*(?:rs\.?|inr|rupees)?\s*(\d{2,6})/)
    ?? t.match(/(\d{2,6})\s*(?:rs\.?|rupees)?\s*(?:se kam|ke andar|tak|से कम|के अंदर|तक)/)
    ?? raw.match(/(\d{2,6})\s*(?:₹|रुपये|रुपए|ರೂಪಾಯಿ)?\s*(?:से कम|के अंदर|तक|ಒಳಗೆ|ಕ್ಕಿಂತ ಕಡಿಮೆ)/);
  if (max) out.max_price_inr = Number(max[1]);
  const min = t.match(/(?:above|over|more than|starting at)\s*(?:rs\.?|rupees)?\s*(\d{2,6})/);
  if (min) out.min_price_inr = Number(min[1]);

  const qty = t.match(/(?:buy|add|order|get|purchase|reorder)\s+(\d{1,2})\b/) ?? t.match(/(?:^|\s)(\d{1,2})\s+(?:x\s+)?(?:packs?|units?|pieces?|bottles?|pairs?|boxes?|of)\b/);
  if (qty) out.qty = Number(qty[1]);

  for (const [cat, words] of Object.entries(CATEGORY_WORDS)) {
    if (words.some((w) => has(w))) { out.category = cat; break; }
  }
  if (!out.category) {
    const named = CATEGORIES.find((c) => t.includes(c.toLowerCase().split(" ")[0]));
    if (named && named !== "Other") out.category = named;
  }

  const allTags = new Set(d.ctx.store.read("products").flatMap((p) => p.tags));
  const tags = [...allTags].filter((tag) => has(tag) && !Object.values(CATEGORY_WORDS).flat().includes(tag));
  for (const [w, tag] of Object.entries(TAG_WORDS)) if (has(w) && !tags.includes(tag)) tags.push(tag);
  if (tags.length) out.tags = tags;

  if (has("open now", "open", "now open", "open right now")) out.open_now = true;
  if (has("cheapest", "cheap", "lowest price")) out.sort_by = "price_asc";
  else if (has("best rated", "top rated", "highest rated")) out.sort_by = "rating";
  else if (intent === "search" || intent === "trending") out.sort_by = "local_popularity";

  const visible = d.ctx.store.read("products").filter((p) => p.is_visible);
  const words = t.split(" ");
  const residual = words.filter((w) => w.length > 1 && !MATCH_STOPWORDS.has(w) && !/^\d+$/.test(w) && !tags.includes(w) && !(w in TAG_WORDS));
  if (residual.length) out.query = residual.join(" ");
  if (intent === "compare_products") {
    const parts = t.split(/\s(?:and|vs|versus|or|with)\s/);
    out.product_refs = [...new Set(parts.map((p) => bestProduct(p, visible)?.id).filter((x): x is string => Boolean(x)))];
    if (out.product_refs.length < 2) {
      const ranked = rankProducts(t, visible).slice(0, 2).map((x) => x.p.id);
      out.product_refs = [...new Set([...out.product_refs, ...ranked])].slice(0, 2);
    }
  } else {
    const ref = bestProduct(t, visible);
    if (ref) out.product_ref = ref.id;
  }
  if (intent === "find_vendor") {
    const v = bestVendor(t, d.ctx.store.read("vendors").filter((x) => x.approval_status === "approved" && x.is_visible));
    if (v && !out.category) out.vendor_ref = v.id;
  }
  return out;
}

function searchWithFallback(d: VoiceDeps, intent: VoiceIntent): ProductCardView[] {
  const q = { category: intent.category, max_price_inr: intent.max_price_inr, min_price_inr: intent.min_price_inr, tags: intent.tags, sort_by: intent.sort_by, limit: 12 };
  if (intent.product_ref) {
    const p = d.products.searchProducts({ limit: 60 }).find((x) => x.id === intent.product_ref);
    if (p && (!intent.max_price_inr || p.price_inr <= intent.max_price_inr)) return [p];
  }
  const attempts: SearchQuery[] = [{ ...q, q: intent.query }, { ...q }, { ...q, tags: undefined }];
  for (const [i, a] of attempts.entries()) {
    if (i > 0 && !a.category && !a.tags?.length && a.max_price_inr === undefined && a.min_price_inr === undefined) continue;
    const r = d.products.searchProducts(a);
    if (r.length) return r;
  }
  return [];
}

function shopUrl(intent: VoiceIntent): string {
  const s = new URLSearchParams();
  if (intent.category) s.set("category", intent.category);
  else if (intent.query) s.set("q", intent.query);
  if (intent.max_price_inr) s.set("max_price_inr", String(intent.max_price_inr));
  if (intent.sort_by) s.set("sort_by", intent.sort_by);
  return `/shop${s.size ? `?${s}` : ""}`;
}

const card = (d: VoiceDeps, t: VoiceTurn, id?: string): ProductCardView | undefined => {
  if (!id) return undefined;
  try { return d.products.getProductDetail(id, t.actor); } catch { return undefined; }
};

/** Product the speaker means: named in this utterance, else "this" from page/conversation. */
function focusProduct(d: VoiceDeps, t: VoiceTurn, intent: VoiceIntent): ProductCardView | undefined {
  return card(d, t, intent.product_ref) ?? card(d, t, t.productId);
}

/** Place a confirmed order and describe what happened, including a newly live neighbour card. */
export async function placeOrder(
  d: VoiceDeps, t: VoiceTurn, p: ProductCardView, qty: number, share: boolean, key: string, reorderOf?: string,
): Promise<HandlerResult> {
  const actor = t.actor!;
  const res = reorderOf
    ? await d.orders.reorder(actor, reorderOf, { qty, share_to_feed: share, confirm: true, idempotency_key: key })
    : await d.orders.createOrder(actor, p.id, qty, "voice", share, { confirm: true, idempotency_key: key });
  const order = res.orders[0];
  const live = res.ad_updates.find((u) => u.became_visible && u.ad_id);
  const actions: VoiceUiAction[] = [{ type: "toast", message: `Demo order placed: ${qty} × ${p.name}`, tone: "success" }, { type: "refresh" }];
  if (live) actions.push({ type: "navigate", to: "/community?filter=ads" }, { type: "highlight", target: `ad-${live.ad_id}` });
  return {
    intent: reorderOf ? "reorder" : "buy_product",
    status: "confirmed",
    mutated: true,
    remember: { productId: p.id, orderId: order?.id },
    actions,
    reply: live
      ? `Order placed for ${formatInr(res.total_inr)}. Your purchase just made ${p.name} a neighbour-trending card in the Sector 2 feed!`
      : `Order placed for ${formatInr(res.total_inr)}, a demo order with no payment taken. ${share ? "It counts anonymously towards neighbour proof." : "It stays private."}`,
  };
}

export async function handleShopping(d: VoiceDeps, t: VoiceTurn, intent: VoiceIntent): Promise<HandlerResult> {
  const L = T[intent.language];
  const describe = (n = 2) => [
    intent.tags?.length ? intent.tags.join(", ") : "",
    intent.category ? `${intent.category.toLowerCase()} option${n === 1 ? "" : "s"}` : n === 1 ? "product" : "products",
    intent.max_price_inr ? `under ${formatInr(intent.max_price_inr)}` : "",
  ].filter(Boolean).join(" ");

  switch (intent.intent) {
    case "search": {
      const results = searchWithFallback(d, intent);
      if (!results.length) return { intent: "search", status: "success", reply: L.none(describe()), data: { products: [] } };
      const top = results[0];
      return {
        intent: "search",
        reply: `${L.found(results.length, describe(results.length))} ${L.top(top)}`,
        data: { products: results.slice(0, 6) },
        actions: [{ type: "filter", to: shopUrl(intent) }, { type: "highlight", target: `product-${top.id}` }],
        remember: { productId: top.id, vendorId: top.vendor_id },
      };
    }
    case "trending": {
      const list = d.products.getTrendingProducts(6, intent.category);
      if (!list.length) return { intent: "trending", reply: L.none(`trending ${describe()}`) };
      const top = list.slice(0, 3).map((p) => (p.local_buyers_7d ? `${p.name} (${p.local_buyers_7d} neighbours)` : p.name)).join(", ");
      return { intent: "trending", reply: `${L.trending} ${top}.`, data: { products: list }, actions: [{ type: "navigate", to: "/trending" }], remember: { productId: list[0].id } };
    }
    case "compare_products": {
      const [a, b] = (intent.product_refs ?? []).map((id) => card(d, t, id)).filter(Boolean) as ProductCardView[];
      if (!a || !b) return { intent: "compare_products", status: "unrecognized", reply: "Tell me two products to compare, for example “compare cold brew and filter coffee”." };
      const diff = Math.abs(a.price_inr - b.price_inr);
      const cheaper = a.price_inr <= b.price_inr ? a : b;
      const rate = (p: ProductCardView) => (p.avg_rating ? `${p.avg_rating} stars` : "no reviews yet");
      return {
        intent: "compare_products", data: { products: [a, b] },
        reply: `${a.name} is ${formatInr(a.price_inr)} with ${rate(a)}; ${b.name} is ${formatInr(b.price_inr)} with ${rate(b)}. ` +
          (diff ? `${cheaper.name} is ${formatInr(diff)} cheaper.` : "They cost the same."),
      };
    }
    case "who_bought": {
      const p = focusProduct(d, t, intent);
      if (!p) {
        const ads = d.feedAds.listDisplayableAds(5);
        if (!ads.length) return { intent: "who_bought", reply: "No product has enough shared neighbour purchases this week to show a count yet." };
        return {
          intent: "who_bought", data: { ads }, actions: [{ type: "navigate", to: "/community?filter=ads" }],
          reply: `Most bought by neighbours this week: ${ads.slice(0, 3).map((a) => `${a.product.name} (${a.buyer_count_7d})`).join(", ")}. Buyers are never named.`,
        };
      }
      const rating = d.reviews.calculateAverageRating(p.id);
      const bought = p.local_buyers_7d
        ? `${p.local_buyers_7d} neighbours in Sector 2 bought ${p.name} this week`
        : `Fewer than ${d.ctx.settings.proofThreshold} neighbours have shared a purchase of ${p.name} this week`;
      const liked = rating.count ? `, and ${rating.count} verified buyer${rating.count > 1 ? "s" : ""} rated it ${rating.average} stars.` : ", and nobody has reviewed it yet.";
      return {
        intent: "who_bought", data: { products: [p] }, remember: { productId: p.id, vendorId: p.vendor_id },
        actions: [{ type: "navigate", to: `/product/${p.id}` }, { type: "highlight", target: "neighbour-proof" }],
        reply: `${bought}${liked} Individual buyers are never shown.`,
      };
    }
    case "play_ugc": {
      const p = focusProduct(d, t, intent);
      const posts = p ? d.ugc.getPostsByProduct(p.id) : d.ugc.listLocalityFeed({ media: "video" });
      const video = posts.find((x) => x.media_type === "video" && x.media_url);
      if (video) {
        return {
          intent: "play_ugc", data: { posts: posts.slice(0, 6) }, remember: p ? { productId: p.id } : undefined,
          actions: [{ type: "play_media", url: video.media_url!, caption: video.caption, media_type: "video" }],
          reply: `Playing ${video.author_name}'s video${p ? ` about ${p.name}` : ""}: “${video.caption.slice(0, 90)}”`,
        };
      }
      if (!posts.length) return { intent: "play_ugc", reply: p ? `No neighbour posts about ${p.name} yet.` : "No community videos yet." };
      return {
        intent: "play_ugc", data: { posts: posts.slice(0, 6) },
        actions: [{ type: "navigate", to: p ? `/product/${p.id}#experiences` : "/community?filter=posts" }],
        reply: p ? `There's no video for ${p.name} yet, but here are ${posts.length} neighbour posts.` : `Here are ${Math.min(6, posts.length)} recent neighbour posts.`,
      };
    }
    case "find_vendor": {
      if (intent.vendor_ref) {
        const v = d.vendors.listVendors().find((x) => x.id === intent.vendor_ref);
        if (v) {
          return {
            intent: "find_vendor", data: { vendors: [v] }, remember: { vendorId: v.id }, actions: [{ type: "navigate", to: `/vendors/${v.id}` }],
            reply: `${v.name} is ${v.is_open_now ? "open now" : "closed right now"}, ${v.opening_hours.open} to ${v.opening_hours.close}, at ${v.address}.`,
          };
        }
      }
      let list = d.vendors.filterByCategoryOrOpenNow({ category: intent.tags?.includes("bakery") ? undefined : intent.category, openNow: intent.open_now });
      let label = intent.category?.toLowerCase() ?? "";
      if (intent.tags?.includes("bakery")) {
        const bakers = new Set(d.ctx.store.read("products").filter((p) => p.is_visible && p.tags.includes("bakery")).map((p) => p.vendor_id));
        list = list.filter((v) => bakers.has(v.id));
        label = "bakery";
      }
      const what = `${intent.open_now ? "open " : ""}${label ? `${label} ` : ""}shop`;
      if (!list.length) return { intent: "find_vendor", data: { vendors: [] }, reply: `No ${what}s in Sector 2 right now.` };
      return {
        intent: "find_vendor", data: { vendors: list }, actions: [{ type: "navigate", to: "/vendors" }, { type: "highlight", target: `vendor-${list[0].id}` }],
        remember: { vendorId: list[0].id },
        reply: `${list.length} ${what}${list.length > 1 ? "s" : ""}: ${list.slice(0, 4).map((v) => v.name).join(", ")}.`,
      };
    }
    case "add_to_cart":
    case "buy_product": {
      let p = card(d, t, intent.product_ref);
      if (!p && (!intent.query || REFERS_TO_THIS.test(t.text))) p = card(d, t, t.productId);
      if (!p && (intent.category || intent.tags || intent.max_price_inr || intent.query)) p = searchWithFallback(d, intent)[0];
      if (!p) return { intent: intent.intent, status: "unrecognized", reply: L.whichProduct };
      const qty = intent.qty ?? 1;
      const avail = d.products.checkAvailability(p.id, qty);
      if (!avail.available) return { intent: intent.intent, data: { products: [p] }, reply: `${p.name}: ${avail.reason}` };
      if (intent.intent === "add_to_cart") {
        return {
          intent: "add_to_cart", data: { products: [p] }, remember: { productId: p.id },
          actions: [{ type: "add_to_cart", product: p, qty }],
          reply: `Added ${qty} × ${p.name} to your cart. Say “checkout my cart” when you're ready.`,
        };
      }
      if (t.actor?.role !== "customer") return { intent: "buy_product", status: "denied", reply: L.signIn };
      const product = p;
      const share = t.user?.privacy.share_purchases_to_feed ?? true;
      const total = product.price_inr * qty;
      return {
        intent: "buy_product", data: { products: [product] }, remember: { productId: product.id },
        reply: share
          ? `Confirm order for ${formatInr(total)}: ${qty} × ${product.name}, shared anonymously with neighbours? Say yes to place it, or “yes, don't share”.`
          : `Confirm order for ${formatInr(total)}: ${qty} × ${product.name}? Say yes to place it, or “yes and share” to count it in neighbour proof.`,
        confirm: {
          prompt: `${qty} × ${product.name} — ${formatInr(total)}`,
          run: (o) => placeOrder(d, t, product, qty, o.share ?? share, `voice:${t.turnId}:${product.id}`),
        },
      };
    }
    case "reorder": {
      if (t.actor?.role !== "customer") return { intent: "reorder", status: "denied", reply: L.signIn };
      const history = d.orders.getUserOrders(t.actor).filter((o) => o.status === "completed_demo" && o.product);
      if (!history.length) return { intent: "reorder", reply: "You don't have any previous orders to repeat yet." };
      const match: OrderView = (intent.product_ref && history.find((o) => o.product_id === intent.product_ref)) || history[0];
      const p = card(d, t, match.product_id);
      if (!p) return { intent: "reorder", data: { orders: [match] }, reply: `${match.product?.name ?? "That product"} is no longer available.` };
      const qty = intent.qty ?? match.qty;
      const avail = d.products.checkAvailability(p.id, qty);
      if (!avail.available) return { intent: "reorder", data: { orders: [match] }, reply: `${p.name}: ${avail.reason}` };
      const share = t.user?.privacy.share_purchases_to_feed ?? true;
      return {
        intent: "reorder", data: { orders: [match], products: [p] }, remember: { productId: p.id },
        reply: `Reorder ${qty} × ${p.name} for ${formatInr(p.price_inr * qty)}? Say yes to place it.`,
        confirm: { prompt: `Reorder ${qty} × ${p.name}`, run: (o) => placeOrder(d, t, p, qty, o.share ?? share, `voice:${t.turnId}:re`, match.id) },
      };
    }
    default:
      return { intent: "unknown", status: "unrecognized", reply: "Sorry, I didn't catch that. Try “sandals under 1200” or “what's trending”." };
  }
}
