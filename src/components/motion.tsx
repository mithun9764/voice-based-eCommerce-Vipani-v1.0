/**
 * Shared motion building blocks on Animate UI's tokens (@animate-ui/react/utils/motion),
 * so every animated surface in Vipani moves with one vocabulary and follows
 * AnimateUIProvider's tempo. Level: subtle. Every piece renders inside ReducedMotionConfig
 * (set by its caller or here): under reduced motion things still fade, nothing moves.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { animate, motion, useAnimate, useInView, useMotionValue } from "motion/react";
import { SlidingNumber } from "@animate-ui/react/primitives/texts/sliding-number";
import {
  blur,
  spring,
  transition as motionTransition,
  useShouldReduceMotion,
  useTempoTransition,
} from "@animate-ui/react/utils/motion";

/**
 * A number rolling to its value on `spring.number` (from 0 on first view, then from wherever
 * it is when the value changes: a filter change retargets, never restarts). Unlike Animate UI's
 * CountingNumber it formats every frame with the caller's formatter, so ₹ amounts keep Indian
 * digit grouping (₹1,23,456). Frames are written to the DOM, not React state. Screen readers
 * get the final value; under reduced motion it shows the value at once.
 */
export function AnimatedNumber({ value, format, className }: { value: number; format: (n: number) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -10% 0px" });
  const reduce = useShouldReduceMotion();
  const roll = useTempoTransition(spring.number);
  const mv = useMotionValue(0);
  const fmt = useRef(format);
  fmt.current = format;

  useEffect(() => mv.on("change", (v) => { if (ref.current) ref.current.textContent = fmt.current(v); }), [mv]);
  useEffect(() => {
    if (!inView) return;
    if (reduce) { mv.jump(value); if (ref.current) ref.current.textContent = fmt.current(value); return; }
    const controls = animate(mv, value, roll);
    return () => controls.stop();
  }, [inView, value, reduce, roll, mv]);

  return (
    <span className={`tabular-nums ${className ?? ""}`}>
      <span className="sr-only">{format(value)}</span>
      <span ref={ref} aria-hidden>{format(reduce ? value : 0)}</span>
    </span>
  );
}

/**
 * A section or card arriving as it scrolls into view: fades on `transition.reveal`, rises
 * 12px on `spring.entrance`, out of `blur.surface` (cards) or `blur.icon` (lines of text).
 * Plays once. Reduced motion keeps the fade and the blur, drops the rise.
 */
export function useReveal(delay = 0, text = false) {
  const rise = useTempoTransition(spring.entrance);
  const fade = useTempoTransition(motionTransition.reveal);
  return {
    initial: { opacity: 0, y: 12, filter: text ? blur.icon : blur.surface },
    whileInView: { opacity: 1, y: 0, filter: "blur(0px)" },
    // Focusing something inside scrolls it into view, which plays the reveal (A17).
    viewport: { once: true, margin: "0px 0px -8% 0px" },
    transition: { ...rise, delay, opacity: { ...fade, delay }, filter: { ...fade, delay } },
  } as const;
}

export function Reveal({ children, className, delay = 0, text = false }: { children: ReactNode; className?: string; delay?: number; text?: boolean }) {
  return <motion.div className={className} {...useReveal(delay, text)}>{children}</motion.div>;
}

/** The 80–100ms step between items revealed together (page recipe). */
export const REVEAL_STEP = 0.08;

/**
 * Unread count on the bell: digits roll with Animate UI's SlidingNumber, the badge bumps
 * from 1.15 on `spring.bounce` only when the count grows (interactions/count-badge).
 */
export function CountBadge({ count, className }: { count: number; className?: string }) {
  const [scope, run] = useAnimate<HTMLSpanElement>();
  const reduce = useShouldReduceMotion();
  const bump = useTempoTransition(spring.bounce);
  const previous = useRef(count);
  useEffect(() => {
    const grew = count > previous.current;
    previous.current = count;
    if (grew && !reduce && scope.current) void run(scope.current, { scale: [1.15, 1] }, bump);
  }, [count, reduce, run, scope, bump]);
  const shown = Math.min(count, 99);
  return (
    <span ref={scope} className={className} aria-hidden>
      <SlidingNumber number={shown} className="inline-flex" />{count > 99 && "+"}
    </span>
  );
}
