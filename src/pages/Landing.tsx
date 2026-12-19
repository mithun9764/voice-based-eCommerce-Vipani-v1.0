import { Link, Navigate } from "react-router-dom";
import { ArrowRight, BadgeCheck, Mic, ShieldCheck, Store, TrendingUp, Users } from "lucide-react";
import { homePathFor, useAuth } from "../hooks/useAuth";
import { useApi } from "../hooks/useAsync";
import type { FeedAdView } from "../types";
import { DemoBanner, Logo } from "../components/layout";
import { Img, LocalityPill } from "../components/ui";
import { formatInr } from "../utils/catalog";
import { VoiceHintChip } from "../components/VoiceHintChip";

interface Stats { neighbours: number; approved_vendors: number; active_products: number; purchases_7d: number; live_proof_cards: number }

export default function Landing() {
  const { user, loading } = useAuth();
  const { data: stats } = useApi<Stats>("/locality/stats");
  const { data: ads } = useApi<FeedAdView[]>("/feed/ads");
  if (!loading && user) return <Navigate to={homePathFor(user)} replace />;
  const hero = ads?.[0];

  return (
    <div className="min-h-dvh">
      <DemoBanner />
      <header className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-4">
        <Logo />
        <div className="ml-auto flex items-center gap-2">
          <Link to="/shop" className="btn btn-ghost btn-sm hidden sm:inline-flex">Browse shops</Link>
          <Link to="/login" className="btn btn-primary btn-sm">Sign in</Link>
        </div>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-14 pt-6 md:grid-cols-[1.1fr_1fr] md:pt-12">
        <div>
          <LocalityPill />
          <h1 className="mt-5 text-4xl font-extrabold leading-[1.05] md:text-6xl">
            Talk. Trust.<br /><span className="text-brand-700">Neighbour-Buy.</span>
          </h1>
          <p className="mt-5 max-w-lg text-lg text-ink-700">
            Shop Sector 2's own stores by voice, see what neighbours genuinely bought this week, and help local shops get discovered without paying for ads.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link to="/login" className="btn btn-primary !px-6 !py-3 text-base">Join your neighbourhood <ArrowRight className="h-4 w-4" /></Link>
            <Link to="/voice" className="btn btn-secondary !px-6 !py-3 text-base"><Mic className="h-4 w-4" /> Try voice shopping</Link>
          </div>
          <VoiceHintChip className="mt-4" max={3} />
          {stats && (
            <dl className="mt-9 grid max-w-md grid-cols-3 gap-4">
              {[["Local shops", stats.approved_vendors], ["Products", stats.active_products], ["Purchases this week", stats.purchases_7d]].map(([k, v]) => (
                <div key={k as string}><dt className="text-xs muted">{k}</dt><dd className="text-2xl font-bold tabular-nums">{v}</dd></div>
              ))}
            </dl>
          )}
        </div>

        <div className="relative">
          <div className="absolute -inset-6 -z-10 rounded-[2.5rem] bg-gradient-to-br from-brand-100 via-cream-200 to-saffron-100" aria-hidden />
          {hero ? (
            <div className="card overflow-hidden">
              <div className="flex items-center gap-2 bg-brand-800 px-4 py-2.5 text-sm font-semibold text-white"><TrendingUp className="h-4 w-4" /> {hero.headline}</div>
              <Img src={hero.product.image_url} alt={hero.product.name} className="aspect-[4/3] w-full" />
              <div className="p-5">
                <p className="text-xl font-bold">{hero.product.name}</p>
                <p className="mt-0.5 text-lg font-semibold">{formatInr(hero.product.price_inr)}</p>
                <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-brand-800"><Users className="h-4 w-4" /> {hero.body}</p>
                <p className="mt-1 text-xs muted">Available from {hero.product.vendor.name}</p>
              </div>
            </div>
          ) : <div className="card skeleton aspect-[4/5]" />}
          <p className="mt-3 text-center text-xs muted">A live card generated from consented, completed purchases in Sector 2.</p>
        </div>
      </section>

      <section className="border-t border-cream-200 bg-cream-50">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-14 md:grid-cols-3">
          {[
            { icon: BadgeCheck, title: "Proof, not ads", body: "When neighbours opt in, their completed purchases update one anonymous community card. Counts only show once 3 or more neighbours have bought." },
            { icon: Mic, title: "Just ask", body: "“Monsoon sandals under ₹1,200”, “what's trending”, “reorder my milk” in English, Hindi or Kannada. Every purchase waits for your confirmation." },
            { icon: Store, title: "Local first", body: "Every shop, product and post on Vipani belongs to HSR Layout Sector 2. Shops gain visibility from real local demand." },
          ].map(({ icon: Icon, title, body }) => (
            <div key={title} className="flex gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700"><Icon className="h-5 w-5" /></span>
              <div><h3 className="font-bold">{title}</h3><p className="mt-1 text-sm text-ink-700">{body}</p></div>
            </div>
          ))}
        </div>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 border-t border-cream-200 px-4 py-6 text-sm">
          <span className="flex items-center gap-2 muted"><ShieldCheck className="h-4 w-4" /> Sharing is off by default. You choose, purchase by purchase.</span>
          <span className="flex gap-2">
            <Link to="/login?role=vendor" className="btn btn-secondary btn-sm"><Store className="h-3.5 w-3.5" /> Sell on Vipani</Link>
          </span>
        </div>
      </section>
    </div>
  );
}
