# Vipani — Talk. Trust. Neighbour-Buy.

*voice-based-eCommerce-Vipani-v1.0: a voice-based e-commerce app helping local commerce.*

A voice-first, hyperlocal social-commerce MVP for **HSR Layout Sector 2, Bengaluru (560102)**.
Vipani turns verified, consented neighbourhood purchases into organic, shoppable community content,
so local shops gain visibility without buying ad placements.

> **Demonstration build.** All businesses, people, orders and reviews are fictional. Authentication is
> a demo email + on-screen one-time code. Checkout records a completed demo purchase; no payment is taken.

---

## 1. Quick start

Requirements: **Node.js 20+** (tested on Node 26) and npm.

```bash
npm install
cp .env.example .env.local   # optional: add your ElevenLabs key (see §4); .env.local is git-ignored
npm run dev               # API on :4000 + web on http://localhost:5173
```

Production-style single server:

```bash
npm run build             # builds the React app into dist/client
npm start                 # serves API + app on http://localhost:4000
```

Other scripts:

| Command | What it does |
|---|---|
| `npm test` | 50 storage, API, voice, analytics and notification tests (temp copies of the seed, never your `/json`) |
| `npm run typecheck` | TypeScript across server, client, tests and scripts |
| `npm run reset` | **Reset Demo JSON** from the CLI (same as Admin → Reset demo) |
| `npm run seed:generate` | Regenerate the immutable fixtures in `/seed` |

On first start, if `/json` is empty it is initialised from `/seed` automatically.

## 2. Demo credentials

Sign in at `/login` with any of these emails. The one-time code is shown on screen (tap to fill).
The login page also has one-click buttons for each.

| Role | Email | Notes |
|---|---|---|
| Admin | `admin@vipani.demo` | Pre-configured; the admin role can never be self-assigned |
| Customer | `ananya@vipani.demo` | **Hero demo buyer**: has never bought RainGrip sandals |
| Customer | `rahul@`, `priya@`, `karthik@`, `meera@`, `arjun@`, `sneha@`, `vikram@`, `divya@`, `rohan@`, `fatima@`, `nikhil@` `vipani.demo` | 12 customer profiles in total |
| Vendor | `freshbasket@`, `nammahome@`, `footwear@`, `urbanbrew@`, `greennest@`, `techhub@` `vipani.demo` | One account per approved shop |
| Vendor (pending) | `stationery@vipani.demo` | Waiting in the admin approval queue |

Any other email creates a new account (choose customer or vendor during onboarding).

## 3. End-to-end demo flow (≈5 minutes)

1. **Landing** (`/`): the live hero card is real data from `feed_ads.json`.
2. **Customer**: sign in as `ananya@vipani.demo`.
   - *Home* shows live locality stats, trending products (from recent purchases), proof cards and People-Like-Me picks.
   - Open **RainGrip Waterproof Sandals**: it says counts appear once 3 neighbours share. It currently has **2 consenting buyers**.
3. **Hands-free voice** (the **Ask Vipani** button is on every page; `Alt+V` also works). Start signed out on `/login`:
   1. *"Sign in as the demo customer"* → signed in as Ananya.
   2. *"RainGrip sandals under 1200"* → the shop filters to real products and highlights the top pick.
   3. *"Who bought or liked this?"* → opens the product: "Fewer than 3 neighbours… 2 verified buyers rated it 4.5 stars."
   4. *"Share feedback on my last order"* → opens the review page. *"5 stars saying the packaging was great"* → *"Yes"*.
   5. *"Buy RainGrip sandals hands-free"* → "Confirm order for ₹999…?" → *"Yes and share"*.
      - `orders.json` gets a `completed_demo` order with `channel: "voice"`, stock drops 25 → 24,
        and the RainGrip card (`ad_107`) reaches **3 buyers** and becomes eligible.
      - Vipani says the purchase just made a neighbour-trending card, opens **Community → Trending buys**
        and highlights the new card.
4. **Community** → *Trending buys*: the new **"3 neighbours purchased this product in the last 7 days"** card,
   with View product · Buyer experiences · Add to cart · View shop. Scrolling it into view as a signed-in customer
   records one **qualified impression** (per customer, card and day).
5. **Orders**: reorder (with confirmation), cancel within 24 h (stock restored once), withdraw trend consent,
   write a **verified review**, or post a photo/short video tagged with the product.
