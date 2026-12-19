import { config as loadEnv } from "dotenv";
import path from "node:path";

// Secrets live server-side only. `.env.local` (git-ignored) wins over `.env`.
loadEnv({ path: [".env.local", ".env"], quiet: true });

const root = process.cwd();
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

export const config = {
  port: num(process.env.PORT, 4000),
  isProd: process.env.NODE_ENV === "production",
  dataDir: path.resolve(root, process.env.VIPANI_DATA_DIR ?? "json"),
  seedDir: path.resolve(root, "seed"),
  uploadsDir: path.resolve(root, process.env.VIPANI_UPLOADS_DIR ?? "uploads"),
  clientDist: path.resolve(root, "dist/client"),
  cpmInr: num(process.env.ASSUMED_CPM_INR, 100),
  sessionTtlHours: num(process.env.SESSION_TTL_HOURS, 24),
  elevenlabs: {
    apiKey: process.env.ELEVENLABS_API_KEY?.trim() || "",
    voiceId: process.env.ELEVENLABS_VOICE_ID?.trim() || "21m00Tcm4TlvDq8ikWAM",
    /** Optional per-role voices, e.g. ELEVENLABS_VOICE_ID_VENDOR. */
    roleVoices: {
      customer: process.env.ELEVENLABS_VOICE_ID_CUSTOMER?.trim() || "",
      vendor: process.env.ELEVENLABS_VOICE_ID_VENDOR?.trim() || "",
      admin: process.env.ELEVENLABS_VOICE_ID_ADMIN?.trim() || "",
    } as Record<string, string>,
    ttsModel: process.env.ELEVENLABS_TTS_MODEL?.trim() || "eleven_multilingual_v2",
    sttModel: process.env.ELEVENLABS_STT_MODEL?.trim() || "scribe_v1",
  },
};
export type AppConfig = typeof config;
