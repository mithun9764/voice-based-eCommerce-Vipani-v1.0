/**
 * Shopping cart. The cart is a pre-checkout convenience kept in the browser (per
 * user); it is NOT authoritative. Prices, stock and totals are re-validated and
 * computed on the server at checkout, and only orders are persisted (orders.json).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ProductCardView } from "../types";
import { useAuth } from "./useAuth";

export interface CartLine {
  product_id: string;
  qty: number;
  name: string;
  price_inr: number;
  image_url: string | null;
  vendor_name: string;
  stock: number;
}

interface CartCtx {
  lines: CartLine[];
  count: number;
  subtotal: number;
  add: (p: ProductCardView, qty?: number) => void;
  setQty: (productId: string, qty: number) => void;
  remove: (productId: string) => void;
  clear: () => void;
}

const Ctx = createContext<CartCtx | null>(null);
const MAX = 10;

export function CartProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const storageKey = `vipani:cart:${user?.id ?? "guest"}`;
  const [lines, setLines] = useState<CartLine[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      setLines(raw ? (JSON.parse(raw) as CartLine[]).filter((l) => l && typeof l.product_id === "string") : []);
    } catch {
      setLines([]);
    }
  }, [storageKey]);

  const persist = useCallback((next: CartLine[]) => {
    setLines(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* storage full or disabled */ }
  }, [storageKey]);

  const add = useCallback((p: ProductCardView, qty = 1) => {
    const existing = lines.find((l) => l.product_id === p.id);
    const nextQty = Math.min(MAX, Math.min(p.stock, (existing?.qty ?? 0) + qty));
    const line: CartLine = { product_id: p.id, qty: Math.max(1, nextQty), name: p.name, price_inr: p.price_inr, image_url: p.image_url, vendor_name: p.vendor.name, stock: p.stock };
    persist(existing ? lines.map((l) => (l.product_id === p.id ? line : l)) : [...lines, line]);
  }, [lines, persist]);

  const setQty = useCallback((id: string, qty: number) => {
    persist(lines.map((l) => (l.product_id === id ? { ...l, qty: Math.max(1, Math.min(MAX, Math.min(l.stock || MAX, qty))) } : l)));
  }, [lines, persist]);

  const remove = useCallback((id: string) => persist(lines.filter((l) => l.product_id !== id)), [lines, persist]);
  const clear = useCallback(() => persist([]), [persist]);

  const value = useMemo(() => ({
    lines, add, setQty, remove, clear,
    count: lines.reduce((s, l) => s + l.qty, 0),
    subtotal: lines.reduce((s, l) => s + l.qty * l.price_inr, 0),
  }), [lines, add, setQty, remove, clear]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCart outside CartProvider");
  return c;
}
