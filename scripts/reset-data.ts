/**
 * Reset Demo JSON from the command line (same as Admin → Reset Demo JSON):
 *   npm run reset
 * Restores every collection in /json from /seed, clears all sessions and uploads.
 */
import fs from "node:fs";
import path from "node:path";
import { config } from "../src/server/config";
import { createContainer } from "../src/processors";

fs.mkdirSync(config.dataDir, { recursive: true });
for (const f of fs.readdirSync(config.dataDir)) if (f.endsWith(".tmp") || f.startsWith(".journal")) fs.rmSync(path.join(config.dataDir, f));
let c;
try {
  c = createContainer({ dataDir: config.dataDir, seedDir: config.seedDir });
} catch {
  // Data is corrupt beyond validation: start from an empty directory.
  for (const f of fs.readdirSync(config.dataDir)) if (f.endsWith(".json")) fs.rmSync(path.join(config.dataDir, f));
  c = createContainer({ dataDir: config.dataDir, seedDir: config.seedDir });
}
await c.resetDemo();
if (fs.existsSync(config.uploadsDir)) for (const f of fs.readdirSync(config.uploadsDir)) if (f !== ".gitkeep") fs.rmSync(path.join(config.uploadsDir, f), { force: true });
console.log(`Demo data restored in ${config.dataDir}. All sessions cleared.`);
