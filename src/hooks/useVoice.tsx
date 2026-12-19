/**
 * VoiceProvider — the single hands-free voice session shared by every page.
 *
 *  Listen   Web Speech API (en-IN / hi-IN / kn-IN) with interim results and a silence
 *           timeout; MediaRecorder → /api/voice/stt (ElevenLabs Scribe) where the Web
 *           Speech API is missing. A mic AnalyserNode drives the waveform, silence
 *           detection for recordings, and barge-in.
 *  Think    POST /api/voice/intent with the current route, product and cart. Identity
 *           and role come from the session cookie on the server.
 *  Act      Runs the returned ui_actions (navigate, highlight, toast, cart, media,
 *           sign-in steps…) and broadcasts `vipani:data-changed` after writes.
 *  Speak    Streams ElevenLabs audio from /api/voice/speak (key stays server-side).
 *           Falls back to window.speechSynthesis with a console warning when the key
 *           is missing or rate-limited. Speaking again interrupts playback (barge-in).
 *
 *  Modes    hands_free: listen again automatically after each reply.
 *           single: one utterance per mic press.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { User, Vendor, VoiceTurnResponse, VoiceUiAction } from "../types";
import { api, ApiError } from "../utils/api";
import { homePathFor, useAuth } from "./useAuth";
import { useCart } from "./useCart";
import { useToast } from "./useToast";

export type VoiceLang = "en" | "hi" | "kn";
export type VoiceMode = "hands_free" | "single";
export type VoiceStatus = "idle" | "listening" | "thinking" | "speaking";
export const BCP47: Record<VoiceLang, string> = { en: "en-IN", hi: "hi-IN", kn: "kn-IN" };

export interface VoiceEntry {
  id: number;
  who: "user" | "assistant";
  text: string;
  response?: VoiceTurnResponse;
}

interface Me { user: User | null; vendor: Vendor | null }

interface VoiceCtx {
  open: boolean;
  setOpen: (o: boolean) => void;
  mode: VoiceMode;
  setMode: (m: VoiceMode) => void;
  lang: VoiceLang;
  setLang: (l: VoiceLang) => void;
  status: VoiceStatus;
  interim: string;
  error: string | null;
  entries: VoiceEntry[];
  pending: VoiceTurnResponse["confirmation"] | null;
  media: { url: string; caption: string } | null;
  closeMedia: () => void;
  demoOtp: { email: string; code: string } | null;
  voiceSource: "elevenlabs" | "browser" | null;
  elevenEnabled: boolean;
  canListen: boolean;
  /** Mic analyser for the waveform (null when the mic is closed). */
  analyser: React.RefObject<AnalyserNode | null>;
  startListening: () => void;
  stopListening: () => void;
  interrupt: () => void;
  /** Send typed or clicked text as if it were spoken. */
  send: (text: string) => Promise<void>;
  clear: () => void;
}

const Ctx = createContext<VoiceCtx | null>(null);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Recognition: any = typeof window !== "undefined" ? (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition : undefined;

const SILENCE_MS = 7000;        // give up listening when nothing is heard
const BARGE_LEVEL = 0.09;       // RMS that counts as the user talking over the reply
const BARGE_TICKS = 6;          // × 50 ms sustained
const warned = new Set<string>();

function warnOnce(reason: string) {
  if (warned.has(reason)) return;
  warned.add(reason);
  console.warn(`[Vipani voice] ElevenLabs TTS unavailable (${reason}). Falling back to the browser's window.speechSynthesis voice.`);
}

/** True when a transcript is mostly the assistant's own last reply picked up by the mic. */
function isEcho(heard: string, recent: Array<{ text: string; endedAt: number }>): boolean {
  const words = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 1);
  const h = words(heard);
  if (!h.length) return false;
  return recent.some((r) => {
    if (Date.now() - r.endedAt > 8000) return false;
    const said = new Set(words(r.text));
    return h.filter((w) => said.has(w)).length / h.length >= 0.6;
  });
}

