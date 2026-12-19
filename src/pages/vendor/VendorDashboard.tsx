import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, Clock, Eye, EyeOff, IndianRupee, Megaphone, MessageSquare, Package, Pencil, Plus, ShoppingCart, Star, TrendingUp, XCircle } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAuth } from "../../hooks/useAuth";
import { useApi } from "../../hooks/useAsync";
import { useToast } from "../../hooks/useToast";
import { api, ApiError, timeAgo } from "../../utils/api";
import { CATEGORIES, formatInr } from "../../utils/catalog";
import type { OrderView, Product, ProductCardView, ReviewView, Vendor } from "../../types";
import { DashboardLayout } from "../../components/layout";
import { DemoNote, EmptyState, ErrorState, Field, Img, Modal, Spinner, StatTile, Stars, Tabs, Toggle } from "../../components/ui";
import { ShopForm, shopFromVendor, MediaPicker } from "../../components/forms";
import { LocalPulse, type Pulse } from "../customer/Trending";

interface Analytics {
  vendor: Vendor;
  cpm_inr: number;
  totals: {
    revenue_inr: number; orders: number; units: number; cancelled_or_refunded: number; distinct_customers: number; products: number; low_stock: number;
    organic_impressions: number; estimated_ad_value_inr: number; live_cards: number; avg_rating: number | null; review_count: number;
  };
  daily: Array<{ day: string; revenue_inr: number; orders: number; units: number }>;
  products: Array<{
    product_id: string; name: string; image_url: string | null; stock: number; price_inr: number; is_visible: boolean; allow_auto_ads: boolean;
    orders: number; units: number; revenue_inr: number; consenting_buyers_7d: number; proof_threshold: number;
    card_status: "none" | "live" | "blocked" | "below_threshold" | "paused"; qualified_impressions: number; estimated_value_inr: number; trending_rank: number | null; avg_rating: number | null;
  }>;
  feedback: Array<ReviewView & { product_name: string }>;
}
type Tab = "overview" | "products" | "orders" | "feedback" | "shop";
const TABS: Tab[] = ["overview", "products", "orders", "feedback", "shop"];

export default function VendorDashboard() {
  const { vendor, refresh } = useAuth();
  // The tab lives in the URL so voice commands ("open my products") can switch it.
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.includes(params.get("tab") as Tab) ? (params.get("tab") as Tab) : "overview";
  const setTab = (t: Tab) => setParams(t === "overview" ? {} : { tab: t }, { replace: true });

  if (!vendor) return <DashboardLayout title="Vendor dashboard"><EmptyState title="No shop registered" body="Register your shop to start selling." action={<Link to="/onboarding" className="btn btn-primary">Register shop</Link>} /></DashboardLayout>;
  if (vendor.approval_status !== "approved") return <PendingView vendor={vendor} onRefresh={refresh} />;

  return (
    <DashboardLayout title={vendor.name} subtitle={<span className="flex items-center gap-2">{vendor.category} · <span className="badge bg-brand-50 text-brand-800">Approved</span></span>}
      nav={<Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: "overview", label: "Overview" }, { id: "products", label: "Products" }, { id: "orders", label: "Orders" }, { id: "feedback", label: "Feedback" }, { id: "shop", label: "Shop profile" }]} />}>
      {tab === "overview" && <Overview />}
      {tab === "products" && <Products />}
      {tab === "orders" && <Orders />}
      {tab === "feedback" && <Feedback />}
      {tab === "shop" && <ShopProfile vendor={vendor} onSaved={refresh} />}
    </DashboardLayout>
  );
}

