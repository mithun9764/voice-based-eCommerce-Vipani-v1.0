import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Check, KeyRound, Mic, MicOff, Send, Square, Volume2 } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import { useVoice, type VoiceLang } from "../../hooks/useVoice";
import { formatInr } from "../../utils/catalog";
import { hintsFor, type HintRole } from "../../utils/voiceHints";
import { PostCard, ProductCard, ProofCard } from "../../components/commerce";
import { Waveform } from "../../components/GlobalVoiceDock";
import type { VoiceTurnResponse } from "../../types";

const LANGS: Array<[VoiceLang, string]> = [["en", "English"], ["hi", "हिन्दी"], ["kn", "ಕನ್ನಡ"]];
const NATIVE: Partial<Record<VoiceLang, string[]>> = {
  hi: ["1200 से कम चप्पल दिखाओ", "सेक्टर 2 में ट्रेंडिंग क्या है?", "अभी खुली दुकानें", "दोबारा ऑर्डर करो"],
  kn: ["ಕಾಫಿ ಟ್ರೆಂಡಿಂಗ್", "ಈಗ ತೆರೆದ ಅಂಗಡಿಗಳು", "1200 ರೂಪಾಯಿ ಒಳಗೆ ಚಪ್ಪಲಿ", "ಮತ್ತೆ ಆರ್ಡರ್"],
};

/** "Footwear · under ₹1,200 · open now" — what the assistant understood. */
function Understood({ r }: { r: VoiceTurnResponse }) {
  const p = r.data.parsed;
  const chips = [
    r.intent.replace(/_/g, " "),
    p?.category, p?.tags?.join(", "),
    p?.max_price_inr ? `under ${formatInr(p.max_price_inr)}` : null,
    p?.open_now ? "open now" : null, p?.qty && p.qty > 1 ? `qty ${p.qty}` : null,
    r.language !== "en" ? r.language.toUpperCase() : null,
  ].filter(Boolean);
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {chips.map((c) => <span key={c} className="badge bg-cream-200 text-ink-700">{c}</span>)}
      {r.status === "denied" && <span className="badge bg-red-50 text-red-800">not allowed for your role</span>}
    </div>
  );
}

