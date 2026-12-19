/**
 * /admin/dashboard — KPI & analytics for HSR Layout Sector 2.
 *
 * Every number comes from GET /api/admin/analytics (AnalyticsProcessor), which recomputes
 * from the JSON collections on each request. The Growth Simulator re-runs the shared
 * n-th order formula (src/utils/growth.ts) in the browser, so the slider responds instantly
 * with exactly the server's maths. Admin-only here and, independently, on the server.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import {
  ArrowDownRight, ArrowLeft, ArrowUpRight, Bell, IndianRupee, Lock, Megaphone, Mic, Minus, Repeat, ShoppingCart, Sparkles, Star, Table2, TrendingUp, Users,
} from "lucide-react";
import { LayoutGroup, motion } from "motion/react";
import { ReducedMotionConfig, spring, useTempoTransition } from "@animate-ui/react/utils/motion";
import type { AnalyticsDashboard } from "../../processors/AnalyticsProcessor";
import { AnimatedNumber, REVEAL_STEP, Reveal, useReveal } from "../../components/motion";
import { useApi } from "../../hooks/useAsync";
import { useAuth } from "../../hooks/useAuth";
import { DashboardLayout, DemoBanner, Logo } from "../../components/layout";
import { DemoNote, ErrorState, Spinner } from "../../components/ui";
import { formatInr } from "../../utils/catalog";
import { CONVERSION_FACTOR_RANGE, nthOrderPotential } from "../../utils/growth";

/* Chart palette: brand green for single series; validated pair green + orange for two series
 * (contrast WARN → every two-series chart has a legend, tooltips and a table view).
 * Sentiment is diverging: green ↔ gray midpoint ↔ red-orange. */
const C = { brand: "#047857", second: "#d9822b", pos: "#047857", neu: "#a3aba6", neg: "#c2410c", grid: "#e8dcc8", tick: "#66706b" };
const tooltipStyle = { borderRadius: 12, border: "1px solid #e8dcc8", fontSize: 12, background: "#fffdf8" };
const axisTick = { fill: C.tick, fontSize: 11 };
const RANGES = [{ id: "7d", label: "7 days" }, { id: "30d", label: "30 days" }, { id: "all", label: "All time" }] as const;
type Range = (typeof RANGES)[number]["id"];