6. **Vendor**: sign out, then sign in as `footwear@vipani.demo`. Revenue chart, organic impressions, **estimated ad value**
   (impressions × ₹100 CPM ÷ 1000, labelled illustrative), product-level card status, stock editing,
   add/edit products, per-product and shop-wide auto-ad toggles, refunds, feedback and the Demand Radar.
7. **Admin**: sign in as `admin@vipani.demo`. Every metric is derived from persisted records. Approve
   *Sector 2 Stationery Corner*, hide a product, block a purchase card (it disappears from the feed and stays
   blocked after a restart), hide posts/reviews, suspend users, and **Reset demo** (type `RESET`). Reset restores every
   seeded entity and signs out every session.

## 4. Hands-free voice & ElevenLabs

### Secret configuration

The ElevenLabs key is read **only by the Node server**. It is never bundled into or sent to the browser.
Put it in `.env.local`, which is git-ignored and takes precedence over `.env`:

```ini
# .env.local
ELEVENLABS_API_KEY=your_elevenlabs_secret_here
ELEVENLABS_VOICE_ID=your_preferred_voice_id      # optional; a default voice is used if empty
# ELEVENLABS_VOICE_ID_VENDOR= / _CUSTOMER= / _ADMIN=   optional per-role voices
```

`.env.example` lists every key with empty placeholders. Restart the server after editing; it logs `ElevenLabs → enabled`.

| Endpoint | What it does |
|---|---|
| `POST /api/voice/speak` `{ text, role, voice_id? }` | Calls ElevenLabs streaming TTS with the server key and **streams `audio/mpeg`** (the browser plays it while it downloads). `voice_id` is format-checked; the role voice comes from the session, not the body. Returns **503** when no key is set and **429** when ElevenLabs is rate-limited or out of quota. Guests are limited more strictly. |
| `POST /api/voice/intent` `{ transcript, current_route, active_product_id?, lang?, confirm_token?, cart? }` | Role-aware command router. **User and role come from the session cookie**, never the body. Returns `{ spoken_reply, ui_action, ui_actions, data, intent, status, confirmation?, mutated }`. |
| `POST /api/voice/stt` | ElevenLabs Scribe transcription for browsers without the Web Speech API (signed-in users). |
| `GET /api/admin/voice-logs` | Admin-only audit log with filters. |

**Fallback.** When `/speak` answers 503 or 429, or `/api/voice/status` reports no key, the client speaks with
`window.speechSynthesis` and logs one clear console warning, for example:
`[Vipani voice] ElevenLabs TTS unavailable (HTTP 429 — rate-limited). Falling back to the browser's window.speechSynthesis voice.`

### How the hands-free loop works

- **`<GlobalVoiceDock />`** ([GlobalVoiceDock.tsx](src/components/GlobalVoiceDock.tsx)) is mounted once in [App.tsx](src/App.tsx), so it appears on
  Auth, Home, Shop, Product, Feed, Cart/Checkout, Profile, Vendor and Admin screens. It shows a live mic **waveform**, a real-time
  **transcript pill**, the conversation, result chips and a **confirmation card**. You can type instead at any time.
- **Modes.** *Hands-free* listens again automatically after each reply finishes. *Single-turn* listens once per mic press.
  Tap the mic to toggle, or **hold it for push-to-talk**. Silence detection ends a turn, and hands-free pauses after three quiet turns.
- **Barge-in.** Speaking while Vipani is talking stops playback and starts listening (mic level is monitored with an
  `AnalyserNode` and echo cancellation is on). Transcripts that just repeat Vipani's own last reply are ignored as echo.
  The stop button and `Esc` interrupt as well.
- **UI actions.** The client runs `ui_actions` in order: `navigate`/`filter` (URL-driven filters and dashboard tabs), `highlight`
  (scrolls to and pulses any `data-voice-target` element), `toast`, `modal` (confirmation), `play_media`, `add_to_cart`, `clear_cart`,
  sign-in steps, `logout` and `refresh`. After any write, a `vipani:data-changed` event makes every open view reload.
- **Spoken confirmation.** Orders, cart checkout, reorders, reviews, feed posts, price changes, hiding ads, approving shops and
  withdrawing past purchase sharing all wait for "yes". The pending action is stored **on the server** for 2 minutes, bound to the
  user and a `confirm_token`. "No" cancels, a stale or expired token changes nothing, and an order is idempotent per confirmation.
  Saying *"yes and share"* or *"yes, don't share"* sets `share_to_feed` explicitly; otherwise your privacy default applies.
