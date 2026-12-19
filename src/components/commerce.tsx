import { Link, useNavigate } from "react-router-dom";
import { BadgeCheck, Play, ShoppingBag, Store, TrendingUp, Users, PlayCircle, Sparkles } from "lucide-react";
import type { FeedAdView, FeedItem, ProductCardView, UgcPostView } from "../types";
import { useCart } from "../hooks/useCart";
import { useToast } from "../hooks/useToast";
import { useImpression } from "../hooks/useImpression";
import { timeAgo } from "../utils/api";
import { Avatar, Img, Price, Stars } from "./ui";

export function ProductCard({ p, reason }: { p: ProductCardView; reason?: string }) {
  const cart = useCart();
  const toast = useToast();
  const out = p.stock === 0;
  return (
    <article data-voice-target={`product-${p.id}`} className="card group flex flex-col overflow-hidden transition hover:shadow-[var(--shadow-lift)]">
      <Link to={`/product/${p.id}`} className="relative block aspect-square overflow-hidden bg-cream-200" aria-label={`${p.name}, ${p.price_inr} rupees`}>
        <Img src={p.image_url} alt={p.name} label={p.name} className="h-full w-full transition duration-500 group-hover:scale-[1.04]" />
        {p.local_buyers_7d > 0 && (
          <span className="badge absolute left-2 top-2 bg-cream-50/95 text-brand-800 shadow-sm backdrop-blur">
            <Users className="h-3 w-3" /> {p.local_buyers_7d} neighbours this week
          </span>
        )}
        {out && <span className="badge absolute right-2 top-2 bg-ink-900 text-white">Out of stock</span>}
        {!out && p.stock <= 5 && <span className="badge absolute right-2 top-2 bg-saffron-100 text-saffron-700">Only {p.stock} left</span>}
      </Link>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <Link to={`/vendors/${p.vendor.id}`} className="text-[11px] font-semibold uppercase tracking-wide text-brand-700 hover:underline">{p.vendor.name}</Link>
        <Link to={`/product/${p.id}`} className="line-clamp-2 text-sm font-semibold leading-snug text-ink-900 hover:text-brand-800">{p.name}</Link>
        {reason && <span className="text-[11px] text-ink-500">{reason}</span>}
        <div className="mt-auto flex items-end justify-between gap-2 pt-1.5">
          <div className="flex flex-col">
            <Price value={p.price_inr} mrp={p.mrp_inr} className="text-sm" />
            <span className="mt-0.5 flex items-center gap-1.5 text-[11px] muted">
              <Stars value={p.avg_rating} size={11} /> {p.review_count > 0 && `(${p.review_count})`}
            </span>
          </div>
          <button className="btn btn-primary btn-sm !p-2" disabled={out} aria-label={`Add ${p.name} to cart`}
            onClick={() => { cart.add(p); toast(`${p.name} added to cart`); }}>
            <ShoppingBag className="h-4 w-4" />
          </button>
        </div>
      </div>
    </article>
  );
}

export function ProductGrid({ products, reasons }: { products: Array<ProductCardView & { reason?: string }>; reasons?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
      {products.map((p) => <ProductCard key={p.id} p={p} reason={reasons ? p.reason : undefined} />)}
    </div>
  );
}

