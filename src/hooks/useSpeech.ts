/**
 * Voice I/O for the assistant.
 *  Listening: Web Speech API when available; otherwise (if ElevenLabs is configured)
 *             record with MediaRecorder and transcribe via /api/voice/stt (Scribe).
 *  Speaking:  ElevenLabs TTS via /api/voice/tts; falls back to speechSynthesis.
 *  A typed-text fallback is always offered by the UI.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "../utils/api";

export type VoiceLang = "en" | "hi" | "kn";
export const BCP47: Record<VoiceLang, string> = { en: "en-IN", hi: "hi-IN", kn: "kn-IN" };

type Status = "idle" | "listening" | "transcribing";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Recognition: any = typeof window !== "undefined" ? (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition : undefined;

export function useSpeech(lang: VoiceLang, signedIn: boolean) {
  const [status, setStatus] = useState<Status>("idle");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [eleven, setEleven] = useState(false);
  const recRef = useRef<any>(null);
  const mediaRef = useRef<MediaRecorder | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const finalRef = useRef<((t: string) => void) | null>(null);

  useEffect(() => {
    api<{ enabled: boolean }>("/voice/status").then((s) => setEleven(s.enabled)).catch(() => setEleven(false));
  }, []);

  const canRecord = typeof window !== "undefined" && "MediaRecorder" in window && !!navigator.mediaDevices?.getUserMedia;
  const supported = { recognition: Boolean(Recognition), recorder: eleven && signedIn && canRecord, eleven };
  const canListen = supported.recognition || supported.recorder;

  const stopSpeaking = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeaking(false);
  }, []);

  const speakWithBrowser = useCallback((text: string) => {
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = BCP47[lang];
    const voice = window.speechSynthesis.getVoices().find((v) => v.lang === BCP47[lang]) ??
      window.speechSynthesis.getVoices().find((v) => v.lang.startsWith(lang));
    if (voice) u.voice = voice;
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(u);
  }, [lang]);

  const speak = useCallback(async (text: string) => {
    stopSpeaking();
    if (!text) return;
    if (eleven && signedIn) {
      try {
        const res = await fetch("/api/voice/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-vipani-client": "web" },
          body: JSON.stringify({ text, lang }),
        });
        if (res.ok) {
          const url = URL.createObjectURL(await res.blob());
          const audio = new Audio(url);
          audioRef.current = audio;
          audio.onended = () => { setSpeaking(false); URL.revokeObjectURL(url); };
          setSpeaking(true);
          await audio.play();
          return;
        }
      } catch { /* fall back to the browser voice */ }
    }
    speakWithBrowser(text);
  }, [eleven, signedIn, lang, speakWithBrowser, stopSpeaking]);

  const stop = useCallback(() => {
    recRef.current?.stop?.();
    if (mediaRef.current?.state === "recording") mediaRef.current.stop();
  }, []);

  const start = useCallback(async (onFinal: (text: string) => void) => {
    setError(null);
    setInterim("");
    stopSpeaking();
    finalRef.current = onFinal;

    if (Recognition) {
      const rec = new Recognition();
      rec.lang = BCP47[lang];
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.continuous = false;
      let finalText = "";
      rec.onresult = (e: any) => {
        let txt = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
          else txt += e.results[i][0].transcript;
        }
        setInterim(finalText || txt);
      };
      rec.onerror = (e: any) => {
        const map: Record<string, string> = {
          "not-allowed": "Microphone permission was denied. You can type your request instead.",
          "no-speech": "I didn't hear anything. Tap the mic and try again.",
          "audio-capture": "No microphone was found. Type your request instead.",
          network: "Speech recognition needs a network connection. Type your request instead.",
          "language-not-supported": "This browser can't recognise that language. Try English or type instead.",
        };
        setError(map[e.error] ?? "Voice recognition stopped. Type your request instead.");
      };
      rec.onend = () => {
        setStatus("idle");
        recRef.current = null;
        if (finalText.trim()) finalRef.current?.(finalText.trim());
      };
      recRef.current = rec;
      setStatus("listening");
      try { rec.start(); } catch { setStatus("idle"); }
      return;
    }

    if (supported.recorder) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mr = new MediaRecorder(stream);
        const chunks: Blob[] = [];
        mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        mr.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          setStatus("transcribing");
          try {
            const form = new FormData();
            form.append("audio", new Blob(chunks, { type: mr.mimeType || "audio/webm" }), "speech.webm");
            form.append("lang", lang);
            const r = await api<{ text: string }>("/voice/stt", { form });
            if (r.text) { setInterim(r.text); finalRef.current?.(r.text); }
            else setError("I couldn't make that out. Try again or type your request.");
          } catch (e) {
            setError(e instanceof ApiError ? e.message : "Transcription failed. Type your request instead.");
          } finally {
            setStatus("idle");
          }
        };
        mediaRef.current = mr;
        mr.start();
        setStatus("listening");
        setTimeout(() => mr.state === "recording" && mr.stop(), 8000);
      } catch {
        setError("Microphone permission was denied. You can type your request instead.");
        setStatus("idle");
      }
      return;
    }
    setError("Voice input isn't available in this browser. Type your request instead.");
  }, [lang, stopSpeaking, supported.recorder]);

  useEffect(() => () => { recRef.current?.abort?.(); stopSpeaking(); }, [stopSpeaking]);

  return { status, interim, error, setError, start, stop, speak, stopSpeaking, speaking, supported, canListen };
}
