/**
 * Composition root: builds the storage adapter and every processor with their
 * dependencies. Add a new processor here to make it available to routes/tests.
 */
import { JsonStorageAdapter } from "../store/JsonStorageAdapter";
import { AnalyticsProcessor } from "./AnalyticsProcessor";
import { DEFAULT_SETTINGS, type ProcessorContext, type Settings } from "./context";
import { FeedAdProcessor } from "./FeedAdProcessor";
import { LocalityProcessor } from "./LocalityProcessor";
import { NotificationProcessor } from "./NotificationProcessor";
import { OrderProcessor } from "./OrderProcessor";
import { ProductProcessor } from "./ProductProcessor";
import { ReviewProcessor } from "./ReviewProcessor";
import { UgcProcessor } from "./UgcProcessor";
import { UserProcessor } from "./UserProcessor";
import { VendorProcessor } from "./VendorProcessor";
import { VoiceIntentProcessor } from "./VoiceIntentProcessor";
import { VoiceLogProcessor } from "./VoiceLogProcessor";

export interface ContainerOptions {
  dataDir: string;
  seedDir: string;
  clock?: () => Date;
  settings?: Partial<Settings>;
}

export function createContainer(opts: ContainerOptions) {
  const clock = opts.clock ?? (() => new Date());
  const store = new JsonStorageAdapter({ dataDir: opts.dataDir, seedDir: opts.seedDir, clock });
  store.init();
  const ctx: ProcessorContext = { store, clock, settings: { ...DEFAULT_SETTINGS, ...opts.settings } };

  const users = new UserProcessor(ctx);
  const vendors = new VendorProcessor(ctx);
  const products = new ProductProcessor(ctx);
  const locality = new LocalityProcessor(ctx, products);
  const feedAds = new FeedAdProcessor(ctx, vendors);
  const orders = new OrderProcessor(ctx, feedAds);
  const notifications = new NotificationProcessor(ctx);
  orders.notifications = notifications;
  const analytics = new AnalyticsProcessor(ctx);
  const reviews = new ReviewProcessor(ctx);
  const ugc = new UgcProcessor(ctx);
  const voiceLogs = new VoiceLogProcessor(ctx);
  const voice = new VoiceIntentProcessor({ ctx, users, vendors, products, locality, feedAds, orders, reviews, ugc, logs: voiceLogs, analytics, notifications });
  users.feedAds = feedAds;

  return {
    ctx, store, users, vendors, products, locality, feedAds, orders, reviews, ugc, voice, voiceLogs, notifications, analytics,
    /** Reset Demo JSON: restore seeds, clear sessions, recompute proof against "now". */
    async resetDemo() {
      await store.resetDemoData();
      await feedAds.recomputeAll();
    },
  };
}

export type Container = ReturnType<typeof createContainer>;
