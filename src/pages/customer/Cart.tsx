import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CheckCircle2, Info, PartyPopper, ShieldCheck, ShoppingBag, Trash2, TrendingUp } from "lucide-react";
import { useCart } from "../../hooks/useCart";
import { useAuth } from "../../hooks/useAuth";
import { useToast } from "../../hooks/useToast";
import { api, ApiError, newIdempotencyKey } from "../../utils/api";
import { formatInr } from "../../utils/catalog";
import type { Order } from "../../types";
import { DemoNote, EmptyState, Img, Modal, QtyStepper } from "../../components/ui";

interface CheckoutResult {
  orders: Order[]; duplicate: boolean; total_inr: number;
  ad_updates: Array<{ product_id: string; buyer_count_7d: number; is_eligible: boolean; became_visible: boolean }>;
}

export default function Cart() {
  const cart = useCart();
  const { user } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const [share, setShare] = useState<boolean>(user?.privacy.share_purchases_to_feed ?? false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CheckoutResult | null>(null);
  // One key per checkout attempt: double-clicks and retries cannot create duplicate orders.
  const [idemKey, setIdemKey] = useState(newIdempotencyKey);

  if (result) return <Success result={result} shared={share} onDone={() => nav("/orders")} />;

  if (!cart.lines.length) {
    return <EmptyState icon={<ShoppingBag className="h-6 w-6" />} title="Your cart is empty" body="Discover what Sector 2 shops have today." action={<Link to="/shop" className="btn btn-primary">Browse products</Link>} />;
  }

  const canBuy = user?.role === "customer";
  const place = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api<CheckoutResult>("/orders/checkout", {
        body: { items: cart.lines.map((l) => ({ product_id: l.product_id, qty: l.qty })), share_to_feed: share, confirm: true, idempotency_key: idemKey, channel: "web" },
      });
      cart.clear();
      setConfirmOpen(false);
      setResult(r);
      setIdemKey(newIdempotencyKey());
      if (r.duplicate) toast("This order was already placed — showing the original.", "info");
    } catch (e) {
      const err = e as ApiError;
      setError(err.message);
      if (err.code === "insufficient_stock" || err.code === "unavailable") setIdemKey(newIdempotencyKey());
    } finally { setBusy(false); }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <section>
        <h1 className="mb-4 text-2xl font-extrabold md:text-3xl">Your cart</h1>
        <ul className="card divide-y divide-cream-200">
          {cart.lines.map((l) => (
            <li key={l.product_id} className="flex gap-3 p-4">
              <Link to={`/product/${l.product_id}`}><Img src={l.image_url} alt={l.name} className="h-20 w-20 rounded-xl" /></Link>
              <div className="flex min-w-0 flex-1 flex-col">
                <Link to={`/product/${l.product_id}`} className="font-semibold hover:text-brand-800">{l.name}</Link>
                <span className="text-xs muted">{l.vendor_name}</span>
                <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                  <QtyStepper value={l.qty} onChange={(n) => cart.setQty(l.product_id, n)} max={Math.max(1, Math.min(10, l.stock))} />
                  <span className="font-bold tabular-nums">{formatInr(l.price_inr * l.qty)}</span>
                </div>
              </div>
              <button aria-label={`Remove ${l.name}`} className="self-start rounded-full p-1.5 text-ink-500 hover:bg-cream-200" onClick={() => cart.remove(l.product_id)}><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      </section>

      <aside className="card h-fit space-y-4 p-5 lg:sticky lg:top-24">
        <h2 className="text-lg font-bold">Order summary</h2>
        <div className="flex justify-between text-sm"><span>Items ({cart.count})</span><span className="tabular-nums">{formatInr(cart.subtotal)}</span></div>
        <div className="flex justify-between text-sm"><span>Pickup / delivery in Sector 2</span><span className="font-semibold text-brand-700">Free</span></div>
        <div className="flex justify-between border-t border-cream-200 pt-3 text-lg font-bold"><span>Total</span><span className="tabular-nums">{formatInr(cart.subtotal)}</span></div>
        <p className="text-xs muted">Final prices and stock are confirmed by the server when you place the order.</p>

        <label className="flex cursor-pointer gap-3 rounded-2xl border border-cream-300 bg-white p-3">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-700" checked={share} onChange={(e) => setShare(e.target.checked)} />
          <span className="text-sm">
            <span className="font-semibold">Share this purchase with Sector 2</span>
            <span className="mt-0.5 block text-xs muted">Neighbours get a live alert like “A neighbour in Sector 2 just bought…”, and it adds to a “neighbours bought this” total shown once 3 or more people buy. Your first name appears only if you turned that on in Profile. You can withdraw any time.</span>
          </span>
        </label>

        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{error}</p>}
        {canBuy ? (
          <button className="btn btn-primary w-full !py-3" onClick={() => setConfirmOpen(true)}>Review &amp; place demo order</button>
        ) : user ? (
          <p className="text-sm muted">Only customer accounts can place orders.</p>
        ) : (
          <Link to="/login" state={{ from: "/cart" }} className="btn btn-primary w-full !py-3">Sign in to check out</Link>
        )}
        <DemoNote>Demo checkout: the order is recorded as a completed purchase, but no payment is collected.</DemoNote>
      </aside>

      <Modal open={confirmOpen} onClose={() => !busy && setConfirmOpen(false)} title="Confirm your order" footer={<>
        <button className="btn btn-secondary" disabled={busy} onClick={() => setConfirmOpen(false)}>Go back</button>
        <button className="btn btn-primary" disabled={busy} onClick={place}>{busy ? "Placing…" : `Confirm · ${formatInr(cart.subtotal)}`}</button>
      </>}>
        <ul className="space-y-2 text-sm">
          {cart.lines.map((l) => <li key={l.product_id} className="flex justify-between gap-3"><span>{l.qty} × {l.name}</span><span className="tabular-nums">{formatInr(l.qty * l.price_inr)}</span></li>)}
        </ul>
        <p className="mt-3 flex items-center gap-2 text-sm">
          {share ? <><TrendingUp className="h-4 w-4 text-brand-700" /> Shared with Sector 2 (live alert + trends)</> : <><ShieldCheck className="h-4 w-4 text-ink-500" /> Kept private: no alert, not counted in trends</>}
        </p>
        {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{error}</p>}
      </Modal>
    </div>
  );
}

function Success({ result, shared, onDone }: { result: CheckoutResult; shared: boolean; onDone: () => void }) {
  const revealed = result.ad_updates.filter((a) => a.became_visible);
  return (
    <div className="mx-auto max-w-lg space-y-4 text-center">
      <div className="card p-8">
        <CheckCircle2 className="mx-auto h-14 w-14 text-brand-700" />
        <h1 className="mt-3 text-2xl font-extrabold">Order confirmed</h1>
        <p className="mt-1 text-sm muted">{result.orders.length} item{result.orders.length > 1 ? "s" : ""} · {formatInr(result.total_inr)} · demo purchase, no payment taken</p>
        <ul className="mt-4 space-y-1 text-left text-xs muted">{result.orders.map((o) => <li key={o.id} className="font-mono">{o.id}</li>)}</ul>
      </div>
      {revealed.length > 0 && (
        <div className="card border-brand-200 bg-brand-50 p-5 text-left">
          <p className="flex items-center gap-2 font-bold text-brand-900"><PartyPopper className="h-5 w-5" /> You just helped a local shop get discovered</p>
          <p className="mt-1 text-sm text-brand-900">Your purchase brought a product to {revealed[0].buyer_count_7d} neighbours this week, so it now appears as a trending card in the community feed.</p>
          <Link to="/community?filter=ads" className="btn btn-primary btn-sm mt-3">See it in the feed</Link>
        </div>
      )}
      {shared && revealed.length === 0 && (
        <p className="flex items-center justify-center gap-2 text-xs muted"><Info className="h-3.5 w-3.5" /> Your purchase was shared with Sector 2 neighbours and counted toward trends.</p>
      )}
      <div className="flex justify-center gap-2">
        <button className="btn btn-primary" onClick={onDone}>View my orders</button>
        <Link to="/shop" className="btn btn-secondary">Keep shopping</Link>
      </div>
    </div>
  );
}
