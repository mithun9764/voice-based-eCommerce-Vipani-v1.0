/**
 * Generates the immutable demo fixtures in /seed.
 *   npm run seed:generate
 *
 * All records are fictional demonstration data. Timestamps are relative to ANCHOR;
 * the storage adapter shifts them to "now" whenever demo data is loaded or reset.
 * Purchase-proof cards are computed by the real FeedAdProcessor, not hand-written.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Collections, Locality, Order, Product, Review, UgcPost, User, Vendor } from "../src/types";
import { createContainer } from "../src/processors";
import { estimatedAdValue } from "../src/processors/proof";
import { DEFAULT_SETTINGS } from "../src/processors/context";
import { toIst } from "../src/utils/time";

const ANCHOR = new Date("2026-12-19T06:30:00.000Z"); // 12:00 IST
const SEED_DIR = path.resolve("seed");
const H = 3600_000;
const ago = (hours: number) => new Date(ANCHOR.getTime() - hours * H).toISOString();
const img = (id: string, w = 800) => `https://images.unsplash.com/photo-${id}?w=${w}&q=75&auto=format&fit=crop`;
const LOC = "loc_hsr_s2";

const localities: Locality[] = [{ id: LOC, name: "HSR Layout Sector 2", pincode: "560102", city: "Bengaluru", is_locked: true }];

/* ------------------------------------------------------------------ users */
const privacy = (share: boolean, showName: boolean, plm: boolean, nameInProof = false) => ({
  share_purchases_to_feed: share, show_name_on_posts: showName, allow_people_like_me: plm, show_name_in_proof: nameInProof,
});
const user = (id: string, email: string, name: string, role: User["role"], extra: Partial<User> = {}): User => ({
  id, email, name, role, locality_id: LOC, avatar_url: null, interests: [], budget_band: null,
  privacy: privacy(false, false, false), onboarding_complete: true, vendor_id: null, status: "active",
  is_demo: true, created_at: ago(24 * 60), updated_at: ago(24 * 30), ...extra,
});

const customers: User[] = [
  user("usr_c01", "ananya@vipani.demo", "Ananya Rao", "customer", { interests: ["Footwear", "Monsoon prep", "Coffee & snacks"], budget_band: "mid", privacy: privacy(false, true, true) }),
  user("usr_c02", "rahul@vipani.demo", "Rahul Menon", "customer", { interests: ["Coffee & snacks", "Work from home", "Gadgets"], budget_band: "mid", privacy: privacy(true, true, true, true) }),
  user("usr_c03", "priya@vipani.demo", "Priya Nair", "customer", { interests: ["Organic living", "Fresh groceries", "Cooking"], budget_band: "premium", privacy: privacy(true, true, true, true) }),
  user("usr_c04", "karthik@vipani.demo", "Karthik Shetty", "customer", { interests: ["Organic living", "Fitness", "Cooking"], budget_band: "mid", privacy: privacy(true, false, true) }),
  user("usr_c05", "meera@vipani.demo", "Meera Iyer", "customer", { interests: ["Footwear", "Monsoon prep", "Home essentials"], budget_band: "mid", privacy: privacy(true, true, false) }),
  user("usr_c06", "arjun@vipani.demo", "Arjun Reddy", "customer", { interests: ["Gadgets", "Work from home", "Fitness"], budget_band: "premium", privacy: privacy(true, true, true) }),
  user("usr_c07", "sneha@vipani.demo", "Sneha Kulkarni", "customer", { interests: ["Coffee & snacks", "Gifting", "Home essentials"], budget_band: "mid", privacy: privacy(true, true, true, true) }),
  user("usr_c08", "vikram@vipani.demo", "Vikram Gowda", "customer", { interests: ["Footwear", "Fitness", "Gadgets"], budget_band: "mid", privacy: privacy(true, false, true) }),
  user("usr_c09", "divya@vipani.demo", "Divya Hegde", "customer", { interests: ["Home essentials", "Gifting", "Organic living"], budget_band: "premium", privacy: privacy(false, true, false) }),
  user("usr_c10", "rohan@vipani.demo", "Rohan Das", "customer", { interests: ["Home essentials", "Monsoon prep", "Fresh groceries"], budget_band: "budget", privacy: privacy(true, true, true) }),
  user("usr_c11", "fatima@vipani.demo", "Fatima Sheikh", "customer", { interests: ["Fresh groceries", "Kids & family", "Cooking"], budget_band: "budget", privacy: privacy(true, true, true, true) }),
  user("usr_c12", "nikhil@vipani.demo", "Nikhil Bhat", "customer", { interests: ["Gadgets", "Coffee & snacks", "Work from home"], budget_band: "mid", privacy: privacy(true, false, true) }),
];