function PendingView({ vendor, onRefresh }: { vendor: Vendor; onRefresh: () => Promise<void> }) {
  const [edit, setEdit] = useState(false);
  const rejected = vendor.approval_status === "rejected";
  return (
    <DashboardLayout title={vendor.name} subtitle="Shop registration">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className={`card p-6 ${rejected ? "border-red-200 bg-red-50" : "border-saffron-500/30 bg-saffron-100"}`}>
          <div className="flex items-start gap-3">
            {rejected ? <XCircle className="h-6 w-6 shrink-0 text-red-700" /> : <Clock className="h-6 w-6 shrink-0 text-saffron-700" />}
            <div>
              <h2 className="text-lg font-bold">{rejected ? "Registration needs changes" : "Waiting for admin approval"}</h2>
              <p className="mt-1 text-sm text-ink-700">{rejected
                ? <>Reason: <strong>{vendor.rejection_reason}</strong>. Update your details below to resubmit.</>
                : "An admin is reviewing your shop. You can publish products once it is approved."}</p>
              <button className="btn btn-secondary btn-sm mt-3" onClick={() => void onRefresh()}>Check status</button>
            </div>
          </div>
        </div>
        {(edit || rejected) ? <ShopProfile vendor={vendor} onSaved={async () => { setEdit(false); await onRefresh(); }} /> :
          <button className="btn btn-secondary" onClick={() => setEdit(true)}><Pencil className="h-4 w-4" /> Edit registration details</button>}
      </div>
    </DashboardLayout>
  );
}

