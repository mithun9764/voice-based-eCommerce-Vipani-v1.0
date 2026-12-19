/**
 * /locality/feed — live stream of what neighbours in HSR Layout Sector 2 just bought.
 * Only purchases the buyer chose to share appear; names show only with explicit opt-in.
 *
 * Motion (Animate UI tokens, subtle; interactions/list): the list fades in as the page
 * arrives; a purchase arriving live fades in and rises 8px at the top while the rows below
 * make room on spring.reflow; a row withdrawn (cancelled order, consent removed) fades out
 * and the gap closes. The "New" tag pops out once the row is read.
 */
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ReducedMotionConfig, blur, scale, spring, transition as motionTransition, useTempoTransition } from "@animate-ui/react/utils/motion";
import type { NotificationView } from "../../types";
import { Reveal } from "../../components/motion";
import { Link } from "react-router-dom";
import { Bell, ShieldCheck } from "lucide-react";
import { useNotifications } from "../../hooks/useNotifications";
import { formatInr, timeAgo } from "../../utils/api";
import { EmptyState, Img, Spinner } from "../../components/ui";

export default function LocalityFeed() {
  const { items, unread, markRead, open, refresh } = useNotifications();
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { void refresh().finally(() => setLoaded(true)); }, [refresh]);

  // Opening the feed counts as seeing what's in it.
  const unreadIds = items.filter((n) => !n.read).map((n) => n.id).join(",");
  useEffect(() => {
    if (!unreadIds) return;
    const t = window.setTimeout(() => void markRead(unreadIds.split(",")), 1500);
    return () => window.clearTimeout(t);
  }, [unreadIds, markRead]);

  return (
    <ReducedMotionConfig>
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold"><span className="live-dot h-2.5 w-2.5 rounded-full bg-brand-600" aria-hidden /> Live in Sector 2</h1>
          <p className="mt-1 text-sm muted">Real purchases neighbours chose to share. {unread > 0 ? `${unread} new.` : "You're all caught up."}</p>
        </div>
        <Link to="/profile" data-voice-target="privacy" className="btn btn-secondary btn-sm"><ShieldCheck className="h-3.5 w-3.5" /> My sharing settings</Link>
      </div>

      {!loaded && items.length === 0 ? <Spinner /> : items.length === 0 ? (
        <EmptyState icon={<Bell className="h-6 w-6" />} title="Quiet right now" body="When a neighbour buys something and shares it, it shows up here instantly." action={<Link to="/shop" className="btn btn-primary">Browse Sector 2 shops</Link>} />
      ) : (
        <Reveal>
          {/* gap, not space-y: the row popLayout takes out of the flow would jump by its margin. */}
          <ul className="flex flex-col gap-3" aria-label="Neighbour purchases">
            <AnimatePresence mode="popLayout" initial={false}>
              {items.map((n) => <FeedRow key={n.id} n={n} onOpen={() => void open(n)} />)}
            </AnimatePresence>
          </ul>
        </Reveal>
      )}
      <p className="mt-6 text-center text-xs muted">Names appear only for neighbours who opted in. Everyone else shows as “A neighbour in Sector 2”.</p>
    </div>
    </ReducedMotionConfig>
  );
}

function FeedRow({ n, onOpen }: { n: NotificationView; onOpen: () => void }) {
  const move = useTempoTransition(spring.reflow);
  const fade = useTempoTransition(motionTransition.fade);
  const pop = useTempoTransition(spring.pop);
  const popOut = useTempoTransition(motionTransition.popOut);
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0, transition: { ...move, opacity: fade } }}
      exit={{ opacity: 0, scale: 0.96, transition: fade }}
      transition={move}
      // The unread ring is a box-shadow: it fades out on read (transition.color) instead of cutting.
      className={`card flex items-center gap-4 p-3 transition-shadow duration-200 ${n.read ? "" : "ring-2 ring-saffron-500/40"}`}
      data-voice-target={`notif-${n.id}`}
    >
      <Img src={n.product_image_url} alt={n.product_title} className="h-20 w-20 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-snug text-ink-900">{n.message}</p>
        <p className="mt-1 flex items-center gap-2 text-xs muted">
          <span>{n.vendor_name} · {formatInr(n.price_inr)} · {timeAgo(n.created_at)}</span>
          <AnimatePresence initial={false}>
            {!n.read && (
              <motion.span key="new" className="rounded-full bg-saffron-500/20 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-ink-900"
                initial={{ opacity: 0, scale: scale.tooltip, filter: blur.icon }}
                animate={{ opacity: 1, scale: 1, filter: "blur(0px)", transition: pop }}
                exit={{ opacity: 0, scale: scale.tooltip, filter: blur.icon, transition: popOut }}>
                New
              </motion.span>
            )}
          </AnimatePresence>
        </p>
      </div>
      <button className="btn btn-primary btn-sm shrink-0" onClick={onOpen} aria-label={`View ${n.product_title}`}>View</button>
    </motion.li>
  );
}