const stored = <T extends string>(k: string, allowed: readonly T[], d: T): T => {
  const v = typeof localStorage !== "undefined" ? localStorage.getItem(k) : null;
  return (allowed as readonly string[]).includes(v ?? "") ? (v as T) : d;
};

export function VoiceProvider({ children }: { children: ReactNode }) {
  const { user, setMe, logout } = useAuth();
  const cart = useCart();
  const toast = useToast();
  const nav = useNavigate();
  const loc = useLocation();

  const [open, setOpen] = useState(false);
  const [mode, setModeState] = useState<VoiceMode>(() => stored("vipani.voice.mode", ["hands_free", "single"] as const, "hands_free"));
  const [lang, setLangState] = useState<VoiceLang>(() => stored("vipani.voice.lang", ["en", "hi", "kn"] as const, "en"));
  const [status, setStatusState] = useState<VoiceStatus>("idle");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [entries, setEntries] = useState<VoiceEntry[]>([]);
  const [pending, setPending] = useState<VoiceTurnResponse["confirmation"] | null>(null);
  const [media, setMedia] = useState<{ url: string; caption: string } | null>(null);
  const [demoOtp, setDemoOtp] = useState<{ email: string; code: string } | null>(null);
  const [voiceSource, setVoiceSource] = useState<"elevenlabs" | "browser" | null>(null);
  const [elevenEnabled, setElevenEnabled] = useState(false);

  const statusRef = useRef<VoiceStatus>("idle");
  const modeRef = useRef(mode);
  const pendingRef = useRef(pending);
  const locRef = useRef(loc);
  const linesRef = useRef(cart.lines);
  const userRef = useRef(user);
  const demoRef = useRef(demoOtp);
  const handsFreeLive = useRef(false);   // the hands-free loop is running
  const recRef = useRef<any>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const speakSeq = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const levelRef = useRef(0);
  const misses = useRef(0);
  const entryId = useRef(0);
  const sendRef = useRef<(t: string) => Promise<void>>(async () => undefined);
  const recentReplies = useRef<Array<{ text: string; endedAt: number }>>([]);
  const listenSeq = useRef(0);

  useEffect(() => { modeRef.current = mode; localStorage.setItem("vipani.voice.mode", mode); }, [mode]);
  useEffect(() => { localStorage.setItem("vipani.voice.lang", lang); }, [lang]);
  useEffect(() => { pendingRef.current = pending; }, [pending]);
  useEffect(() => { locRef.current = loc; }, [loc]);
  useEffect(() => { linesRef.current = cart.lines; }, [cart.lines]);
  useEffect(() => { userRef.current = user; }, [user]);
  useEffect(() => { demoRef.current = demoOtp; }, [demoOtp]);
  useEffect(() => {
    api<{ enabled: boolean }>("/voice/status").then((s) => setElevenEnabled(s.enabled)).catch(() => setElevenEnabled(false));
  }, []);

  const setStatus = useCallback((s: VoiceStatus) => { statusRef.current = s; setStatusState(s); }, []);
  const push = useCallback((e: Omit<VoiceEntry, "id">) => setEntries((list) => [...list.slice(-19), { ...e, id: ++entryId.current }]), []);

  /* ------------------------------------------------------------- microphone */

  const canRecord = typeof window !== "undefined" && "MediaRecorder" in window && !!navigator.mediaDevices?.getUserMedia;
  const canListen = Boolean(Recognition) || (elevenEnabled && canRecord);

  const ensureMic = useCallback(async (): Promise<boolean> => {
    if (streamRef.current) return true;
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      streamRef.current = stream;
      const AC = window.AudioContext ?? (window as any).webkitAudioContext;
      const ac: AudioContext = new AC();
      const node = ac.createAnalyser();
      node.fftSize = 512;
      ac.createMediaStreamSource(stream).connect(node);
      ctxRef.current = ac;
      analyser.current = node;
      return true;
    } catch {
      return false;
    }
  }, []);

  const releaseMic = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void ctxRef.current?.close().catch(() => undefined);
    ctxRef.current = null;
    analyser.current = null;
    levelRef.current = 0;
  }, []);

  /* ---------------------------------------------------------------- speaking */

  const stopSpeaking = useCallback(() => {
    speakSeq.current++;
    const a = audioRef.current;
    audioRef.current = null;
    if (a) { a.pause(); a.removeAttribute("src"); a.load(); }
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  const speakWithBrowser = useCallback((text: string, seq: number) => new Promise<void>((resolve) => {
    if (!("speechSynthesis" in window)) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = BCP47[lang];
    const voices = window.speechSynthesis.getVoices();
    const voice = voices.find((v) => v.lang === BCP47[lang]) ?? voices.find((v) => v.lang.startsWith(lang));
    if (voice) u.voice = voice;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    setVoiceSource("browser");
    if (seq === speakSeq.current) window.speechSynthesis.speak(u); else resolve();
  }), [lang]);

  /** Play an audio/mpeg response as it streams in (MediaSource), or as a blob. */
  const playStream = useCallback(async (res: Response, seq: number) => {
    const audio = new Audio();
    audioRef.current = audio;
    const done = new Promise<void>((resolve) => { audio.onended = () => resolve(); audio.onpause = () => resolve(); audio.onerror = () => resolve(); });
    const MS = window.MediaSource;
    if (MS && MS.isTypeSupported("audio/mpeg") && res.body) {
      const ms = new MS();
      const url = URL.createObjectURL(ms);
      audio.src = url;
      await new Promise((r) => ms.addEventListener("sourceopen", r, { once: true }));
      const sb = ms.addSourceBuffer("audio/mpeg");
      const reader = res.body.getReader();
      let started = false;
      void (async () => {
        try {
          for (;;) {
            const { done: end, value } = await reader.read();
            if (end || seq !== speakSeq.current) break;
            await new Promise<void>((r) => { sb.addEventListener("updateend", () => r(), { once: true }); sb.appendBuffer(value); });
            if (!started) { started = true; await audio.play().catch(() => audio.dispatchEvent(new Event("error"))); }
          }
          if (seq !== speakSeq.current) await reader.cancel();
          else if (ms.readyState === "open") ms.endOfStream();
          if (!started) audio.dispatchEvent(new Event("ended"));
        } catch {
          audio.dispatchEvent(new Event("error"));
        }
      })();
      await done;
      URL.revokeObjectURL(url);
    } else {
      const url = URL.createObjectURL(await res.blob());
      audio.src = url;
      await audio.play().catch(() => audio.dispatchEvent(new Event("error")));
      await done;
      URL.revokeObjectURL(url);
    }
  }, []);

  const speak = useCallback(async (text: string) => {
    stopSpeaking();
    if (!text) return;
    const seq = speakSeq.current;
    setStatus("speaking");
    if (!elevenEnabled) {
      warnOnce("ELEVENLABS_API_KEY is not set on the server (/api/voice/status)");
      await speakWithBrowser(text, seq);
      return;
    }
    try {
      const res = await fetch("/api/voice/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-vipani-client": "web" },
        body: JSON.stringify({ text, role: userRef.current?.role ?? "guest" }),
      });
      if (seq !== speakSeq.current) return;
      if (res.ok) {
        setVoiceSource("elevenlabs");
        await playStream(res, seq);
        return;
      }
      const body = await res.json().catch(() => null) as { error?: { code?: string } } | null;
      warnOnce(`HTTP ${res.status}${body?.error?.code ? `: ${body.error.code}` : ""}${res.status === 503 ? " — ELEVENLABS_API_KEY is not set on the server" : res.status === 429 ? " — rate-limited" : ""}`);
    } catch {
      warnOnce("network error");
    }
    if (seq === speakSeq.current) await speakWithBrowser(text, seq);
  }, [elevenEnabled, playStream, setStatus, speakWithBrowser, stopSpeaking]);

  /* --------------------------------------------------------------- listening */

  const stopListening = useCallback(() => {
    recRef.current?.stop?.();
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }, []);

  const startListening = useCallback(async () => {
    stopSpeaking();
    setError(null);
    setInterim("");
    if (statusRef.current === "listening") return;
    if (modeRef.current === "hands_free") handsFreeLive.current = true;
    const session = ++listenSeq.current;
    const micOk = await ensureMic();
    if (ctxRef.current?.state === "suspended") await ctxRef.current.resume().catch(() => undefined);

    const finish = (heardText: string) => {
      let text = heardText;
      if (heardText.trim()) console.debug("[Vipani voice] heard:", heardText, { session, current: listenSeq.current });
      if (session !== listenSeq.current) return; // superseded (e.g. a typed command was sent)
      const t = text.trim();
      if (t && isEcho(t, recentReplies.current)) {
        console.info("[Vipani voice] ignored echo of the last reply:", t);
        text = "";
      } else if (t) { misses.current = 0; void sendRef.current(t); return; }
      setStatus("idle");
      if (handsFreeLive.current && modeRef.current === "hands_free" && ++misses.current < 3) {
        setTimeout(() => statusRef.current === "idle" && handsFreeLive.current && void startListening(), 300);
      } else if (misses.current >= 3) {
        handsFreeLive.current = false;
        misses.current = 0;
        setError("Hands-free paused after a quiet spell. Tap the mic to continue.");
      }
    };

    if (Recognition) {
      const rec = new Recognition();
      rec.lang = BCP47[lang];
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.continuous = false;
      let finalText = "";
      let silence = setTimeout(() => rec.stop(), SILENCE_MS);
      rec.onresult = (e: any) => {
        clearTimeout(silence);
        silence = setTimeout(() => rec.stop(), 2500);
        let txt = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
          else txt += e.results[i][0].transcript;
        }
        setInterim(`${finalText} ${txt}`.trim());
      };
      rec.onerror = (e: any) => {
        const map: Record<string, string> = {
          "not-allowed": "Microphone permission was denied. You can type instead.",
          "audio-capture": "No microphone was found. Type your request instead.",
          network: "Speech recognition needs a network connection. Type instead.",
          "language-not-supported": "This browser can't recognise that language. Try English or type.",
        };
        if (map[e.error]) { setError(map[e.error]); handsFreeLive.current = false; }
      };
      rec.onend = () => {
        clearTimeout(silence);
        recRef.current = null;
        finish(finalText);
      };
      recRef.current = rec;
      setStatus("listening");
      try { rec.start(); } catch { setStatus("idle"); }
      return;
    }

    if (elevenEnabled && micOk && streamRef.current) {
      const mr = new MediaRecorder(streamRef.current);
      const chunks: Blob[] = [];
      let heard = false;
      let quietSince = Date.now();
      const started = Date.now();
      const watch = setInterval(() => {
        const lvl = levelRef.current;
        if (lvl > 0.04) { heard = true; quietSince = Date.now(); }
        const quietFor = Date.now() - quietSince;
        if ((heard && quietFor > 1200) || (!heard && quietFor > SILENCE_MS) || Date.now() - started > 12_000) {
          clearInterval(watch);
          if (mr.state === "recording") mr.stop();
        }
      }, 100);
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = async () => {
        clearInterval(watch);
        recorderRef.current = null;
        if (!heard) return finish("");
        setStatus("thinking");
        setInterim("Transcribing…");
        try {
          const form = new FormData();
          form.append("audio", new Blob(chunks, { type: mr.mimeType || "audio/webm" }), "speech.webm");
          form.append("lang", lang);
          const r = await api<{ text: string }>("/voice/stt", { form });
          setInterim(r.text);
          finish(r.text);
        } catch (e) {
          setError(e instanceof ApiError ? e.message : "Transcription failed. Type your request instead.");
          setStatus("idle");
        }
      };
      recorderRef.current = mr;
      mr.start();
      setStatus("listening");
      return;
    }
    setError(micOk ? "Voice input isn't available in this browser. Type your request instead." : "Microphone permission was denied. You can type instead.");
    setStatus("idle");
  }, [elevenEnabled, ensureMic, lang, setStatus, stopSpeaking]);

  const interrupt = useCallback(() => {
    stopSpeaking();
    setStatus("idle");
    if (modeRef.current === "hands_free" && handsFreeLive.current) void startListening();
  }, [setStatus, startListening, stopSpeaking]);

  /* Level meter: waveform input, recorder silence detection and barge-in. */
  useEffect(() => {
    const buf = new Float32Array(512);
    let loud = 0;
    const id = setInterval(() => {
      const node = analyser.current;
      if (!node) { levelRef.current = 0; return; }
      node.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      levelRef.current = Math.sqrt(sum / buf.length);
      // Barge-in: the user starts talking while the reply is playing.
      if (statusRef.current === "speaking" && levelRef.current > BARGE_LEVEL) {
        if (++loud >= BARGE_TICKS) { loud = 0; stopSpeaking(); setStatus("idle"); void startListening(); }
      } else loud = 0;
    }, 50);
    return () => clearInterval(id);
  }, [setStatus, startListening, stopSpeaking]);

  /* ----------------------------------------------------------------- actions */

  const highlight = useCallback((target: string) => {
    const started = Date.now();
    const tryFind = () => {
      const el = document.querySelector<HTMLElement>(`[data-voice-target="${CSS.escape(target)}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.remove("voice-highlight");
        void el.offsetWidth;
        el.classList.add("voice-highlight");
        setTimeout(() => el.classList.remove("voice-highlight"), 3200);
      } else if (Date.now() - started < 4000) setTimeout(tryFind, 150);
    };
    setTimeout(tryFind, 120);
  }, []);

  const afterSignIn = useCallback((me: Me) => {
    setMe(me);
    setDemoOtp(null);
    nav(homePathFor(me.user), { replace: true });
  }, [nav, setMe]);

  /** Runs one ui_action. Returns a sentence to speak instead of the reply when it fails. */
  const runAction = useCallback(async (a: VoiceUiAction): Promise<string | null> => {
    switch (a.type) {
      case "navigate":
      case "filter": {
        const here = locRef.current.pathname + locRef.current.search;
        if (here !== a.to.split("#")[0]) nav(a.to);
        return null;
      }
      case "highlight": highlight(a.target); return null;
      case "toast": toast(a.message, a.tone ?? "success"); return null;
      case "modal": return null; // the dock renders the confirmation card from `pending`
      case "play_media": setMedia({ url: a.url, caption: a.caption }); return null;
      case "add_to_cart": cart.add(a.product, a.qty); return null;
      case "clear_cart": cart.clear(); return null;
      case "refresh": window.dispatchEvent(new CustomEvent("vipani:data-changed")); return null;
      case "stop": handsFreeLive.current = false; stopListening(); return null;
      case "logout": handsFreeLive.current = false; await logout(); cart.clear(); nav("/", { replace: true }); return null;
      case "select_role": {
        const me = await api<Me>("/auth/role", { body: { role: a.role } });
        setMe(me);
        nav("/onboarding", { replace: true });
        return null;
      }
      case "auth_demo": {
        const otp = await api<{ email: string; demo_otp: string }>("/auth/request-otp", { body: { email: a.email } });
        afterSignIn(await api<Me>("/auth/verify", { body: { email: otp.email, otp: otp.demo_otp } }));
        return null;
      }
      case "auth_request_otp": {
        const otp = await api<{ email: string; demo_otp: string }>("/auth/request-otp", { body: { email: a.email } });
        setDemoOtp({ email: otp.email, code: otp.demo_otp });
        return null;
      }
      case "auth_verify": {
        const d = demoRef.current;
        if (!d) return "Tell me your email first, then the code.";
        afterSignIn(await api<Me>("/auth/verify", { body: { email: d.email, otp: a.code } }));
        return null;
      }
    }
  }, [afterSignIn, cart, highlight, logout, nav, setMe, stopListening, toast]);

  /* -------------------------------------------------------------------- send */

  const send = useCallback(async (raw: string) => {
    const text = raw.trim().slice(0, 300);
    if (!text) return;
    stopSpeaking();
    // Any listening session still open is now stale: drop its late results.
    listenSeq.current++;
    recRef.current?.abort?.();
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    setOpen(true);
    setError(null);
    setInterim("");
    push({ who: "user", text });
    setStatus("thinking");
    let reply = "";
    try {
      const l = locRef.current;
      const r = await api<VoiceTurnResponse>("/voice/intent", {
        body: {
          transcript: text,
          current_route: `${l.pathname}${l.search}`,
          active_product_id: /^\/product\/([\w-]+)/.exec(l.pathname)?.[1],
          lang,
          confirm_token: pendingRef.current?.token,
          cart: linesRef.current.map((x) => ({ product_id: x.product_id, qty: x.qty })),
        },
      });
      setPending(r.confirmation ?? null);
      push({ who: "assistant", text: r.spoken_reply, response: r });
      reply = r.spoken_reply;
      for (const a of r.ui_actions) {
        try {
          const failed = await runAction(a);
          if (failed) reply = failed;
        } catch (e) {
          reply = e instanceof ApiError ? e.message : "That didn't work. Please try again.";
          push({ who: "assistant", text: reply });
        }
      }
      if (r.mutated) window.dispatchEvent(new CustomEvent("vipani:data-changed"));
      if (r.ui_actions.some((a) => a.type === "stop")) { setStatus("idle"); return; }
    } catch (e) {
      reply = e instanceof ApiError ? e.message : "I couldn't reach Vipani. Check your connection and try again.";
      push({ who: "assistant", text: reply });
    }
    const seq = speakSeq.current + 1;
    const said = { text: reply, endedAt: Number.MAX_SAFE_INTEGER };
    recentReplies.current = [...recentReplies.current.slice(-2), said];
    await speak(reply);
    said.endedAt = Date.now();
    if (seq !== speakSeq.current) return; // interrupted (barge-in, mic press or stop)
    setStatus("idle");
    // Hands-free: listen again once the reply finishes.
    if (modeRef.current === "hands_free" && handsFreeLive.current) setTimeout(() => void startListening(), 250);
    else if (modeRef.current === "single") releaseMic();
  }, [lang, push, releaseMic, runAction, setStatus, speak, startListening, stopSpeaking]);
  sendRef.current = send;

  const setMode = useCallback((m: VoiceMode) => {
    setModeState(m);
    if (m === "single") handsFreeLive.current = false;
  }, []);

  const setLang = useCallback((l: VoiceLang) => setLangState(l), []);

  const setOpenSafe = useCallback((o: boolean) => {
    setOpen(o);
    if (!o) { handsFreeLive.current = false; stopListening(); stopSpeaking(); setStatus("idle"); releaseMic(); }
  }, [releaseMic, setStatus, stopListening, stopSpeaking]);

  // A sign-out or account switch starts a fresh conversation.
  const prevUser = useRef(user?.id);
  useEffect(() => {
    if (prevUser.current && prevUser.current !== user?.id) { setEntries([]); setPending(null); }
    prevUser.current = user?.id;
  }, [user?.id]);
  useEffect(() => () => { recRef.current?.abort?.(); stopSpeaking(); releaseMic(); }, [releaseMic, stopSpeaking]);

  const value = useMemo<VoiceCtx>(() => ({
    open, setOpen: setOpenSafe, mode, setMode, lang, setLang, status, interim, error, entries, pending,
    media, closeMedia: () => setMedia(null), demoOtp, voiceSource, elevenEnabled, canListen, analyser,
    startListening: () => void startListening(), stopListening, interrupt, send, clear: () => { setEntries([]); setPending(null); },
  }), [open, setOpenSafe, mode, setMode, lang, setLang, status, interim, error, entries, pending, media, demoOtp, voiceSource, elevenEnabled, canListen, startListening, stopListening, interrupt, send]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useVoice() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useVoice outside VoiceProvider");
  return c;
}