/** Full-page view of the same conversation the floating dock uses. */
export default function Voice() {
  const v = useVoice();
  const { user } = useAuth();
  const [params] = useSearchParams();
  const [text, setText] = useState("");
  const asked = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);
  const listening = v.status === "listening";
  const speaking = v.status === "speaking";
  const role: HintRole = (user?.role as HintRole | null) ?? "guest";
  const suggestions = [...(NATIVE[v.lang] ?? []), ...hintsFor(role, "/"), ...hintsFor(role, "/product/x").slice(0, 3)];

  useEffect(() => {
    const q = params.get("q");
    if (q && !asked.current) { asked.current = true; void v.send(q === "reorder" ? "Reorder my last purchase" : q); }
  }, [params, v]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [v.entries, v.pending]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold md:text-3xl">Talk to Vipani</h1>
          <p className="text-sm muted">Search, ask neighbours' opinions, review and buy, all hands-free. The voice button follows you on every page.</p>
        </div>
        <div className="flex gap-2">
          <div role="radiogroup" aria-label="Voice mode" className="flex rounded-full bg-cream-200 p-1 text-xs font-semibold">
            {([["hands_free", "Hands-free"], ["single", "Single-turn"]] as const).map(([m, label]) => (
              <button key={m} role="radio" aria-checked={v.mode === m} onClick={() => v.setMode(m)}
                className={`rounded-full px-3 py-1.5 ${v.mode === m ? "bg-white text-ink-900 shadow-sm" : "text-ink-500"}`}>{label}</button>
            ))}
          </div>
          <select aria-label="Language" className="input !w-auto !rounded-full !py-1.5 text-sm" value={v.lang} onChange={(e) => v.setLang(e.target.value as VoiceLang)}>
            {LANGS.map(([l, label]) => <option key={l} value={l}>{label}</option>)}
          </select>
        </div>
      </div>

      <section className="card flex flex-col items-center gap-3 p-6 text-center">
        <button
          onClick={() => (listening ? v.stopListening() : v.startListening())}
          disabled={!v.canListen}
          aria-pressed={listening}
          aria-label={listening ? "Stop listening" : "Start listening"}
          className={`relative flex h-20 w-20 items-center justify-center rounded-full text-white shadow-[var(--shadow-lift)] transition ${listening ? "bg-saffron-700" : "bg-brand-700 hover:bg-brand-800"} disabled:bg-ink-300`}
        >
          {listening && <span className="absolute inset-0 animate-ping rounded-full bg-saffron-500/40" aria-hidden />}
          {v.canListen ? <Mic className="relative h-9 w-9" /> : <MicOff className="h-8 w-8" />}
        </button>
        <Waveform active={listening} speaking={speaking} />
        <p className="min-h-5 text-sm font-semibold text-ink-700" aria-live="polite">
          {v.interim || (listening ? "Listening…" : v.status === "thinking" ? "Thinking…" : speaking ? "Speaking — just talk to interrupt" : v.canListen ? "Tap the mic and speak" : "Voice input isn't available in this browser; type below")}
        </p>
        {speaking && <button className="btn btn-secondary btn-sm" onClick={v.interrupt}><Square className="h-3.5 w-3.5" /> Stop speaking</button>}
        <p className="flex items-center gap-1 text-xs muted"><Volume2 className="h-3.5 w-3.5" />{v.elevenEnabled ? "Replies use the ElevenLabs voice" : "Replies use your browser's voice (ElevenLabs key not configured)"}</p>
        {v.error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{v.error}</p>}
      </section>

      <div className="space-y-4" aria-live="polite">
        {v.entries.map((e) => e.who === "user" ? (
          <div key={e.id} className="flex justify-end"><p className="max-w-[80%] rounded-2xl bg-brand-700 px-4 py-2.5 text-white">{e.text}</p></div>
        ) : (
          <div key={e.id} className="space-y-3">
            <div className="max-w-[90%] rounded-2xl bg-cream-50 px-4 py-3 shadow-[var(--shadow-card)]">
              <p>{e.text}</p>
              {e.response && <Understood r={e.response} />}
            </div>
            {e.response && <Results r={e.response} />}
          </div>
        ))}
        {v.pending && (
          <div className="card border-saffron-500/50 bg-saffron-100 p-4" role="alertdialog" aria-label="Confirm action">
            <p className="text-xs font-bold uppercase tracking-wide text-saffron-700">Say “yes” to confirm</p>
            <p className="mt-1 font-semibold">{v.pending.prompt}</p>
            <div className="mt-3 flex gap-2">
              <button className="btn btn-primary" onClick={() => void v.send("yes")}><Check className="h-4 w-4" /> Yes</button>
              {/^\d|×/.test(v.pending.prompt) && <button className="btn btn-secondary" onClick={() => void v.send("yes and share")}>Yes and share</button>}
              <button className="btn btn-ghost" onClick={() => void v.send("no")}>No</button>
            </div>
          </div>
        )}
        {v.demoOtp && (
          <div className="card flex items-center gap-3 p-4">
            <KeyRound className="h-5 w-5 text-brand-700" />
            <p className="text-sm">Demo code for {v.demoOtp.email}: <strong className="font-mono text-lg tracking-widest">{v.demoOtp.code}</strong>. Say “my code is …”.</p>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) { void v.send(text); setText(""); } }} className="flex gap-2">
        <label className="sr-only" htmlFor="voice-page-text">Type a request</label>
        <input id="voice-page-text" className="input !rounded-full" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type instead, e.g. “cold brew under 500”" />
        <button className="btn btn-primary" disabled={!text.trim()}><Send className="h-4 w-4" /> Send</button>
      </form>

      <section>
        <h2 className="label mb-2">Try saying</h2>
        <div className="flex flex-wrap gap-2">
          {[...new Set(suggestions)].slice(0, 10).map((s) => (
            <button key={s} className="rounded-full border border-cream-300 bg-cream-50 px-3 py-1.5 text-sm hover:border-brand-300 hover:bg-brand-50" onClick={() => void v.send(s)}>“{s}”</button>
          ))}
        </div>
        {!user && <p className="mt-3 text-sm muted">Browsing works for everyone. <Link to="/login" className="font-semibold text-brand-700 hover:underline">Sign in</Link> or say “sign in as the demo customer” to buy, review and post.</p>}
      </section>
    </div>
  );
}

function Results({ r }: { r: VoiceTurnResponse }) {
  const d = r.data;
  if (r.status === "needs_confirmation") return null;
  return (
    <>
      {!!d.products?.length && <div className="grid grid-cols-2 gap-3 md:grid-cols-3">{d.products.slice(0, 6).map((p) => <ProductCard key={p.id} p={p} />)}</div>}
      {!!d.ads?.length && <div className="grid gap-3 md:grid-cols-2">{d.ads.slice(0, 2).map((a) => <ProofCard key={a.id} ad={a} />)}</div>}
      {!!d.posts?.length && <div className="grid gap-3 md:grid-cols-2">{d.posts.slice(0, 2).map((p) => <PostCard key={p.id} post={p} />)}</div>}
      {!!d.vendors?.length && (
        <ul className="grid gap-2 md:grid-cols-2">
          {d.vendors.slice(0, 6).map((x) => (
            <li key={x.id}><Link to={`/vendors/${x.id}`} className="card block p-3 hover:shadow-[var(--shadow-lift)]"><p className="font-semibold">{x.name}</p><p className="text-xs muted">{x.category} · {x.is_open_now ? "Open now" : "Closed"} · {x.opening_hours.open}–{x.opening_hours.close}</p></Link></li>
          ))}
        </ul>
      )}
      {!!d.reviews?.length && (
        <ul className="space-y-2">
          {d.reviews.slice(0, 3).map((x) => <li key={x.id} className="card p-3 text-sm"><strong>{x.author_name}</strong> · {x.rating}★ — “{x.text}”</li>)}
        </ul>
      )}
      {!!d.facts?.length && (
        <dl className="grid grid-cols-2 gap-2 md:grid-cols-3">
          {d.facts.map((f) => <div key={f.label} className="card p-3"><dt className="label">{f.label}</dt><dd className="text-lg font-bold">{f.value}</dd></div>)}
        </dl>
      )}
    </>
  );
}