const vendorOwners: User[] = [
  user("usr_v_fresh", "freshbasket@vipani.demo", "Lakshmi (HSR Fresh Basket)", "vendor", { vendor_id: "ven_fresh" }),
  user("usr_v_home", "nammahome@vipani.demo", "Suresh (Namma Home Store)", "vendor", { vendor_id: "ven_home" }),
  user("usr_v_foot", "footwear@vipani.demo", "Imran (HSR Footwear Studio)", "vendor", { vendor_id: "ven_foot" }),
  user("usr_v_brew", "urbanbrew@vipani.demo", "Kavya (Urban Brew Corner)", "vendor", { vendor_id: "ven_brew" }),
  user("usr_v_green", "greennest@vipani.demo", "Prakash (GreenNest Organics)", "vendor", { vendor_id: "ven_green" }),
  user("usr_v_tech", "techhub@vipani.demo", "Deepak (Sector Two Tech Hub)", "vendor", { vendor_id: "ven_tech" }),
  user("usr_v_stat", "stationery@vipani.demo", "Asha (Sector 2 Stationery Corner)", "vendor", { vendor_id: "ven_stat", created_at: ago(20), updated_at: ago(20) }),
];

const admin = user("usr_admin", "admin@vipani.demo", "Vipani Admin (Demo)", "admin");
const users: User[] = [admin, ...vendorOwners, ...customers];

/* ---------------------------------------------------------------- vendors */
const ALL = [0, 1, 2, 3, 4, 5, 6];
const PHONES: Record<string, string> = {
  ven_fresh: "+91 98450 10001", ven_home: "+91 98450 10002", ven_foot: "+91 98450 10003", ven_brew: "+91 98450 10004",
  ven_green: "+91 98450 10005", ven_tech: "+91 98450 10006", ven_stat: "+91 98450 10007",
};
const vendor = (id: string, owner: string, name: string, category: string, description: string, address: string,
  open: string, close: string, days: number[], image: string, extra: Partial<Vendor> = {}): Vendor => ({
  id, owner_user_id: owner, name, category, description, contact_phone: PHONES[id] ?? "+91 98450 10000",
  contact_email: `${owner.replace("usr_v_", "")}@vipani.demo`, address, locality_id: LOC, opening_hours: { open, close, days },
  image_url: img(image), auto_ads_enabled: true, ad_spend_saved_inr: 0, approval_status: "approved", rejection_reason: null,
  is_visible: true, is_demo: true, created_at: ago(24 * 90), updated_at: ago(24 * 2), ...extra,
});

