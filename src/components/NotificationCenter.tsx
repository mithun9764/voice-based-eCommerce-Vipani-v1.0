/**
 * Notification bell (header dropdown) and live toast stack for locality order-as-ad alerts.
 * Motion (Animate UI tokens, subtle): the dropdown grows from the bell on spring.pop
 * (overlay recipe), the unread badge rolls its digits and bumps when it grows (count badge),
 * toasts drop in from the top on spring.toast and leave on transition.dismiss (toast recipe).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useIsPresent } from "motion/react";
import {
  blur, ReducedMotionConfig, scale, spring, transition as motionTransition, useTempoTransition,
} from "@animate-ui/react/utils/motion";
import { CountBadge } from "./motion";
import { Link } from "react-router-dom";
import { Bell, X } from "lucide-react";
import type { NotificationView } from "../types";
import { useNotifications } from "../hooks/useNotifications";
import { formatInr, timeAgo } from "../utils/api";
import { Img } from "./ui";

export function NotificationBell() {
  const { enabled, items, unread, markRead, open } = useNotifications();
  const [show, setShow] = useState(false);
  const [ring, setRing] = useState(false);
  const prevUnread = useRef(unread);
  const ref = useRef<HTMLDivElement>(null);

  // Ring the bell when the unread count goes up.
  useEffect(() => {
    if (unread > prevUnread.current) { setRing(true); const t = window.setTimeout(() => setRing(false), 750); prevUnread.current = unread; return () => window.clearTimeout(t); }
    prevUnread.current = unread;
  }, [unread]);

  useEffect(() => {
    if (!show) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setShow(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setShow(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [show]);

  if (!enabled) return null;
  return (
    <ReducedMotionConfig>
    <div className="relative" ref={ref}>
      <button className="btn btn-ghost relative !p-2" aria-label={`Neighbourhood notifications, ${unread} unread`} aria-expanded={show} aria-haspopup="dialog"
        onClick={() => setShow((s) => !s)} data-voice-target="notifications">
        <Bell className={`h-5 w-5 ${ring ? "anim-bell" : ""}`} />
        <BadgePresence unread={unread} />
      </button>
      <AnimatePresence>
      {show && (
        <BellPanel>
          <div className="flex items-center justify-between border-b border-cream-200 px-4 py-2.5">
            <h2 className="text-sm font-bold">Live in Sector 2</h2>
            {unread > 0 && <button className="text-xs font-semibold text-brand-800 hover:underline" onClick={() => void markRead("all")}>Mark all read</button>}
          </div>
          <ul className="max-h-[60vh] overflow-y-auto">
            {items.length === 0 && <li className="px-4 py-6 text-center text-sm muted">No neighbour purchases yet.</li>}
            {items.slice(0, 8).map((n) => (
              <li key={n.id}>
                <button className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-cream-100" onClick={() => { setShow(false); void open(n); }}>
                  <Img src={n.product_image_url} alt="" className="h-11 w-11 shrink-0 rounded-lg" />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm leading-snug ${n.read ? "text-ink-700" : "font-semibold text-ink-900"}`}>{n.message}</span>
                    <span className="mt-0.5 block text-xs muted">{timeAgo(n.created_at)}</span>
                  </span>
                  {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-saffron-500" aria-label="unread" />}
                </button>
              </li>
            ))}
          </ul>
          <Link to="/locality/feed" onClick={() => setShow(false)} className="block border-t border-cream-200 px-4 py-2.5 text-center text-sm font-semibold text-brand-800 hover:bg-cream-100">Open locality feed</Link>
        </BellPanel>
      )}
      </AnimatePresence>
    </div>
    </ReducedMotionConfig>
  );
}

/** The unread badge: a small mark, so it may pop from 0 (spring.bounce); its digits roll. */
function BadgePresence({ unread }: { unread: number }) {
  const pop = useTempoTransition(spring.bounce);
  const out = useTempoTransition(motionTransition.popOut);
  return (
    <AnimatePresence initial={false}>
      {unread > 0 && (
        <motion.span key="badge" className="absolute -right-0.5 -top-0.5" initial={{ opacity: 0, scale: 0 }}
          animate={{ opacity: 1, scale: 1, transition: pop }} exit={{ opacity: 0, scale: 0, transition: out }}>
          <CountBadge count={unread} className="flex h-5 min-w-5 items-center justify-center rounded-full bg-saffron-500 px-1 text-[10px] font-bold text-ink-900" />
        </motion.span>
      )}
    </AnimatePresence>
  );
}

