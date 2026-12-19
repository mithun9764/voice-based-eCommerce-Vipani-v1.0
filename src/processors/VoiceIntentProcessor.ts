/**
 * VoiceIntentProcessor — turns a speech transcript (English, Hindi or Kannada,
 * including common Hinglish / transliterated words) into a structured, validated
 * intent, then executes it through the SAME processors and authorization rules
 * as the regular UI. It never invents products, prices, stock or activity, and it
 * never places an order: purchases come back as an action the user must confirm.
 */
import type { OrderView, Product, ProductCardView, VoiceIntent, VoiceIntentName, VoiceResponse } from "../types";
import { CATEGORIES, formatInr } from "../utils/catalog";
import { badRequest } from "../utils/errors";
import type { Actor, ProcessorContext } from "./context";
import type { FeedAdProcessor } from "./FeedAdProcessor";
import type { OrderProcessor } from "./OrderProcessor";
import type { ProductProcessor, SearchQuery } from "./ProductProcessor";
import type { UgcProcessor } from "./UgcProcessor";
import type { VendorProcessor } from "./VendorProcessor";

type Lang = VoiceIntent["language"];

/** Native-script and transliterated words → English tokens the parser understands. */
const TRANSLATE: Record<string, string> = {
  // Hindi (Devanagari)
  "जूते": "shoes", "जूता": "shoes", "चप्पल": "sandals", "सैंडल": "sandals", "दूध": "milk", "चावल": "rice", "सेब": "apples",
  "गाजर": "carrots", "सब्जी": "vegetables", "सब्ज़ी": "vegetables", "फल": "fruit", "कॉफी": "coffee", "कॉफ़ी": "coffee", "चाय": "chai",
  "बिस्कुट": "cookies", "हेडफोन": "headphones", "हेडफ़ोन": "headphones", "चार्जर": "charger", "माउस": "mouse", "मोमबत्ती": "candle",
  "बारिश": "monsoon", "मानसून": "monsoon", "ऑर्गेनिक": "organic", "दुकान": "shop", "दुकानें": "shops", "खरीदो": "buy", "खरीदें": "buy",
  "खरीदना": "buy", "मंगाओ": "buy", "ऑर्डर": "order", "कार्ट": "cart", "जोड़ो": "add", "डालो": "add", "ट्रेंडिंग": "trending",
  "लोकप्रिय": "popular", "किसने": "who bought", "तुलना": "compare", "वीडियो": "video", "दिखाओ": "show", "फिर": "again",
  "दोबारा": "again", "खुली": "open", "खुला": "open", "अभी": "now", "सस्ता": "cheapest", "सबसे": "", "रुपये": "rupees", "रुपए": "rupees",
  "एक": "one", "दो": "two", "तीन": "three", "चार": "four", "पांच": "five", "पाँच": "five",
  // Hinglish
  "chappal": "sandals", "joote": "shoes", "doodh": "milk", "chawal": "rice", "sabzi": "vegetables", "kharido": "buy",
  "kharidna": "buy", "mangao": "buy", "dikhao": "show", "dukaan": "shop", "dukan": "shop", "kisne": "who bought", "phir": "again",
  "dobara": "again", "sasta": "cheapest", "khula": "open", "abhi": "now", "ek": "one", "teen": "three", "paanch": "five",
  // Kannada
  "ಚಪ್ಪಲಿ": "sandals", "ಶೂ": "shoes", "ಹಾಲು": "milk", "ಅಕ್ಕಿ": "rice", "ಸೇಬು": "apples", "ತರಕಾರಿ": "vegetables", "ಹಣ್ಣು": "fruit",
  "ಕಾಫಿ": "coffee", "ಚಹಾ": "chai", "ಹೆಡ್‌ಫೋನ್": "headphones", "ಚಾರ್ಜರ್": "charger", "ಮಳೆ": "monsoon", "ಸಾವಯವ": "organic",
  "ಅಂಗಡಿ": "shop", "ಅಂಗಡಿಗಳು": "shops", "ಖರೀದಿಸು": "buy", "ಖರೀದಿ": "buy", "ಕೊಳ್ಳು": "buy", "ಕಾರ್ಟ್": "cart", "ಸೇರಿಸು": "add",
  "ಜನಪ್ರಿಯ": "popular", "ಟ್ರೆಂಡಿಂಗ್": "trending", "ಯಾರು": "who bought", "ಹೋಲಿಸು": "compare", "ವೀಡಿಯೊ": "video", "ತೋರಿಸು": "show",
  "ಮತ್ತೆ": "again", "ತೆರೆದ": "open", "ಈಗ": "now", "ರೂಪಾಯಿ": "rupees", "ಒಂದು": "one", "ಎರಡು": "two", "ಮೂರು": "three",
  "angadi": "shop", "matte": "again", "kharidi": "buy",
};

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