const vendors: Vendor[] = [
  vendor("ven_fresh", "usr_v_fresh", "HSR Fresh Basket", "Grocery & Essentials", "Daily groceries, dairy and fresh produce, restocked every morning by 7 am. (Demo business)", "14th Cross, Sector 2, HSR Layout", "06:30", "22:00", ALL, "1542838132-92c53300491e"),
  vendor("ven_home", "usr_v_home", "Namma Home Store", "Household", "Cleaning supplies, home decor and everyday household needs. (Demo business)", "27th Main, Sector 2, HSR Layout", "09:30", "21:00", [1, 2, 3, 4, 5, 6], "1556909114-f6e7ad7d3136"),
  vendor("ven_foot", "usr_v_foot", "HSR Footwear Studio", "Footwear", "Monsoon-ready sandals, everyday sneakers and running shoes, fitted in store. (Demo business)", "19th Main, Sector 2, HSR Layout", "10:30", "21:30", ALL, "1595950653106-6c9ebd614d3a"),
  vendor("ven_brew", "usr_v_brew", "Urban Brew Corner", "Coffee & Snacks", "Neighbourhood coffee bar: Chikmagalur beans, cold brew and fresh bakes. (Demo business)", "Corner of 22nd Cross & 27th Main, Sector 2", "07:00", "23:00", ALL, "1509042239860-f550ce710b93"),
  vendor("ven_green", "usr_v_green", "GreenNest Organics", "Organic", "Certified-organic produce boxes, cold-pressed oils and millet bakes. (Demo business)", "12th Cross, Sector 2, HSR Layout", "08:00", "20:30", [0, 1, 2, 3, 4, 5], "1488459716781-31db52582fe9"),
  vendor("ven_tech", "usr_v_tech", "Sector Two Tech Hub", "Electronics & Accessories", "Audio, chargers and work-from-home accessories with local warranty support. (Demo business)", "HSR BDA Complex Road, Sector 2", "10:30", "21:00", [0, 1, 3, 4, 5, 6], "1505740420928-5e560c06d30e"),
  vendor("ven_stat", "usr_v_stat", "Sector 2 Stationery Corner", "Stationery & Books", "School and office stationery, art supplies and printing. (Demo applicant awaiting approval)", "24th Main, Sector 2, HSR Layout", "09:00", "20:00", [1, 2, 3, 4, 5, 6], "1515823064-d6e0c04616a7", { approval_status: "pending", created_at: ago(20), updated_at: ago(20) }),
];

/* --------------------------------------------------------------- products */
const product = (id: string, vendor_id: string, category: string, name: string, description: string, price: number, mrp: number,
  stock: number, unit: string, image: string, tags: string[], use_cases: string[]): Product => ({
  id, vendor_id, locality_id: LOC, name, description, category, tags, use_cases, price_inr: price, mrp_inr: mrp, stock, unit,
  image_url: img(image), allow_auto_ads: true, is_visible: true, is_demo: true, created_at: ago(24 * 60), updated_at: ago(24 * 3),
});
const G = "Grocery & Essentials", HH = "Household", F = "Footwear", C = "Coffee & Snacks", O = "Organic", E = "Electronics & Accessories";

