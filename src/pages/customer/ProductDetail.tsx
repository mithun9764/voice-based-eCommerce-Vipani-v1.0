import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useLocation } from "react-router-dom";
import { ArrowLeft, BadgeCheck, Camera, Clock, MapPin, PenLine, ShieldCheck, ShoppingBag, ThumbsUp, Users, Zap } from "lucide-react";
import { useApi } from "../../hooks/useAsync";
import { useCart } from "../../hooks/useCart";
import { useToast } from "../../hooks/useToast";
import { useAuth } from "../../hooks/useAuth";
import type { ProductDetailView, ReviewView } from "../../types";
import { PostCard } from "../../components/commerce";
import { EmptyState, ErrorState, Img, Price, QtyStepper, Spinner, Stars } from "../../components/ui";
import { timeAgo } from "../../utils/api";
import { VoiceHintChip } from "../../components/VoiceHintChip";

export default function ProductDetail() {
  const { id } = useParams();
  const { hash } = useLocation();
  const { user } = useAuth();
  const { data: p, error, reload } = useApi<ProductDetailView>(`/products/${id}`);
  const cart = useCart();
  const toast = useToast();
  const nav = useNavigate();
  const [qty, setQty] = useState(1);

  useEffect(() => {
    if (p && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
  }, [p, hash]);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!p) return <Spinner label="Loading product" />;
  const out = p.stock === 0;
  const thenNow = p.reviews.filter((r) => r.follow_up);

  return (
    <div className="space-y-10">
      <button onClick={() => nav(-1)} className="btn btn-ghost btn-sm -ml-2"><ArrowLeft className="h-4 w-4" /> Back</button>

      <section className="grid gap-6 md:grid-cols-2 md:gap-10">
        <div className="card overflow-hidden"><Img src={p.image_url} alt={p.name} label={p.name} className="aspect-square w-full" /></div>
        <div className="flex flex-col">
          <Link to={`/vendors/${p.vendor.id}`} className="text-sm font-semibold uppercase tracking-wide text-brand-700 hover:underline">{p.vendor.name}</Link>
          <h1 className="mt-1 text-3xl font-extrabold leading-tight">{p.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            <Stars value={p.avg_rating} /> {p.review_count > 0 && <a href="#reviews" className="muted hover:underline">{p.review_count} verified review{p.review_count > 1 ? "s" : ""}</a>}
            <span className="muted">· {p.unit}</span>
          </div>
          <Price value={p.price_inr} mrp={p.mrp_inr} className="mt-4 text-2xl" />
          <p className="mt-4 leading-relaxed text-ink-700">{p.description}</p>

          <div data-voice-target="neighbour-proof" className={`mt-5 rounded-2xl border p-4 ${p.purchase_stats.shown ? "border-brand-200 bg-brand-50" : "border-cream-300 bg-cream-50"}`}>
            {p.purchase_stats.shown ? (
              <p className="flex items-start gap-2 text-sm font-semibold text-brand-800">
                <Users className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{p.purchase_stats.local_buyers_7d} neighbours in Sector 2 bought this in the last 7 days
                  {p.purchase_stats.total_units_30d ? ` · ${p.purchase_stats.total_units_30d} units this month` : ""}.</span>
              </p>
            ) : (
              <p className="flex items-start gap-2 text-sm text-ink-700"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ink-500" />
                Local purchase counts appear once {p.purchase_stats.threshold} or more neighbours have shared a purchase. Buyers are never identified.</p>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <QtyStepper value={qty} onChange={setQty} max={Math.max(1, Math.min(10, p.stock))} />
            <span data-voice-target="stock-status" className={`text-sm font-semibold ${out ? "text-red-700" : p.stock <= 5 ? "text-saffron-700" : "text-brand-700"}`}>
              {out ? "Out of stock" : p.stock <= 5 ? `Only ${p.stock} left` : `${p.stock} in stock`}
            </span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button className="btn btn-secondary !py-3" disabled={out} onClick={() => { cart.add(p, qty); toast(`${qty} × ${p.name} added to cart`); }}><ShoppingBag className="h-4 w-4" /> Add to cart</button>
            <button className="btn btn-primary !py-3" disabled={out} onClick={() => { cart.add(p, qty); nav("/cart"); }}><Zap className="h-4 w-4" /> Buy now</button>
          </div>

          <Link to={`/vendors/${p.vendor.id}`} className="card mt-6 flex items-center gap-3 p-3 hover:border-brand-600">
            <Img src={p.vendor.image_url} alt="" className="h-12 w-12 rounded-xl" />
            <span className="min-w-0 flex-1">
              <span className="block font-bold">{p.vendor.name}</span>
              <span className="flex items-center gap-1 text-xs muted"><MapPin className="h-3 w-3" /> {p.vendor.address}</span>
            </span>
            <span className={`text-xs font-semibold ${p.vendor.is_open_now ? "text-brand-700" : "text-ink-500"}`}><Clock className="mr-1 inline h-3 w-3" />{p.vendor.is_open_now ? "Open now" : "Closed"}</span>
          </Link>
          {p.tags.length > 0 && <div className="mt-4 flex flex-wrap gap-1.5">{p.tags.map((t) => <Link key={t} to={`/shop?q=${encodeURIComponent(t)}`} className="chip">#{t}</Link>)}</div>}
        </div>
      </section>

      {p.can_review_order_ids.length > 0 && user?.role === "customer" && (
        <section className="card flex flex-wrap items-center justify-between gap-3 border-brand-200 bg-brand-50 p-4">
          <p className="text-sm font-semibold text-brand-900">You bought this. Help your neighbours decide.</p>
          <div className="flex gap-2">
            <Link to={`/review/${p.can_review_order_ids[0]}`} className="btn btn-primary btn-sm"><PenLine className="h-3.5 w-3.5" /> Write a review</Link>
            <Link to={`/post/new?product=${p.id}`} className="btn btn-secondary btn-sm"><Camera className="h-3.5 w-3.5" /> Share a photo or video</Link>
          </div>
        </section>
      )}

      <section id="experiences" className="scroll-mt-28">
        <h2 className="section-title">Neighbour experiences</h2>
        <VoiceHintChip hints={["Play the top video review", "Post this purchase to the locality feed"]} className="mb-3 mt-1" />
        {p.ugc.length === 0 ? <EmptyState title="No posts yet" body="Bought this? Share a photo or short video so neighbours can see it in real life." /> : (
          <div className="grid gap-4 md:grid-cols-2">{p.ugc.map((u) => <PostCard key={u.id} post={u} />)}</div>
        )}
      </section>

      {thenNow.length > 0 && (
        <section>
          <h2 className="section-title">Then &amp; Now</h2>
          <p className="mb-3 text-sm muted">Day 1 vs Day 30 from verified buyers. Seeded follow-ups are marked as illustrative samples.</p>
          <div className="grid gap-4 md:grid-cols-2">
            {thenNow.map((r) => (
              <div key={r.id} className="card grid grid-cols-2 divide-x divide-cream-200">
                <div className="p-4"><p className="label">Day 1</p><Stars value={r.rating} /><p className="mt-1.5 text-sm">{r.text}</p></div>
                <div className="p-4"><p className="label">Day 30{r.is_illustrative && " · illustrative"}</p><Stars value={r.follow_up!.rating} /><p className="mt-1.5 text-sm">{r.follow_up!.text}</p></div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section id="reviews" data-voice-target="reviews" className="scroll-mt-28">
        <h2 className="section-title">Verified reviews</h2>
        <VoiceHintChip hints={["Who liked or reviewed this near me?", "Give a 5-star review saying the packaging was great"]} className="mb-3 mt-1" />
        {p.reviews.length === 0 ? <EmptyState title="No reviews yet" body="Only neighbours who bought this product can review it." /> : (
          <div className="grid gap-3 md:grid-cols-2">{p.reviews.map((r) => <ReviewCard key={r.id} r={r} />)}</div>
        )}
      </section>
    </div>
  );
}

function ReviewCard({ r }: { r: ReviewView }) {
  return (
    <article className="card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">{r.author_name}</span>
        <span className="badge bg-brand-50 text-brand-800"><BadgeCheck className="h-3 w-3" /> Verified purchase</span>
      </div>
      <div className="mt-1 flex items-center gap-2 text-xs muted"><Stars value={r.rating} /> · {timeAgo(r.created_at)}</div>
      <p className="mt-2 text-sm leading-relaxed text-ink-700">{r.text}</p>
      {r.photo_urls.length > 0 && <div className="mt-2 flex gap-2">{r.photo_urls.map((u) => <Img key={u} src={u} alt="Review photo" className="h-20 w-20 rounded-xl" />)}</div>}
      {r.recommends && <p className="mt-2 flex items-center gap-1 text-xs font-semibold text-brand-700"><ThumbsUp className="h-3.5 w-3.5" /> Recommends this</p>}
    </article>
  );
}
