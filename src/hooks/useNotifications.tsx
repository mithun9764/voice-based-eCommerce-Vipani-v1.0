/**
 * Live locality order-as-ad notifications for signed-in customers.
 *
 * Polls GET /api/notifications every 15 s (and immediately after any data change or when the
 * tab becomes visible again). Notifications that arrive after the first load surface as
 * toasts. Views and clicks are written back to the server for the admin notification CTR.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import type { NotificationView } from "../types";
import { api } from "../utils/api";
import { useAuth } from "./useAuth";

const POLL_MS = 15_000;
const MAX_TOASTS = 3;

interface NotificationState {
  enabled: boolean;
  items: NotificationView[];
  unread: number;
  toasts: NotificationView[];
  refresh: () => Promise<void>;
  markRead: (ids: string[] | "all") => Promise<void>;
  open: (n: NotificationView) => Promise<void>;
  dismissToast: (id: string) => void;
}

const Ctx = createContext<NotificationState>({
  enabled: false, items: [], unread: 0, toasts: [],
  refresh: async () => {}, markRead: async () => {}, open: async () => {}, dismissToast: () => {},
});

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const nav = useNavigate();
  const enabled = Boolean(user && user.role === "customer" && user.onboarding_complete);
  const [items, setItems] = useState<NotificationView[]>([]);
  const [unread, setUnread] = useState(0);
  const [toasts, setToasts] = useState<NotificationView[]>([]);
  const known = useRef<Set<string> | null>(null);
  const inflight = useRef(false);

  const refresh = useCallback(async () => {
    if (!enabled || inflight.current) return;
    inflight.current = true;
    try {
      const r = await api<{ items: NotificationView[]; unread: number }>("/notifications?limit=30");
      setItems(r.items);
      setUnread(r.unread);
      if (known.current) {
        const fresh = r.items.filter((n) => !known.current!.has(n.id) && !n.read);
        if (fresh.length) setToasts((t) => [...fresh.slice(0, MAX_TOASTS), ...t].slice(0, MAX_TOASTS));
      }
      known.current = new Set(r.items.map((n) => n.id));
    } catch {
      /* offline or signed out: keep the last state, try again on the next tick */
    } finally {
      inflight.current = false;
    }
  }, [enabled]);

  useEffect(() => {
    known.current = null;
    setItems([]); setUnread(0); setToasts([]);
    if (!enabled) return;
    void refresh();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, POLL_MS);
    const onChange = () => void refresh();
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("vipani:data-changed", onChange);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("vipani:data-changed", onChange);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, refresh, user?.id]);

  const markRead = useCallback(async (ids: string[] | "all") => {
    if (!enabled) return;
    const set = ids === "all" ? null : new Set(ids);
    setItems((xs) => xs.map((n) => (!set || set.has(n.id) ? { ...n, read: true } : n)));
    setUnread((u) => (set ? Math.max(0, u - items.filter((n) => set.has(n.id) && !n.read).length) : 0));
    try { await api("/notifications/read", { body: { ids } }); } catch { /* next poll reconciles */ }
  }, [enabled, items]);

  const dismissToast = useCallback((id: string) => {
    setToasts((t) => t.filter((n) => n.id !== id));
    void markRead([id]);
  }, [markRead]);

  const open = useCallback(async (n: NotificationView) => {
    setToasts((t) => t.filter((x) => x.id !== n.id));
    setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, read: true, clicked: true } : x)));
    if (!n.read) setUnread((u) => Math.max(0, u - 1));
    try { await api(`/notifications/${encodeURIComponent(n.id)}/click`, { method: "POST" }); } catch { /* still navigate */ }
    nav(`/product/${n.product_id}`);
  }, [nav]);

  const value = useMemo(() => ({ enabled, items, unread, toasts, refresh, markRead, open, dismissToast }), [enabled, items, unread, toasts, refresh, markRead, open, dismissToast]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useNotifications = () => useContext(Ctx);
