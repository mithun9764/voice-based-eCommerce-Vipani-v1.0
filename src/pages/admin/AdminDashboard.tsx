import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useNavigate } from "react-router-dom";
import { Ban, Check, CheckCircle2, Eye, EyeOff, Megaphone, MessageSquare, Package, RefreshCcw, RotateCcw, ShoppingCart, Store, Users, X } from "lucide-react";
import { useApi } from "../../hooks/useAsync";
import { useAuth } from "../../hooks/useAuth";
import { useToast } from "../../hooks/useToast";
import { api, ApiError, timeAgo } from "../../utils/api";
import { formatInr } from "../../utils/catalog";
import type { FeedAd, ProductCardView, ReviewView, UgcPostView, Vendor, VendorSummary } from "../../types";
import { DashboardLayout } from "../../components/layout";
import { DemoNote, EmptyState, ErrorState, Field, Img, Modal, Spinner, StatTile, Stars, Tabs } from "../../components/ui";

interface Metrics {
  users: { total: number; customers: number; vendors: number; admins: number; suspended: number };
  vendors: { active: number; pending: number; rejected: number; hidden: number };
  products: { active: number; total: number; out_of_stock: number };
  orders: { completed_demo: number; cancelled: number; refunded: number; gmv_inr: number; consented: number };
  community: { posts: number; visible_posts: number; reviews: number };
  organic_ads: { total: number; live: number; blocked: number; qualified_impressions: number; estimated_value_inr: number };
  sessions: { active: number };
}
type Tab = "overview" | "approvals" | "catalogue" | "moderation" | "users" | "voice" | "reset";
const TABS: Tab[] = ["overview", "approvals", "catalogue", "moderation", "users", "voice", "reset"];

export default function AdminDashboard() {
  // The tab lives in the URL so voice commands ("open moderation") can switch it.
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.includes(params.get("tab") as Tab) ? (params.get("tab") as Tab) : "overview";
  const setTab = (t: Tab) => setParams(t === "overview" ? {} : { tab: t }, { replace: true });
  const metrics = useApi<Metrics>("/admin/metrics");
  return (
    <DashboardLayout title="Platform admin" subtitle={<>HSR Layout Sector 2 · every count below comes from saved records · <Link to="/admin/dashboard" className="font-semibold text-brand-800 underline">Open KPI dashboard →</Link></>}
      nav={<Tabs<Tab> value={tab} onChange={(t) => { setTab(t); void metrics.reload(); }} tabs={[
        { id: "overview", label: "Overview" }, { id: "approvals", label: "Vendor approvals", count: metrics.data?.vendors.pending },
        { id: "catalogue", label: "Vendors & products" }, { id: "moderation", label: "Moderation" }, { id: "users", label: "Users" }, { id: "voice", label: "Voice logs" }, { id: "reset", label: "Reset demo" },
      ]} />}>
      {tab === "overview" && (metrics.error ? <ErrorState error={metrics.error} onRetry={metrics.reload} /> : metrics.data ? <Overview m={metrics.data} /> : <Spinner />)}
      {tab === "approvals" && <Approvals onChange={metrics.reload} />}
      {tab === "catalogue" && <Catalogue />}
      {tab === "moderation" && <Moderation />}
      {tab === "users" && <UsersTab />}
      {tab === "voice" && <VoiceLogs />}
      {tab === "reset" && <Reset />}
    </DashboardLayout>
  );
}