const products: Product[] = [
  product("prd_milk", "ven_fresh", G, "Farm Fresh Toned Milk", "Pasteurised toned milk from a Hosur dairy co-op, delivered chilled each morning.", 62, 64, 80, "1 L", "1550583724-b2692b85b150", ["dairy", "daily", "fresh"], ["breakfast", "kids"]),
  product("prd_rice", "ven_fresh", G, "Sona Masoori Rice", "Aged, single-polished Sona Masoori — soft and light for everyday meals.", 429, 475, 40, "5 kg", "1586201375761-83865001e31c", ["staples", "rice"], ["cooking", "family"]),
  product("prd_apples", "ven_fresh", G, "Shimla Apples", "Crisp, sweet Himachal apples, hand-sorted.", 189, 210, 35, "1 kg", "1567306226416-28f0efdc88ce", ["fruit", "fresh"], ["snacking", "kids"]),
  product("prd_carrots", "ven_fresh", G, "Ooty Carrots", "Sweet hill-grown carrots, washed and ready to cook.", 38, 45, 50, "500 g", "1589927986089-35812388d1f4", ["vegetables", "fresh"], ["cooking", "salads"]),

  product("prd_spray", "ven_home", HH, "Citrus Multi-Surface Cleaner", "Plant-based cleaner that cuts grease and keeps monsoon mould at bay on tiles and counters.", 149, 175, 30, "500 ml", "1563453392212-326f5e854473", ["cleaning", "monsoon"], ["cleaning", "home"]),
  product("prd_candle", "ven_home", HH, "Soy Wax Jasmine Candle", "Hand-poured soy wax candle with Mysuru jasmine notes. 35-hour burn.", 349, 399, 18, "200 g", "1602874801007-bd458bb1b8b6", ["gifting", "decor"], ["gifting", "relaxing"]),
  product("prd_sofa", "ven_home", HH, "Stretch Sofa Cover — Emerald", "Machine-washable stretch velvet cover for 3-seater sofas.", 1299, 1599, 9, "3-seater", "1555041469-a586c61ea9bc", ["decor", "home"], ["home makeover"]),
  product("prd_bath", "ven_home", HH, "Bamboo Bathroom Caddy Set", "Moisture-resistant bamboo organisers for compact bathrooms.", 699, 849, 12, "set of 3", "1584622650111-993a426fbf0a", ["bathroom", "organiser"], ["home"]),

  product("prd_raingrip", "ven_foot", F, "RainGrip Waterproof Sandals", "Anti-skid, quick-dry sandals built for flooded Bengaluru streets. Cushioned footbed, adjustable straps.", 999, 1299, 25, "1 pair", "1562273138-f46be4ebdf33", ["monsoon", "waterproof", "sandals"], ["monsoon commute", "daily wear"]),
  product("prd_sneaker", "ven_foot", F, "CloudStep Everyday Sneakers", "Minimal white sneakers with a memory-foam insole.", 1799, 2199, 14, "1 pair", "1603808033192-082d6919d3e1", ["sneakers", "casual"], ["daily wear", "office"]),
  product("prd_runner", "ven_foot", F, "TrailFlex Knit Running Shoes", "Breathable knit runners with responsive cushioning for Agara lake laps.", 2499, 2999, 10, "1 pair", "1562183241-b937e95585b6", ["running", "fitness", "sneakers"], ["fitness", "running"]),
  product("prd_lowtop", "ven_foot", F, "Maroon Canvas Low-tops", "Classic canvas low-tops with a vulcanised sole.", 1149, 1399, 16, "1 pair", "1525966222134-fcfa99b8ae77", ["canvas", "casual", "sneakers"], ["daily wear", "college"]),

  product("prd_beans", "ven_brew", C, "Chikmagalur Filter Coffee Beans", "Medium-roast 80:20 coffee–chicory blend, ground fresh to order.", 320, 360, 40, "250 g", "1447933601403-0c6688de566e", ["coffee", "filter coffee"], ["breakfast", "work from home"]),
  product("prd_coldbrew", "ven_brew", C, "Cold Brew Coffee Bottle", "16-hour steeped single-origin cold brew. Keeps 5 days refrigerated.", 180, 200, 30, "300 ml", "1461023058943-07fcbe16d735", ["coffee", "cold brew"], ["work from home", "summer"]),
  product("prd_chai", "ven_brew", C, "Masala Chai & Butter Cookies Combo", "A flask of fresh masala chai with four butter cookies.", 140, 160, 25, "combo", "1544787219-7f47ccb76574", ["chai", "snacks", "bakery"], ["evening snack"]),
  product("prd_cookies", "ven_brew", C, "Millet Choco-chip Cookies", "Twelve chewy ragi-millet choco-chip cookies baked in-house every afternoon.", 260, 290, 20, "12 pcs", "1558961363-fa8fdf82db35", ["cookies", "snacks", "gifting", "bakery", "millet"], ["gifting", "kids"]),

  product("prd_oil", "ven_green", O, "Cold-pressed Olive Oil", "Extra-virgin, cold-pressed olive oil in UV-safe glass.", 549, 649, 15, "500 ml", "1474979266404-7eaacbcd87c5", ["organic", "cooking oil"], ["cooking", "salads"]),
  product("prd_fruitbox", "ven_green", O, "Seasonal Organic Fruit Box", "Three kilos of seasonal certified-organic fruit, picked this week.", 699, 799, 12, "3 kg", "1610832958506-aa56368176cf", ["organic", "fruit"], ["family", "snacking"]),
  product("prd_vegbox", "ven_green", O, "Farm Veggie Box", "Mixed organic vegetables from farms near Hoskote.", 549, 599, 14, "4 kg", "1610348725531-843dff563e2c", ["organic", "vegetables"], ["cooking", "family"]),
  product("prd_sourdough", "ven_green", O, "Millet Sourdough Loaf", "Naturally leavened sourdough with ragi and jowar.", 220, 240, 10, "450 g", "1509440159596-0249088772ff", ["organic", "bread", "millet", "bakery"], ["breakfast"]),

  product("prd_headphones", "ven_tech", E, "StudioBeat Over-ear Headphones", "Closed-back headphones with 40-hour battery and a detachable mic.", 2999, 3999, 8, "1 unit", "1583394838336-acd977736f90", ["audio", "work from home"], ["work from home", "music"]),
  product("prd_earbuds", "ven_tech", E, "PocketPods Wireless Earbuds", "Compact ANC earbuds with 30-hour case battery and IPX4 rain resistance.", 1499, 1999, 15, "1 unit", "1606220588913-b3aacb4d2f46", ["audio", "wireless", "monsoon"], ["commute", "fitness"]),
  product("prd_mouse", "ven_tech", E, "SilentClick Wireless Mouse", "Quiet-click ergonomic mouse with USB-C charging.", 699, 899, 20, "1 unit", "1527864550417-7fd91fc51a46", ["work from home", "accessories"], ["work from home"]),
  product("prd_charger", "ven_tech", E, "65W USB-C Fast Charger", "GaN charger for laptops and phones with a 1.5 m braided cable.", 1199, 1499, 18, "1 unit", "1583863788434-e58a36330cf0", ["charging", "accessories"], ["work from home", "travel"]),
];

