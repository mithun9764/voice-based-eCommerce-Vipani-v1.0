import "dotenv/config";
import path from "node:path";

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
    ttsModel: process.env.ELEVENLABS_TTS_MODEL?.trim() || "eleven_multilingual_v2",
    sttModel: process.env.ELEVENLABS_STT_MODEL?.trim() || "scribe_v1",
  },
};
export type AppConfig = typeof config;