- **Hints.** `<VoiceHintChip />` ([VoiceHintChip.tsx](src/components/VoiceHintChip.tsx)) sits on every page and in key sections.
  It picks hints for your role and route from [voiceHints.ts](src/utils/voiceHints.ts) (also used by the spoken "help").
  Clicking a hint runs it as if spoken.

### What you can say

| Role | Examples |
|---|---|
| Anyone | "help", "go to the community feed", "stop", "cold brew under 500", "open bakeries", "what's trending?", "compare cold brew and filter coffee" |
| Signed out | "sign in as the demo customer / vendor / admin", "my email is ananya at vipani dot demo", "my code is 1 2 3 4 5 6", "I'm a shop owner" |
| Customer | "who bought this?", "who liked or reviewed this near me?", "play the top video review", "is this available right now?", "how much ad spend has this vendor saved?", "add 2 packs to cart", "buy this hands-free", "checkout my cart", "reorder my last purchase", "give a 5-star review saying the packaging was great", "share feedback on my last order", "post this purchase to the locality feed", "how do I turn off showing my name?", "hide my name on posts", "show / hide my name in purchase alerts", "stop sharing my purchases", "what did my neighbours just buy?", "read my notifications", "open the live feed" |
| Vendor | "update stock for cold brew to 15", "change price of cold brew to 170", "toggle auto-ad on for millet cookies", "how much ad spend did I save this week?", "which product has the most neighbour orders?", "read my latest customer reviews", "summarize feedback on my top product", "what's running low?", "how many orders today?" |
| Admin | "show flagged feed ads", "hide ad ID ad_104", "restore ad 104", "approve pending vendor listings", "give me today's HSR Layout Sector 2 summary", "how many organic purchase ads were created today?", "show voice logs", "read today's HSR Sector 2 KPIs", "which vendor has the highest n-th order potential growth?", "how much ad spend did vendors save?", "open the KPI dashboard" |

Commands for another role get a short spoken refusal (logged as `denied`). Purchase-card ids are short and sequential (`ad_101`…)
so they can be said aloud. Ad savings are always described as an **estimated** value "so far", because impressions aren't
stored per week. English, Hindi and Kannada keywords are understood. Spoken numbers become digits, and replies are
kept to two sentences or fewer.

### Voice audit log

Every turn is written to `/json/voice_logs.json` by [VoiceLogProcessor](src/processors/VoiceLogProcessor.ts):
`id, user_id, role, route, transcript, detected_intent, status, spoken_reply, created_at`. The status is one of
`success | needs_confirmation | confirmed | cancelled | denied | error | unrecognized`. Emails, one-time codes and long digit
runs are **redacted** before saving, and the log is capped at 1,000 entries. Admins see it under **Admin → Voice logs**,
or by saying "show voice logs".

## 5. KPI dashboard & live neighbour alerts

### Admin KPI dashboard: `/admin/dashboard`

Only admins can use it. Customers and vendors who open the URL see an explicit "Admins only" screen. Separately,
`GET /api/admin/analytics` is checked by the route (`requireRoles("admin")`) and again inside
[AnalyticsProcessor](src/processors/AnalyticsProcessor.ts).

Every value is recomputed per request from `orders`, `vendors`, `products`, `users`, `reviews`, `ugc_posts`, `feed_ads`,
`sessions`, `voice_logs` and `notifications`. The page has two filters:
- **Range:** `7d`, `30d` or `all`. Trend deltas compare with the previous period of the same length; `all` has no previous period.
- **Vendor:** narrows the order, review and vendor KPIs to one shop.

The dashboard shows:

| Area | KPIs |
|---|---|
| Orders & sales | Orders, GMV, AOV (each with a ▲/▼ delta), sale growth rate `(cur − prev) / prev × 100`, daily GMV line, voice / web / reorder split, repeat purchase rate |
| n-th order growth | `Base_Orders × (1 + Impressions_per_Order / 100 × Positive_Sentiment_Ratio × Conversion_Factor)` per vendor. The **Growth Simulator** slider (default 0.15) recomputes in the browser with the same function the server uses ([growth.ts](src/utils/growth.ts)). Also: lift chart and compounding leaderboard (actual vs projected orders) |
| Feedback | Average verified rating, sentiment donut (4–5★ / 3★ / 1–2★), UGC attach rate (orders with a photo review or a photo/video post), top-rated and at-risk products |
| Community | Community size, active (signed in during the range) and transacting members, opt-in rates for sharing and for showing a name, notification CTR (clicks ÷ views), voice adoption |
| Vendor ad spend | Revenue per vendor, estimated ad spend saved, traditional ad-spend equivalent, paid spend (₹0), zero-ad-waste efficiency |