/* ----------------------------------------------------------------- orders */
let oc = 0;
const order = (userId: string, productId: string, qty: number, hoursAgo: number, share: boolean, status: Order["status"] = "completed_demo", channel: Order["channel"] = "web"): Order => {
  const p = products.find((x) => x.id === productId)!;
  oc += 1;
  const id = `ord_s${String(oc).padStart(2, "0")}`;
  return {
    id, user_id: userId, product_id: productId, vendor_id: p.vendor_id, locality_id: LOC, qty, unit_price_inr: p.price_inr,
    total_inr: p.price_inr * qty, channel, share_to_feed: share, status, idempotency_key: `seed-${id}:${productId}`,
    stock_restored: status !== "completed_demo", is_demo: true, created_at: ago(hoursAgo), updated_at: ago(hoursAgo),
  };
};

const orders: Order[] = [
  // Cold brew — 4 consenting buyers (+ a repeat purchase that must not double count)
  order("usr_c02", "prd_coldbrew", 2, 20, true),
  order("usr_c07", "prd_coldbrew", 1, 44, true),
  order("usr_c12", "prd_coldbrew", 1, 70, true, "completed_demo", "voice"),
  order("usr_c06", "prd_coldbrew", 1, 100, true),
  order("usr_c02", "prd_coldbrew", 1, 130, true),
  // Milk — 3
  order("usr_c11", "prd_milk", 2, 9, true),
  order("usr_c10", "prd_milk", 1, 30, true),
  order("usr_c03", "prd_milk", 2, 75, true),
  // Filter coffee beans — 3
  order("usr_c07", "prd_beans", 1, 26, true),
  order("usr_c12", "prd_beans", 1, 60, true),
  order("usr_c02", "prd_beans", 1, 118, true),
  // Organic fruit box — 3
  order("usr_c03", "prd_fruitbox", 1, 15, true),
  order("usr_c04", "prd_fruitbox", 1, 52, true),
  order("usr_c11", "prd_fruitbox", 1, 96, true),
  // Earbuds — 3
  order("usr_c06", "prd_earbuds", 1, 34, true),
  order("usr_c08", "prd_earbuds", 1, 80, true),
  order("usr_c12", "prd_earbuds", 1, 140, true),
  // Cleaner spray — 3
  order("usr_c10", "prd_spray", 2, 12, true),
  order("usr_c05", "prd_spray", 1, 58, true),
  order("usr_c11", "prd_spray", 1, 110, true),
  // HERO: RainGrip sandals — exactly 2 consenting buyers. A third consenting purchase reveals the card.
  order("usr_c05", "prd_raingrip", 1, 22, true),
  order("usr_c08", "prd_raingrip", 1, 64, true),
  // Context orders: private (no consent), older than 7 days, and a refund
  order("usr_c09", "prd_mouse", 1, 40, false),
  order("usr_c09", "prd_apples", 2, 24 * 10, false),
  order("usr_c04", "prd_oil", 1, 24 * 9, true),
  order("usr_c01", "prd_cookies", 1, 24 * 12, false),
  order("usr_c06", "prd_runner", 1, 24 * 11, true),
  order("usr_c07", "prd_candle", 1, 90, true, "refunded"),
];