const CATEGORY_WORDS: Record<string, string[]> = {
  "Footwear": ["footwear", "shoe", "shoes", "sandal", "sandals", "slipper", "slippers", "sneaker", "sneakers", "chappals"],
  "Grocery & Essentials": ["grocery", "groceries", "essentials", "milk", "rice", "fruit", "fruits", "apple", "apples", "vegetable", "vegetables", "carrot", "carrots"],
  "Household": ["household", "home", "cleaner", "cleaning", "candle", "candles", "sofa", "bathroom"],
  "Coffee & Snacks": ["coffee", "chai", "tea", "cookie", "cookies", "snack", "snacks", "brew", "cafe"],
  "Organic": ["organic", "olive", "sourdough", "bread"],
  "Electronics & Accessories": ["electronics", "gadget", "gadgets", "headphone", "headphones", "earbuds", "charger", "mouse", "tech"],
  "Stationery & Books": ["stationery", "books", "notebook", "pens"],
};

const STOPWORDS = new Set(
  ("a an the me my i to for of in on at near from with and or some any show find search look looking want need get give please " +
    "can could you is are what which where how much many there under below less than within upto up max maximum above over more " +
    "rupees rs inr price budget cheap cheapest best rated popular trending now today this week neighbours neighbors bought buy " +
    "order purchase add cart again repeat compare vs versus between video videos play experiences posts reviews shop shops store " +
    "stores vendor vendors open who sector hsr layout locality local around here hey vipani like products product items item one two " +
    "three four five six seven eight nine ten se kam ke andar tak").split(" "),
);

const T = {
  en: {
    found: (n: number, what: string) => `I found ${n} ${what} in HSR Layout Sector 2.`,
    top: (p: ProductCardView) => `Top pick: ${p.name} for ${formatInr(p.price_inr)} from ${p.vendor.name}.`,
    none: (what: string) => `I couldn't find ${what} in Sector 2 right now. Try a different budget or category.`,
    trending: "Trending in Sector 2 this week:",
    confirm: (p: ProductCardView, q: number, total: number) => `${q} × ${p.name} from ${p.vendor.name} comes to ${formatInr(total)}. Say "confirm" or tap Confirm to place this demo order.`,
    added: (p: ProductCardView, q: number) => `Ready to add ${q} × ${p.name} (${formatInr(p.price_inr)} each) to your cart.`,
    signIn: "Please sign in as a customer to do that.",
    whichProduct: "Which product do you mean? Try saying its name, for example “buy RainGrip sandals”.",
  },
  hi: {
    found: (n: number, what: string) => `HSR लेआउट सेक्टर 2 में मुझे ${n} ${what} मिले।`,
    top: (p: ProductCardView) => `सबसे अच्छा विकल्प: ${p.vendor.name} से ${p.name}, ${formatInr(p.price_inr)}।`,
    none: (what: string) => `अभी सेक्टर 2 में ${what} नहीं मिला। कोई और बजट या कैटेगरी आज़माएँ।`,
    trending: "इस हफ़्ते सेक्टर 2 में ट्रेंडिंग:",
    confirm: (p: ProductCardView, q: number, total: number) => `${p.vendor.name} से ${q} × ${p.name} का कुल ${formatInr(total)} है। ऑर्डर के लिए "कन्फर्म" कहें या Confirm दबाएँ।`,
    added: (p: ProductCardView, q: number) => `${q} × ${p.name} कार्ट में जोड़ने के लिए तैयार है।`,
    signIn: "इसके लिए कृपया ग्राहक के रूप में साइन इन करें।",
    whichProduct: "कौन सा प्रोडक्ट? उसका नाम बोलें, जैसे “RainGrip sandals खरीदो”।",
  },
  kn: {
    found: (n: number, what: string) => `HSR ಲೇಔಟ್ ಸೆಕ್ಟರ್ 2 ರಲ್ಲಿ ${n} ${what} ಸಿಕ್ಕಿವೆ.`,
    top: (p: ProductCardView) => `ಉತ್ತಮ ಆಯ್ಕೆ: ${p.vendor.name} ನಿಂದ ${p.name}, ${formatInr(p.price_inr)}.`,
    none: (what: string) => `ಈಗ ಸೆಕ್ಟರ್ 2 ರಲ್ಲಿ ${what} ಸಿಗಲಿಲ್ಲ. ಬೇರೆ ಬಜೆಟ್ ಅಥವಾ ವರ್ಗ ಪ್ರಯತ್ನಿಸಿ.`,
    trending: "ಈ ವಾರ ಸೆಕ್ಟರ್ 2 ರಲ್ಲಿ ಟ್ರೆಂಡಿಂಗ್:",
    confirm: (p: ProductCardView, q: number, total: number) => `${p.vendor.name} ನಿಂದ ${q} × ${p.name} ಒಟ್ಟು ${formatInr(total)}. ಆರ್ಡರ್ ಮಾಡಲು "ಕನ್ಫರ್ಮ್" ಎನ್ನಿ ಅಥವಾ Confirm ಒತ್ತಿ.`,
    added: (p: ProductCardView, q: number) => `${q} × ${p.name} ಕಾರ್ಟ್‌ಗೆ ಸೇರಿಸಲು ಸಿದ್ಧ.`,
    signIn: "ಇದಕ್ಕಾಗಿ ಗ್ರಾಹಕರಾಗಿ ಸೈನ್ ಇನ್ ಮಾಡಿ.",
    whichProduct: "ಯಾವ ಉತ್ಪನ್ನ? ಅದರ ಹೆಸರು ಹೇಳಿ, ಉದಾ: “RainGrip sandals ಖರೀದಿಸು”.",
  },
};

