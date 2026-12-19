/**
 * Vipani domain types. Shared by the server (processors) and the React client.
 * Every persisted entity lives in exactly one JSON file under /json.
 */

export type ISODate = string;
export type Role = "customer" | "vendor" | "admin";

export interface Locality {
  id: string;
  name: string;
  pincode: string;
  city: string;
  is_locked: boolean;
}

export interface PrivacySettings {
  /** Default for "share this purchase to the community feed" at checkout. */
  share_purchases_to_feed: boolean;
  /** Show my display name on community posts I create (otherwise "A neighbour"). */
  show_name_on_posts: boolean;
  /** Use my interests/budget for "People Like Me" recommendations. */
  allow_people_like_me: boolean;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role | null;
  locality_id: string | null;
  avatar_url: string | null;
  interests: string[];
  budget_band: "budget" | "mid" | "premium" | null;
  privacy: PrivacySettings;
  onboarding_complete: boolean;
  vendor_id: string | null;
  status: "active" | "suspended";
  is_demo: boolean;
  created_at: ISODate;
  updated_at: ISODate;
}

export interface OpeningHours {
  open: string; // "08:00"
  close: string; // "21:30"
  days: number[]; // 0 = Sunday
}

export type ApprovalStatus = "pending" | "approved" | "rejected";

export interface Vendor {
  id: string;
  owner_user_id: string;
  name: string;
  category: string;
  description: string;
  contact_phone: string;
  contact_email: string;
  address: string;
  locality_id: string;
  opening_hours: OpeningHours;
  image_url: string | null;
  auto_ads_enabled: boolean;
  /** Estimated advertising value (INR) of qualified organic impressions. Not proven savings. */
  ad_spend_saved_inr: number;
  approval_status: ApprovalStatus;
  rejection_reason: string | null;
  is_visible: boolean;
  is_demo: boolean;
  created_at: ISODate;
  updated_at: ISODate;
}

export interface Product {
  id: string;
  vendor_id: string;
  locality_id: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  use_cases: string[];
  /** Whole rupees. All totals are computed server-side as integers. */
  price_inr: number;
  mrp_inr: number;
  stock: number;
  unit: string;
  image_url: string | null;
  allow_auto_ads: boolean;
  is_visible: boolean;
  is_demo: boolean;
  created_at: ISODate;
  updated_at: ISODate;
}

export type OrderStatus = "completed_demo" | "cancelled" | "refunded";
export type OrderChannel = "web" | "voice" | "reorder";

export interface Order {
  id: string;
  user_id: string;
  product_id: string;
  vendor_id: string;
  locality_id: string;
  qty: number;
  unit_price_inr: number;
  total_inr: number;
  channel: OrderChannel;
  /** Explicit, per-order consent to contribute to anonymous purchase proof. */
  share_to_feed: boolean;
  status: OrderStatus;
  idempotency_key: string;
  stock_restored: boolean;
  is_demo: boolean;
  created_at: ISODate;
  updated_at: ISODate;
}

export interface ReviewFollowUp {
  rating: number;
  text: string;
  photo_urls: string[];
  created_at: ISODate;
}

export interface Review {
  id: string;
  order_id: string;
  product_id: string;
  vendor_id: string;
  user_id: string;
  rating: number;
  text: string;
  photo_urls: string[];
  /** Only true when the buyer explicitly ticked "I recommend this". */
  recommends: boolean;
  is_verified_purchase: true;
  /** "Then & Now": optional later experience on the same purchase. */
  follow_up: ReviewFollowUp | null;
  is_illustrative: boolean;
  moderation_status: "visible" | "hidden";
  is_demo: boolean;
  created_at: ISODate;
  updated_at: ISODate;
}

export type UgcMediaType = "photo" | "video" | "text";

export interface UgcPost {
  id: string;
  user_id: string;
  locality_id: string;
  media_type: UgcMediaType;
  media_url: string | null;
  caption: string;
  tagged_product_ids: string[];
  tagged_vendor_ids: string[];
  order_id: string | null;
  is_verified_purchase: boolean;
  show_author_name: boolean;
  moderation_status: "visible" | "hidden";
  is_demo: boolean;
  created_at: ISODate;
  updated_at: ISODate;
}