/* ---------------------------------------------------------------- reviews */
const byId = (id: string) => orders.find((o) => o.id === id)!;
let rc = 0;
const review = (orderId: string, rating: number, text: string, recommends: boolean, hoursAfter: number, photos: string[] = [], followUp: Review["follow_up"] = null): Review => {
  const o = byId(orderId);
  rc += 1;
  const at = new Date(Date.parse(o.created_at) + hoursAfter * H).toISOString();
  return {
    id: `rev_s${String(rc).padStart(2, "0")}`, order_id: o.id, product_id: o.product_id, vendor_id: o.vendor_id, user_id: o.user_id,
    rating, text, photo_urls: photos, recommends, is_verified_purchase: true, follow_up: followUp, is_illustrative: Boolean(followUp),
    moderation_status: "visible", is_demo: true, created_at: at, updated_at: at,
  };
};
const reviews: Review[] = [
  review("ord_s01", 5, "Smooth, not bitter at all. Perfect for long WFH afternoons.", true, 4),
  review("ord_s02", 4, "Good cold brew — a little strong for me, so I add milk.", false, 6),
  review("ord_s06", 5, "Arrives chilled at 7 am every time. Kids love it.", true, 3),
  review("ord_s08", 4, "Consistent quality. Wish they had a 500 ml pack.", false, 10),
  review("ord_s09", 5, "Proper Chikmagalur filter kaapi. The 80:20 blend is spot on.", true, 8, [img("1514432324607-a09d9b4aefdd", 600)]),
  review("ord_s12", 5, "Mangoes, papaya and guavas — everything was ripe and sweet.", true, 5, [img("1610832958506-aa56368176cf", 600)]),
  review("ord_s13", 4, "Great variety. One banana bunch was a bit bruised.", false, 9),
  review("ord_s15", 4, "Noise cancellation is decent for the price. Survived a downpour.", true, 12),
  review("ord_s18", 5, "Our bathroom tiles finally stopped smelling damp.", true, 20),
  review("ord_s21", 5, "Walked through ankle-deep water on 14th Cross — zero slipping.", true, 10, [img("1562273138-f46be4ebdf33", 600)],
    { rating: 4, text: "(Illustrative Day 30 sample) Still grippy after a month of daily use; straps have softened nicely.", photo_urls: [], created_at: ago(1) }),
  review("ord_s22", 4, "Comfortable from day one. Sizing runs half a size large.", false, 12),
  review("ord_s27", 4, "Light and bouncy. Good for 5 km lake loops.", true, 24,
    [], { rating: 5, text: "(Illustrative Day 30 sample) 120 km in and the cushioning still feels new.", photo_urls: [], created_at: ago(30) }),
  // Mixed feedback so sentiment and "at-risk product" views have real signal.
  review("ord_s17", 3, "Fine for calls, but the battery lasts about 4 hours, not the 6 on the box.", false, 18),
  review("ord_s23", 2, "The scroll wheel started squeaking within a week. Shop offered a swap.", false, 30),
  review("ord_s24", 3, "Crisp apples, though two in the pack were bruised.", false, 14),
];