/** The dropdown grows from the bell (top-right origin, scale.popover) on spring.pop, both ways. */
function BellPanel({ children }: { children: ReactNode }) {
  const pop = useTempoTransition(spring.pop);
  const present = useIsPresent();
  const hidden = { opacity: 0, scale: scale.popover };
  return (
    <motion.div role="dialog" aria-label="Neighbourhood notifications"
      initial={hidden} animate={{ opacity: 1, scale: 1, transition: pop }} exit={{ ...hidden, transition: pop }}
      inert={!present} // A17: a leaving panel can't be tabbed into.
      style={{ originX: 1, originY: 0 }}
      className="absolute right-0 top-full z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-cream-200 bg-cream-50 shadow-[var(--shadow-lift)]">
      {children}
    </motion.div>
  );
}

const TOAST_MS = 8000;

export function NotificationToasts() {
  const { toasts } = useNotifications();
  // Always mounted, so a toast's exit can play out after it leaves the list. Each toast is
  // role="status", so the stack itself takes no aria-live (toast recipe).
  return (
    <ReducedMotionConfig>
      <ol className="pointer-events-none fixed inset-x-3 top-28 z-[60] flex flex-col items-end gap-2 sm:left-auto sm:right-4 sm:w-96" aria-label="New neighbour purchases">
        <AnimatePresence initial={false}>
          {toasts.map((n) => <Toast key={n.id} n={n} />)}
        </AnimatePresence>
      </ol>
    </ReducedMotionConfig>
  );
}

function Toast({ n }: { n: NotificationView }) {
  const { open, dismissToast } = useNotifications();
  const enter = useTempoTransition(spring.toast);
  const leave = useTempoTransition(motionTransition.dismiss);
  const present = useIsPresent();
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const t = window.setTimeout(() => dismissToast(n.id), TOAST_MS);
    return () => window.clearTimeout(t);
  }, [paused, n.id, dismissToast]);
  return (
    <motion.li role="status" className="pointer-events-auto flex w-full items-center gap-3 rounded-2xl border border-cream-200 bg-cream-50 p-3 shadow-[var(--shadow-lift)]"
      layout="position"
      // Top edge: drops its own height from above, grows from scale.toast out of blur.surface.
      initial={{ opacity: 0, y: "-100%", scale: scale.toast, filter: blur.surface }}
      animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)", transition: enter }}
      exit={{ opacity: 0, scale: scale.toast, filter: blur.surface, transition: leave }}
      transition={enter}
      style={{ originY: 0 }}
      inert={!present}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <Img src={n.product_image_url} alt="" className="h-14 w-14 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-700">Just bought nearby</p>
        <p className="text-sm font-semibold leading-snug text-ink-900">{n.buyer_display_name} bought {n.product_title}</p>
        <p className="text-xs muted">{formatInr(n.price_inr)} · {n.vendor_name}</p>
      </div>
      <div className="flex flex-col items-end gap-1">
        <button className="rounded-full p-1 text-ink-500 hover:bg-cream-200" aria-label="Dismiss" onClick={() => dismissToast(n.id)}><X className="h-3.5 w-3.5" /></button>
        <button className="btn btn-primary btn-sm !px-3" onClick={() => void open(n)}>View</button>
      </div>
    </motion.li>
  );
}