const pctText = (n: number | null | undefined, digits = 1) => (n === null || n === undefined ? "—" : `${n.toFixed(digits)}%`);
const int = (n: number) => Math.round(n).toLocaleString("en-IN");
const pct1 = (n: number) => `${n.toFixed(1)}%`;
/** ₹ formatter for a rolling value: keeps the target's decimals so the width doesn't jitter. */
const inrLike = (target: number) => (n: number) => formatInr(target % 1 === 0 ? Math.round(n) : Math.round(n * 100) / 100);
/** A KPI value that rolls to its number (spring.number), or "—" when there is none. */
const Num = ({ v, f }: { v: number | null | undefined; f: (n: number) => string }) => (v === null || v === undefined ? <>—</> : <AnimatedNumber value={v} format={f} />);
const shortDay = (ymd: string) => new Date(`${ymd}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export default function KpiDashboardPage() {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (user.role !== "admin") return <AccessDenied role={user.role} />;
  return <KpiDashboard />;
}

function AccessDenied({ role }: { role: string | null }) {
  const home = role === "vendor" ? "/vendor" : "/home";
  return (
    <div className="min-h-dvh bg-cream-100">
      <DemoBanner />
      <ReducedMotionConfig>
      <Reveal className="mx-auto flex max-w-lg flex-col items-center px-4 py-16 text-center">
      <div role="alert" className="contents">
        <Logo />
        <span className="mt-8 flex h-14 w-14 items-center justify-center rounded-2xl bg-ink-900 text-white"><Lock className="h-6 w-6" /></span>
        <h1 className="mt-4 text-2xl font-bold">Admins only</h1>
        <p className="mt-2 muted">
          The HSR Sector 2 KPI dashboard is restricted to platform administrators. You're signed in as a {role ?? "member"}, so
          this page and its data API are not available to your account.
        </p>
        <Link to={home} className="btn btn-primary mt-6">Back to {role === "vendor" ? "my shop dashboard" : "home"}</Link>
      </div>
      </Reveal>
      </ReducedMotionConfig>
    </div>
  );
}

function KpiDashboard() {
  const [params, setParams] = useSearchParams();
  const range: Range = (RANGES.some((r) => r.id === params.get("range")) ? params.get("range") : "30d") as Range;
  const vendorId = params.get("vendor") ?? "";
  const setFilter = (k: "range" | "vendor", v: string) => {
    const next = new URLSearchParams(params);
    if (!v || (k === "range" && v === "30d")) next.delete(k); else next.set(k, v);
    setParams(next, { replace: true });
  };
  const qs = new URLSearchParams({ range, ...(vendorId ? { vendor_id: vendorId } : {}) }).toString();
  const { data, error, loading, reload } = useApi<AnalyticsDashboard>(`/admin/analytics?${qs}`);
  const [cfOverride, setCf] = useState<number | null>(null);
  const cf = cfOverride ?? data?.assumptions.default_conversion_factor ?? CONVERSION_FACTOR_RANGE.default;
  const selection = useTempoTransition(spring.selection);

  return (
    <ReducedMotionConfig>
    <DashboardLayout
      title="Sector 2 KPI dashboard"
      subtitle={<>HSR Layout Sector 2 · computed live from saved orders, reviews, posts, proof cards and voice logs</>}
      nav={<Link to="/admin" className="btn btn-secondary btn-sm"><ArrowLeft className="h-3.5 w-3.5" /> Admin console</Link>}
    >
      <div className="mb-5 flex flex-wrap items-center gap-3" role="group" aria-label="Dashboard filters">
        {/* One surface slides between ranges on spring.selection (indicator recipe). */}
        <LayoutGroup id="kpi-range">
          <div role="radiogroup" aria-label="Date range" className="flex gap-1 rounded-full bg-cream-200 p-1">
            {RANGES.map((r) => (
              <button key={r.id} role="radio" aria-checked={range === r.id} onClick={() => setFilter("range", r.id)}
                className={`relative rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors duration-200 ${range === r.id ? "text-ink-900" : "text-ink-500 hover:text-ink-900"}`}>
                {range === r.id && <motion.span layoutId="kpi-range-pill" transition={selection} className="absolute inset-0 rounded-full bg-cream-50 shadow-sm" aria-hidden />}
                <span className="relative z-10">{r.label}</span>
              </button>
            ))}
          </div>
        </LayoutGroup>
        <label className="flex items-center gap-2 text-sm">
          <span className="font-semibold text-ink-700">Vendor</span>
          <select className="input !w-auto !py-1.5" value={vendorId} onChange={(e) => setFilter("vendor", e.target.value)}>
            <option value="">All vendors</option>
            {data?.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        {loading && data && <span className="text-xs muted" aria-live="polite">Updating…</span>}
        {data && <span className="ml-auto flex items-center gap-1.5 text-xs muted"><span className="live-dot h-2 w-2 rounded-full bg-brand-600" aria-hidden /> Live · {new Date(data.generated_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>}
      </div>

      {error ? <ErrorState error={error} onRetry={reload} /> : !data ? <Spinner label="Computing KPIs" /> : (
        <div className="space-y-6">
          <KpiStrip d={data} />
          <SalesSection d={data} />
          <GrowthSection d={data} cf={cf} setCf={setCf} />
          <div className="grid gap-6 lg:grid-cols-2">
            <FeedbackSection d={data} />
            <CommunitySection d={data} />
          </div>
          <VendorSection d={data} />
          <DemoNote>
            Estimates: ad spend saved = qualified organic impressions × ₹{data.assumptions.cpm_inr} CPM ÷ 1000. Traditional ad spend = the same
            orders bought through a paid funnel at {data.assumptions.paid_ctr_pct}% CTR and {data.assumptions.paid_cvr_pct}% conversion
            (≈ {formatInr(data.assumptions.cost_per_paid_order_inr)} per order). Impressions and review sentiment are cumulative; orders follow the
            selected range. Vendors pay ₹0 for neighbour-proof ads on Vipani. Demo data only.
          </DemoNote>
        </div>
      )}
    </DashboardLayout>
    </ReducedMotionConfig>
  );
}

/* --------------------------------------------------------------- building blocks */

function useNarrow(query = "(max-width: 640px)") {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return narrow;
}

function Delta({ value, invert = false, none = "no prior period" }: { value: number | null; invert?: boolean; none?: string }) {
  if (value === null) return <span className="text-xs muted">{none}</span>;
  const up = value > 0, flat = value === 0;
  const good = flat ? null : invert ? !up : up;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  const cls = good === null ? "text-ink-500 bg-cream-200" : good ? "text-brand-800 bg-brand-50" : "text-red-700 bg-red-50";
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums ${cls}`}>
      <Icon className="h-3 w-3" aria-hidden /><span className="sr-only">{up ? "up" : flat ? "unchanged" : "down"} </span>{Math.abs(value).toFixed(1)}%
    </span>
  );
}

