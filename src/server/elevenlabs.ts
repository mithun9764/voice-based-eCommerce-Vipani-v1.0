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

  /** Voice for a reply: explicit (validated) id, else the role's voice, else the default. */
  resolveVoice(voiceId: unknown, role?: string | null): string {
    if (typeof voiceId === "string" && voiceId) {
      if (!/^[A-Za-z0-9]{10,40}$/.test(voiceId)) throw new AppError(400, "bad_request", "voice_id is not a valid ElevenLabs voice id.");
      return voiceId;
    }
    return (role && this.cfg.roleVoices[role]) || this.cfg.voiceId;
  }

  /**
   * Start streaming speech for `text`. Returns a cached MP3 when the same line was
   * spoken recently, otherwise the upstream audio stream plus a callback that caches
   * the finished audio. Errors carry 503 (not configured) or 429 (rate limited /
   * quota) so the browser can fall back to window.speechSynthesis.
   */
  async openSpeech(text: string, voiceId: string): Promise<{ cached: Buffer } | { stream: ReadableStream<Uint8Array>; remember: (audio: Buffer) => void }> {
    if (!this.enabled) throw new AppError(503, "voice_unavailable", "ElevenLabs is not configured; using the browser voice instead.");
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 600);
    if (!clean) throw new AppError(400, "bad_request", "Nothing to speak.");
    const key = `${voiceId}:${this.cfg.ttsModel}:${clean}`;
    const hit = this.cache.get(key);
    if (hit) return { cached: hit };

    const res = await fetch(`${API}/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=mp3_44100_128&optimize_streaming_latency=2`, {
      method: "POST",
      headers: { "xi-api-key": this.cfg.apiKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text: clean, model_id: this.cfg.ttsModel, voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok || !res.body) {
      const detail = await res.text().catch(() => "");
      const quota = /quota_exceeded|too_many_concurrent|rate.?limit/i.test(detail);
      console.warn(`[elevenlabs] TTS ${res.status}${quota ? " (rate limited / quota)" : ""}: ${detail.slice(0, 200)}`);
      if (res.status === 429 || quota) throw new AppError(429, "tts_rate_limited", "The ElevenLabs voice is rate-limited right now; using the browser voice instead.");
      throw new AppError(502, "voice_upstream", "The voice service is unavailable right now; using the browser voice instead.");
    }
    return {
      stream: res.body,
      remember: (audio) => {
        if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value!);
        this.cache.set(key, audio);
      },
    };
  }

  /** Whole-buffer TTS (kept for the legacy /voice/tts route). */
  async textToSpeech(text: string, voiceId = this.cfg.voiceId): Promise<Buffer> {
    const out = await this.openSpeech(text, voiceId);
    if ("cached" in out) return out.cached;
    const buf = Buffer.from(await new Response(out.stream).arrayBuffer());
    out.remember(buf);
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
