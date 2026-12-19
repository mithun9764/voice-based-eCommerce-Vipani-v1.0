import { config } from "./config";
import { createContainer } from "../processors";
import { createApp } from "./app";

const container = createContainer({
  dataDir: config.dataDir,
  seedDir: config.seedDir,
  settings: { cpmInr: config.cpmInr, sessionTtlHours: config.sessionTtlHours },
});

// Age purchase proof out of the rolling 7-day window once an hour.
setInterval(() => container.feedAds.recomputeAll().catch((e) => console.error("[proof]", e)), 3600_000).unref();

const app = createApp(container, config);
app.listen(config.port, () => {
  console.log(`\n  Vipani API  →  http://localhost:${config.port}/api/health`);
  console.log(`  Data dir    →  ${config.dataDir}`);
  console.log(`  ElevenLabs  →  ${config.elevenlabs.apiKey ? "enabled" : "not configured (browser voice fallback)"}\n`);
});
