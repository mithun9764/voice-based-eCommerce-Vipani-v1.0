/** Small, accessible building blocks shared across customer, vendor and admin UIs. */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AlertCircle, Lock, MapPin, Minus, Package, Plus, RefreshCw, Star, X } from "lucide-react";
import { formatInr } from "../utils/catalog";

export function Img({ src, alt, className = "", label }: { src: string | null | undefined; alt: string; className?: string; label?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className={`flex items-center justify-center bg-gradient-to-br from-brand-100 to-cream-200 text-brand-800 ${className}`} role="img" aria-label={alt}>
        <div className="flex flex-col items-center gap-1 p-2 text-center">
          <Package className="h-6 w-6 opacity-60" aria-hidden />
          {label && <span className="text-[11px] font-semibold leading-tight opacity-80">{label}</span>}
        </div>
      </div>
    );
  }
  return <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} className={`object-cover ${className}`} />;
}

export function Stars({ value, size = 14, label = true }: { value: number | null; size?: number; label?: boolean }) {
  if (value === null) return <span className="text-xs muted">No reviews yet</span>;
  return (
    <span className="inline-flex items-center gap-1" aria-label={`Rated ${value} out of 5`}>
      <Star style={{ width: size, height: size }} className="fill-saffron-500 text-saffron-500" aria-hidden />
      {label && <span className="text-xs font-semibold text-ink-700">{value.toFixed(1)}</span>}
    </span>
  );
}