**Definitions to keep in mind:**
- **Estimated ad spend saved** = qualified impressions × CPM ÷ 1000. This is the same estimate vendors see.
- **Traditional ad spend** = what the same orders would cost through a paid funnel. It assumes `paidCtrPct` = 1% and `paidCvrPct` = 2%, which is about ₹500 per order.
- **Zero-ad-waste efficiency:** Vendors pay ₹0, so Revenue ÷ paid spend is shown as ∞. The comparable ratio, Revenue ÷ traditional spend, sits next to it.
- **Cumulative inputs:** Impressions and sentiment are cumulative, because impressions aren't stored per day.

All of these assumptions live in `Settings` ([context.ts](src/processors/context.ts)). Every chart has a table view.

### Live order-as-ad notifications: `/locality/feed`, the bell and toasts

**What creates a notification.** A completed order with **share with Sector 2** ticked creates one record in
`/json/notifications.json`. It is written by [NotificationProcessor](src/processors/NotificationProcessor.ts) in the same
journaled transaction as the order. The record looks like this:

```json
{ "id": "notif_001", "recipient_user_id": "all_locality_users", "locality_id": "loc_hsr_s2", "type": "order_product_ad",
  "order_id": "…", "product_id": "…", "vendor_id": "…", "buyer_display_name": "Priya N.", "product_title": "…",
  "product_image_url": "…", "price_inr": 180, "message": "Priya N. just bought Cold Brew Coffee Bottle (₹180) from Urban Brew Corner!",
  "read_by_user_ids": [], "clicked_by_user_ids": [], "created_at": "…" }
```

**Privacy:**
- The buyer is named ("Priya N.") only if they turned on **Profile → Show my first name in purchase alerts** (`privacy.show_name_in_proof`, off by default). Otherwise the alert says "A neighbour in Sector 2".
- Names are re-checked on every read, so turning the setting off also hides the name on earlier alerts.
- Buyers never get an alert about their own purchase.
- Cancelled or refunded orders disappear from every feed, and so do orders whose sharing was withdrawn.
- The checkout, onboarding and profile consent text now says that sharing sends neighbours a live alert.

**How it reaches customers:**
- The client polls `GET /api/notifications` every 15 s, and also right after any change or when the tab becomes visible again.
- New alerts appear as toasts with the product photo and a **View** button. They pause while you hover and disappear after 8 s.
- The header bell has an unread badge and a dropdown.
- `/locality/feed` lists everything; opening it marks the alerts as read.

**Read and click tracking.** Clicks (`POST /api/notifications/:id/click`) and reads (`POST /api/notifications/read`) feed
the admin notification CTR.

**Animations.** All motion is CSS only (`anim-rise`, `anim-stagger`, `anim-toast`, `anim-bell`, `anim-pop` in
[index.css](src/index.css)), and it is collapsed when the system asks for reduced motion.

## 6. Architecture

```text
json/                 Authoritative data (11 collections incl. voice_logs, notifications). Never served over HTTP.
seed/                 Immutable demo fixtures + meta.json anchor time
scripts/              generate-seed.ts, reset-data.ts
src/
  store/              JsonStorageAdapter (only module touching /json) + schemas.ts validators
  processors/         All business logic, validation and authorization
    context.ts          Settings (CPM, thresholds, TTLs) + actor/role guards
    proof.ts            Pure purchase-proof rules (eligibility, dedupe, threshold, ad value)
    hydrate.ts          Read-side view models (product cards, posts, ad cards)
    User/Locality/Vendor/Product/Order/Review/Ugc/FeedAd Processor.ts
    VoiceIntentProcessor.ts   Role-aware voice router: confirmations, "this/it" context, logging
    VoiceLogProcessor.ts      Redacted voice audit log (voice_logs.json)
    voice/                    language.ts (en/hi/kn + spoken numbers), match.ts, shopping.ts,
                              handlers/{general,customer,vendor,admin}.ts (one VoiceCommand per intent)
    index.ts            Composition root: createContainer()
  server/             Express: thin routes → processors; middleware (session, CSRF header, rate limits, errors)
    elevenlabs.ts       Server-side ElevenLabs streaming TTS / STT client (key never leaves the server)
  types/              Shared domain + API types (server and client)
  components/ pages/ hooks/ utils/   React client (never touches JSON; talks to /api only)
tests/                Vitest + Supertest
```