export class VoiceIntentProcessor {
  constructor(
    private ctx: ProcessorContext,
    private products: ProductProcessor,
    private vendors: VendorProcessor,
    private orders: OrderProcessor,
    private feedAds: FeedAdProcessor,
    private ugc: UgcProcessor,
  ) {}

  /* ------------------------------------------------------------------ parse */

  detectLanguage(text: string, hint?: string): Lang {
    if (/[\u0C80-\u0CFF]/.test(text)) return "kn";
    if (/[\u0900-\u097F]/.test(text)) return "hi";
    return hint === "hi" || hint === "kn" ? hint : "en";
  }

  /** Normalize to lower-case English tokens (native words translated, numbers kept). */
  normalize(text: string): string {
    let t = ` ${text.toLowerCase().replace(/₹\s*/g, " rs ").replace(/(\d),(\d)/g, "$1$2")} `;
    // Native-script words may carry attached suffixes, so they are replaced as substrings
    // (longest first). Latin transliterations only replace whole words ("ek" ≠ "week").
    const entries = Object.entries(TRANSLATE).sort((a, b) => b[0].length - a[0].length);
    for (const [k, v] of entries) if (!/^[a-z]+$/.test(k)) t = t.split(k).join(` ${v} `);
    // Keep letters, combining marks (Indic vowel signs) and digits.
    t = ` ${t.replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim()} `;
    for (const [k, v] of entries) if (/^[a-z]+$/.test(k)) t = t.replace(new RegExp(`(?<=\\s)${k}(?=\\s)`, "g"), v);
    return t.replace(/\s+/g, " ").trim();
  }