function Overview() {
  const { data, error, reload } = useApi<Analytics>("/vendor/analytics");
  const pulse = useApi<Pulse>("/vendor/demand");
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Spinner />;
  const t = data.totals;
  const chart = data.daily.map((d) => ({ ...d, label: new Date(d.day + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" }) }));
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Revenue (demo)" value={formatInr(t.revenue_inr)} hint={`${t.orders} completed orders · ${t.units} units`} icon={<IndianRupee className="h-4 w-4" />} />
        <StatTile label="Customers" value={t.distinct_customers} hint={`${t.cancelled_or_refunded} cancelled/refunded`} icon={<ShoppingCart className="h-4 w-4" />} />
        <StatTile label="Organic impressions" value={t.organic_impressions.toLocaleString("en-IN")} hint={`${t.live_cards} live community card${t.live_cards === 1 ? "" : "s"}`} icon={<Megaphone className="h-4 w-4" />} />
        <div data-voice-target="ad-value" className="grid"><StatTile label="Estimated ad value" value={formatInr(t.estimated_ad_value_inr)} hint={`At an assumed ₹${data.cpm_inr} CPM (illustrative)`} icon={<TrendingUp className="h-4 w-4" />} /></div>
      </div>
      <DemoNote>Estimated advertising value = qualified organic impressions × assumed ₹{data.cpm_inr} CPM ÷ 1,000. It's an illustrative estimate of the exposure your organic cards received, not proven savings. A qualified impression is one signed-in customer seeing a card, counted once per day.</DemoNote>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="card p-4">
          <h3 className="text-sm font-bold">Daily revenue (₹)</h3>
          <p className="mb-2 text-xs muted">Last 14 days · completed demo orders</p>
          <div className="h-60" role="img" aria-label="Daily revenue bar chart for the last 14 days">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} margin={{ left: 0, right: 8, top: 8, bottom: 0 }} barCategoryGap={4}>
                <CartesianGrid vertical={false} stroke="#e8dcc8" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#66706b" }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 10, fill: "#66706b" }} axisLine={false} tickLine={false} width={48} tickFormatter={(v) => `₹${v}`} />
                <Tooltip cursor={{ fill: "#f3ebdd" }} contentStyle={{ borderRadius: 12, border: "1px solid #e8dcc8", fontSize: 12 }}
                  formatter={(v, _n, item) => [`${formatInr(Number(v))} · ${(item.payload as { orders: number }).orders} orders`, "Revenue"]} />
                <Bar dataKey="revenue_inr" fill="#047857" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card p-4">
          <h3 className="text-sm font-bold">Community proof cards</h3>
          <p className="mb-3 text-xs muted">A card goes live once {data.products[0]?.proof_threshold ?? 3} distinct neighbours opt in within 7 days</p>
          <ul className="space-y-2.5">
            {data.products.filter((p) => p.card_status !== "none" || p.consenting_buyers_7d > 0).map((p) => (
              <li key={p.product_id} className="flex items-center gap-3 text-sm">
                <Img src={p.image_url} alt="" className="h-9 w-9 rounded-lg" />
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{p.name}</span>
                  <span className="text-xs muted">{p.consenting_buyers_7d}/{p.proof_threshold} buyers · {p.qualified_impressions} impressions · {formatInr(p.estimated_value_inr)}</span></span>
                <CardBadge s={p.card_status} />
              </li>
            ))}
            {!data.products.some((p) => p.card_status !== "none" || p.consenting_buyers_7d > 0) && <li className="text-sm muted">No opted-in purchases this week yet.</li>}
          </ul>
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="p-4 text-left text-sm font-bold">Product performance</caption>
          <thead className="border-y border-cream-200 bg-cream-100 text-left text-xs uppercase tracking-wide text-ink-500">
            <tr><th className="px-4 py-2">Product</th><th className="px-2">Trending rank</th><th className="px-2 text-right">Orders</th><th className="px-2 text-right">Revenue</th><th className="px-2 text-right">Stock</th><th className="px-2">Rating</th><th className="px-4">Card</th></tr>
          </thead>
          <tbody className="divide-y divide-cream-200">
            {data.products.map((p) => (
              <tr key={p.product_id}>
                <td className="px-4 py-2.5 font-semibold">{p.name}</td>
                <td className="px-2">{p.trending_rank ? `#${p.trending_rank} in Sector 2` : <span className="muted">–</span>}</td>
                <td className="px-2 text-right tabular-nums">{p.orders}</td>
                <td className="px-2 text-right tabular-nums">{formatInr(p.revenue_inr)}</td>
                <td className={`px-2 text-right tabular-nums ${p.stock <= 5 ? "font-bold text-saffron-700" : ""}`}>{p.stock}</td>
                <td className="px-2"><Stars value={p.avg_rating} /></td>
                <td className="px-4"><CardBadge s={p.card_status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <LocalPulse pulse={pulse.data} title="Demand Radar: what Sector 2 is buying" />
    </div>
  );
}

function CardBadge({ s }: { s: Analytics["products"][number]["card_status"] }) {
  const map = {
    live: ["Live", "bg-brand-50 text-brand-800"], below_threshold: ["Below threshold", "bg-cream-200 text-ink-500"],
    blocked: ["Blocked by admin", "bg-red-50 text-red-800"], paused: ["Paused (ads off)", "bg-saffron-100 text-saffron-700"], none: ["No card", "bg-cream-200 text-ink-500"],
  } as const;
  return <span className={`badge whitespace-nowrap ${map[s][1]}`}>{map[s][0]}</span>;
}

type EditableProduct = Partial<Product> & { tagsText?: string; useCasesText?: string };

function Products() {
  const { data, error, reload } = useApi<ProductCardView[]>("/vendor/products");
  const { vendor, refresh } = useAuth();
  const toast = useToast();
  const [editing, setEditing] = useState<EditableProduct | null>(null);
  const [stockEdits, setStockEdits] = useState<Record<string, string>>({});

  const patch = async (id: string, body: unknown, msg: string) => {
    try { await api(`/products/${id}`, { method: "PATCH", body }); toast(msg); await reload(); }
    catch (e) { toast((e as ApiError).message, "error"); }
  };
  const saveStock = async (id: string) => {
    try { await api(`/products/${id}/stock`, { method: "PATCH", body: { stock: Number(stockEdits[id]) } }); toast("Stock updated"); setStockEdits((s) => { const n = { ...s }; delete n[id]; return n; }); await reload(); }
    catch (e) { toast((e as ApiError).message, "error"); }
  };

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Spinner />;
  return (
    <div className="space-y-4">
      <div data-voice-target="auto-ads" className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="max-w-xl"><Toggle label="Automatic community cards" description="When 3 or more neighbours opt in to count their purchases, Vipani shows an anonymous “neighbours bought this” card in the community feed. Turn off to pause every card for your shop."
          checked={vendor!.auto_ads_enabled} onChange={async (v) => { try { await api("/vendor/ads", { method: "PATCH", body: { enabled: v } }); await refresh(); toast(v ? "Community cards enabled" : "Community cards paused"); } catch (e) { toast((e as ApiError).message, "error"); } }} /></div>
        <button className="btn btn-primary" onClick={() => setEditing({ category: vendor!.category, allow_auto_ads: true, is_visible: true, stock: 10 })}><Plus className="h-4 w-4" /> Add product</button>
      </div>
      {data.length === 0 ? <EmptyState icon={<Package className="h-6 w-6" />} title="No products yet" body="Add your first product to appear in the Sector 2 catalogue." /> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-cream-200 bg-cream-100 text-left text-xs uppercase tracking-wide text-ink-500">
              <tr><th className="px-4 py-2">Product</th><th className="px-2 text-right">Price</th><th className="px-2">Stock</th><th className="px-2">Community card</th><th className="px-2">Visible</th><th className="px-4" /></tr>
            </thead>
            <tbody className="divide-y divide-cream-200">
              {data.map((p) => (
                <tr key={p.id} data-voice-target={`vproduct-${p.id}`} className={p.is_visible ? "" : "opacity-60"}>
                  <td className="px-4 py-2.5"><div className="flex items-center gap-3"><Img src={p.image_url} alt="" className="h-10 w-10 rounded-lg" /><div><p className="font-semibold">{p.name}</p><p className="text-xs muted">{p.category} · {p.unit}</p></div></div></td>
                  <td className="px-2 text-right tabular-nums">{formatInr(p.price_inr)}</td>
                  <td className="px-2">
                    <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); void saveStock(p.id); }}>
                      <input aria-label={`Stock for ${p.name}`} type="number" min={0} className={`input !w-20 !py-1.5 ${p.stock <= 5 ? "!border-saffron-500" : ""}`} value={stockEdits[p.id] ?? String(p.stock)} onChange={(e) => setStockEdits({ ...stockEdits, [p.id]: e.target.value })} />
                      {stockEdits[p.id] !== undefined && stockEdits[p.id] !== String(p.stock) && <button className="btn btn-primary btn-sm">Save</button>}
                      {p.stock <= 5 && stockEdits[p.id] === undefined && <AlertTriangle className="h-4 w-4 text-saffron-700" aria-label="Low stock" />}
                    </form>
                  </td>
                  <td className="px-2"><button role="switch" aria-checked={p.allow_auto_ads} aria-label={`Community card for ${p.name}`} onClick={() => patch(p.id, { allow_auto_ads: !p.allow_auto_ads }, p.allow_auto_ads ? "Card turned off for this product" : "Card turned on for this product")}
                    className={`relative h-6 w-11 rounded-full transition ${p.allow_auto_ads ? "bg-brand-700" : "bg-cream-300"}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${p.allow_auto_ads ? "left-[22px]" : "left-0.5"}`} /></button></td>
                  <td className="px-2"><button className="btn btn-ghost btn-sm" onClick={() => patch(p.id, { is_visible: !p.is_visible }, p.is_visible ? "Product hidden" : "Product published")}>{p.is_visible ? <><Eye className="h-3.5 w-3.5" /> Live</> : <><EyeOff className="h-3.5 w-3.5" /> Hidden</>}</button></td>
                  <td className="px-4 text-right"><button className="btn btn-secondary btn-sm" onClick={() => setEditing({ ...p, tagsText: p.tags.join(", "), useCasesText: p.use_cases.join(", ") })}><Pencil className="h-3.5 w-3.5" /> Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <ProductModal initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void reload(); }} />}
    </div>
  );
}

function ProductModal({ initial, onClose, onSaved }: { initial: EditableProduct; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [p, setP] = useState<EditableProduct>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof EditableProduct, v: unknown) => setP({ ...p, [k]: v });
  const list = (s?: string) => (s ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const body = {
      name: p.name, description: p.description ?? "", category: p.category, price_inr: Number(p.price_inr), mrp_inr: p.mrp_inr ? Number(p.mrp_inr) : Number(p.price_inr),
      stock: Number(p.stock ?? 0), unit: p.unit ?? "", image_url: p.image_url ?? null, tags: list(p.tagsText), use_cases: list(p.useCasesText),
      allow_auto_ads: p.allow_auto_ads ?? true, is_visible: p.is_visible ?? true,
    };
    try {
      if (p.id) await api(`/products/${p.id}`, { method: "PATCH", body });
      else await api("/products", { body });
      toast(p.id ? "Product updated" : "Product published");
      onSaved();
    } catch (x) { setErr((x as ApiError).message); } finally { setBusy(false); }
  };
  return (
    <Modal open wide onClose={onClose} title={p.id ? "Edit product" : "Add product"} footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" form="product-form" disabled={busy}>{busy ? "Saving…" : p.id ? "Save changes" : "Publish product"}</button>
    </>}>
      <form id="product-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Name"><input className="input" required minLength={3} maxLength={80} value={p.name ?? ""} onChange={(e) => set("name", e.target.value)} /></Field></div>
        <Field label="Category"><select className="input" value={p.category} onChange={(e) => set("category", e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Unit / pack size"><input className="input" placeholder="e.g. 1 L, 1 pair" value={p.unit ?? ""} onChange={(e) => set("unit", e.target.value)} /></Field>
        <Field label="Selling price (₹, whole rupees)"><input className="input" type="number" min={1} step={1} required value={p.price_inr ?? ""} onChange={(e) => set("price_inr", e.target.value)} /></Field>
        <Field label="MRP (₹)" hint="Optional; must be ≥ price"><input className="input" type="number" min={1} step={1} value={p.mrp_inr ?? ""} onChange={(e) => set("mrp_inr", e.target.value)} /></Field>
        <Field label="Stock"><input className="input" type="number" min={0} step={1} required value={p.stock ?? 0} onChange={(e) => set("stock", e.target.value)} /></Field>
        <Field label="Tags" hint="Comma separated, e.g. monsoon, waterproof"><input className="input" value={p.tagsText ?? ""} onChange={(e) => set("tagsText", e.target.value)} /></Field>
        <div className="sm:col-span-2"><Field label="Use cases" hint="Powers “People Like Me” filters, e.g. work from home, fitness"><input className="input" value={p.useCasesText ?? ""} onChange={(e) => set("useCasesText", e.target.value)} /></Field></div>
        <div className="sm:col-span-2"><Field label="Description"><textarea className="input min-h-20" maxLength={600} value={p.description ?? ""} onChange={(e) => set("description", e.target.value)} /></Field></div>
        <div className="sm:col-span-2"><MediaPicker label="Product photo" value={p.image_url ?? null} onChange={(u) => set("image_url", u)} /></div>
        <div className="sm:col-span-2 divide-y divide-cream-200">
          <Toggle label="Allow automatic community card" description="Only from opted-in neighbour purchases, shown at 3 or more buyers" checked={p.allow_auto_ads ?? true} onChange={(v) => set("allow_auto_ads", v)} />
          <Toggle label="Visible in catalogue" checked={p.is_visible ?? true} onChange={(v) => set("is_visible", v)} />
        </div>
        {err && <p role="alert" className="sm:col-span-2 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{err}</p>}
      </form>
    </Modal>
  );
}

function Orders() {
  const { data, error, reload } = useApi<Array<OrderView & { buyer_name: string }>>("/vendor/orders");
  const toast = useToast();
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Spinner />;
  if (!data.length) return <EmptyState icon={<ShoppingCart className="h-6 w-6" />} title="No orders yet" />;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="border-b border-cream-200 bg-cream-100 text-left text-xs uppercase tracking-wide text-ink-500">
          <tr><th className="px-4 py-2">Order</th><th className="px-2">Product</th><th className="px-2">Customer</th><th className="px-2 text-right">Qty</th><th className="px-2 text-right">Total</th><th className="px-2">Channel</th><th className="px-2">Status</th><th className="px-4" /></tr>
        </thead>
        <tbody className="divide-y divide-cream-200">
          {data.map((o) => (
            <tr key={o.id}>
              <td className="px-4 py-2.5"><span className="font-mono text-xs">{o.id}</span><br /><span className="text-xs muted">{timeAgo(o.created_at)}</span></td>
              <td className="px-2">{o.product?.name}</td>
              <td className="px-2">{o.buyer_name}</td>
              <td className="px-2 text-right tabular-nums">{o.qty}</td>
              <td className="px-2 text-right tabular-nums">{formatInr(o.total_inr)}</td>
              <td className="px-2 capitalize">{o.channel}</td>
              <td className="px-2"><span className={`badge ${o.status === "completed_demo" ? "bg-brand-50 text-brand-800" : "bg-cream-200 text-ink-500"}`}>{o.status === "completed_demo" ? "Completed" : o.status}</span></td>
              <td className="px-4 text-right">{o.status === "completed_demo" && (
                <button className="btn btn-ghost btn-sm text-red-700" onClick={async () => {
                  if (!confirm(`Refund ${o.id}? Stock will be restored and it stops counting toward community proof.`)) return;
                  try { await api(`/orders/${o.id}/refund`, { method: "POST" }); toast("Order refunded"); await reload(); } catch (e) { toast((e as ApiError).message, "error"); }
                }}>Refund</button>
              )}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Feedback() {
  const { data, error, reload } = useApi<Analytics>("/vendor/analytics");
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Spinner />;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Average rating" value={data.totals.avg_rating ?? "–"} icon={<Star className="h-4 w-4" />} />
        <StatTile label="Verified reviews" value={data.totals.review_count} icon={<MessageSquare className="h-4 w-4" />} />
      </div>
      {data.feedback.length === 0 ? <EmptyState title="No reviews yet" body="Only verified buyers can review your products." /> : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.feedback.map((r) => (
            <div key={r.id} className="card p-4">
              <div className="flex items-center justify-between"><span className="text-sm font-semibold">{r.product_name}</span><Stars value={r.rating} /></div>
              <p className="mt-2 text-sm text-ink-700">{r.text}</p>
              {r.follow_up && <p className="mt-2 rounded-lg bg-cream-100 p-2 text-xs"><strong>Day 30{r.is_illustrative ? " (illustrative)" : ""}:</strong> {r.follow_up.text}</p>}
              <p className="mt-2 text-xs muted">{r.author_name} · {timeAgo(r.created_at)}{r.recommends ? " · recommends" : ""}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ShopProfile({ vendor, onSaved }: { vendor: Vendor; onSaved: () => Promise<void> | void }) {
  const toast = useToast();
  const [shop, setShop] = useState(shopFromVendor(vendor));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <form className="card max-w-3xl space-y-4 p-5" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      try { await api("/vendor", { method: "PATCH", body: shop }); toast("Shop profile saved"); await onSaved(); }
      catch (x) { setErr((x as ApiError).message); } finally { setBusy(false); }
    }}>
      <ShopForm value={shop} onChange={setShop} />
      {err && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{err}</p>}
      <button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : vendor.approval_status === "rejected" ? "Save & resubmit" : "Save shop profile"}</button>
    </form>
  );
}
