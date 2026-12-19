import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Braces, Keyboard, Loader2, Mic, Send, ShoppingBag, Square, Volume2, VolumeX } from "lucide-react";
import { api, ApiError, newIdempotencyKey } from "../../utils/api";
import { formatInr } from "../../utils/catalog";
import { useAuth } from "../../hooks/useAuth";
import { useCart } from "../../hooks/useCart";
import { useToast } from "../../hooks/useToast";
import { useSpeech, type VoiceLang } from "../../hooks/useSpeech";
import type { VoiceResponse } from "../../types";
import { PostCard, ProductCard, ProofCard } from "../../components/commerce";
import { Img } from "../../components/ui";

type Msg =
  | { id: number; from: "user"; text: string }
  | { id: number; from: "bot"; res: VoiceResponse; status?: "pending" | "done" | "cancelled"; note?: string };

const SUGGESTIONS: Record<VoiceLang, string[]> = {
  en: ["Monsoon footwear under ₹1200", "What's trending in Sector 2?", "Which shops are open now?", "Compare cold brew and filter coffee", "How many neighbours bought RainGrip sandals?", "Show videos from neighbours", "Buy RainGrip sandals", "Reorder my last order"],
  hi: ["1200 से कम चप्पल दिखाओ", "सेक्टर 2 में ट्रेंडिंग क्या है?", "अभी खुली दुकानें", "दूध खरीदो", "दोबारा ऑर्डर करो"],
  kn: ["ಕಾಫಿ ಟ್ರೆಂಡಿಂಗ್", "ಈಗ ತೆರೆದ ಅಂಗಡಿಗಳು", "1200 ರೂಪಾಯಿ ಒಳಗೆ ಚಪ್ಪಲಿ", "ಹಾಲು ಖರೀದಿಸು", "ಮತ್ತೆ ಆರ್ಡರ್"],
};
const LANGS: Array<[VoiceLang, string]> = [["en", "English"], ["hi", "हिन्दी"], ["kn", "ಕನ್ನಡ"]];
const YES = /^(yes|yeah|yep|confirm|confirmed|place (the )?order|go ahead|ok(ay)?|haan|ha|हाँ|हां|कन्फर्म|ಹೌದು|ಕನ್ಫರ್ಮ್|sari|ಸರಿ)\b/i;
const NO = /^(no|nope|cancel|stop|nahi|नहीं|रद्द|ಬೇಡ|ಇಲ್ಲ)\b/i;

