import { Link } from "react-router-dom";
import { Clock, Mic, Store, TrendingUp, Users } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import { useApi } from "../../hooks/useAsync";
import type { FeedAdView, FeedItem, ProductCardView, VendorSummary } from "../../types";
import { FeedList, ProductCard, ProductGrid, ProofCard, SectionHeader } from "../../components/commerce";
import { ErrorState, Img, SkeletonGrid } from "../../components/ui";

interface Stats { neighbours: number; approved_vendors: number; open_now: number; active_products: number; purchases_7d: number; live_proof_cards: number }

export default function Home() {
  const { user } = useAuth();
  const stats = useApi<Stats>("/locality/stats");
  const trending = useApi<ProductCardView[]>("/locality/trending?limit=8");
  const ads = useApi<FeedAdView[]>("/feed/ads");
  const recs = useApi<Array<ProductCardView & { reason: string }>>(user?.role === "customer" ? "/me/recommendations" : null);
  const vendors = useApi<Array<VendorSummary>>("/vendors");
  const feed = useApi<FeedItem[]>("/feed?filter=posts");
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <div className="space-y-9">
      <section className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
        <div className="card relative overflow-hidden bg-brand-800 p-6 text-white md:p-8">
          <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-brand-700/60" aria-hidden />
          <p className="relative text-sm text-brand-100">{greet}{user ? `, ${user.name.split(" ")[0]}` : ""}</p>
          <h1 className="relative mt-1 text-2xl font-extrabold md:text-3xl">What does Sector 2 need today?</h1>
          <Link to="/voice" className="relative mt-5 flex items-center gap-3 rounded-full bg-cream-50 py-2 pl-2 pr-5 text-ink-700 shadow-lg transition hover:bg-white">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-700 text-white"><Mic className="h-5 w-5" /></span>
            <span className="text-sm">“Monsoon sandals under ₹1,200”</span>
          </Link>
          <p className="relative mt-3 text-xs text-brand-100">Speak or type in English, हिन्दी or ಕನ್ನಡ</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {[
            { icon: Store, k: "Shops open now", v: stats.data ? `${stats.data.open_now}/${stats.data.approved_vendors}` : "–", to: "/vendors?open_now=true" },
            { icon: TrendingUp, k: "Purchases this week", v: stats.data?.purchases_7d ?? "–", to: "/trending" },
            { icon: Users, k: "Neighbours", v: stats.data?.neighbours ?? "–", to: "/community" },
            { icon: Clock, k: "Live proof cards", v: stats.data?.live_proof_cards ?? "–", to: "/community?filter=ads" },
          ].map(({ icon: Icon, k, v, to }) => (
            <Link key={k} to={to} className="card flex flex-col justify-between p-4 transition hover:border-brand-600">
              <Icon className="h-5 w-5 text-brand-700" aria-hidden />
              <span><span className="block text-2xl font-bold tabular-nums">{v}</span><span className="text-xs muted">{k}</span></span>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <SectionHeader title="Trending in HSR Layout Sector 2" to="/trending" icon={<TrendingUp className="h-5 w-5 text-brand-700" />} />
        {trending.error ? <ErrorState error={trending.error} onRetry={trending.reload} /> : !trending.data ? <SkeletonGrid n={4} className="grid grid-cols-2 gap-3 md:grid-cols-4" /> : (
          <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
            {trending.data.map((p) => <div key={p.id} className="w-[46%] shrink-0 snap-start sm:w-[30%] lg:w-[23%]"><ProductCard p={p} /></div>)}
          </div>
        )}
      </section>

      {ads.data && ads.data.length > 0 && (
        <section>
          <SectionHeader title="What neighbours are buying" to="/community?filter=ads" icon={<Users className="h-5 w-5 text-brand-700" />} />
          <div className="grid gap-4 lg:grid-cols-2">{ads.data.slice(0, 2).map((a) => <ProofCard key={a.id} ad={a} />)}</div>
        </section>
      )}

      {recs.data && recs.data.length > 0 && (
        <section>
          <SectionHeader title="Picked for you" to="/shop" />
          <ProductGrid products={recs.data.slice(0, 8)} reasons />
        </section>
      )}

      {vendors.data && (
        <section>
          <SectionHeader title="Sector 2 shops" to="/vendors" icon={<Store className="h-5 w-5 text-brand-700" />} />
          <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4">
            {vendors.data.map((v) => (
              <Link key={v.id} to={`/vendors/${v.id}`} className="card flex w-60 shrink-0 items-center gap-3 p-3 hover:border-brand-600">
                <Img src={v.image_url} alt="" className="h-14 w-14 shrink-0 rounded-xl" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold">{v.name}</span>
                  <span className="block truncate text-xs muted">{v.category}</span>
                  <span className={`text-xs font-semibold ${v.is_open_now ? "text-brand-700" : "text-ink-500"}`}>{v.is_open_now ? "● Open now" : `Closed · opens ${v.opening_hours.open}`}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {feed.data && feed.data.length > 0 && (
        <section className="max-w-2xl">
          <SectionHeader title="From the community" to="/community" icon={<Users className="h-5 w-5 text-brand-700" />} />
          <FeedList items={feed.data.slice(0, 2)} />
        </section>
      )}
    </div>
  );
}