/** The Product-as-Ad card: aggregate, anonymous, real-data purchase proof. */
export function ProofCard({ ad }: { ad: FeedAdView }) {
  const ref = useImpression<HTMLElement>(ad.id);
  const cart = useCart();
  const toast = useToast();
  const nav = useNavigate();
  const p = ad.product;
  return (
    <article ref={ref} data-voice-target={`ad-${ad.id}`} className="@container card overflow-hidden border-brand-200" aria-label={`Trending: ${p.name}`}>
      <div className="flex items-center justify-between gap-2 bg-brand-800 px-4 py-2.5 text-white">
        <span className="flex items-center gap-2 text-sm font-semibold"><TrendingUp className="h-4 w-4" /> {ad.headline}</span>
        <span className="hidden text-[10px] font-semibold uppercase tracking-wider opacity-80 @md:inline" title="Generated from consented, completed neighbour purchases. Not a paid placement.">Organic · from real purchases</span>
      </div>
      <div className="grid grid-cols-[112px_1fr] gap-4 p-4 sm:grid-cols-[150px_1fr]">
        <Link to={`/product/${p.id}`} className="block aspect-square overflow-hidden rounded-2xl bg-cream-200">
          <Img src={p.image_url} alt={p.name} label={p.name} className="h-full w-full" />
        </Link>
        <div className="flex min-w-0 flex-col">
          <Link to={`/product/${p.id}`} className="text-base font-bold leading-snug hover:text-brand-800 sm:text-lg">{p.name}</Link>
          <Price value={p.price_inr} mrp={p.mrp_inr} className="mt-0.5" />
          <p className="mt-2 flex items-start gap-1.5 text-sm font-semibold text-brand-800">
            <Users className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span><span className="tabular-nums">{ad.buyer_count_7d}</span> neighbours purchased this product in the last 7 days.</span>
          </p>
          <p className="mt-1 text-xs muted">Available from <Link className="font-semibold text-ink-700 hover:underline" to={`/vendors/${p.vendor.id}`}>{p.vendor.name}</Link></p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-cream-200 bg-cream-100 p-3 @xl:grid-cols-4">
        <Link to={`/product/${p.id}`} className="btn btn-secondary btn-sm">View product</Link>
        <button className="btn btn-secondary btn-sm" onClick={() => nav(`/product/${p.id}#experiences`)}>
          <PlayCircle className="h-3.5 w-3.5" /> Buyer experiences{ad.ugc_count ? ` (${ad.ugc_count})` : ""}
        </button>
        <button className="btn btn-primary btn-sm" disabled={p.stock === 0} onClick={() => { cart.add(p); toast(`${p.name} added to cart`); }}>
          <ShoppingBag className="h-3.5 w-3.5" /> {p.stock === 0 ? "Out of stock" : "Add to cart"}
        </button>
        <Link to={`/vendors/${p.vendor.id}`} className="btn btn-secondary btn-sm"><Store className="h-3.5 w-3.5" /> View shop</Link>
      </div>
    </article>
  );
}

export function PostCard({ post }: { post: UgcPostView }) {
  return (
    <article data-voice-target={`post-${post.id}`} className="card overflow-hidden">
      <header className="flex items-center gap-3 px-4 pt-4">
        <Avatar name={post.author_name} src={post.author_avatar} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{post.author_name}</p>
          <p className="text-xs muted">{timeAgo(post.created_at)} · HSR Sector 2</p>
        </div>
        {post.is_verified_purchase && (
          <span className="badge bg-brand-50 text-brand-800" title="The author has a completed purchase of a tagged product"><BadgeCheck className="h-3.5 w-3.5" /> Verified buyer</span>
        )}
      </header>
      <p className="whitespace-pre-line px-4 py-3 text-sm leading-relaxed text-ink-700">{post.caption}</p>
      {post.media_url && post.media_type === "photo" && (
        <Img src={post.media_url} alt={`Photo shared by ${post.author_name}`} className="aspect-[4/3] w-full bg-cream-200" />
      )}
      {post.media_url && post.media_type === "video" && (
        <div className="relative bg-ink-900">
          <video src={post.media_url} controls playsInline preload="metadata" className="aspect-video w-full" aria-label={`Video shared by ${post.author_name}`} />
          <span className="badge pointer-events-none absolute left-3 top-3 bg-ink-900/70 text-white"><Play className="h-3 w-3" /> Short video</span>
        </div>
      )}
      {post.products.length > 0 && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto p-3">
          {post.products.map((p) => (
            <Link key={p.id} to={`/product/${p.id}`} className="flex min-w-[220px] items-center gap-3 rounded-2xl border border-cream-200 bg-cream-100 p-2 pr-3 hover:border-brand-600">
              <Img src={p.image_url} alt="" className="h-12 w-12 shrink-0 rounded-xl" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{p.name}</span>
                <span className="block text-xs muted">₹{p.price_inr.toLocaleString("en-IN")} · {p.vendor_name}</span>
              </span>
              <ShoppingBag className="ml-auto h-4 w-4 shrink-0 text-brand-700" aria-hidden />
            </Link>
          ))}
        </div>
      )}
    </article>
  );
}

export function FeedList({ items }: { items: FeedItem[] }) {
  return (
    <div className="flex flex-col gap-4">
      {items.map((i) => (i.kind === "ad" ? <ProofCard key={`ad-${i.ad.id}`} ad={i.ad} /> : <PostCard key={`p-${i.post.id}`} post={i.post} />))}
    </div>
  );
}

export function SectionHeader({ title, to, cta = "See all", icon }: { title: string; to?: string; cta?: string; icon?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="section-title flex items-center gap-2">{icon ?? <Sparkles className="h-5 w-5 text-brand-700" />}{title}</h2>
      {to && <Link to={to} className="text-sm font-semibold text-brand-700 hover:underline">{cta}</Link>}
    </div>
  );
}
