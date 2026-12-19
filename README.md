# Vipani — Talk. Trust. Neighbour-Buy.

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
cp .env.example .env      # optional: add your ElevenLabs key (see §4)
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
| `npm test` | 28 API/storage tests (temp copies of the seed, never your `/json`) |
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
3. **Voice** (`/voice`): type or say *"monsoon footwear under 1200"* → real products from `products.json`.
   Then *"buy RainGrip sandals"* → a confirmation card appears. Tick **Count anonymously in Sector 2 trends**
   and press **Confirm** (or say "confirm").
   - `orders.json` gets a `completed_demo` order, `products.json` stock drops 25 → 24,
     and `feed_ads.json`'s RainGrip card reaches **3 buyers** and becomes eligible.
   - The reply says your purchase just created a trending card.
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

## 4. ElevenLabs voice

The ElevenLabs key is used **only on the server**; it never reaches the browser.

```ini
# .env
ELEVENLABS_API_KEY=sk_...                 # your ElevenLabs secret
ELEVENLABS_VOICE_ID=21m00Tcm4TlvDq8ikWAM  # any voice from your ElevenLabs library
ELEVENLABS_TTS_MODEL=eleven_multilingual_v2
ELEVENLABS_STT_MODEL=scribe_v1
```

| Capability | With key | Without key |
|---|---|---|
| Spoken replies | ElevenLabs TTS via `POST /api/voice/tts` (cached in memory) | Browser `speechSynthesis` |
| Speech input | Browser Web Speech API; **if unavailable** (e.g. Firefox) the mic records audio and `POST /api/voice/stt` transcribes it with ElevenLabs **Scribe** (handles Kannada too) | Web Speech API only |
| Always | Text input fallback, and the same intent → processor pipeline | same |

TTS/STT endpoints require a signed-in session and are rate-limited to protect your ElevenLabs credits.
Restart the server after editing `.env`. The server logs `ElevenLabs → enabled` on start.

## 5. Architecture

```text
json/                 Authoritative data (9 collections). Never served over HTTP.
seed/                 Immutable demo fixtures + meta.json anchor time
scripts/              generate-seed.ts, reset-data.ts
src/
  store/              JsonStorageAdapter (only module touching /json) + schemas.ts validators
  processors/         All business logic, validation and authorization
    context.ts          Settings (CPM, thresholds, TTLs) + actor/role guards
    proof.ts            Pure purchase-proof rules (eligibility, dedupe, threshold, ad value)
    hydrate.ts          Read-side view models (product cards, posts, ad cards)
    User/Locality/Vendor/Product/Order/Review/Ugc/FeedAd/VoiceIntent Processor.ts
    index.ts            Composition root: createContainer()
  server/             Express: thin routes → processors; middleware (session, CSRF header, rate limits, errors)
    elevenlabs.ts       Server-side ElevenLabs TTS / STT client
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

All nine collections live in `/json`. The spec's additional fields are included:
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

Intents: `search`, `trending`, `compare_products`, `who_bought`, `play_ugc`, `find_vendor`, `add_to_cart`, `buy_product`, `reorder`.
A rule-based parser handles English, Hindi (Devanagari + Hinglish) and Kannada (script + transliteration).
It extracts category, price limits, quantity, catalogue tags, product references, "open now" and sort order, then runs the
**same processors** as the UI. Purchases and reorders return a `confirm_purchase` action; the order is only created after
the user confirms (tap, or say "confirm" / "haan" / "ಹೌದು"). Each reply shows its structured intent JSON under "How I understood this".

## 6. Definition of done → evidence

| # | Requirement | Where |
|---|---|---|
| 1 | Three role dashboards | `/home`, `/vendor`, `/admin` |
| 2 | Vendor registration & approval | Onboarding → Admin › Vendor approvals · test *vendor lifecycle* |
| 3 | Vendors manage only their own products | `ProductProcessor.updateProduct` · test asserts 403 on another shop |
| 4–6 | Discover, buy, persist order, decrement stock | test *checkout* |
| 7 | Consented purchases create/update ads | test *hero …* |
| 8 | Verified reviews & tagged posts | test *reviews & UGC* |
| 9–10 | Voice search on real data; voice checkout needs confirmation | tests *voice* |
| 11 | Impression updates estimated value | test *qualified impression …* |
| 12–13 | Moderation persists across restart; non-admins forbidden | test *admin moderation …* |
| 14 | No access to others' private records | test *users cannot read another user's orders* |
| 15 | Restart preserves data | JSON on disk + journal recovery tests |
| 16 | Reset restores seeds, clears sessions | test *Reset Demo JSON …* |
| 17 | Duplicate / invalid qty / insufficient stock rejected | test *checkout* (idempotency, 400s, 409) |

P1 features included: **Then & Now** (seeded Day 30 samples labelled illustrative), **People Like Me** (opt-in, use-case/budget filters
and interest-based recommendations), **Local Pulse** and **Demand Radar**, **Voice Reorder**, and **multilingual voice**
(en/hi/kn, depending on browser support). **Group Buy is not implemented**; see §7 for where it would plug in.

## 7. Extending Vipani

- **New locality**: add it to `seed/localities.json`, make `Settings.localityId` per request/user, and drop the locked selector. Every processor already filters on `locality_id`.
- **New business feature** (e.g. Group Buy): add a type in `src/types`, a validator in `src/store/schemas.ts`,
  a collection name in `COLLECTION_NAMES` (as `json/group_buys.json`), a `GroupBuyProcessor` wired in `src/processors/index.ts`,
  and a route file. Multi-file updates get journaling for free through `store.transaction([...])`.
- **New voice intent**: add a keyword rule in `parse()` and a `case` in `handle()` that calls existing processors.
- **Paid boosts** (future): use a different `ad_type` and render them with distinct "Sponsored" styling. Never mix them with organic proof.
- **Real database**: implement the `JsonStorageAdapter` interface (`read`, `findById`, `transaction`, …) against a DB.
  The processors stay as they are.
- **Real auth/payments**: replace `UserProcessor.requestOtp` (send email/SMS instead of returning the code) and swap
  `completed_demo` for a payment state machine in `OrderProcessor`.

## 8. API overview

All endpoints are under `/api`. State-changing requests must send the header `x-vipani-client: web` (CSRF mitigation).

`auth/request-otp · auth/verify · auth/logout · auth/me · auth/role · onboarding/customer · me/profile · me/privacy · me/avatar ·
locality · locality/stats · locality/trending · locality/pulse · vendors · vendors/:id · products · products/:id · products/:id/stock ·
orders · orders/checkout · orders/:id/{reorder,cancel,refund,withdraw-consent} · reviews · posts · feed · feed/ads · feed/ads/:id/impression ·
voice/intent · voice/tts · voice/stt · voice/status · uploads · vendor/{,ads,analytics,products,orders,demand} ·
admin/{metrics,vendors,products,ads,posts,reviews,users,orders,reset}`

## 9. Media & credits

Product photos are loaded from Unsplash (unbranded where possible), and any image that fails to load falls back to a styled
placeholder. The single seeded community video is MDN's CC0 sample clip and is labelled as such in the post.
Uploads are limited to JPEG/PNG/WebP/GIF ≤ 3 MB and MP4/WebM ≤ 15 MB, checked by magic bytes, and stored in `/uploads`.
Vipani does not claim to detect AI-generated media.