  parse(transcript: string, langHint?: string): VoiceIntent {
    if (typeof transcript !== "string" || !transcript.trim()) throw badRequest("Say or type what you are looking for.");
    if (transcript.length > 300) throw badRequest("Please keep voice requests under 300 characters.");
    const language = this.detectLanguage(transcript, langHint);
    const raw = transcript.toLowerCase();
    const t = this.normalize(transcript);
    const has = (...words: string[]) => words.some((w) => new RegExp(`(^|\\s)${w}(\\s|$)`).test(t));

    let intent: VoiceIntentName = "search";
    if (has("reorder", "order again", "buy again", "again", "repeat", "same again", "usual")) intent = "reorder";
    else if (has("compare", "vs", "versus", "difference between", "better")) intent = "compare_products";
    else if (has("who bought", "how many bought", "how many neighbours", "how many people", "anyone bought", "neighbours bought", "neighbors bought")) intent = "who_bought";
    else if (has("video", "videos", "play", "experiences", "posts", "reels", "unboxing")) intent = "play_ugc";
    else if (has("add", "cart", "basket")) intent = "add_to_cart";
    else if (has("buy", "order", "purchase", "checkout", "get me")) intent = "buy_product";
    else if (has("trending", "popular", "hot", "what s hot", "whats hot", "most bought")) intent = "trending";
    else if (has("shop", "shops", "store", "stores", "vendor", "vendors", "open", "where can i")) intent = "find_vendor";

    const out: VoiceIntent = { intent, locality_id: this.ctx.settings.localityId, language };

    // Price constraints
    const max = t.match(/(?:under|below|less than|within|upto|up to|max(?:imum)?|budget(?: of)?|cheaper than)\s*(?:rs\.?|inr|rupees)?\s*(\d{2,6})/)
      ?? t.match(/(\d{2,6})\s*(?:rs\.?|rupees)?\s*(?:se kam|ke andar|tak|से कम|के अंदर|तक)/)
      ?? raw.match(/(\d{2,6})\s*(?:₹|रुपये|रुपए|ರೂಪಾಯಿ)?\s*(?:से कम|के अंदर|तक|ಒಳಗೆ|ಕ್ಕಿಂತ ಕಡಿಮೆ)/);
    if (max) out.max_price_inr = Number(max[1]);
    const min = t.match(/(?:above|over|more than|starting at|from)\s*(?:rs\.?|rupees)?\s*(\d{2,6})/);
    if (min) out.min_price_inr = Number(min[1]);

    // Quantity ("buy 2 cold brew", "add two sandals")
    const qty = t.match(/(?:buy|add|order|get|purchase|reorder)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b/)
      ?? t.match(/(?:^|\s)(\d{1,2}|two|three|four|five)\s+(?:x\s+)?(?:packs?|units?|pieces?|bottles?|pairs?|boxes?)\b/);
    if (qty) out.qty = NUMBER_WORDS[qty[1]] ?? Number(qty[1]);

    // Category
    for (const [cat, words] of Object.entries(CATEGORY_WORDS)) {
      if (words.some((w) => has(w))) { out.category = cat; break; }
    }
    if (!out.category) {
      const named = CATEGORIES.find((c) => t.includes(c.toLowerCase().split(" ")[0]));
      if (named && named !== "Other") out.category = named;
    }

    // Tags from real catalogue tags
    const allTags = new Set(this.ctx.store.read("products").flatMap((p) => p.tags));
    const tags = [...allTags].filter((tag) => has(tag) && !Object.values(CATEGORY_WORDS).flat().includes(tag));
    if (tags.length) out.tags = tags;

    if (has("open now", "open", "now open")) out.open_now = true;
    if (has("cheapest", "cheap", "lowest price")) out.sort_by = "price_asc";
    else if (has("best rated", "top rated", "highest rated")) out.sort_by = "rating";
    else if (intent === "search" || intent === "trending") out.sort_by = "local_popularity";

    // Product references
    const words = t.split(" ");
    const residual = words.filter((w) => w.length > 1 && !STOPWORDS.has(w) && !/^\d+$/.test(w) && !tags.includes(w));
    if (residual.length) out.query = residual.join(" ");
    if (intent === "compare_products") {
      const parts = t.split(/\s(?:and|vs|versus|or|with)\s/);
      out.product_refs = parts.map((p) => this.bestProductMatch(p)?.id).filter((x): x is string => Boolean(x));
      out.product_refs = [...new Set(out.product_refs)];
      if (out.product_refs.length < 2) {
        const ranked = this.rankProducts(t).slice(0, 2).map((x) => x.p.id);
        out.product_refs = [...new Set([...out.product_refs, ...ranked])].slice(0, 2);
      }
    } else {
      const ref = this.bestProductMatch(t);
      if (ref) out.product_ref = ref.id;
    }
    if (intent === "find_vendor") {
      const v = this.ctx.store.read("vendors").find((x) => x.approval_status === "approved" && t.includes(x.name.toLowerCase().split(" ").slice(0, 2).join(" ")));
      if (v) out.vendor_ref = v.id;
    }
    return out;
  }

  private rankProducts(text: string): Array<{ p: Product; score: number }> {
    const tokens = new Set(text.split(" ").filter((w) => w.length > 2 && !STOPWORDS.has(w)));
    if (!tokens.size) return [];
    return this.ctx.store.read("products")
      .filter((p) => p.is_visible)
      .map((p) => {
        const nameTokens = p.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
        let score = 0;
        for (const w of nameTokens) if (tokens.has(w) || tokens.has(w.replace(/s$/, "")) || tokens.has(`${w}s`)) score += 2;
        for (const tag of p.tags) if (tokens.has(tag)) score += 0.5;
        return { p, score };
      })
      .filter((x) => x.score >= 2)
      .sort((a, b) => b.score - a.score);
  }

