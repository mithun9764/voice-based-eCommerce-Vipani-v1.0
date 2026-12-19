/** Shared contracts for the voice router and its role handlers. */
import type { Role, User, VoiceData, VoiceLogStatus, VoiceUiAction } from "../../types";
import type { AnalyticsProcessor } from "../AnalyticsProcessor";
import type { Actor, ProcessorContext } from "../context";
import type { NotificationProcessor } from "../NotificationProcessor";
import type { FeedAdProcessor } from "../FeedAdProcessor";
import type { LocalityProcessor } from "../LocalityProcessor";
import type { CheckoutItem, OrderProcessor } from "../OrderProcessor";
import type { ProductProcessor } from "../ProductProcessor";
import type { ReviewProcessor } from "../ReviewProcessor";
import type { UgcProcessor } from "../UgcProcessor";
import type { UserProcessor } from "../UserProcessor";
import type { VendorProcessor } from "../VendorProcessor";
import type { VoiceLogProcessor } from "../VoiceLogProcessor";
import type { Lang } from "./language";

/** Every processor the voice layer may call. Business rules live there, never here. */
export interface VoiceDeps {
  ctx: ProcessorContext;
  users: UserProcessor;
  vendors: VendorProcessor;
  products: ProductProcessor;
  locality: LocalityProcessor;
  feedAds: FeedAdProcessor;
  orders: OrderProcessor;
  reviews: ReviewProcessor;
  ugc: UgcProcessor;
  logs: VoiceLogProcessor;
  analytics: AnalyticsProcessor;
  notifications: NotificationProcessor;
}

/** Short-lived per-user conversation context so "this" and "it" resolve. */
export interface VoiceMemory {
  productId?: string;
  vendorId?: string;
  orderId?: string;
  at: number;
}

export interface VoiceTurn {
  /** Unique per request; used to build idempotency keys for confirmed actions. */
  turnId: string;
  transcript: string;
  /** Normalised English tokens with filler removed. */
  text: string;
  language: Lang;
  actor: Actor | null;
  user: User | null;
  role: Role | "guest";
  route: string;
  /** Product in focus: the page being viewed, else the last one discussed. */
  productId?: string;
  /** Order in focus (from /review/:orderId). */
  orderId?: string;
  cart: CheckoutItem[];
  memory: VoiceMemory;
}

export interface ConfirmOptions {
  /** "yes and share" → true, "yes but don't share" → false, plain "yes" → undefined. */
  share?: boolean;
}

export interface HandlerResult {
  intent: string;
  reply: string;
  actions?: VoiceUiAction[];
  data?: VoiceData;
  status?: VoiceLogStatus;
  mutated?: boolean;
  /** Ask for a spoken "yes" before running `run`. */
  confirm?: { prompt: string; run: (o: ConfirmOptions) => Promise<HandlerResult> };
  remember?: Partial<Omit<VoiceMemory, "at">>;
}

/** Return null to let the next matching command (or the shopping parser) handle the turn. */
export type Handler = (d: VoiceDeps, t: VoiceTurn, m: RegExpMatchArray) => HandlerResult | null | Promise<HandlerResult | null>;

export type Audience = Role | "guest";

export interface VoiceCommand {
  name: string;
  /** Who may run it. Others hear a polite refusal (logged as "denied"). */
  roles: Audience[];
  patterns: RegExp[];
  handler: Handler;
  /** Generic phrasing: when another role says it, fall through instead of refusing. */
  weak?: boolean;
}

export const ALL: Audience[] = ["guest", "customer", "vendor", "admin"];
