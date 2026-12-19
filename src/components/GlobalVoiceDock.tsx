/**
 * GlobalVoiceDock — the floating, always-available voice assistant. Mounted once in
 * the root layout so it follows the user across Auth, Home, Shop, Product, Feed,
 * Checkout, Profile, Vendor and Admin screens. Hands-free mode keeps the
 * conversation going after each reply; Single-turn mode listens once per press.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { Check, Hand, KeyRound, Mic, MicOff, Send, Square, Volume2, X } from "lucide-react";
import { useVoice, type VoiceLang } from "../hooks/useVoice";
import { formatInr } from "../utils/catalog";
import { Img, Modal } from "./ui";
import { VoiceHintChip } from "./VoiceHintChip";

const LANGS: Array<[VoiceLang, string]> = [["en", "EN"], ["hi", "हि"], ["kn", "ಕ"]];

/** Live mic waveform drawn from the shared AnalyserNode. */
export function Waveform({ active, speaking }: { active: boolean; speaking: boolean }) {
  const voice = useVoice();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    const bins = new Uint8Array(128);
    let raf = 0;
    let t = 0;
    const draw = () => {
      t += 1;
      const w = c.width, h = c.height, bars = 24, gap = 3;
      const bw = (w - gap * (bars - 1)) / bars;
      g.clearRect(0, 0, w, h);
      const node = voice.analyser.current;
      if (active && node) node.getByteFrequencyData(bins);
      for (let i = 0; i < bars; i++) {
        let v: number;
        if (active && node) v = bins[Math.min(127, 2 + i * 3)] / 255;
        else if (speaking) v = 0.25 + 0.35 * Math.abs(Math.sin((t + i * 7) / 9));
        else v = 0.06;
        const bh = Math.max(3, v * h);
        g.fillStyle = active ? "#047857" : speaking ? "#a86411" : "#a3aba6";
        g.beginPath();
        g.roundRect(i * (bw + gap), (h - bh) / 2, bw, bh, 2);
        g.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [active, speaking, voice.analyser]);
  return <canvas ref={canvas} width={168} height={28} aria-hidden className="h-7 w-[168px] shrink-0" />;
}

export function GlobalVoiceDock() {
  const v = useVoice();
  const loc = useLocation();
  const [text, setText] = useState("");
  const pressAt = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);
  const listening = v.status === "listening";
  const speaking = v.status === "speaking";
  const hiddenOnPage = loc.pathname === "/voice";

  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, [v.entries, v.pending, v.demoOtp]);

  // Alt+V toggles listening from anywhere; Escape stops talking.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "v") {
        e.preventDefault();
        if (!v.open) v.setOpen(true);
        if (listening) v.stopListening(); else v.startListening();
      }
      if (e.key === "Escape" && speaking) v.interrupt();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [v, listening, speaking]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    void v.send(text);
    setText("");
  };

  // Tap to toggle; press and hold for push-to-talk (release sends).
  const onMicDown = () => {
    if (listening) { v.stopListening(); pressAt.current = 0; return; }
    pressAt.current = Date.now();
    v.startListening();
  };
  const onMicUp = () => {
    if (pressAt.current && Date.now() - pressAt.current > 600) v.stopListening();
    pressAt.current = 0;
  };

  const statusText = listening ? "Listening…" : v.status === "thinking" ? "Thinking…" : speaking ? "Speaking — talk to interrupt" : v.mode === "hands_free" ? "Hands-free ready" : "Tap the mic to talk";

  return (
    <>
      <Modal open={Boolean(v.media)} onClose={v.closeMedia} title="Neighbour video" wide>
        {v.media && (
          <div className="space-y-3">
            <video src={v.media.url} controls autoPlay playsInline className="aspect-video w-full rounded-2xl bg-ink-900" />
            <p className="text-sm text-ink-700">{v.media.caption}</p>
          </div>
        )}
      </Modal>

      {!hiddenOnPage && !v.open && (
        <button
          type="button"
          onClick={() => { v.setOpen(true); if (v.canListen) v.startListening(); }}
          className="fixed bottom-[5.25rem] right-4 z-40 flex items-center gap-2 rounded-full bg-brand-700 py-3 pl-3 pr-4 text-sm font-bold text-white shadow-[var(--shadow-lift)] transition hover:bg-brand-800 md:bottom-6 md:right-6"
          aria-label="Talk to Vipani (Alt+V)"
          title="Talk to Vipani (Alt+V)"
        >
          <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-white/15">
            <Mic className="h-5 w-5" />
          </span>
          <span className="hidden sm:inline">Ask Vipani</span>
        </button>
      )}

      {!hiddenOnPage && v.open && (
        <section
          aria-label="Vipani voice assistant"
          className="fixed bottom-[5.25rem] right-3 z-40 flex max-h-[min(72vh,40rem)] w-[min(25rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-3xl border border-cream-200 bg-cream-50 shadow-[var(--shadow-lift)] md:bottom-6 md:right-6"
        >
          <header className="flex items-center gap-2 border-b border-cream-200 bg-brand-800 px-4 py-3 text-white">
            <Mic className="h-4 w-4 text-saffron-500" aria-hidden />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-bold leading-tight">Vipani Voice</h2>
              <p className="truncate text-[11px] text-brand-100" aria-live="polite">{statusText}</p>
            </div>
            <div role="radiogroup" aria-label="Voice mode" className="flex rounded-full bg-white/10 p-0.5 text-[11px] font-semibold">
              {([["hands_free", "Hands-free"], ["single", "Single-turn"]] as const).map(([m, label]) => (
                <button key={m} role="radio" aria-checked={v.mode === m} onClick={() => v.setMode(m)}
                  className={`rounded-full px-2 py-1 transition ${v.mode === m ? "bg-white text-brand-800" : "text-white/80 hover:text-white"}`}>
                  {label}
                </button>
              ))}
            </div>
            <label className="sr-only" htmlFor="voice-lang">Language</label>
            <select id="voice-lang" value={v.lang} onChange={(e) => v.setLang(e.target.value as VoiceLang)}
              className="rounded-full border-0 bg-white/10 px-1.5 py-1 text-[11px] font-semibold text-white focus:ring-0">
              {LANGS.map(([l, label]) => <option key={l} value={l} className="text-ink-900">{label}</option>)}
            </select>
            <button aria-label="Close voice assistant" onClick={() => v.setOpen(false)} className="rounded-full p-1 hover:bg-white/10"><X className="h-4 w-4" /></button>
          </header>

          <div ref={scroller} className="flex-1 space-y-3 overflow-y-auto px-4 py-3" aria-live="polite">
            {!v.entries.length && (
              <div className="rounded-2xl bg-brand-50 p-3 text-sm text-brand-900">
                <p className="font-semibold">Talk, browse and buy hands-free.</p>
                <p className="mt-1 text-xs text-brand-800">Everything works by voice on every page. Speak over a reply to interrupt it.</p>
                <VoiceHintChip max={3} className="mt-2" />
              </div>
            )}
            {v.entries.map((e) => (
              <div key={e.id} className={e.who === "user" ? "flex justify-end" : ""}>
                <div className={`max-w-[88%] rounded-2xl px-3 py-2 text-sm ${e.who === "user" ? "bg-brand-700 text-white" : "bg-cream-200/70 text-ink-900"}`}>
                  {e.text}
                  {e.response?.status === "denied" && <span className="mt-1 block text-[11px] font-semibold text-red-700">Not allowed for your role</span>}
                  {!!e.response?.data.products?.length && e.response.status !== "needs_confirmation" && (
                    <ul className="mt-2 space-y-1.5">
                      {e.response.data.products.slice(0, 3).map((p) => (
                        <li key={p.id}>
                          <Link to={`/product/${p.id}`} className="flex items-center gap-2 rounded-xl bg-cream-50 p-1.5 hover:bg-white">
                            <Img src={p.image_url} alt="" className="h-9 w-9 rounded-lg object-cover" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-semibold">{p.name}</span>
                              <span className="block text-[11px] text-ink-500">{formatInr(p.price_inr)} · {p.vendor.name}</span>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!!e.response?.data.facts?.length && (
                    <dl className="mt-2 grid grid-cols-2 gap-1.5">
                      {e.response.data.facts.map((f) => (
                        <div key={f.label} className="rounded-xl bg-cream-50 px-2 py-1.5">
                          <dt className="text-[10px] uppercase tracking-wide text-ink-500">{f.label}</dt>
                          <dd className="text-sm font-bold">{f.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
              </div>
            ))}
            {v.pending && (
              <div className="rounded-2xl border border-saffron-500/50 bg-saffron-100 p-3" role="alertdialog" aria-label="Confirm action">
                <p className="text-[11px] font-bold uppercase tracking-wide text-saffron-700">Waiting for your “yes”</p>
                <p className="mt-0.5 text-sm font-semibold text-ink-900">{v.pending.prompt}</p>
                <div className="mt-2 flex gap-2">
                  <button className="btn btn-primary !py-1.5" onClick={() => void v.send("yes")}><Check className="h-4 w-4" />Yes</button>
                  <button className="btn btn-secondary !py-1.5" onClick={() => void v.send("no")}>No</button>
                </div>
              </div>
            )}
            {v.demoOtp && (
              <div className="rounded-2xl border border-brand-200 bg-brand-50 p-3 text-sm">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-brand-800"><KeyRound className="h-3.5 w-3.5" />Demo one-time code</p>
                <p className="mt-1">Code for {v.demoOtp.email}: <strong className="font-mono text-base tracking-widest">{v.demoOtp.code}</strong></p>
                <p className="text-xs text-ink-500">Say “my code is …” to sign in.</p>
              </div>
            )}
            {v.error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">{v.error}</p>}
          </div>

          <div className="border-t border-cream-200 px-3 pb-3 pt-2">
            <div className="mb-2 flex items-center gap-2 rounded-full bg-cream-200/60 px-3 py-1.5" aria-live="polite">
              <Waveform active={listening} speaking={speaking} />
              <p className="min-w-0 flex-1 truncate text-xs text-ink-700">
                {v.interim || (listening ? "Go ahead, I'm listening" : speaking ? "…" : v.mode === "hands_free" ? "Hands-free: I'll listen after each reply" : "Single-turn mode")}
              </p>
            </div>
            <form onSubmit={submit} className="flex items-center gap-2">
              <button
                type="button"
                onPointerDown={onMicDown}
                onPointerUp={onMicUp}
                onPointerLeave={onMicUp}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (listening) v.stopListening(); else v.startListening(); } }}
                disabled={!v.canListen}
                aria-pressed={listening}
                aria-label={listening ? "Stop listening" : "Start listening (hold for push-to-talk)"}
                title={v.canListen ? "Tap to talk, or hold for push-to-talk" : "Voice input isn't available in this browser"}
                className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition ${listening ? "bg-saffron-700" : "bg-brand-700 hover:bg-brand-800"} disabled:bg-ink-300`}
              >
                {listening && <span className="absolute inset-0 animate-ping rounded-full bg-saffron-500/40" aria-hidden />}
                {v.canListen ? <Mic className="relative h-5 w-5" /> : <MicOff className="h-5 w-5" />}
              </button>
              <label className="sr-only" htmlFor="voice-text">Type instead</label>
              <input id="voice-text" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Or type a command…" className="input !rounded-full !py-2 text-sm" />
              {speaking ? (
                <button type="button" onClick={v.interrupt} className="btn btn-secondary !p-2.5" aria-label="Stop speaking"><Square className="h-4 w-4" /></button>
              ) : (
                <button className="btn btn-primary !p-2.5" aria-label="Send" disabled={!text.trim()}><Send className="h-4 w-4" /></button>
              )}
            </form>
            <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-ink-500">
              <span className="inline-flex items-center gap-1">
                <Volume2 className="h-3.5 w-3.5" />
                {v.voiceSource === "browser" || (!v.elevenEnabled && !v.voiceSource) ? "Browser voice (ElevenLabs off)" : "ElevenLabs voice"}
              </span>
              <span className="inline-flex items-center gap-1"><Hand className="h-3.5 w-3.5" />Hold mic to push-to-talk · Alt+V</span>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