export default function Voice() {
  const { user } = useAuth();
  const cart = useCart();
  const toast = useToast();
  const [params] = useSearchParams();
  const [lang, setLang] = useState<VoiceLang>("en");
  const [text, setText] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [mute, setMute] = useState(false);
  const [share, setShare] = useState(user?.privacy.share_purchases_to_feed ?? false);
  const speech = useSpeech(lang, Boolean(user));
  const endRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const asked = useRef(false);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, busy]);

  const pending = [...msgs].reverse().find((m): m is Extract<Msg, { from: "bot" }> => m.from === "bot" && m.status === "pending");

  const say = (t: string) => { if (!mute) void speech.speak(t); };
  const update = (id: number, patch: Partial<Extract<Msg, { from: "bot" }>>) =>
    setMsgs((all) => all.map((m) => (m.id === id && m.from === "bot" ? { ...m, ...patch } : m)));

  const confirmPurchase = async (m: Extract<Msg, { from: "bot" }>) => {
    const a = m.res.action!;
    setBusy(true);
    try {
      const key = newIdempotencyKey();
      const orderId = m.res.orders?.[0]?.id;
      const body = { qty: a.qty, share_to_feed: share, confirm: true, idempotency_key: key };
      const r = a.channel === "reorder" && orderId
        ? await api<{ total_inr: number; ad_updates: Array<{ became_visible: boolean }> }>(`/orders/${orderId}/reorder`, { body })
        : await api<{ total_inr: number; ad_updates: Array<{ became_visible: boolean }> }>("/orders", { body: { ...body, product_id: a.product.id, channel: "voice" } });
      const note = `Done! Your demo order for ${a.qty} × ${a.product.name} (${formatInr(r.total_inr)}) is confirmed.` +
        (r.ad_updates.some((u) => u.became_visible) ? " Your purchase just made it a Sector 2 trending card." : "");
      update(m.id, { status: "done", note });
      say(note);
    } catch (e) {
      const note = (e as ApiError).message;
      update(m.id, { status: "cancelled", note });
      say(note);
    } finally { setBusy(false); }
  };

  const ask = async (raw: string) => {
    const t = raw.trim();
    if (!t || busy) return;
    setText("");
    speech.setError(null);
    setMsgs((m) => [...m, { id: ++seq.current, from: "user", text: t }]);

    // A spoken yes/no answers the pending confirmation instead of starting a new request.
    if (pending) {
      if (YES.test(t)) return void confirmPurchase(pending);
      if (NO.test(t)) { update(pending.id, { status: "cancelled", note: "Okay, I won't place that order." }); say("Okay, I won't place that order."); return; }
    }

    setBusy(true);
    try {
      const res = await api<VoiceResponse>("/voice/intent", { body: { transcript: t, lang } });
      const isConfirm = res.action?.type === "confirm_purchase";
      setMsgs((m) => [...m.map((x) => (x.from === "bot" && x.status === "pending" ? { ...x, status: "cancelled" as const } : x)),
        { id: ++seq.current, from: "bot", res, status: isConfirm ? "pending" : undefined }]);
      say(res.reply);
    } catch (e) {
      const msg = (e as ApiError).message;
      setMsgs((m) => [...m, { id: ++seq.current, from: "bot", res: { transcript: t, reply: msg, intent: { intent: "unknown", locality_id: "loc_hsr_s2", language: lang } } }]);
    } finally { setBusy(false); }
  };

  useEffect(() => {
    const q = params.get("q");
    if (q && !asked.current) { asked.current = true; void ask(q === "reorder" ? "Reorder my last order" : q); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const listening = speech.status === "listening";

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold md:text-3xl">Vipani voice assistant</h1>
          <p className="text-sm muted">Ask about real Sector 2 products, shops and trends. Nothing is bought until you confirm.</p>
        </div>
        <div className="flex items-center gap-2">
          <div role="radiogroup" aria-label="Language" className="flex rounded-full bg-cream-200 p-1">
            {LANGS.map(([l, label]) => (
              <button key={l} role="radio" aria-checked={lang === l} onClick={() => setLang(l)} className={`rounded-full px-3 py-1 text-xs font-semibold ${lang === l ? "bg-cream-50 shadow-sm" : "text-ink-500"}`}>{label}</button>
            ))}
          </div>
          <button className="btn btn-ghost !p-2" aria-label={mute ? "Turn spoken replies on" : "Mute spoken replies"} aria-pressed={mute} onClick={() => { setMute(!mute); speech.stopSpeaking(); }}>
            {mute ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
          </button>
        </div>
      </div>

      <div className="card min-h-[46vh] space-y-4 p-4" aria-live="polite">
        {msgs.length === 0 && (
          <div className="py-6 text-center">
            <p className="text-sm font-semibold">Try asking</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS[lang].map((s) => <button key={s} className="chip" onClick={() => ask(s)}>{s}</button>)}
            </div>
            <p className="mt-5 text-xs muted">
              {speech.supported.eleven ? "Spoken replies by ElevenLabs." : "Spoken replies use your browser's voice."}{" "}
              {!speech.canListen && "Voice input isn't available in this browser, so type instead."}
            </p>
          </div>
        )}
        {msgs.map((m) => m.from === "user" ? (
          <div key={m.id} className="flex justify-end"><p className="max-w-[80%] rounded-2xl rounded-br-md bg-brand-700 px-4 py-2.5 text-sm text-white">{m.text}</p></div>
        ) : (
          <BotMessage key={m.id} m={m} busy={busy} share={share} setShare={setShare} signedIn={Boolean(user)}
            onConfirm={() => confirmPurchase(m)} onCancel={() => update(m.id, { status: "cancelled", note: "Cancelled. Nothing was ordered." })}
            onAddToCart={() => { const a = m.res.action!; cart.add(a.product, a.qty); toast(`${a.qty} × ${a.product.name} added to cart`); update(m.id, { status: "done", note: "Added to your cart." }); }} />
        ))}
        {busy && <p className="flex items-center gap-2 text-sm muted"><Loader2 className="h-4 w-4 animate-spin" /> Thinking…</p>}
        <div ref={endRef} />
      </div>

      <div className="sticky bottom-20 z-10 md:bottom-4">
        {(speech.error || (listening && speech.interim) || speech.status === "transcribing") && (
          <p className={`mb-2 rounded-xl px-3 py-2 text-sm ${speech.error ? "bg-red-50 font-semibold text-red-800" : "bg-cream-50 text-ink-700"}`} role={speech.error ? "alert" : "status"}>
            {speech.error ?? (speech.status === "transcribing" ? "Transcribing…" : `“${speech.interim}”`)}
          </p>
        )}
        <form className="card flex items-center gap-2 p-2" onSubmit={(e) => { e.preventDefault(); void ask(text); }}>
          <button type="button" disabled={!speech.canListen || busy || speech.status === "transcribing"}
            aria-label={listening ? "Stop listening" : "Start voice input"} aria-pressed={listening}
            onClick={() => (listening ? speech.stop() : speech.start((t) => void ask(t)))}
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white transition disabled:bg-ink-300 ${listening ? "mic-live bg-red-600" : "bg-brand-700 hover:bg-brand-800"}`}>
            {listening ? <Square className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          </button>
          <label className="relative flex-1">
            <span className="sr-only">Type your request</span>
            <Keyboard className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
            <input className="input !border-transparent !bg-transparent pl-9" value={text} onChange={(e) => setText(e.target.value)}
              placeholder={pending ? "Say or type “confirm” or “cancel”" : listening ? "Listening…" : "Type or tap the mic"} maxLength={300} />
          </label>
          <button className="btn btn-primary !p-3" aria-label="Send" disabled={!text.trim() || busy}><Send className="h-4 w-4" /></button>
        </form>
      </div>
    </div>
  );
}

function BotMessage({ m, busy, share, setShare, signedIn, onConfirm, onCancel, onAddToCart }: {
  m: Extract<Msg, { from: "bot" }>; busy: boolean; share: boolean; setShare: (v: boolean) => void; signedIn: boolean;
  onConfirm: () => void; onCancel: () => void; onAddToCart: () => void;
}) {
  const { res } = m;
  const [showJson, setShowJson] = useState(false);
  const a = res.action;
  const products = a ? [] : res.products ?? [];
  return (
    <div className="space-y-3">
      <div className="max-w-[90%] rounded-2xl rounded-bl-md bg-cream-200 px-4 py-2.5 text-sm text-ink-900">{res.reply}</div>
      {products.length > 0 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{products.slice(0, 6).map((p) => <ProductCard key={p.id} p={p} />)}</div>}
      {res.vendors && res.vendors.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {res.vendors.map((v) => (
            <Link key={v.id} to={`/vendors/${v.id}`} className="flex items-center gap-3 rounded-2xl border border-cream-200 bg-white p-2.5 hover:border-brand-600">
              <Img src={v.image_url} alt="" className="h-11 w-11 rounded-xl" />
              <span className="min-w-0 text-sm"><span className="block truncate font-semibold">{v.name}</span>
                <span className={`text-xs ${v.is_open_now ? "font-semibold text-brand-700" : "muted"}`}>{v.is_open_now ? "Open now" : "Closed"} · {v.opening_hours.open}–{v.opening_hours.close}</span></span>
            </Link>
          ))}
        </div>
      )}
      {res.ads && res.ads.length > 0 && <div className="space-y-3">{res.ads.slice(0, 2).map((ad) => <ProofCard key={ad.id} ad={ad} />)}</div>}
      {res.posts && res.posts.length > 0 && <div className="grid gap-3 md:grid-cols-2">{res.posts.slice(0, 4).map((p) => <PostCard key={p.id} post={p} />)}</div>}

      {a && (
        <div className={`rounded-2xl border p-3 ${m.status === "pending" ? "border-brand-600 bg-brand-50" : "border-cream-300 bg-cream-50"}`}>
          <div className="flex items-center gap-3">
            <Img src={a.product.image_url} alt="" className="h-14 w-14 rounded-xl" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{a.qty} × {a.product.name}</p>
              <p className="text-xs muted">{a.product.vendor.name} · {a.product.stock} in stock</p>
            </div>
            <span className="font-bold tabular-nums">{formatInr(a.total_inr)}</span>
          </div>
          {m.status === "pending" && a.type === "confirm_purchase" && (
            <>
              <label className="mt-3 flex gap-2 text-xs"><input type="checkbox" className="accent-brand-700" checked={share} onChange={(e) => setShare(e.target.checked)} /> Count anonymously in Sector 2 trends</label>
              <div className="mt-3 flex gap-2">
                <button className="btn btn-primary btn-sm flex-1" disabled={busy} onClick={onConfirm}>Confirm demo order</button>
                <button className="btn btn-secondary btn-sm" disabled={busy} onClick={onCancel}>Cancel</button>
              </div>
            </>
          )}
          {a.type === "add_to_cart" && m.status !== "done" && (
            <button className="btn btn-primary btn-sm mt-3 w-full" onClick={onAddToCart}><ShoppingBag className="h-3.5 w-3.5" /> Add to cart</button>
          )}
          {m.note && <p className={`mt-2 text-sm font-semibold ${m.status === "done" ? "text-brand-800" : "text-ink-500"}`}>{m.note}</p>}
          {m.status === "done" && a.type === "confirm_purchase" && <Link to="/orders" className="mt-1 inline-block text-xs font-semibold text-brand-700 underline">View orders</Link>}
        </div>
      )}
      {!signedIn && res.intent.intent === "buy_product" && <Link to="/login" state={{ from: "/voice" }} className="btn btn-primary btn-sm">Sign in to buy</Link>}

      <button className="flex items-center gap-1 text-[11px] font-semibold text-ink-500 hover:text-ink-900" aria-expanded={showJson} onClick={() => setShowJson(!showJson)}>
        <Braces className="h-3 w-3" /> How I understood this
      </button>
      {showJson && <pre className="overflow-x-auto rounded-xl bg-ink-900 p-3 text-[11px] text-cream-100">{JSON.stringify(res.intent, null, 2)}</pre>}
    </div>
  );
}
