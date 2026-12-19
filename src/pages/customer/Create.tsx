import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { BadgeCheck, Check, Search } from "lucide-react";
import { api, ApiError } from "../../utils/api";
import { useApi } from "../../hooks/useAsync";
import { useToast } from "../../hooks/useToast";
import type { OrderView, ProductCardView, UgcMediaType } from "../../types";
import { DemoNote, ErrorState, Field, Img, Spinner, StarInput, Toggle } from "../../components/ui";
import { MediaPicker } from "../../components/forms";

/** Create a shoppable community post (photo, short video or text) tagged with Sector 2 products. */
export function CreatePost() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const { data: products } = useApi<ProductCardView[]>("/products?limit=100");
  const { data: orders } = useApi<OrderView[]>("/orders");
  const [tags, setTags] = useState<string[]>(params.get("product") ? [params.get("product")!] : []);
  const [type, setType] = useState<UgcMediaType>("photo");
  const [media, setMedia] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bought = useMemo(() => new Set((orders ?? []).filter((o) => o.status === "completed_demo").map((o) => o.product_id)), [orders]);
  const list = useMemo(() => {
    const all = products ?? [];
    const f = q ? all.filter((p) => `${p.name} ${p.vendor.name}`.toLowerCase().includes(q.toLowerCase())) : all;
    return [...f].sort((a, b) => Number(bought.has(b.id)) - Number(bought.has(a.id)));
  }, [products, q, bought]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await api("/posts", { body: { media_type: type, media_url: type === "text" ? null : media, caption, tagged_product_ids: tags, order_id: params.get("order") ?? undefined } });
      toast("Posted to the Sector 2 community");
      nav("/community?filter=posts");
    } catch (err) { setError((err as ApiError).message); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-2xl font-extrabold md:text-3xl">Share with neighbours</h1>
      <div className="card space-y-4 p-5">
        <div className="flex gap-2" role="radiogroup" aria-label="Post type">
          {(["photo", "video", "text"] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={type === t} className={`chip capitalize ${type === t ? "chip-active" : ""}`} onClick={() => { setType(t); setMedia(null); }}>{t === "video" ? "Short video" : t}</button>
          ))}
        </div>
        {type !== "text" && (
          <MediaPicker label={type === "video" ? "Video (MP4/WebM, ≤15 MB)" : "Photo"} value={media} onChange={setMedia}
            accept={type === "video" ? "video/mp4,video/webm" : "image/jpeg,image/png,image/webp"} />
        )}
        <Field label="Caption"><textarea className="input min-h-24" required minLength={3} maxLength={500} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="How did it work out? Any tips for neighbours?" /></Field>
        <DemoNote>Please share your own genuine photos and videos. Vipani can't reliably detect AI-generated or edited media, so moderators may hide misleading posts.</DemoNote>
      </div>

      <div className="card p-5">
        <h2 className="font-bold">Tag products (1–5)</h2>
        <p className="text-xs muted">Tagged products link straight to their page. Posts about things you bought show a “Verified buyer” badge.</p>
        <label className="relative mt-3 block">
          <span className="sr-only">Find products to tag</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
          <input className="input pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a product" />
        </label>
        <ul className="mt-3 max-h-72 divide-y divide-cream-200 overflow-y-auto rounded-xl border border-cream-200 bg-white">
          {!products ? <li><Spinner /></li> : list.map((p) => {
            const on = tags.includes(p.id);
            return (
              <li key={p.id}>
                <button type="button" aria-pressed={on} disabled={!on && tags.length >= 5} onClick={() => setTags(on ? tags.filter((t) => t !== p.id) : [...tags, p.id])}
                  className={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm disabled:opacity-40 ${on ? "bg-brand-50" : "hover:bg-cream-100"}`}>
                  <Img src={p.image_url} alt="" className="h-10 w-10 rounded-lg" />
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{p.name}</span><span className="text-xs muted">{p.vendor.name}</span></span>
                  {bought.has(p.id) && <span className="badge bg-brand-50 text-brand-800"><BadgeCheck className="h-3 w-3" /> You bought</span>}
                  <span className={`flex h-5 w-5 items-center justify-center rounded-md border ${on ? "border-brand-700 bg-brand-700 text-white" : "border-cream-300"}`}>{on && <Check className="h-3.5 w-3.5" />}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{error}</p>}
      <button className="btn btn-primary w-full !py-3" disabled={busy || !tags.length || (type !== "text" && !media)}>{busy ? "Posting…" : "Post to community"}</button>
    </form>
  );
}

/** Verified-purchase review for one order (with optional "Then & Now" follow-up later). */
export function WriteReview() {
  const { orderId } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { data: order, error } = useApi<OrderView>(`/orders/${orderId}`);
  const [rating, setRating] = useState(5);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [recommends, setRecommends] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (error) return <ErrorState error={error} />;
  if (!order) return <Spinner />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      await api("/reviews", { body: { order_id: order.id, rating, text, photo_urls: photo ? [photo] : [], recommends } });
      toast("Thanks! Your verified review is live.");
      nav(`/product/${order.product_id}#reviews`);
    } catch (x) { setErr((x as ApiError).message); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="mx-auto max-w-xl space-y-5">
      <h1 className="text-2xl font-extrabold">Review your purchase</h1>
      <div className="card flex items-center gap-3 p-4">
        <Img src={order.product?.image_url} alt="" className="h-14 w-14 rounded-xl" />
        <div><p className="font-semibold">{order.product?.name}</p><p className="text-xs muted">{order.vendor_name} · verified purchase</p></div>
      </div>
      {order.reviewed ? (
        <div className="card p-5 text-sm">You've already reviewed this order. <Link className="font-semibold text-brand-700 underline" to={`/product/${order.product_id}#reviews`}>See reviews</Link></div>
      ) : (
        <div className="card space-y-4 p-5">
          <div><span className="label">Your rating</span><StarInput value={rating} onChange={setRating} /></div>
          <Field label="Your experience"><textarea className="input min-h-28" required minLength={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <MediaPicker label="Photo (optional)" value={photo} onChange={setPhoto} />
          <Toggle label="I recommend this to neighbours" description="Only tick this if you'd actually recommend it. We never assume a purchase means a recommendation." checked={recommends} onChange={setRecommends} />
          {err && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{err}</p>}
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? "Submitting…" : "Publish review"}</button>
        </div>
      )}
    </form>
  );
}
