/** Voice (intent parsing + ElevenLabs TTS/STT proxy) and size-limited media uploads. */
import { Router } from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream as NodeWebStream } from "node:stream/web";
import type { Container } from "../../processors";
import type { ElevenLabsService } from "../elevenlabs";
import { requireAuth } from "../middleware/auth";
import { rateLimit } from "../middleware/security";
import { AppError, badRequest } from "../../utils/errors";
import type { NextFunction, Request, Response } from "express";
import { newId } from "../../utils/ids";

const IMAGE_TYPES: Record<string, string> = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif" };
const VIDEO_TYPES: Record<string, string> = { "video/mp4": ".mp4", "video/webm": ".webm" };
const MAX_IMAGE = 3 * 1024 * 1024;
const MAX_VIDEO = 15 * 1024 * 1024;

/** Check magic bytes so a renamed file cannot masquerade as media. */
function sniff(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (buf.subarray(0, 3).toString() === "GIF") return "image/gif";
  if (buf.subarray(4, 8).toString() === "ftyp") return "video/mp4";
  if (buf.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return "video/webm";
  return null;
}

export function mediaRoutes(c: Container, eleven: ElevenLabsService, uploadsDir: string) {
  const r = Router();
  const memory = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_VIDEO, files: 1 } });

  /* ----- voice ----- */
  r.get("/voice/status", (_req, res) => res.json(eleven.status()));

  const guestSpeakLimit = rateLimit({ windowMs: 60_000, max: 12 });
  const speakLimit = rateLimit({ windowMs: 60_000, max: 60 });
  const guestsStricter = (req: Request, res: Response, next: NextFunction) => (req.auth ? next() : guestSpeakLimit(req, res, next));

  /**
   * Role-aware voice command router. Identity and role come from the session cookie,
   * never from the body; the client only describes where it is (route, product, cart).
   */
  r.post("/voice/intent", rateLimit({ windowMs: 60_000, max: 60 }), async (req, res) => {
    const b = req.body ?? {};
    const user = req.auth?.user ?? null;
    res.json(await c.voice.handleTurn(
      { transcript: b.transcript, current_route: b.current_route, active_product_id: b.active_product_id, lang: b.lang, confirm_token: b.confirm_token, cart: b.cart },
      user,
      user ? `user:${user.id}` : `guest:${req.ip}`,
    ));
  });

  /**
   * ElevenLabs text-to-speech, streamed as audio/mpeg. The API key stays on the server.
   * 503 = not configured, 429 = rate-limited: the browser then falls back to speechSynthesis.
   */
  r.post("/voice/speak", speakLimit, guestsStricter, async (req, res) => {
    const text = req.body?.text;
    if (typeof text !== "string" || !text.trim()) throw badRequest("text is required.");
    if (text.length > (req.auth ? 600 : 300)) throw badRequest("That reply is too long to speak.");
    const voice = eleven.resolveVoice(req.body?.voice_id, req.auth?.user.role ?? null);
    const out = await eleven.openSpeech(text, voice);
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Voice-Source", "elevenlabs");
    if ("cached" in out) return void res.end(out.cached);
    const chunks: Buffer[] = [];
    const audio = Readable.fromWeb(out.stream as unknown as NodeWebStream<Uint8Array>);
    audio.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    audio.on("end", () => out.remember(Buffer.concat(chunks)));
    audio.on("error", (e) => { console.warn("[elevenlabs] stream interrupted:", e.message); res.destroy(e); });
    res.on("close", () => { if (!res.writableFinished) audio.destroy(); });
    audio.pipe(res);
  });

  r.post("/voice/tts", requireAuth, rateLimit({ windowMs: 60_000, max: 20 }), async (req, res) => {
    const text = req.body?.text;
    if (typeof text !== "string" || !text.trim()) throw badRequest("text is required.");
    const audio = await eleven.textToSpeech(text);
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(audio);
  });

  r.post("/voice/stt", requireAuth, rateLimit({ windowMs: 60_000, max: 15 }), memory.single("audio"), async (req, res) => {
    if (!req.file) throw badRequest("No audio received.");
    if (req.file.size > 10 * 1024 * 1024) throw new AppError(413, "too_large", "Recording is too long.");
    res.json(await eleven.speechToText(req.file.buffer, req.file.mimetype, req.body?.lang));
  });

  /* ----- uploads ----- */
  r.post("/uploads", requireAuth, rateLimit({ windowMs: 60_000, max: 20 }), memory.single("file"), (req, res) => {
    const f = req.file;
    if (!f) throw badRequest("Choose a file to upload.");
    const kind = sniff(f.buffer);
    const ext = kind ? IMAGE_TYPES[kind] ?? VIDEO_TYPES[kind] : undefined;
    if (!kind || !ext) throw badRequest("Only JPEG, PNG, WebP, GIF images or MP4/WebM videos are allowed.");
    const isImage = kind.startsWith("image/");
    if (isImage && f.size > MAX_IMAGE) throw new AppError(413, "too_large", "Images must be 3 MB or smaller.");
    if (!isImage && f.size > MAX_VIDEO) throw new AppError(413, "too_large", "Videos must be 15 MB or smaller (short clips only).");
    fs.mkdirSync(uploadsDir, { recursive: true });
    const name = `${newId("up")}${ext}`;
    fs.writeFileSync(path.join(uploadsDir, name), f.buffer);
    res.status(201).json({ url: `/uploads/${name}`, media_type: isImage ? "photo" : "video", size: f.size });
  });

  return r;
}