**Rules the code enforces**

- React → `/api` → route → **processor** → `JsonStorageAdapter`. Components never read files.
- Every protected action re-checks the session, role and ownership **inside the processor**, independent of UI guards.
- Writes go through a **single FIFO mutation queue** (no lost updates). Each file is written to a temp file, fsynced and renamed (atomic).
- Multi-file mutations (order + stock + proof card, refunds, consent withdrawal, reset) write a **recovery journal** first.
  If the process dies mid-way, the journal is replayed before any new write is accepted. `tests/storage.test.ts` simulates a crash to prove this.
- Collections are **schema-validated** before every write; invalid data is refused and nothing is saved.
- Seed timestamps are **re-anchored to "now"** on load/reset so the 7-day window always works.
- The browser cart lives in `localStorage` as a **non-authoritative convenience** only. Prices, stock and totals are recomputed server-side at checkout, and only orders are persisted.

### Data model

All eleven collections live in `/json`. The spec's additional fields are included:
`vendors.approval_status`; `orders.status` (`completed_demo|cancelled|refunded`) and `orders.idempotency_key`;
`feed_ads.source_order_ids`, `impression_keys` and `updated_at`. A few supporting fields
(e.g. `orders.stock_restored`, `reviews.follow_up`, `is_demo`) make refunds idempotent, power Then & Now and
label demo data. Types are in [src/types/index.ts](src/types/index.ts); validators are in [src/store/schemas.ts](src/store/schemas.ts).

- Prices are **whole rupees (integers)**; totals are computed on the server. Estimated ad value is recomputed from impressions (not incremented), so it never drifts.
- Session tokens are 256-bit random values; only their **SHA-256** is stored. Cookies are HTTP-only, `SameSite=Lax`, and `Secure` in production.
- OTPs are hashed, kept in memory, expire after 10 minutes, and are attempt- and rate-limited. No passwords exist.
- Profile photos are optional avatars, **not** identity documents.

### Product-as-Ad engine ([FeedAdProcessor](src/processors/FeedAdProcessor.ts), [proof.ts](src/processors/proof.ts))