/* -------------------------------------------------------------------- UGC */
let uc = 0;
const post = (userId: string, mediaType: UgcPost["media_type"], media: string | null, caption: string, productIds: string[], hoursAgo: number): UgcPost => {
  uc += 1;
  const owned = orders.find((o) => o.user_id === userId && productIds.includes(o.product_id) && o.status === "completed_demo");
  const u = users.find((x) => x.id === userId)!;
  return {
    id: `ugc_s${String(uc).padStart(2, "0")}`, user_id: userId, locality_id: LOC, media_type: mediaType, media_url: media, caption,
    tagged_product_ids: productIds, tagged_vendor_ids: [...new Set(productIds.map((id) => products.find((p) => p.id === id)!.vendor_id))],
    order_id: owned?.id ?? null, is_verified_purchase: Boolean(owned), show_author_name: u.privacy.show_name_on_posts,
    moderation_status: "visible", is_demo: true, created_at: ago(hoursAgo), updated_at: ago(hoursAgo),
  };
};
const ugc_posts: UgcPost[] = [
  post("usr_c05", "photo", img("1562273138-f46be4ebdf33"), "Walked through the 14th Cross puddles this morning — RainGrip kept my feet dry and steady. Monsoon sorted. 🌧️", ["prd_raingrip"], 18),
  post("usr_c02", "photo", img("1495474472287-4d71bcdd2085"), "Saturday cold brew run with the building gang. Urban Brew's bottle lasted us the whole match.", ["prd_coldbrew"], 16),
  post("usr_c03", "photo", img("1610832958506-aa56368176cf"), "This week's GreenNest fruit box. Everything ripe on arrival — the papaya was unreal.", ["prd_fruitbox"], 12),
  post("usr_c06", "photo", img("1606220588913-b3aacb4d2f46"), "PocketPods survived a full downpour on my cycle commute down 27th Main.", ["prd_earbuds"], 30),
  post("usr_c09", "video", "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4", "Jasmine season on the balcony 🌼 — Namma Home Store's candle smells exactly like this. (Demo clip: CC0 sample video)", ["prd_candle"], 26),
  post("usr_c04", "photo", img("1546069901-ba9599a7e63c"), "Sunday salad bowl with GreenNest veggies and a drizzle of their olive oil.", ["prd_vegbox", "prd_oil"], 40),
  post("usr_c07", "photo", img("1514432324607-a09d9b4aefdd"), "Finally nailed filter kaapi at home with the Chikmagalur blend. Decoction tip: let it drip for 15 min.", ["prd_beans"], 22),
  post("usr_c10", "photo", img("1563453392212-326f5e854473"), "Monsoon mould check ✅ The citrus cleaner actually works on grout.", ["prd_spray"], 8),
  post("usr_c11", "photo", img("1542838132-92c53300491e"), "HSR Fresh Basket restocks by 7 am — milk and veggies before the school run.", ["prd_milk", "prd_carrots"], 6),
];

