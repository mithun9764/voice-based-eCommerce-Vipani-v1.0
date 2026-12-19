import { useRef, useState } from "react";
import { ImagePlus, Loader2 } from "lucide-react";
import type { OpeningHours, Vendor } from "../types";
import { CATEGORIES } from "../utils/catalog";
import { ApiError, uploadFile } from "../utils/api";
import { Field, Img } from "./ui";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface ShopFormValue {
  name: string; category: string; description: string; contact_phone: string; contact_email: string; address: string;
  opening_hours: OpeningHours; image_url: string | null;
}

export const emptyShop = (): ShopFormValue => ({
  name: "", category: "Grocery & Essentials", description: "", contact_phone: "", contact_email: "", address: "",
  opening_hours: { open: "09:00", close: "21:00", days: [1, 2, 3, 4, 5, 6] }, image_url: null,
});

export const shopFromVendor = (v: Vendor): ShopFormValue => ({
  name: v.name, category: v.category, description: v.description, contact_phone: v.contact_phone, contact_email: v.contact_email,
  address: v.address, opening_hours: v.opening_hours, image_url: v.image_url,
});

export function ShopForm({ value, onChange }: { value: ShopFormValue; onChange: (v: ShopFormValue) => void }) {
  const set = <K extends keyof ShopFormValue>(k: K, v: ShopFormValue[K]) => onChange({ ...value, [k]: v });
  const h = value.opening_hours;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Shop name"><input className="input" required minLength={3} maxLength={60} value={value.name} onChange={(e) => set("name", e.target.value)} /></Field>
      <Field label="Category">
        <select className="input" value={value.category} onChange={(e) => set("category", e.target.value)}>
          {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </Field>
      <Field label="Business phone"><input className="input" required type="tel" placeholder="+91 98450 12345" value={value.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} /></Field>
      <Field label="Business email"><input className="input" required type="email" value={value.contact_email} onChange={(e) => set("contact_email", e.target.value)} /></Field>
      <div className="sm:col-span-2"><Field label="Shop address (Sector 2)"><input className="input" required placeholder="e.g. 19th Main, Sector 2, HSR Layout" value={value.address} onChange={(e) => set("address", e.target.value)} /></Field></div>
      <div className="sm:col-span-2"><Field label="Short description"><textarea className="input min-h-20" maxLength={400} value={value.description} onChange={(e) => set("description", e.target.value)} /></Field></div>
      <Field label="Opens"><input className="input" type="time" required value={h.open} onChange={(e) => set("opening_hours", { ...h, open: e.target.value })} /></Field>
      <Field label="Closes"><input className="input" type="time" required value={h.close} onChange={(e) => set("opening_hours", { ...h, close: e.target.value })} /></Field>
      <fieldset className="sm:col-span-2">
        <legend className="label">Operating days</legend>
        <div className="flex flex-wrap gap-1.5">
          {DAYS.map((d, i) => {
            const on = h.days.includes(i);
            return (
              <button key={d} type="button" aria-pressed={on} className={`chip ${on ? "chip-active" : ""}`}
                onClick={() => set("opening_hours", { ...h, days: on ? h.days.filter((x) => x !== i) : [...h.days, i].sort() })}>{d}</button>
            );
          })}
        </div>
      </fieldset>
      <div className="sm:col-span-2"><MediaPicker label="Shop photo (optional)" value={value.image_url} onChange={(u) => set("image_url", u)} /></div>
    </div>
  );
}

/** Upload an image (or video) to /api/uploads, or paste an https URL. */
export function MediaPicker({ label, value, onChange, accept = "image/jpeg,image/png,image/webp", onType }: {
  label: string; value: string | null; onChange: (url: string | null) => void; accept?: string; onType?: (t: "photo" | "video") => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const isVideo = value ? /\.(mp4|webm)(\?|$)/i.test(value) : false;
  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex items-center gap-3">
        {value ? (
          isVideo ? <video src={value} className="h-20 w-28 rounded-xl bg-ink-900 object-cover" muted /> : <Img src={value} alt="Selected media" className="h-20 w-20 rounded-xl" />
        ) : (
          <div className="flex h-20 w-20 items-center justify-center rounded-xl border-2 border-dashed border-cream-300 text-ink-300"><ImagePlus className="h-6 w-6" /></div>
        )}
        <div className="flex flex-col gap-1.5">
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => ref.current?.click()}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />} {value ? "Replace" : "Upload"}
            </button>
            {value && <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(null)}>Remove</button>}
          </div>
          <span className="text-xs muted">Images up to 3 MB{accept.includes("video") ? ", short videos up to 15 MB" : ""}.</span>
        </div>
        <input ref={ref} type="file" accept={accept} className="sr-only" aria-label={label} onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy(true); setErr(null);
          try { const r = await uploadFile(f); onChange(r.url); onType?.(r.media_type); }
          catch (x) { setErr((x as ApiError).message); }
          finally { setBusy(false); }
        }} />
      </div>
      {err && <p role="alert" className="mt-1.5 text-xs font-semibold text-red-700">{err}</p>}
    </div>
  );
}