- Only `completed_demo` orders with explicit per-order `share_to_feed: true` count.
- One aggregate card per (locality, product, vendor). New purchases **update** it rather than adding cards.
- Distinct buyers in the last 7 days. A repeat buyer counts once. **Shown only at ≥ 3 buyers.** Buyers are never named.
- Cancellations, refunds, withdrawn consent, product/vendor ad toggles and admin blocks all remove the card from display.
- Copy never implies a recommendation. Reviews carry a separate, explicit "I recommend this".
- Qualified impression = signed-in **customer** × card × IST day (vendors and admins don't count; refreshes are deduplicated).
- `vendors.ad_spend_saved_inr` = Σ qualified impressions × CPM ÷ 1000, labelled **"estimated advertising value"**.

### Voice ([VoiceIntentProcessor](src/processors/VoiceIntentProcessor.ts))

The pipeline is: transcript → normalise (English, Hindi Devanagari and Hinglish, Kannada script and transliteration; number words become digits)
→ answer a pending yes/no → **commands allowed for the caller's role** → refusal if another role's command matched → shopping parser
(search, trending, compare, who bought, videos, shops, cart, buy, reorder). Every handler calls the **same processor methods as the UI**,
so ownership, stock, consent, verified-purchase and idempotency rules live in exactly one place. "This" and "it" resolve to the product page
you're on, else the last product discussed (15-minute memory per user).

## 7. Definition of done → evidence

| # | Requirement | Where |
|---|---|---|
| 1 | Three role dashboards | `/home`, `/vendor`, `/admin` |
| 2 | Vendor registration & approval | Onboarding → Admin › Vendor approvals · test *vendor lifecycle* |
| 3 | Vendors manage only their own products | `ProductProcessor.updateProduct` · test asserts 403 on another shop |
| 4–6 | Discover, buy, persist order, decrement stock | test *checkout* |
| 7 | Consented purchases create/update ads | test *hero …* |
| 8 | Verified reviews & tagged posts | test *reviews & UGC* |
| 9–10 | Voice search on real data; voice checkout needs a spoken "yes" | `tests/voice.test.ts` *hero demo*, *'no' cancels…* |
| V1 | ElevenLabs key server-only; `/speak` 503 → browser fallback | `tests/voice.test.ts` *speak refuses without a server key* |
| V2 | Role-checked voice commands (customer / vendor / admin) | `tests/voice.test.ts` *roles* |
| V3 | Voice audit log, redacted, admin-only | `tests/voice.test.ts` *logs every turn…* |
| 11 | Impression updates estimated value | test *qualified impression …* |
| 12–13 | Moderation persists across restart; non-admins forbidden | test *admin moderation …* |
| 14 | No access to others' private records | test *users cannot read another user's orders* |
| 15 | Restart preserves data | JSON on disk + journal recovery tests |
| 16 | Reset restores seeds, clears sessions | test *Reset Demo JSON …* |
| 17 | Duplicate / invalid qty / insufficient stock rejected | test *checkout* (idempotency, 400s, 409) |
| K1 | KPI dashboard admin-only (UI + API) | `tests/analytics.test.ts` *is admin-only on the server* · `/admin/dashboard` access-denied state |
| K2 | n-th order formula, filters, GMV/AOV/sentiment computed from JSON | `tests/analytics.test.ts` *KPIs are computed from the JSON data* |
| N1 | Shared orders notify neighbours; masking, own-order exclusion, read/click CTR, removal on cancel | `tests/analytics.test.ts` *locality notifications* |

P1 features included: **Then & Now** (seeded Day 30 samples labelled illustrative), **People Like Me** (opt-in, use-case/budget filters
and interest-based recommendations), **Local Pulse** and **Demand Radar**, **Voice Reorder**, and **multilingual voice**
(en/hi/kn, depending on browser support). **Group Buy is not implemented**; see §8 for where it would plug in.

## 8. Extending Vipani

- **New locality**: add it to `seed/localities.json`, make `Settings.localityId` per request/user, and drop the locked selector. Every processor already filters on `locality_id`.
- **New business feature** (e.g. Group Buy): add a type in `src/types`, a validator in `src/store/schemas.ts`,
  a collection name in `COLLECTION_NAMES` (as `json/group_buys.json`), a `GroupBuyProcessor` wired in `src/processors/index.ts`,
  and a route file. Multi-file updates get journaling for free through `store.transaction([...])`.
- **New voice command**: append a `VoiceCommand` (`name`, `roles`, `patterns`, `handler`) to the right module in
  `src/processors/voice/handlers/`. The handler calls existing processors and returns `{ reply, actions, data }`, and
  `confirm: { prompt, run }` if it needs a spoken "yes". Add a hint for it in `src/utils/voiceHints.ts`. Role checks, logging
  and confirmation tokens are handled by the router.
- **Paid boosts** (future): use a different `ad_type` and render them with distinct "Sponsored" styling. Never mix them with organic proof.
- **Real database**: implement the `JsonStorageAdapter` interface (`read`, `findById`, `transaction`, …) against a DB.
  The processors stay as they are.
- **Real auth/payments**: replace `UserProcessor.requestOtp` (send email/SMS instead of returning the code) and swap
  `completed_demo` for a payment state machine in `OrderProcessor`.

## 9. API overview

All endpoints are under `/api`. State-changing requests must send the header `x-vipani-client: web` (CSRF mitigation).

`auth/request-otp · auth/verify · auth/logout · auth/me · auth/role · onboarding/customer · me/profile · me/privacy · me/avatar ·
locality · locality/stats · locality/trending · locality/pulse · vendors · vendors/:id · products · products/:id · products/:id/stock ·
notifications · notifications/read · notifications/:id/click · orders · orders/checkout · orders/:id/{reorder,cancel,refund,withdraw-consent} · reviews · posts · feed · feed/ads · feed/ads/:id/impression ·
voice/intent · voice/speak · voice/tts · voice/stt · voice/status · uploads · vendor/{,ads,analytics,products,orders,demand} ·
admin/{analytics,metrics,vendors,products,ads,posts,reviews,users,orders,voice-logs,reset}`

## 10. Media & credits

Product photos are loaded from Unsplash (unbranded where possible), and any image that fails to load falls back to a styled
placeholder. The single seeded community video is MDN's CC0 sample clip and is labelled as such in the post.
Uploads are limited to JPEG/PNG/WebP/GIF ≤ 3 MB and MP4/WebM ≤ 15 MB, checked by magic bytes, and stored in `/uploads`.
Vipani does not claim to detect AI-generated media.