/* ------------------------------------------------------------- write seed */
const data: Omit<Collections, "feed_ads" | "sessions" | "voice_logs" | "notifications"> = { users, localities, vendors, products, orders, reviews, ugc_posts };
fs.mkdirSync(SEED_DIR, { recursive: true });
const write = (name: string, v: unknown) => fs.writeFileSync(path.join(SEED_DIR, `${name}.json`), JSON.stringify(v, null, 2) + "\n");
write("meta", { anchor: ANCHOR.toISOString(), note: "Demonstration data. Timestamps are shifted so ANCHOR maps to the moment data is loaded or reset." });
for (const [k, v] of Object.entries(data)) write(k, v);
write("feed_ads", []);
write("sessions", []);
write("voice_logs", []);
write("notifications", []);

// Build purchase-proof cards with the real engine, at the anchor time.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vipani-seed-"));
const c = createContainer({ dataDir: tmp, seedDir: SEED_DIR, clock: () => ANCHOR });
await c.feedAds.recomputeAll();

// Seed illustrative historical qualified impressions on live cards (deduplicated per customer/card/day).
const impressionPlan: Record<string, number> = { prd_coldbrew: 9, prd_milk: 7, prd_beans: 6, prd_fruitbox: 6, prd_earbuds: 5, prd_spray: 4 };
await c.store.transaction(["feed_ads", "vendors"], (d) => {
  for (const ad of d.feed_ads) {
    const viewers = impressionPlan[ad.product_id];
    if (!viewers || !ad.is_eligible) continue;
    const keys: string[] = [];
    for (let day = 1; day <= 6; day++) {
      const ymd = toIst(new Date(ANCHOR.getTime() - day * 24 * H)).ymd;
      for (const cu of customers.slice(0, viewers)) keys.push(`${cu.id}:${ad.id}:${ymd}`);
    }
    ad.qualified_impressions = keys.length;
    ad.impression_keys = keys.filter((k) => k.endsWith(toIst(new Date(ANCHOR.getTime() - 24 * H)).ymd));
  }
  for (const v of d.vendors) {
    const total = d.feed_ads.filter((a) => a.vendor_id === v.id).reduce((s, a) => s + a.qualified_impressions, 0);
    v.ad_spend_saved_inr = estimatedAdValue(total, DEFAULT_SETTINGS.cpmInr);
  }
});
write("feed_ads", c.store.read("feed_ads"));
write("vendors", c.store.read("vendors"));

// Live order-as-ad notifications for every shared, completed order (same code path as checkout),
// with deterministic illustrative read/click activity from other neighbours for the CTR KPI.
await c.store.transaction(["notifications", "users", "products", "vendors"], (d) => {
  const shared = [...orders].sort((a, b) => a.created_at.localeCompare(b.created_at));
  let i = 0;
  for (const o of shared) {
    const n = c.notifications.createForOrder(d, o);
    if (!n) continue;
    i++;
    n.id = `notif_${String(i).padStart(3, "0")}`;
    const others = customers.filter((cu) => cu.id !== o.user_id);
    n.read_by_user_ids = others.filter((_, k) => (k + i) % 3 !== 0).map((cu) => cu.id);
    n.clicked_by_user_ids = n.read_by_user_ids.filter((_, k) => (k + i) % 4 === 0);
  }
});
write("notifications", c.store.read("notifications"));
const ads = c.store.read("feed_ads");
const notifCount = c.store.read("notifications").length;
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`Seed written to ${SEED_DIR}`);
console.log(`  users ${users.length} (customers ${customers.length}, vendor accounts ${vendorOwners.length}, admin 1)`);
console.log(`  vendors ${vendors.length}, products ${products.length}, orders ${orders.length}, reviews ${reviews.length}, posts ${ugc_posts.length}`);
console.log(`  notifications ${notifCount}`);
console.log(`  proof cards ${ads.length} (eligible ${ads.filter((a) => a.is_eligible).length})`);
for (const a of ads) console.log(`    ${a.product_id.padEnd(16)} buyers=${a.buyer_count_7d} eligible=${a.is_eligible} impressions=${a.qualified_impressions}`);