export interface FeedAd {
  id: string;
  locality_id: string;
  product_id: string;
  vendor_id: string;
  ad_type: "organic_purchase_proof";
  /** Distinct consenting buyers with eligible completed orders in the last 7 days. */
  buyer_count_7d: number;
  /** True only when buyer_count_7d >= threshold. Below-threshold cards are never shown. */
  is_eligible: boolean;
  moderation_status: "active" | "blocked";
  moderation_note: string | null;
  qualified_impressions: number;
  source_order_ids: string[];
  impression_keys: string[];
  created_at: ISODate;
  updated_at: ISODate;
}

export interface Session {
  id: string;
  /** SHA-256 of the cookie token. The raw token is never persisted. */
  token_hash: string;
  user_id: string;
  created_at: ISODate;
  expires_at: ISODate;
  last_seen_at: ISODate;
  revoked_at: ISODate | null;
}

export interface Collections {
  users: User[];
  localities: Locality[];
  vendors: Vendor[];
  products: Product[];
  orders: Order[];
  reviews: Review[];
  ugc_posts: UgcPost[];
  feed_ads: FeedAd[];
  sessions: Session[];
}
export type CollectionName = keyof Collections;
export const COLLECTION_NAMES: CollectionName[] = [
  "users", "localities", "vendors", "products", "orders", "reviews", "ugc_posts", "feed_ads", "sessions",
];

/* ---------- API view models (hydrated, never persisted) ---------- */

export type PublicUser = Omit<User, "email"> & { email?: string };

export interface VendorSummary {
  id: string;
  name: string;
  category: string;
  image_url: string | null;
  is_open_now: boolean;
  opening_hours: OpeningHours;
  address: string;
}

export interface ProductCardView extends Product {
  vendor: VendorSummary;
  avg_rating: number | null;
  review_count: number;
  local_buyers_7d: number;
}

export interface ReviewView extends Review {
  author_name: string;
}

export interface UgcPostView extends UgcPost {
  author_name: string;
  author_avatar: string | null;
  products: Array<Pick<Product, "id" | "name" | "price_inr" | "image_url" | "stock"> & { vendor_name: string }>;
}

export interface FeedAdView extends FeedAd {
  product: ProductCardView;
  headline: string;
  body: string;
  ugc_count: number;
}

export type FeedItem =
  | { kind: "ugc"; at: ISODate; post: UgcPostView }
  | { kind: "ad"; at: ISODate; ad: FeedAdView };

export interface ProductDetailView extends ProductCardView {
  reviews: ReviewView[];
  ugc: UgcPostView[];
  purchase_stats: {
    local_buyers_7d: number;
    shown: boolean;
    threshold: number;
    total_units_30d: number | null;
  };
  can_review_order_ids: string[];
}

export interface OrderView extends Order {
  product: Pick<Product, "id" | "name" | "image_url" | "price_inr" | "stock" | "is_visible"> | null;
  vendor_name: string;
  reviewed: boolean;
}

export type VoiceIntentName =
  | "search" | "trending" | "compare_products" | "who_bought" | "play_ugc"
  | "find_vendor" | "add_to_cart" | "buy_product" | "reorder" | "unknown";

export interface VoiceIntent {
  intent: VoiceIntentName;
  locality_id: string;
  query?: string;
  category?: string;
  max_price_inr?: number;
  min_price_inr?: number;
  tags?: string[];
  qty?: number;
  product_ref?: string;
  product_refs?: string[];
  vendor_ref?: string;
  open_now?: boolean;
  sort_by?: "local_popularity" | "price_asc" | "price_desc" | "rating";
  language: "en" | "hi" | "kn";
}

export interface VoiceResponse {
  transcript: string;
  intent: VoiceIntent;
  reply: string;
  products?: ProductCardView[];
  vendors?: VendorSummary[];
  posts?: UgcPostView[];
  ads?: FeedAdView[];
  orders?: OrderView[];
  /** For add_to_cart/buy/reorder the client must show a confirmation step. */
  action?: {
    type: "add_to_cart" | "confirm_purchase";
    product: ProductCardView;
    qty: number;
    total_inr: number;
    channel: OrderChannel;
  };
}