function Kpi({ label, value, delta, hint, icon, i = 0 }: { label: string; value: ReactNode; delta?: ReactNode; hint?: ReactNode; icon: ReactNode; i?: number }) {
  return (
    <motion.div className="card p-4" {...useReveal(i * REVEAL_STEP)}>
      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-ink-500">
        <span>{label}</span><span className="text-brand-700" aria-hidden>{icon}</span>
      </div>
      <div className="mt-1.5 text-2xl font-bold tabular-nums text-ink-900">{value}</div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs muted">{delta}{hint && <span>{hint}</span>}</div>
    </motion.div>
  );
}

function Section({ title, subtitle, icon, children, action, target }: { title: string; subtitle?: ReactNode; icon: ReactNode; children: ReactNode; action?: ReactNode; target?: string }) {
  return (
    <motion.section className="card p-5" data-voice-target={target} aria-label={title} {...useReveal()}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold"><span className="text-brand-700" aria-hidden>{icon}</span>{title}</h2>
          {subtitle && <p className="mt-0.5 text-sm muted">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </motion.section>
  );
}

/** A chart with a one-click accessible table view of the same rows. */
function ChartOrTable({ label, chart, table, height = 240 }: { label: string; chart: ReactNode; table: ReactNode; height?: number }) {
  const [showTable, setShowTable] = useState(false);
  return (
    <div>
      <div className="mb-2 flex justify-end">
        <button className="btn btn-ghost btn-sm !px-2 text-xs" aria-pressed={showTable} onClick={() => setShowTable((s) => !s)}>
          <Table2 className="h-3.5 w-3.5" /> {showTable ? "Show chart" : "Show table"}
        </button>
      </div>
      {showTable ? <div className="overflow-x-auto">{table}</div> : <div style={{ height }} role="img" aria-label={label}>{chart}</div>}
    </div>
  );
}

function DataTable({ head, rows, caption, textCols = 1 }: { head: string[]; rows: ReactNode[][]; caption: string; textCols?: number }) {
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead><tr className="border-b border-cream-200 text-left text-xs uppercase tracking-wide text-ink-500">{head.map((h, i) => <th key={h} className={`py-2 pr-3 font-semibold ${i >= textCols ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-cream-200/70 last:border-0">{r.map((c, j) => <td key={j} className={`py-2 pr-3 tabular-nums ${j >= textCols ? "text-right" : "font-medium"}`}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
}

/* --------------------------------------------------------------- sections */

function KpiStrip({ d }: { d: AnalyticsDashboard }) {
  const s = d.summary;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-voice-target="kpis">
      <Kpi i={0} label="Total orders" icon={<ShoppingCart className="h-4 w-4" />} value={<Num v={s.orders.value} f={int} />} delta={<Delta value={s.orders.delta_pct} />} />
      <Kpi i={1} label="GMV" icon={<IndianRupee className="h-4 w-4" />} value={<Num v={s.gmv_inr.value} f={inrLike(s.gmv_inr.value)} />} delta={<Delta value={s.gmv_inr.delta_pct} />} />
      <Kpi i={2} label="Avg order value" icon={<IndianRupee className="h-4 w-4" />} value={<Num v={s.aov_inr.value} f={inrLike(s.aov_inr.value)} />} delta={<Delta value={s.aov_inr.delta_pct} />} />
      <Kpi i={3} label="Sale growth rate" icon={<TrendingUp className="h-4 w-4" />} value={<Num v={s.sale_growth_rate_pct} f={pct1} />}
        hint={s.sale_growth_rate_pct === null ? (d.range === "all" ? "needs a 7d/30d range" : "no sales in prior period") : "vs prior period GMV"} />
      <Kpi i={4} label="Avg verified rating" icon={<Star className="h-4 w-4" />} value={<Num v={s.avg_rating.value} f={(n) => n.toFixed(2)} />} hint={`${d.feedback.reviews} reviews`} />
      <Kpi i={5} label="Est. ad spend saved" icon={<Megaphone className="h-4 w-4" />} value={<Num v={s.estimated_ad_spend_saved_inr} f={inrLike(s.estimated_ad_spend_saved_inr)} />} hint={`${d.vendor_rows.reduce((a, v) => a + v.qualified_impressions, 0)} organic impressions`} />
      <Kpi i={6} label="Voice orders" icon={<Mic className="h-4 w-4" />} value={<Num v={d.sales.voice_share_pct} f={pct1} />} hint={`${d.sales.channel_split.voice} of ${s.orders.value} orders`} />
      <Kpi i={7} label="Repeat purchase rate" icon={<Repeat className="h-4 w-4" />} value={<Num v={d.sales.repeat_purchase_rate_pct} f={pct1} />} hint={`of ${d.sales.buyers} buyers`} />
    </div>
  );
}

function SalesSection({ d }: { d: AnalyticsDashboard }) {
  const rows = d.sales.daily.map((x) => ({ ...x, label: shortDay(x.day) }));
  const ch = d.sales.channel_split;
  const total = ch.voice + ch.web + ch.reorder || 1;
  return (
    <Section title="Orders & sales" icon={<TrendingUp className="h-5 w-5" />} target="sales"
      subtitle={<>Daily GMV, {RANGES.find((r) => r.id === d.range)?.label.toLowerCase()}{d.sales.previous && <> · prior period {formatInr(d.sales.previous.gmv_inr ?? 0)} from {d.sales.previous.orders} orders</>}</>}>
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <ChartOrTable label="Line chart of daily GMV in rupees" table={
          <DataTable caption="Daily GMV" head={["Day", "Orders", "Units", "GMV"]} rows={rows.filter((r) => r.orders).map((r) => [r.label, r.orders, r.units, formatInr(r.gmv_inr)])} />
        } chart={
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ left: 4, right: 12, top: 8, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => `₹${v >= 1000 ? `${Math.round(v / 100) / 10}k` : v}`} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v) => [formatInr(Number(v)), "GMV"]} />
              <Line type="monotone" dataKey="gmv_inr" name="GMV" stroke={C.brand} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: "#fffdf8", strokeWidth: 2 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        } />
        <div>
          <h3 className="text-sm font-semibold text-ink-700">Channel split</h3>
          <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-cream-200" aria-hidden>
            <span style={{ width: `${(ch.web / total) * 100}%`, background: C.brand }} />
            <span style={{ width: `${(ch.voice / total) * 100}%`, background: C.second }} className="border-l-2 border-cream-50" />
            <span style={{ width: `${(ch.reorder / total) * 100}%`, background: C.neu }} className="border-l-2 border-cream-50" />
          </div>
          <ul className="mt-3 space-y-1.5 text-sm">
            {([["Web", ch.web, C.brand], ["Voice", ch.voice, C.second], ["Reorder", ch.reorder, C.neu]] as const).map(([k, v, col]) => (
              <li key={k} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: col }} aria-hidden />{k}<span className="ml-auto tabular-nums font-semibold">{v}</span><span className="w-12 text-right tabular-nums muted">{Math.round((v / total) * 100)}%</span></li>
            ))}
          </ul>
          <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-cream-100 p-3"><div className="text-xs muted">Buyers</div><div className="text-lg font-bold tabular-nums">{d.sales.buyers}</div></div>
            <div className="rounded-xl bg-cream-100 p-3"><div className="text-xs muted">Repeat buyers</div><div className="text-lg font-bold tabular-nums">{pctText(d.sales.repeat_purchase_rate_pct)}</div></div>
          </div>
        </div>
      </div>
    </Section>
  );
}

function GrowthSection({ d, cf, setCf }: { d: AnalyticsDashboard; cf: number; setCf: (n: number) => void }) {
  const rows = useMemo(() => d.vendor_rows
    .map((v) => ({ ...v, sim: nthOrderPotential(v.growth_inputs, cf) }))
    .sort((a, b) => b.sim.lift_pct - a.sim.lift_pct || b.sim.projected_orders - a.sim.projected_orders), [d, cf]);
  const base = rows.reduce((a, v) => a + v.growth_inputs.base_orders, 0);
  const projected = rows.reduce((a, v) => a + v.sim.projected_orders, 0);
  const lift = base ? ((projected - base) / base) * 100 : 0;
  const top = rows[0];
  const chartRows = rows.map((v) => ({ name: v.name, lift: v.sim.lift_pct }));
  return (
    <Section title="n-th order potential growth" icon={<Sparkles className="h-5 w-5" />} target="growth"
      subtitle={<>Base orders × (1 + impressions per order ÷ 100 × positive sentiment ratio × conversion factor)</>}>
      <div className="grid gap-6 lg:grid-cols-[1fr_2fr]">
        <div className="rounded-2xl bg-brand-50 p-4" data-voice-target="growth-simulator">
          <h3 className="text-sm font-bold text-brand-900">Growth simulator</h3>
          <label className="mt-3 block">
            <span className="flex items-baseline justify-between text-sm"><span className="font-semibold text-ink-700">Conversion factor</span><span className="text-xl font-bold tabular-nums text-brand-800">{cf.toFixed(2)}</span></span>
            <input type="range" className="range-brand mt-2 w-full" min={CONVERSION_FACTOR_RANGE.min} max={CONVERSION_FACTOR_RANGE.max} step={CONVERSION_FACTOR_RANGE.step}
              value={cf} onChange={(e) => setCf(Number(e.target.value))} aria-valuetext={`${cf.toFixed(2)}, projected lift ${lift.toFixed(2)} percent`} />
            <span className="flex justify-between text-[11px] muted"><span>{CONVERSION_FACTOR_RANGE.min}</span><button type="button" className="underline" onClick={() => setCf(d.assumptions.default_conversion_factor)}>reset to {d.assumptions.default_conversion_factor}</button><span>{CONVERSION_FACTOR_RANGE.max}</span></span>
          </label>
          <dl className="mt-4 grid grid-cols-2 gap-3">
            <div><dt className="text-xs muted">Projected lift</dt><dd className="text-2xl font-bold tabular-nums text-brand-800" aria-live="polite">+{lift.toFixed(2)}%</dd></div>
            <div><dt className="text-xs muted">Orders → projected</dt><dd className="text-2xl font-bold tabular-nums">{base} → {projected.toFixed(1)}</dd></div>
          </dl>
          {top && top.sim.lift_pct > 0 && <p className="mt-3 text-sm text-brand-900"><b>{top.name}</b> has the highest n-th order potential at +{top.sim.lift_pct.toFixed(2)}%.</p>}
        </div>
        <ChartOrTable label="Bar chart of projected n-th order lift percent per vendor" height={Math.max(200, chartRows.length * 38)} table={
          <DataTable caption="Vendor compounding leaderboard" head={["Vendor", "Actual orders", "Impr./order", "Positive", "Lift", "Projected", "+Organic"]}
            rows={rows.map((v) => [v.name, v.growth_inputs.base_orders, v.growth_inputs.impressions_per_order.toFixed(1), `${Math.round(v.growth_inputs.positive_sentiment_ratio * 100)}%`, `+${v.sim.lift_pct.toFixed(2)}%`, v.sim.projected_orders.toFixed(2), `+${v.sim.organic_orders.toFixed(2)}`])} />
        } chart={
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartRows} layout="vertical" margin={{ left: 8, right: 48, top: 0, bottom: 0 }} barCategoryGap={8}>
              <CartesianGrid horizontal={false} stroke={C.grid} />
              <XAxis type="number" tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(v: number) => `${v}%`} />
              <YAxis type="category" dataKey="name" tick={axisTick} tickLine={false} axisLine={false} width={132} />
              <Tooltip cursor={{ fill: "#f3ebdd" }} contentStyle={tooltipStyle} formatter={(v) => [`+${Number(v).toFixed(2)}%`, "Projected lift"]} />
              <Bar dataKey="lift" name="Projected lift" fill={C.brand} radius={[0, 4, 4, 0]} isAnimationActive={false} maxBarSize={22}
                label={{ position: "right", fill: "#3a423e", fontSize: 11, formatter: (v: unknown) => `+${Number(v).toFixed(2)}%` }} />
            </BarChart>
          </ResponsiveContainer>
        } />
      </div>
      <h3 className="mb-2 mt-6 text-sm font-semibold text-ink-700">Vendor compounding leaderboard</h3>
      <div className="overflow-x-auto" data-voice-target="leaderboard">
        <DataTable caption="Actual versus projected organic orders by vendor" textCols={2} head={["#", "Vendor", "Actual orders", "Projected orders", "Extra organic orders", "Lift"]}
          rows={rows.map((v, i) => [i + 1, v.name, v.growth_inputs.base_orders, v.sim.projected_orders.toFixed(2), `+${v.sim.organic_orders.toFixed(2)}`, `+${v.sim.lift_pct.toFixed(2)}%`])} />
      </div>
    </Section>
  );
}

function FeedbackSection({ d }: { d: AnalyticsDashboard }) {
  const f = d.feedback;
  const pie = [
    { name: "Positive (4–5★)", value: f.sentiment.positive, color: C.pos },
    { name: "Neutral (3★)", value: f.sentiment.neutral, color: C.neu },
    { name: "Negative (1–2★)", value: f.sentiment.negative, color: C.neg },
  ];
  const total = f.reviews || 1;
  return (
    <Section title="Feedback & sentiment" icon={<Star className="h-5 w-5" />} target="sentiment"
      subtitle={<>{f.reviews} verified reviews · avg {f.avg_rating?.toFixed(2) ?? "—"}★ · UGC attach rate {pctText(f.ugc_attach_rate_pct)}</>}>
      <ChartOrTable label="Donut chart of review sentiment" height={220} table={
        <DataTable caption="Sentiment distribution" head={["Sentiment", "Reviews", "Share"]} rows={pie.map((p) => [p.name, p.value, `${Math.round((p.value / total) * 100)}%`])} />
      } chart={
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={pie} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="85%" paddingAngle={2} stroke="#fffdf8" strokeWidth={2} isAnimationActive={false}
              label={({ value }) => (value ? `${Math.round((Number(value) / total) * 100)}%` : "")} labelLine={false}>
              {pie.map((p) => <Cell key={p.name} fill={p.color} />)}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} />
            <Legend verticalAlign="middle" align="right" layout="vertical" iconType="circle" wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: "#3a423e" }}>{v}</span>} />
          </PieChart>
        </ResponsiveContainer>
      } />
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <ProductList title="Top rated" items={f.top_rated} empty="No products rated 4★+ yet." />
        <ProductList title="At risk" items={f.at_risk} empty="No products below 3.5★ — nice." risk />
      </div>
    </Section>
  );
}

function ProductList({ title, items, empty, risk = false }: { title: string; items: AnalyticsDashboard["feedback"]["top_rated"]; empty: string; risk?: boolean }) {
  return (
    <div>
      <h3 className={`text-sm font-semibold ${risk ? "text-red-700" : "text-brand-800"}`}>{title}</h3>
      {items.length === 0 ? <p className="mt-1 text-sm muted">{empty}</p> : (
        <ul className="mt-1 space-y-1.5 text-sm">
          {items.map((p) => (
            <li key={p.product_id} className="flex items-center gap-2">
              <Link to={`/product/${p.product_id}`} className="min-w-0 flex-1 truncate hover:underline">{p.name}</Link>
              <span className="tabular-nums font-semibold">{p.avg_rating.toFixed(1)}★</span>
              <span className="w-8 text-right text-xs muted tabular-nums">({p.reviews})</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CommunitySection({ d }: { d: AnalyticsDashboard }) {
  const c = d.community;
  const v = d.voice;
  const item = (label: string, value: ReactNode, hint: ReactNode) => (
    <div className="rounded-xl bg-cream-100 p-3"><div className="text-xs muted">{label}</div><div className="text-xl font-bold tabular-nums">{value}</div><div className="text-[11px] muted">{hint}</div></div>
  );
  return (
    <Section title="Customer & community" icon={<Users className="h-5 w-5" />} target="community" subtitle="Whole locality, selected range">
      <div className="grid grid-cols-2 gap-3">
        {item("Community size", <Num v={c.community_size} f={int} />, `${c.customers} customers`)}
        {item("Active members", <Num v={c.active_logged_in} f={int} />, "signed in during range")}
        {item("Transacting members", <Num v={c.transacting_members} f={int} />, "placed an order")}
        {item("Proof opt-in", <Num v={c.proof_opt_in_rate_pct} f={pct1} />, "buyers sharing to feed")}
        {item("Name in proof", <Num v={c.name_in_proof_opt_in_rate_pct} f={pct1} />, "buyers showing first name")}
        {item("Notification CTR", <Num v={c.notification_ctr_pct} f={pct1} />, `${c.notification_clicks} clicks / ${c.notification_reads} views`)}
        {item("Voice adoption", <Num v={v.adoption_rate_pct} f={pct1} />, `${v.users} members · ${v.commands} commands`)}
        {item("Order-as-ad alerts", <Num v={c.notifications} f={int} />, <span className="inline-flex items-center gap-1"><Bell className="h-3 w-3" aria-hidden /> sent to Sector 2</span>)}
      </div>
    </Section>
  );
}

function VendorSection({ d }: { d: AnalyticsDashboard }) {
  const a = d.ad_spend;
  const narrow = useNarrow();
  const chart = d.vendor_rows.map((v) => ({ name: v.name, Revenue: v.revenue_inr, "Traditional ad spend": v.traditional_ad_spend_inr }));
  return (
    <Section title="Vendor sales & ad spend" icon={<Megaphone className="h-5 w-5" />} target="ad-spend"
      subtitle={<>Paid ad spend on Vipani: <b>₹0</b> · Est. ad spend saved {formatInr(a.estimated_saved_inr)} · Traditional equivalent {formatInr(a.traditional_inr)}</>}>
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Kpi i={0} label="Zero-ad-waste efficiency" icon={<Sparkles className="h-4 w-4" />} value="∞" hint="revenue ÷ ₹0 paid ad spend" />
        <Kpi i={1} label="Revenue ÷ traditional spend" icon={<IndianRupee className="h-4 w-4" />} value={<Num v={a.efficiency_ratio} f={(n) => `${n.toFixed(2)}×`} />} hint="if these orders were bought with paid ads" />
        <Kpi i={2} label="Est. ad spend saved" icon={<Megaphone className="h-4 w-4" />} value={<Num v={a.estimated_saved_inr} f={inrLike(a.estimated_saved_inr)} />} hint={`organic impressions at ₹${d.assumptions.cpm_inr} CPM`} />
      </div>
      <ChartOrTable label="Grouped bar chart of vendor revenue and traditional ad spend equivalent" height={280} table={
        <VendorTable d={d} />
      } chart={
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chart} margin={{ left: 4, right: 8, top: 8, bottom: 0 }} barGap={2} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke={C.grid} />
            <XAxis dataKey="name" tick={axisTick} tickLine={false} axisLine={false} interval={0} tickFormatter={(s: string) => (s.length > 14 ? `${s.slice(0, 13)}…` : s)}
              {...(narrow ? { angle: -35, textAnchor: "end", height: 78 } : {})} />
            <YAxis tick={axisTick} tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => `₹${v >= 1000 ? `${Math.round(v / 100) / 10}k` : v}`} />
            <Tooltip cursor={{ fill: "#f3ebdd" }} contentStyle={tooltipStyle} formatter={(v, n) => [formatInr(Number(v)), n]} />
            <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: "#3a423e" }}>{v}</span>} />
            <Bar dataKey="Revenue" fill={C.brand} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            <Bar dataKey="Traditional ad spend" fill={C.second} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      } />
      <h3 className="mb-2 mt-6 text-sm font-semibold text-ink-700">Vendor revenue breakdown</h3>
      <div className="overflow-x-auto"><VendorTable d={d} /></div>
    </Section>
  );
}

function VendorTable({ d }: { d: AnalyticsDashboard }) {
  return (
    <DataTable caption="Vendor revenue and ad spend" head={["Vendor", "Orders", "Revenue", "Growth", "Impressions", "Est. saved", "Traditional", "Paid", "Rev ÷ trad."]}
      rows={d.vendor_rows.map((v) => [
        v.name, v.orders, formatInr(v.revenue_inr), <Delta key="g" value={v.revenue_growth_pct} none="—" />, v.qualified_impressions,
        formatInr(v.estimated_ad_spend_saved_inr), formatInr(v.traditional_ad_spend_inr), "₹0", v.efficiency_ratio === null ? "—" : `${v.efficiency_ratio.toFixed(2)}×`,
      ])} />
  );
}
