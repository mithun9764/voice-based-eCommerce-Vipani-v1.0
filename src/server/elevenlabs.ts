/**
 * ElevenLabs integration (server-side only — the API key never reaches the browser).
 *  - Text-to-Speech for assistant replies (multilingual: English, Hindi, …).
 *  - Speech-to-Text (Scribe) fallback for browsers without the Web Speech API,
 *    which also covers Kannada recognition.
 */
import type { AppConfig } from "./config";
import { AppError } from "../utils/errors";

const API = "https://api.elevenlabs.io/v1";

export class ElevenLabsService {
  private cache = new Map<string, Buffer>();

  constructor(private cfg: AppConfig["elevenlabs"]) {}

  get enabled() {
    return Boolean(this.cfg.apiKey);
  }

  status() {
    return { enabled: this.enabled, tts_model: this.enabled ? this.cfg.ttsModel : null, stt_model: this.enabled ? this.cfg.sttModel : null };
  }

  async textToSpeech(text: string): Promise<Buffer> {
    if (!this.enabled) throw new AppError(503, "voice_unavailable", "ElevenLabs is not configured; using the browser voice instead.");
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 600);
    if (!clean) throw new AppError(400, "bad_request", "Nothing to speak.");
    const key = `${this.cfg.voiceId}:${this.cfg.ttsModel}:${clean}`;
    const hit = this.cache.get(key);
    if (hit) return hit;

    const res = await fetch(`${API}/text-to-speech/${encodeURIComponent(this.cfg.voiceId)}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": this.cfg.apiKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({
        text: clean,
        model_id: this.cfg.ttsModel,
        voice_settings: { stability: 0.5, similarity_boost: 0.75 },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.warn(`[elevenlabs] TTS ${res.status}: ${detail.slice(0, 200)}`);
      throw new AppError(502, "voice_upstream", "The voice service is unavailable right now; using the browser voice instead.");
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, buf);
    return buf;
  }

  async speechToText(audio: Buffer, mime: string, lang?: string): Promise<{ text: string; language_code: string | null }> {
    if (!this.enabled) throw new AppError(503, "voice_unavailable", "ElevenLabs speech recognition is not configured. Type your request instead.");
    const form = new FormData();
    form.append("model_id", this.cfg.sttModel);
    if (lang && ["en", "hi", "kn"].includes(lang)) form.append("language_code", lang);
    form.append("file", new Blob([new Uint8Array(audio)], { type: mime || "audio/webm" }), "speech.webm");
    const res = await fetch(`${API}/speech-to-text`, {
      method: "POST",
      headers: { "xi-api-key": this.cfg.apiKey },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.warn(`[elevenlabs] STT ${res.status}: ${detail.slice(0, 200)}`);
      throw new AppError(502, "voice_upstream", "Speech recognition failed. Please try again or type your request.");
    }
    const json = (await res.json()) as { text?: string; language_code?: string };
    return { text: (json.text ?? "").trim(), language_code: json.language_code ?? null };
  }
}