export function StarInput({ value, onChange, label = "Rating" }: { value: number; onChange: (n: number) => void; label?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n > 1 ? "s" : ""}`}
          onClick={() => onChange(n)} className="rounded-md p-0.5">
          <Star className={`h-7 w-7 ${n <= value ? "fill-saffron-500 text-saffron-500" : "text-cream-300"}`} />
        </button>
      ))}
    </div>
  );
}

export function Price({ value, mrp, className = "" }: { value: number; mrp?: number; className?: string }) {
  const off = mrp && mrp > value ? Math.round(((mrp - value) / mrp) * 100) : 0;
  return (
    <span className={`inline-flex items-baseline gap-1.5 ${className}`}>
      <span className="font-bold text-ink-900">{formatInr(value)}</span>
      {off > 0 && (
        <>
          <span className="text-xs text-ink-300 line-through">{formatInr(mrp!)}</span>
          <span className="text-xs font-semibold text-brand-700">{off}% off</span>
        </>
      )}
    </span>
  );
}

export function LocalityPill({ compact = false }: { compact?: boolean }) {
  return (
    <div className="group relative inline-flex">
      <button type="button" aria-label="Locality: HSR Layout Sector 2, Bengaluru 560102. Locked for this MVP."
        className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800 cursor-default">
        <MapPin className="h-3.5 w-3.5" aria-hidden />
        <span>{compact ? "HSR Sector 2" : "HSR Layout Sector 2 · 560102"}</span>
        <Lock className="h-3 w-3 opacity-70" aria-hidden />
      </button>
      <span role="tooltip" className="pointer-events-none absolute left-0 top-full z-50 mt-2 w-60 rounded-xl bg-ink-900 px-3 py-2 text-xs text-white opacity-0 shadow-lg transition group-hover:opacity-100 group-focus-within:opacity-100">
        Vipani's MVP serves HSR Layout Sector 2, Bengaluru only. More neighbourhoods coming soon.
      </span>
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm muted" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-700" aria-hidden />
      {label}…
    </div>
  );
}

export function SkeletonGrid({ n = 6, className = "grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4" }: { n?: number; className?: string }) {
  return (
    <div className={className} aria-busy="true" aria-label="Loading">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="card overflow-hidden">
          <div className="skeleton aspect-square" />
          <div className="space-y-2 p-3"><div className="skeleton h-3 w-3/4 rounded" /><div className="skeleton h-3 w-1/2 rounded" /></div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-2 px-6 py-10 text-center">
      <div className="mb-1 flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-700">{icon ?? <Package className="h-6 w-6" />}</div>
      <h3 className="font-bold">{title}</h3>
      {body && <p className="max-w-sm text-sm muted">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  return (
    <div className="card flex flex-col items-center gap-2 border-red-200 bg-red-50 px-6 py-8 text-center" role="alert">
      <AlertCircle className="h-6 w-6 text-red-700" />
      <p className="text-sm font-semibold text-red-900">{error.message}</p>
      {onRetry && <button className="btn btn-secondary btn-sm" onClick={onRetry}><RefreshCw className="h-3.5 w-3.5" /> Try again</button>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, wide = false }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && ref.current) {
        const f = ref.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    setTimeout(() => ref.current?.querySelector<HTMLElement>("input, select, textarea, button:not([aria-label='Close'])")?.focus(), 30);
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-900/40 backdrop-blur-[2px] md:items-center md:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={id}
        className={`max-h-[92vh] w-full overflow-hidden rounded-t-3xl bg-cream-50 shadow-[var(--shadow-lift)] md:rounded-3xl ${wide ? "md:max-w-2xl" : "md:max-w-md"} flex flex-col`}>
        <div className="flex items-center justify-between border-b border-cream-200 px-5 py-4">
          <h2 id={id} className="text-lg font-bold">{title}</h2>
          <button aria-label="Close" className="rounded-full p-1.5 hover:bg-cream-200" onClick={onClose}><X className="h-5 w-5" /></button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-cream-200 bg-cream-100 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }: {
  checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div>
        <label htmlFor={id} className="text-sm font-semibold text-ink-900">{label}</label>
        {description && <p className="mt-0.5 text-xs muted">{description}</p>}
      </div>
      <button id={id} type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition disabled:opacity-50 ${checked ? "bg-brand-700" : "bg-cream-300"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
      </button>
    </div>
  );
}

export function QtyStepper({ value, onChange, max, min = 1 }: { value: number; onChange: (n: number) => void; max: number; min?: number }) {
  return (
    <div className="inline-flex items-center rounded-full border border-cream-300 bg-white">
      <button type="button" aria-label="Decrease quantity" disabled={value <= min} onClick={() => onChange(value - 1)} className="p-2 disabled:opacity-30"><Minus className="h-3.5 w-3.5" /></button>
      <span className="min-w-6 text-center text-sm font-semibold" aria-live="polite">{value}</span>
      <button type="button" aria-label="Increase quantity" disabled={value >= max} onClick={() => onChange(value + 1)} className="p-2 disabled:opacity-30"><Plus className="h-3.5 w-3.5" /></button>
    </div>
  );
}

export function Avatar({ name, src, size = 36 }: { name: string; src?: string | null; size?: number }) {
  const initials = name.split(/\s+/).map((s) => s[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "N";
  return src ? (
    <img src={src} alt="" className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full bg-brand-100 font-bold text-brand-800"
      style={{ width: size, height: size, fontSize: size * 0.38 }}>{initials}</span>
  );
}

export function StatTile({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: string; icon?: ReactNode }) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-ink-500">
        <span>{label}</span>{icon && <span className="text-brand-700">{icon}</span>}
      </div>
      <div className="mt-1.5 text-2xl font-bold text-ink-900 tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs muted">{hint}</div>}
    </div>
  );
}

export function Field({ label, children, hint, error }: { label: string; children: ReactNode; hint?: string; error?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs font-semibold text-red-700">{error}</span>}
    </label>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ id: T; label: string; count?: number }>; value: T; onChange: (t: T) => void }) {
  return (
    <div role="tablist" className="no-scrollbar flex gap-1 overflow-x-auto rounded-full bg-cream-200 p-1">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${value === t.id ? "bg-cream-50 text-ink-900 shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
          {t.label}{t.count !== undefined && <span className="ml-1.5 rounded-full bg-cream-300 px-1.5 text-[11px]">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function DemoNote({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-saffron-500/30 bg-saffron-100 px-3 py-2 text-xs text-saffron-700">{children}</p>;
}