function Overview({ m }: { m: Metrics }) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Registered users" value={m.users.total} hint={`${m.users.customers} customers · ${m.users.vendors} vendors · ${m.users.admins} admin`} icon={<Users className="h-4 w-4" />} />
        <StatTile label="Active vendors" value={m.vendors.active} hint={`${m.vendors.pending} pending · ${m.vendors.rejected} rejected`} icon={<Store className="h-4 w-4" />} />
        <StatTile label="Active products" value={m.products.active} hint={`${m.products.total} total · ${m.products.out_of_stock} out of stock`} icon={<Package className="h-4 w-4" />} />
        <StatTile label="Completed demo purchases" value={m.orders.completed_demo} hint={`${formatInr(m.orders.gmv_inr)} demo GMV · ${m.orders.cancelled + m.orders.refunded} reversed`} icon={<ShoppingCart className="h-4 w-4" />} />
        <StatTile label="Community posts" value={m.community.posts} hint={`${m.community.visible_posts} visible · ${m.community.reviews} verified reviews`} icon={<MessageSquare className="h-4 w-4" />} />
        <StatTile label="Organic purchase ads" value={m.organic_ads.live} hint={`${m.organic_ads.total} cards · ${m.organic_ads.blocked} blocked`} icon={<Megaphone className="h-4 w-4" />} />
        <StatTile label="Qualified impressions" value={m.organic_ads.qualified_impressions.toLocaleString("en-IN")} hint={`${formatInr(m.organic_ads.estimated_value_inr)} estimated ad value`} />
        <StatTile label="Opted-in purchases" value={`${m.orders.completed_demo ? Math.round((m.orders.consented / m.orders.completed_demo) * 100) : 0}%`} hint={`${m.orders.consented} of ${m.orders.completed_demo} · ${m.sessions.active} active sessions`} />
      </div>
    </div>
  );
}

function Approvals({ onChange }: { onChange: () => void }) {
  const { data, error, reload } = useApi<Array<Vendor & VendorSummary & { product_count: number }>>("/admin/vendors");
  const toast = useToast();
  const [rejecting, setRejecting] = useState<Vendor | null>(null);
  const [reason, setReason] = useState("");
  const act = async (path: string, body: unknown, msg: string) => {
    try { await api(path, { body }); toast(msg); await reload(); onChange(); } catch (e) { toast((e as ApiError).message, "error"); }
  };
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Spinner />;
  const queue = data.filter((v) => v.approval_status !== "approved");
  return (
    <div className="space-y-3">
      {queue.length === 0 ? <EmptyState icon={<CheckCircle2 className="h-6 w-6" />} title="Approval queue is empty" body="New vendor registrations will appear here." /> : queue.map((v) => (
        <div key={v.id} className="card grid gap-4 p-4 md:grid-cols-[auto_1fr_auto]">
          <Img src={v.image_url} alt="" className="h-20 w-20 rounded-xl" label={v.name} />
          <div>
            <div className="flex flex-wrap items-center gap-2"><h3 className="font-bold">{v.name}</h3>
              <span className={`badge ${v.approval_status === "pending" ? "bg-saffron-100 text-saffron-700" : "bg-red-50 text-red-800"}`}>{v.approval_status}</span>{v.is_demo && <span className="badge bg-cream-200 text-ink-500">demo</span>}</div>
            <p className="text-sm text-ink-700">{v.category} · {v.address}</p>
            <p className="text-xs muted">{v.contact_phone} · {v.contact_email} · {v.opening_hours.open}–{v.opening_hours.close} · applied {timeAgo(v.created_at)}</p>
            {v.description && <p className="mt-1 text-sm">{v.description}</p>}
            {v.rejection_reason && <p className="mt-1 text-xs text-red-800">Rejected: {v.rejection_reason}</p>}
          </div>
          <div className="flex items-start gap-2">
            <button className="btn btn-primary btn-sm" onClick={() => act(`/admin/vendors/${v.id}/approve`, {}, `${v.name} approved`)}><Check className="h-3.5 w-3.5" /> Approve</button>
            {v.approval_status === "pending" && <button className="btn btn-secondary btn-sm" onClick={() => { setRejecting(v); setReason(""); }}><X className="h-3.5 w-3.5" /> Reject</button>}
          </div>
        </div>
      ))}
      <Modal open={Boolean(rejecting)} onClose={() => setRejecting(null)} title={`Reject ${rejecting?.name ?? ""}`} footer={<>
        <button className="btn btn-secondary" onClick={() => setRejecting(null)}>Cancel</button>
        <button className="btn btn-danger" disabled={reason.trim().length < 3} onClick={async () => { await act(`/admin/vendors/${rejecting!.id}/reject`, { reason }, "Vendor rejected"); setRejecting(null); }}>Reject</button>
      </>}>
        <Field label="Reason shown to the vendor"><textarea className="input min-h-20" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Address is outside Sector 2" /></Field>
      </Modal>
    </div>
  );
}

