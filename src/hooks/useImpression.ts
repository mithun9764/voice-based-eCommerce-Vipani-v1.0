import { useEffect, useRef } from "react";
import { api } from "../utils/api";
import { useAuth } from "./useAuth";

const sentThisPage = new Set<string>();

/**
 * Report an organic-card impression once the card is ≥50% visible for 1 second,
 * at most once per page load. The server applies the real rule (one qualified
 * impression per signed-in customer, card and day), so refreshes never inflate it.
 */
export function useImpression<T extends HTMLElement>(adId: string) {
  const ref = useRef<T>(null);
  const { user } = useAuth();

  useEffect(() => {
    const el = ref.current;
    if (!el || user?.role !== "customer" || sentThisPage.has(adId) || !("IntersectionObserver" in window)) return;
    let timer: number | undefined;
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
        timer = window.setTimeout(() => {
          if (sentThisPage.has(adId)) return;
          sentThisPage.add(adId);
          api(`/feed/ads/${adId}/impression`, { method: "POST" }).catch(() => sentThisPage.delete(adId));
          io.disconnect();
        }, 1000);
      } else if (timer) {
        clearTimeout(timer);
      }
    }, { threshold: [0, 0.5, 1] });
    io.observe(el);
    return () => { io.disconnect(); if (timer) clearTimeout(timer); };
  }, [adId, user?.role]);

  return ref;
}