  private bestProductMatch(text: string): Product | undefined {
    const ranked = this.rankProducts(text);
    if (!ranked.length) return undefined;
    if (ranked.length > 1 && ranked[0].score === ranked[1].score && ranked[0].score < 4) return undefined; // ambiguous
    return ranked[0].p;
  }

  /* ---------------------------------------------------------------- execute */

  async handle(transcript: string, actor: Actor | null, langHint?: string): Promise<VoiceResponse> {
    const intent = this.parse(transcript, langHint);
    const L = T[intent.language];
    const base = { transcript, intent };
    const card = (id?: string) => {
      if (!id) return undefined;
      try { return this.products.getProductDetail(id); } catch { return undefined; }
    };
    // e.g. "monsoon footwear options under ₹1,200"
    const describe = (n = 2) => [
      intent.tags?.length ? intent.tags.join(", ") : "",
      intent.category ? `${intent.category.toLowerCase()} option${n === 1 ? "" : "s"}` : n === 1 ? "product" : "products",
      intent.max_price_inr ? `under ${formatInr(intent.max_price_inr)}` : "",
    ].filter(Boolean).join(" ");

    switch (intent.intent) {
      case "search": {
        const results = this.searchWithFallback(intent);
        if (!results.length) return { ...base, reply: L.none(describe()), products: [] };
        return { ...base, reply: `${L.found(results.length, describe(results.length))} ${L.top(results[0])}`, products: results };
      }
      case "trending": {
        const list = this.products.getTrendingProducts(6, intent.category);
        if (!list.length) return { ...base, reply: L.none(`trending ${describe()}`), products: [] };
        const top = list.slice(0, 3).map((p) => p.local_buyers_7d ? `${p.name} (${p.local_buyers_7d} neighbours)` : p.name).join(", ");
        return { ...base, reply: `${L.trending} ${top}.`, products: list };
      }
      case "compare_products": {
        const [a, b] = (intent.product_refs ?? []).map((id) => card(id)).filter(Boolean) as ProductCardView[];
        if (!a || !b) return { ...base, reply: "Tell me two products to compare, for example “compare cold brew and filter coffee”." };
        const diff = Math.abs(a.price_inr - b.price_inr);
        const cheaper = a.price_inr <= b.price_inr ? a : b;
        const rate = (p: ProductCardView) => (p.avg_rating ? `rated ${p.avg_rating} by ${p.review_count} verified buyers` : "no reviews yet");
        return {
          ...base, products: [a, b],
          reply: `${a.name}: ${formatInr(a.price_inr)}, ${rate(a)}, ${a.stock} in stock at ${a.vendor.name}. ` +
            `${b.name}: ${formatInr(b.price_inr)}, ${rate(b)}, ${b.stock} in stock at ${b.vendor.name}. ` +
            (diff ? `${cheaper.name} is ${formatInr(diff)} cheaper.` : "They cost the same."),
        };
      }
      case "who_bought": {
        const p = card(intent.product_ref);
        if (!p) {
          const ads = this.feedAds.listDisplayableAds(5);
          if (!ads.length) return { ...base, reply: "No product has enough shared neighbour purchases this week to show a count yet." };
          return { ...base, ads, reply: `Most bought by neighbours this week: ${ads.slice(0, 3).map((a) => `${a.product.name} (${a.buyer_count_7d})`).join(", ")}. Buyers are never identified.` };
        }
        const reply = p.local_buyers_7d
          ? `${p.local_buyers_7d} neighbours in Sector 2 bought ${p.name} in the last 7 days. Individual buyers are never shown.`
          : `Fewer than ${this.ctx.settings.proofThreshold} neighbours have shared a purchase of ${p.name} this week, so I can't show a count yet.`;
        return { ...base, reply, products: [p] };
      }
      case "play_ugc": {
        const p = card(intent.product_ref);
        const posts = p ? this.ugc.getPostsByProduct(p.id) : this.ugc.listLocalityFeed({ media: "video" });
        const list = posts.length ? posts : p ? [] : this.ugc.listLocalityFeed().slice(0, 6);
        if (!list.length) return { ...base, reply: p ? `No neighbour posts about ${p.name} yet.` : "No community posts yet." };
        return { ...base, posts: list.slice(0, 6), reply: p ? `Here are ${list.length} neighbour experiences with ${p.name}.` : `Here are ${Math.min(6, list.length)} recent neighbour posts.` };
      }
      case "find_vendor": {
        if (intent.vendor_ref) {
          const v = this.vendors.listVendors().find((x) => x.id === intent.vendor_ref);
          if (v) return { ...base, vendors: [v], reply: `${v.name} is ${v.is_open_now ? "open now" : "closed right now"}, ${v.opening_hours.open}–${v.opening_hours.close}, at ${v.address}.` };
        }
        const list = this.vendors.filterByCategoryOrOpenNow({ category: intent.category, openNow: intent.open_now });
        if (!list.length) return { ...base, vendors: [], reply: `No ${intent.open_now ? "open " : ""}${intent.category?.toLowerCase() ?? ""} shops found in Sector 2 right now.` };
        return { ...base, vendors: list, reply: `${list.length} ${intent.open_now ? "open " : ""}shop${list.length > 1 ? "s" : ""}: ${list.slice(0, 4).map((v) => v.name).join(", ")}.` };
      }
      case "add_to_cart":
      case "buy_product": {
        let p: ProductCardView | undefined = card(intent.product_ref);
        if (!p && (intent.category || intent.tags || intent.max_price_inr)) p = this.searchWithFallback(intent)[0];
        if (!p) return { ...base, reply: L.whichProduct };
        const qty = intent.qty ?? 1;
        const avail = this.products.checkAvailability(p.id, qty);
        if (!avail.available) return { ...base, products: [p], reply: `${p.name}: ${avail.reason}` };
        if (intent.intent === "add_to_cart") {
          return { ...base, products: [p], reply: L.added(p, qty), action: { type: "add_to_cart", product: p, qty, total_inr: p.price_inr * qty, channel: "voice" } };
        }
        if (actor?.role !== "customer") return { ...base, products: [p], reply: L.signIn };
        return { ...base, products: [p], reply: L.confirm(p, qty, p.price_inr * qty), action: { type: "confirm_purchase", product: p, qty, total_inr: p.price_inr * qty, channel: "voice" } };
      }
      case "reorder": {
        if (actor?.role !== "customer") return { ...base, reply: L.signIn };
        const history = this.orders.getUserOrders(actor).filter((o) => o.status === "completed_demo" && o.product);
        if (!history.length) return { ...base, reply: "You don't have any previous orders to repeat yet." };
        const match: OrderView = (intent.product_ref && history.find((o) => o.product_id === intent.product_ref)) || history[0];
        const p = card(match.product_id);
        if (!p) return { ...base, orders: [match], reply: `${match.product?.name ?? "That product"} is no longer available.` };
        const qty = intent.qty ?? match.qty;
        const avail = this.products.checkAvailability(p.id, qty);
        if (!avail.available) return { ...base, orders: [match], reply: `${p.name}: ${avail.reason}` };
        return {
          ...base, orders: [match], products: [p], reply: L.confirm(p, qty, p.price_inr * qty),
          action: { type: "confirm_purchase", product: p, qty, total_inr: p.price_inr * qty, channel: "reorder" },
        };
      }
      default:
        return { ...base, reply: "Sorry, I didn't catch that. Try “sandals under 1200” or “what's trending”." };
    }
  }

  private searchWithFallback(intent: VoiceIntent): ProductCardView[] {
    const q = { category: intent.category, max_price_inr: intent.max_price_inr, min_price_inr: intent.min_price_inr, tags: intent.tags, sort_by: intent.sort_by, limit: 12 };
    const attempts: SearchQuery[] = [
      { ...q, q: intent.query },
      { ...q },
      { ...q, tags: undefined },
    ];
    if (intent.product_ref) {
      const p = this.products.searchProducts({ limit: 60 }).find((x) => x.id === intent.product_ref);
      if (p && (!intent.max_price_inr || p.price_inr <= intent.max_price_inr)) return [p];
    }
    for (const a of attempts) {
      if (!a.q && !a.category && !a.tags?.length && a.max_price_inr === undefined && a.min_price_inr === undefined && attempts.indexOf(a) > 0) continue;
      const r = this.products.searchProducts(a);
      if (r.length) return r;
    }
    return [];
  }
}