function Catalogue() {
  const vendors = useApi<Array<Vendor & VendorSummary & { product_count: number }>>("/admin/vendors");
  const products = useApi<ProductCardView[]>("/admin/products");
  const toast = useToast();
  const run = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); toast(msg); await Promise.all([vendors.reload(), products.reload()]); } catch (e) { toast((e as ApiError).message, "error"); } };
  if (vendors.error) return <ErrorState error={vendors.error} onRetry={vendors.reload} />;
  if (!vendors.data || !products.data) return <Spinner />;
  return (
    <div className="space-y-6">
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="p-4 text-left font-bold">Vendors</caption>
          <thead className="border-y border-cream-200 bg-cream-100 text-left text-xs uppercase text-ink-500"><tr><th className="px-4 py-2">Shop</th><th className="px-2">Status</th><th className="px-2 text-right">Products</th><th className="px-2 text-right">Est. ad value</th><th className="px-4">Visibility</th></tr></thead>
          <tbody className="divide-y divide-cream-200">
            {vendors.data.map((v) => (
              <tr key={v.id}>
                <td className="px-4 py-2.5 font-semibold">{v.name}<br /><span className="text-xs font-normal muted">{v.category}</span></td>
                <td className="px-2"><span className="badge bg-cream-200 text-ink-700">{v.approval_status}</span></td>
                <td className="px-2 text-right">{v.product_count}</td>
                <td className="px-2 text-right tabular-nums">{formatInr(v.ad_spend_saved_inr)}</td>
                <td className="px-4"><button className="btn btn-secondary btn-sm" onClick={() => run(() => api(`/admin/vendors/${v.id}/visibility`, { body: { visible: !v.is_visible } }), v.is_visible ? "Shop hidden" : "Shop visible")}>
                  {v.is_visible ? <><Eye className="h-3.5 w-3.5" /> Visible</> : <><EyeOff className="h-3.5 w-3.5" /> Hidden</>}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="p-4 text-left font-bold">Products</caption>
          <thead className="border-y border-cream-200 bg-cream-100 text-left text-xs uppercase text-ink-500"><tr><th className="px-4 py-2">Product</th><th className="px-2">Shop</th><th className="px-2 text-right">Price</th><th className="px-2 text-right">Stock</th><th className="px-4">Visibility</th></tr></thead>
          <tbody className="divide-y divide-cream-200">
            {products.data.map((p) => (
              <tr key={p.id} className={p.is_visible ? "" : "opacity-60"}>
                <td className="px-4 py-2"><div className="flex items-center gap-2"><Img src={p.image_url} alt="" className="h-8 w-8 rounded-lg" />{p.name}</div></td>
                <td className="px-2 text-xs">{p.vendor.name}</td>
                <td className="px-2 text-right tabular-nums">{formatInr(p.price_inr)}</td>
                <td className="px-2 text-right tabular-nums">{p.stock}</td>
                <td className="px-4"><button className="btn btn-secondary btn-sm" onClick={() => run(() => api(`/products/${p.id}`, { method: "PATCH", body: { is_visible: !p.is_visible } }), p.is_visible ? "Product hidden" : "Product visible")}>
                  {p.is_visible ? <><Eye className="h-3.5 w-3.5" /> Visible</> : <><EyeOff className="h-3.5 w-3.5" /> Hidden</>}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type AdRow = FeedAd & { product_name: string; vendor_name: string; displayable: boolean; impression_key_count: number };

function Moderation() {
  const ads = useApi<AdRow[]>("/admin/ads");
  const posts = useApi<UgcPostView[]>("/admin/posts");
  const reviews = useApi<Array<ReviewView & { product_name: string }>>("/admin/reviews");
  const toast = useToast();
  const [sub, setSub] = useState<"ads" | "posts" | "reviews">("ads");
  const run = async (path: string, body: unknown, msg: string, reload: () => Promise<void>) => {
    try { await api(path, { body }); toast(msg); await reload(); } catch (e) { toast((e as ApiError).message, "error"); }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={sub} onChange={setSub} tabs={[{ id: "ads", label: "Purchase ads", count: ads.data?.length }, { id: "posts", label: "Posts", count: posts.data?.length }, { id: "reviews", label: "Reviews", count: reviews.data?.length }]} />
        {sub === "ads" && <button className="btn btn-secondary btn-sm" onClick={() => run("/admin/ads/recompute", {}, "Purchase proof recomputed", ads.reload)}><RefreshCcw className="h-3.5 w-3.5" /> Recompute proof</button>}
      </div>
      {sub === "ads" && (!ads.data ? <Spinner /> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-cream-200 bg-cream-100 text-left text-xs uppercase text-ink-500"><tr><th className="px-4 py-2">Card</th><th className="px-2 text-right">Buyers (7d)</th><th className="px-2 text-right">Impressions</th><th className="px-2">State</th><th className="px-2">Updated</th><th className="px-4" /></tr></thead>
            <tbody className="divide-y divide-cream-200">
              {ads.data.map((a) => (
                <tr key={a.id} data-voice-target={`adrow-${a.id}`}>
                  <td className="px-4 py-2.5"><span className="font-semibold">{a.product_name}</span> <span className="font-mono text-xs muted">{a.id}</span><br /><span className="text-xs muted">{a.vendor_name} · {a.source_order_ids.length} source orders</span></td>
                  <td className="px-2 text-right tabular-nums">{a.buyer_count_7d}</td>
                  <td className="px-2 text-right tabular-nums">{a.qualified_impressions}</td>
                  <td className="px-2">
                    {a.moderation_status === "blocked" ? <span className="badge bg-red-50 text-red-800">Blocked</span> : a.displayable ? <span className="badge bg-brand-50 text-brand-800">Live</span> : <span className="badge bg-cream-200 text-ink-500">{a.is_eligible ? "Paused by vendor" : "Below threshold"}</span>}
                    {a.moderation_note && <p className="mt-0.5 text-xs muted">{a.moderation_note}</p>}
                  </td>
                  <td className="px-2 text-xs muted">{timeAgo(a.updated_at)}</td>
                  <td className="px-4 text-right">
                    {a.moderation_status === "active"
                      ? <button className="btn btn-ghost btn-sm text-red-700" onClick={() => { const note = prompt("Reason for blocking (optional)") ?? ""; void run(`/admin/ads/${a.id}/moderate`, { status: "blocked", note }, "Card blocked", ads.reload); }}><Ban className="h-3.5 w-3.5" /> Block</button>
                      : <button className="btn btn-secondary btn-sm" onClick={() => run(`/admin/ads/${a.id}/moderate`, { status: "active" }, "Card restored", ads.reload)}><RotateCcw className="h-3.5 w-3.5" /> Restore</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {sub === "posts" && (!posts.data ? <Spinner /> : (
        <div className="grid gap-3 md:grid-cols-2">
          {posts.data.map((p) => (
            <div key={p.id} className={`card flex gap-3 p-3 ${p.moderation_status === "hidden" ? "opacity-60" : ""}`}>
              {p.media_url && p.media_type === "photo" ? <Img src={p.media_url} alt="" className="h-20 w-20 shrink-0 rounded-xl" /> : <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-cream-200 text-xs uppercase muted">{p.media_type}</div>}
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm">{p.caption}</p>
                <p className="mt-1 text-xs muted">{p.author_name} · {timeAgo(p.created_at)} · {p.products.map((x) => x.name).join(", ")}</p>
                <button className="btn btn-secondary btn-sm mt-2" onClick={() => run(`/admin/posts/${p.id}/moderate`, { status: p.moderation_status === "visible" ? "hidden" : "visible" }, p.moderation_status === "visible" ? "Post hidden" : "Post restored", posts.reload)}>
                  {p.moderation_status === "visible" ? <><EyeOff className="h-3.5 w-3.5" /> Hide</> : <><Eye className="h-3.5 w-3.5" /> Restore</>}
                </button>
              </div>
            </div>
          ))}
        </div>
      ))}
      {sub === "reviews" && (!reviews.data ? <Spinner /> : (
        <div className="grid gap-3 md:grid-cols-2">
          {reviews.data.map((r) => (
            <div key={r.id} className={`card p-3 ${r.moderation_status === "hidden" ? "opacity-60" : ""}`}>
              <div className="flex items-center justify-between"><span className="text-sm font-semibold">{r.product_name}</span><Stars value={r.rating} /></div>
              <p className="mt-1 text-sm">{r.text}</p>
              <div className="mt-2 flex items-center justify-between"><span className="text-xs muted">{r.author_name} · {timeAgo(r.created_at)}</span>
                <button className="btn btn-secondary btn-sm" onClick={() => run(`/admin/reviews/${r.id}/moderate`, { status: r.moderation_status === "visible" ? "hidden" : "visible" }, "Review updated", reviews.reload)}>
                  {r.moderation_status === "visible" ? "Hide" : "Restore"}</button></div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function UsersTab() {
  const { data, error, reload } = useApi<Array<{ id: string; name: string; email: string; role: string | null; status: string; is_demo: boolean; created_at: string }>>("/admin/users");
  const toast = useToast();
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Spinner />;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="border-b border-cream-200 bg-cream-100 text-left text-xs uppercase text-ink-500"><tr><th className="px-4 py-2">Name</th><th className="px-2">Email</th><th className="px-2">Role</th><th className="px-2">Joined</th><th className="px-4">Status</th></tr></thead>
        <tbody className="divide-y divide-cream-200">
          {data.map((u) => (
            <tr key={u.id}>
              <td className="px-4 py-2 font-semibold">{u.name}{u.is_demo && <span className="badge ml-2 bg-cream-200 text-ink-500">demo</span>}</td>
              <td className="px-2 font-mono text-xs">{u.email}</td>
              <td className="px-2 capitalize">{u.role ?? "—"}</td>
              <td className="px-2 text-xs muted">{timeAgo(u.created_at)}</td>
              <td className="px-4">{u.role === "admin" ? <span className="badge bg-ink-900 text-white">admin</span> : (
                <button className={`btn btn-sm ${u.status === "active" ? "btn-secondary" : "btn-danger"}`} onClick={async () => {
                  try { await api(`/admin/users/${u.id}/status`, { body: { status: u.status === "active" ? "suspended" : "active" } }); toast("User updated"); await reload(); } catch (e) { toast((e as ApiError).message, "error"); }
                }}>{u.status === "active" ? "Active · suspend" : "Suspended · restore"}</button>
              )}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Reset() {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const { setMe } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  return (
    <div className="card max-w-xl space-y-4 p-5">
      <h2 className="text-lg font-bold">Reset Demo JSON</h2>
      <p className="text-sm text-ink-700">Restores every collection in <code>/json</code> from the immutable <code>/seed</code> fixtures, re-anchored to the current time. It also deletes uploaded media and <strong>signs out every session, including yours</strong>.</p>
      <DemoNote>Use this between demo runs. The same reset is available from the command line: <code>npm run reset</code>.</DemoNote>
      <Field label='Type "RESET" to confirm'><input className="input font-mono" value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <button className="btn btn-danger" disabled={text !== "RESET" || busy} onClick={async () => {
        setBusy(true);
        try {
          await api("/admin/reset", { body: { confirm: "RESET" } });
          setMe({ user: null, vendor: null });
          toast("Demo data restored. All sessions were signed out.");
          nav("/login");
        } catch (e) { toast((e as ApiError).message, "error"); setBusy(false); }
      }}><RotateCcw className="h-4 w-4" /> {busy ? "Resetting…" : "Reset all demo data"}</button>
    </div>
  );
}

interface VoiceLogRow {
  id: string; user_id: string | null; role: string; route: string; transcript: string;
  detected_intent: string; status: string; spoken_reply: string; created_at: string;
}
const STATUS_STYLE: Record<string, string> = {
  success: "bg-brand-50 text-brand-800", confirmed: "bg-brand-100 text-brand-900", needs_confirmation: "bg-saffron-100 text-saffron-700",
  cancelled: "bg-cream-200 text-ink-700", denied: "bg-red-50 text-red-800", error: "bg-red-50 text-red-800", unrecognized: "bg-cream-200 text-ink-500",
};

/** Audit trail of voice commands (transcripts are redacted on the server). */
function VoiceLogs() {
  const [status, setStatus] = useState("");
  const [role, setRole] = useState("");
  const q = new URLSearchParams({ limit: "300", ...(status ? { status } : {}), ...(role ? { role } : {}) });
  const logs = useApi<{ logs: VoiceLogRow[]; stats: { total: number; by_status: Record<string, number> } }>(`/admin/voice-logs?${q}`);
  if (logs.error) return <ErrorState error={logs.error} onRetry={logs.reload} />;
  if (!logs.data) return <Spinner />;
  const s = logs.data.stats.by_status;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Voice commands" value={logs.data.stats.total} hint="All time, capped at 1,000" />
        <StatTile label="Completed" value={(s.success ?? 0) + (s.confirmed ?? 0)} hint={`${s.confirmed ?? 0} after a spoken “yes”`} />
        <StatTile label="Denied by role" value={s.denied ?? 0} hint={`${s.cancelled ?? 0} cancelled by the speaker`} />
        <StatTile label="Not understood" value={s.unrecognized ?? 0} hint={`${s.error ?? 0} errors`} />
      </div>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Filter by status" className="input !w-auto !py-1.5 text-sm" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {Object.keys(STATUS_STYLE).map((k) => <option key={k} value={k}>{k.replace("_", " ")}</option>)}
        </select>
        <select aria-label="Filter by role" className="input !w-auto !py-1.5 text-sm" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">All roles</option>
          {["guest", "customer", "vendor", "admin"].map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <button className="btn btn-secondary btn-sm" onClick={() => void logs.reload()}><RefreshCcw className="h-3.5 w-3.5" /> Refresh</button>
      </div>
      {!logs.data.logs.length ? <EmptyState title="No voice commands yet" body="Commands spoken through the voice dock appear here." /> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[880px] text-sm">
            <thead className="border-b border-cream-200 bg-cream-100 text-left text-xs uppercase text-ink-500">
              <tr><th className="px-4 py-2">When</th><th className="px-2">Who</th><th className="px-2">Said</th><th className="px-2">Intent</th><th className="px-2">Status</th><th className="px-4">Reply</th></tr>
            </thead>
            <tbody className="divide-y divide-cream-200 align-top">
              {logs.data.logs.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs muted">{timeAgo(l.created_at)}<br /><span className="font-mono">{l.route}</span></td>
                  <td className="px-2 py-2.5 text-xs"><span className="font-semibold capitalize">{l.role}</span><br /><span className="font-mono muted">{l.user_id ?? "—"}</span></td>
                  <td className="max-w-[16rem] px-2 py-2.5">“{l.transcript}”</td>
                  <td className="px-2 py-2.5 font-mono text-xs">{l.detected_intent}</td>
                  <td className="px-2 py-2.5"><span className={`badge ${STATUS_STYLE[l.status] ?? ""}`}>{l.status.replace("_", " ")}</span></td>
                  <td className="max-w-[20rem] px-4 py-2.5 text-xs text-ink-700">{l.spoken_reply}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
