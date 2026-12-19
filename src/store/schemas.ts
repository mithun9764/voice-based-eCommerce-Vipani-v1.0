/**
 * Lightweight structural validation for every persisted collection.
 * The adapter refuses to write a collection that fails validation, so a
 * processor bug can never corrupt a JSON file.
 */
import type { CollectionName } from "../types";

type FieldType = "string" | "number" | "int" | "boolean" | "array" | "object" | "iso" | "string?" | "iso?" | "object?" | "int?";
type Schema = Record<string, FieldType>;

const base: Schema = { id: "string" };
const stamped: Schema = { created_at: "iso", updated_at: "iso" };

export const SCHEMAS: Record<CollectionName, Schema> = {
  localities: { ...base, name: "string", pincode: "string", city: "string", is_locked: "boolean" },
  users: {
    ...base, ...stamped, email: "string", name: "string", role: "string?", locality_id: "string?",
    avatar_url: "string?", interests: "array", privacy: "object", onboarding_complete: "boolean",
    vendor_id: "string?", status: "string", is_demo: "boolean",
  },
  vendors: {
    ...base, ...stamped, owner_user_id: "string", name: "string", category: "string", locality_id: "string",
    opening_hours: "object", auto_ads_enabled: "boolean", ad_spend_saved_inr: "number",
    approval_status: "string", is_visible: "boolean", is_demo: "boolean",
  },
  products: {
    ...base, ...stamped, vendor_id: "string", locality_id: "string", name: "string", category: "string",
    tags: "array", price_inr: "int", mrp_inr: "int", stock: "int", allow_auto_ads: "boolean", is_visible: "boolean",
  },
  orders: {
    ...base, ...stamped, user_id: "string", product_id: "string", vendor_id: "string", locality_id: "string",
    qty: "int", unit_price_inr: "int", total_inr: "int", channel: "string", share_to_feed: "boolean",
    status: "string", idempotency_key: "string", stock_restored: "boolean",
  },
  reviews: {
    ...base, ...stamped, order_id: "string", product_id: "string", vendor_id: "string", user_id: "string",
    rating: "int", text: "string", photo_urls: "array", recommends: "boolean", moderation_status: "string",
    follow_up: "object?",
  },
  ugc_posts: {
    ...base, ...stamped, user_id: "string", locality_id: "string", media_type: "string", media_url: "string?",
    caption: "string", tagged_product_ids: "array", tagged_vendor_ids: "array", moderation_status: "string",
  },
  feed_ads: {
    ...base, ...stamped, locality_id: "string", product_id: "string", vendor_id: "string", buyer_count_7d: "int",
    is_eligible: "boolean", moderation_status: "string", qualified_impressions: "int",
    source_order_ids: "array", impression_keys: "array",
  },
  sessions: {
    ...base, token_hash: "string", user_id: "string", created_at: "iso", expires_at: "iso", revoked_at: "iso?",
  },
  notifications: {
    ...base, recipient_user_id: "string", locality_id: "string", type: "string", order_id: "string", product_id: "string",
    vendor_id: "string", buyer_display_name: "string", product_title: "string", product_image_url: "string?", price_inr: "int",
    message: "string", read_by_user_ids: "array", clicked_by_user_ids: "array", created_at: "iso",
  },
  voice_logs: {
    ...base, user_id: "string?", role: "string", route: "string", transcript: "string", detected_intent: "string",
    status: "string", spoken_reply: "string", created_at: "iso",
  },
};

const ENUMS: Partial<Record<CollectionName, Record<string, readonly (string | null)[]>>> = {
  users: { role: ["customer", "vendor", "admin", null], status: ["active", "suspended"] },
  vendors: { approval_status: ["pending", "approved", "rejected"] },
  orders: { status: ["completed_demo", "cancelled", "refunded"], channel: ["web", "voice", "reorder"] },
  reviews: { moderation_status: ["visible", "hidden"] },
  ugc_posts: { moderation_status: ["visible", "hidden"], media_type: ["photo", "video", "text"] },
  feed_ads: { moderation_status: ["active", "blocked"] },
  notifications: { type: ["order_product_ad"], recipient_user_id: ["all_locality_users"] },
  voice_logs: {
    role: ["customer", "vendor", "admin", "guest"],
    status: ["success", "needs_confirmation", "confirmed", "cancelled", "denied", "error", "unrecognized"],
  },
};

const isIso = (v: unknown) => typeof v === "string" && !Number.isNaN(Date.parse(v)) && /^\d{4}-\d{2}-\d{2}T/.test(v);

function checkType(v: unknown, t: FieldType): boolean {
  switch (t) {
    case "string": return typeof v === "string";
    case "string?": return v === null || v === undefined || typeof v === "string";
    case "number": return typeof v === "number" && Number.isFinite(v);
    case "int": return Number.isInteger(v);
    case "int?": return v === null || v === undefined || Number.isInteger(v);
    case "boolean": return typeof v === "boolean";
    case "array": return Array.isArray(v);
    case "object": return typeof v === "object" && v !== null && !Array.isArray(v);
    case "object?": return v === null || v === undefined || (typeof v === "object" && !Array.isArray(v));
    case "iso": return isIso(v);
    case "iso?": return v === null || v === undefined || isIso(v);
  }
}

/** Returns a list of human-readable problems; empty means valid. */
export function validateCollection(name: CollectionName, records: unknown): string[] {
  const problems: string[] = [];
  if (!Array.isArray(records)) return [`${name}: expected an array`];
  const schema = SCHEMAS[name];
  const enums = ENUMS[name] ?? {};
  const seen = new Set<string>();
  records.forEach((r, i) => {
    if (typeof r !== "object" || r === null) { problems.push(`${name}[${i}]: not an object`); return; }
    const rec = r as Record<string, unknown>;
    for (const [field, type] of Object.entries(schema)) {
      if (!checkType(rec[field], type)) problems.push(`${name}[${i}].${field}: expected ${type}`);
    }
    for (const [field, allowed] of Object.entries(enums)) {
      if (!allowed.includes(rec[field] as string | null)) problems.push(`${name}[${i}].${field}: invalid value ${JSON.stringify(rec[field])}`);
    }
    const id = rec.id as string;
    if (seen.has(id)) problems.push(`${name}: duplicate id ${id}`);
    seen.add(id);
  });
  return problems.slice(0, 20);
}
