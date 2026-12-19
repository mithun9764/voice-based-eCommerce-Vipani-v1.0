import { useState } from "react";
import { Link } from "react-router-dom";
import { Camera, EyeOff, Mic, Package, PenLine, RotateCcw, XCircle } from "lucide-react";
import { useApi } from "../../hooks/useAsync";
import { useToast } from "../../hooks/useToast";
import { api, ApiError, newIdempotencyKey, timeAgo } from "../../utils/api";
import { formatInr } from "../../utils/catalog";
import type { OrderView } from "../../types";
import { EmptyState, ErrorState, Img, Modal, QtyStepper, Spinner } from "../../components/ui";

const STATUS: Record<OrderView["status"], { label: string; cls: string }> = {
  completed_demo: { label: "Completed (demo)", cls: "bg-brand-50 text-brand-800" },
  cancelled: { label: "Cancelled", cls: "bg-cream-200 text-ink-500" },
  refunded: { label: "Refunded", cls: "bg-saffron-100 text-saffron-700" },
};

export default function Orders() {
  const { data, error, reload } = useApi<OrderView[]>("/orders");
  const toast = useToast();
  const [reorder, setReorder] = useState<OrderView | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const act = async (o: OrderView, path: string, msg: string) => {
    setBusyId(o.id);
    try { await api(`/orders/${o.id}/${path}`, { method: "POST" }); toast(msg); await reload(); }
    catch (e) { toast((e as ApiError).message, "error"); }
    finally { setBusyId(null); }
  };

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Spinner label="Loading orders" />;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold md:text-3xl">Your orders</h1>
          <p className="text-sm muted">Demo purchases. No payment was collected.</p>
        </div>
        <Link to="/voice?q=reorder" className="btn btn-secondary btn-sm"><Mic className="h-3.5 w-3.5" /> “Reorder my usual”</Link>
      </div>
      {data.length === 0 ? (
        <EmptyState icon={<Package className="h-6 w-6" />} title="No orders yet" body="Your Sector 2 purchases will appear here." action={<Link to="/shop" className="btn btn-primary">Start shopping</Link>} />
      ) : (
        <ul className="space-y-3">
          {data.map((o) => {
            const active = o.status === "completed_demo";
            const recent = Date.now() - Date.parse(o.created_at) < 24 * 3600_000;
            return (
              <li key={o.id} className="card p-4">
                <div className="flex gap-3">
                  <Img src={o.product?.image_url} alt="" className="h-16 w-16 shrink-0 rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        {o.product ? <Link to={`/product/${o.product_id}`} className="font-semibold hover:text-brand-800">{o.product.name}</Link> : <span className="font-semibold">Product removed</span>}
                        <p className="text-xs muted">{o.vendor_name} · {o.qty} × {formatInr(o.unit_price_inr)} · {timeAgo(o.created_at)}{o.channel !== "web" && ` · via ${o.channel}`}</p>
                      </div>
                      <div className="text-right">
                        <span className={`badge ${STATUS[o.status].cls}`}>{STATUS[o.status].label}</span>
                        <p className="mt-1 font-bold tabular-nums">{formatInr(o.total_inr)}</p>
                      </div>
                    </div>
                    <p className="mt-1 text-xs muted">{o.share_to_feed && active ? "Shared with Sector 2 (live alert + trends)" : "Private: not counted in trends"}</p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2 border-t border-cream-200 pt-3">
                  {o.product && o.product.is_visible && <button className="btn btn-primary btn-sm" onClick={() => setReorder(o)}><RotateCcw className="h-3.5 w-3.5" /> Reorder</button>}
                  {active && !o.reviewed && <Link to={`/review/${o.id}`} className="btn btn-secondary btn-sm"><PenLine className="h-3.5 w-3.5" /> Review</Link>}
                  {active && <Link to={`/post/new?product=${o.product_id}&order=${o.id}`} className="btn btn-secondary btn-sm"><Camera className="h-3.5 w-3.5" /> Share experience</Link>}
                  {active && o.share_to_feed && (
                    <button className="btn btn-ghost btn-sm" disabled={busyId === o.id} onClick={() => act(o, "withdraw-consent", "This purchase no longer counts toward trends.")}><EyeOff className="h-3.5 w-3.5" /> Stop counting in trends</button>
                  )}
                  {active && recent && (
                    <button className="btn btn-ghost btn-sm text-red-700" disabled={busyId === o.id} onClick={() => confirm("Cancel this order? Stock will be returned to the shop.") && act(o, "cancel", "Order cancelled.")}><XCircle className="h-3.5 w-3.5" /> Cancel</button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {reorder && <ReorderModal order={reorder} onClose={() => setReorder(null)} onDone={() => { setReorder(null); void reload(); }} />}
    </div>
  );
}

export function ReorderModal({ order, onClose, onDone }: { order: OrderView; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [qty, setQty] = useState(order.qty);
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [key] = useState(newIdempotencyKey);
  const price = order.product?.price_inr ?? order.unit_price_inr;
  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      await api(`/orders/${order.id}/reorder`, { body: { qty, share_to_feed: share, confirm: true, idempotency_key: key } });
      toast("Reordered! Your new demo order is confirmed.");
      onDone();
    } catch (e) { setErr((e as ApiError).message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Confirm reorder" footer={<>
      <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
      <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? "Placing…" : `Confirm · ${formatInr(price * qty)}`}</button>
    </>}>
      <div className="flex items-center gap-3">
        <Img src={order.product?.image_url} alt="" className="h-16 w-16 rounded-xl" />
        <div className="flex-1"><p className="font-semibold">{order.product?.name}</p><p className="text-xs muted">{order.vendor_name} · {formatInr(price)} each</p></div>
        <QtyStepper value={qty} onChange={setQty} max={Math.max(1, Math.min(10, order.product?.stock ?? 1))} />
      </div>
      <label className="mt-4 flex gap-2 text-sm"><input type="checkbox" className="accent-brand-700" checked={share} onChange={(e) => setShare(e.target.checked)} /> Share this purchase with Sector 2 (live neighbour alert + trends)</label>
      {err && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{err}</p>}
    </Modal>
  );
}
