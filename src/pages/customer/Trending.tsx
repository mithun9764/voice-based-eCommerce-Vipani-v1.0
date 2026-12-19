import { useState } from "react";
import { Link } from "react-router-dom";
import { Activity, ArrowDownRight, ArrowUpRight, Radar, TrendingUp } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useApi } from "../../hooks/useAsync";
import type { ProductCardView } from "../../types";
import { CATEGORIES } from "../../utils/catalog";
import { ProductGrid } from "../../components/commerce";
import { EmptyState, ErrorState, SkeletonGrid } from "../../components/ui";

export interface Pulse {
  window_days: number;
  categories: Array<{ category: string; orders: number; units: number; buyers: number; prev_orders: number; change_pct: number | null }>;
  busiest_hours: Array<{ hour: number; orders: number }>;
  rising_products: Array<{ product: ProductCardView; orders_7d: number; orders_prev_7d: number }>;
  new_reviews_7d: number;
  new_posts_7d: number;
}

export default function Trending() {
  const [category, setCategory] = useState("");
  const trending = useApi<ProductCardView[]>(`/locality/trending?limit=12${category ? `&category=${encodeURIComponent(category)}` : ""}`);
  const pulse = useApi<Pulse>("/locality/pulse");

  return (
    <div className="space-y-8">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold md:text-3xl"><TrendingUp className="h-7 w-7 text-brand-700" /> Trending in my locality</h1>
        <p className="text-sm muted">Ranked by how many different neighbours completed a purchase in the last 7 days. Cancelled and refunded orders don't count.</p>
      </div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto">
        <button className={`chip ${!category ? "chip-active" : ""}`} onClick={() => setCategory("")}>All</button>
        {CATEGORIES.filter((c) => c !== "Other" && c !== "Stationery & Books").map((c) => (
          <button key={c} className={`chip whitespace-nowrap ${category === c ? "chip-active" : ""}`} onClick={() => setCategory(c === category ? "" : c)}>{c}</button>
        ))}
      </div>
      {trending.error ? <ErrorState error={trending.error} onRetry={trending.reload} /> : !trending.data ? <SkeletonGrid n={8} /> :
        trending.data.length === 0 ? <EmptyState title="No recent purchases in this category" body="Trending is calculated from real purchases in the last 7 days." /> : <ProductGrid products={trending.data} />}

      <LocalPulse pulse={pulse.data} />
    </div>
  );
}

export function LocalPulse({ pulse, title = "Vipani Local Pulse" }: { pulse: Pulse | null; title?: string }) {
  if (!pulse) return null;
  const data = pulse.categories.map((c) => ({ name: c.category.replace(" & ", " & "), orders: c.orders }));
  return (
    <section className="space-y-4">
      <div>
        <h2 className="section-title flex items-center gap-2"><Activity className="h-5 w-5 text-brand-700" /> {title}</h2>
        <p className="text-sm muted">Anonymous demand signals from completed Sector 2 purchases over the last {pulse.window_days} days.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <div className="card p-4">
          <h3 className="text-sm font-bold">Orders by category</h3>
          <p className="mb-2 text-xs muted">Last 7 days</p>
          {data.length === 0 ? <p className="py-10 text-center text-sm muted">No purchases this week yet.</p> : (
            <div className="h-64" role="img" aria-label={`Orders by category: ${data.map((d) => `${d.name} ${d.orders}`).join(", ")}`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }} barCategoryGap={6}>
                  <CartesianGrid horizontal={false} stroke="#e8dcc8" strokeDasharray="0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "#66706b" }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 12, fill: "#3a423e" }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: "#f3ebdd" }} contentStyle={{ borderRadius: 12, border: "1px solid #e8dcc8", fontSize: 12 }} formatter={(v) => [`${v} orders`, ""]} />
                  <Bar dataKey="orders" fill="#047857" radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <table className="sr-only"><caption>Orders by category, last 7 days</caption><tbody>{pulse.categories.map((c) => <tr key={c.category}><th>{c.category}</th><td>{c.orders} orders</td><td>{c.buyers} buyers</td></tr>)}</tbody></table>
        </div>
        <div className="card p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold"><Radar className="h-4 w-4 text-brand-700" /> Demand Radar</h3>
          <p className="mb-3 text-xs muted">This week compared with the previous week</p>
          <ul className="divide-y divide-cream-200">
            {pulse.categories.map((c) => (
              <li key={c.category} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span className="font-medium">{c.category}</span>
                <span className="flex items-center gap-3 tabular-nums">
                  <span className="text-xs muted">{c.buyers} buyers · {c.units} units</span>
                  {c.change_pct === null ? <span className="badge bg-brand-50 text-brand-800">new</span> : (
                    <span className={`flex items-center text-xs font-semibold ${c.change_pct >= 0 ? "text-brand-700" : "text-red-700"}`}>
                      {c.change_pct >= 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}{Math.abs(c.change_pct)}%
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-3 grid grid-cols-2 gap-2 text-center">
            <div className="rounded-xl bg-cream-100 p-2"><div className="text-lg font-bold">{pulse.new_reviews_7d}</div><div className="text-[11px] muted">verified reviews</div></div>
            <div className="rounded-xl bg-cream-100 p-2"><div className="text-lg font-bold">{pulse.new_posts_7d}</div><div className="text-[11px] muted">community posts</div></div>
          </div>
        </div>
      </div>
      {pulse.rising_products.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-bold">Rising this week</h3>
          <div className="no-scrollbar flex gap-2 overflow-x-auto">
            {pulse.rising_products.map((r) => (
              <Link key={r.product.id} to={`/product/${r.product.id}`} className="chip whitespace-nowrap">
                {r.product.name} <span className="text-brand-700">+{r.orders_7d - r.orders_prev_7d}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
