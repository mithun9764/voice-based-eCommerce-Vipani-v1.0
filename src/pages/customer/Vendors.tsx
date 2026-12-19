import { Link, useParams, useSearchParams } from "react-router-dom";
import { Clock, MapPin, Phone, Store } from "lucide-react";
import { useApi } from "../../hooks/useAsync";
import type { ProductCardView, Vendor, VendorSummary } from "../../types";
import { CATEGORIES } from "../../utils/catalog";
import { ProductGrid } from "../../components/commerce";
import { EmptyState, ErrorState, Img, SkeletonGrid, Spinner, Stars } from "../../components/ui";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function VendorDirectory() {
  const [params, setParams] = useSearchParams();
  const category = params.get("category") ?? "";
  const openNow = params.get("open_now") === "true";
  const s = new URLSearchParams();
  if (category) s.set("category", category);
  if (openNow) s.set("open_now", "true");
  const { data, error, reload } = useApi<Array<VendorSummary & Vendor & { product_count: number }>>(`/vendors?${s}`);
  const set = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }); };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold md:text-3xl">Sector 2 shops</h1>
        <p className="text-sm muted">Admin-approved local businesses in HSR Layout Sector 2.</p>
      </div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto">
        <label className={`chip cursor-pointer whitespace-nowrap ${openNow ? "chip-active" : ""}`}>
          <input type="checkbox" className="sr-only" checked={openNow} onChange={(e) => set("open_now", e.target.checked ? "true" : "")} />
          <Clock className="h-3 w-3" /> Open now
        </label>
        <button className={`chip ${!category ? "chip-active" : ""}`} onClick={() => set("category", "")}>All</button>
        {CATEGORIES.filter((c) => c !== "Other").map((c) => (
          <button key={c} className={`chip whitespace-nowrap ${category === c ? "chip-active" : ""}`} onClick={() => set("category", category === c ? "" : c)}>{c}</button>
        ))}
      </div>
      {error ? <ErrorState error={error} onRetry={reload} /> : !data ? <SkeletonGrid n={6} className="grid gap-3 md:grid-cols-2 lg:grid-cols-3" /> : data.length === 0 ? (
        <EmptyState icon={<Store className="h-6 w-6" />} title="No shops match" body={openNow ? "No matching shops are open right now. Try again later or clear the filter." : "Try another category."} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {data.map((v) => (
            <Link key={v.id} to={`/vendors/${v.id}`} data-voice-target={`vendor-${v.id}`} className="card overflow-hidden transition hover:shadow-[var(--shadow-lift)]">
              <Img src={v.image_url} alt="" className="aspect-[16/9] w-full" label={v.name} />
              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-bold">{v.name}</h2>
                  <span className={`badge ${v.is_open_now ? "bg-brand-50 text-brand-800" : "bg-cream-200 text-ink-500"}`}>{v.is_open_now ? "Open" : "Closed"}</span>
                </div>
                <p className="text-xs font-semibold text-brand-700">{v.category}</p>
                <p className="mt-1.5 line-clamp-2 text-sm text-ink-700">{v.description}</p>
                <p className="mt-2 text-xs muted">{v.opening_hours.open}–{v.opening_hours.close} · {v.product_count} products</p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

type VendorPageData = Vendor & VendorSummary & { products: ProductCardView[]; avg_rating: number | null; review_count: number };

export function VendorPage() {
  const { id } = useParams();
  const { data: v, error, reload } = useApi<VendorPageData>(`/vendors/${id}`);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!v) return <Spinner label="Loading shop" />;
  return (
    <div className="space-y-6">
      <section className="card overflow-hidden">
        <Img src={v.image_url} alt="" className="aspect-[21/7] w-full" label={v.name} />
        <div className="grid gap-4 p-5 md:grid-cols-[1fr_auto]">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{v.category}</p>
            <h1 className="text-2xl font-extrabold md:text-3xl">{v.name}</h1>
            <p className="mt-2 max-w-2xl text-ink-700">{v.description}</p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-700">
              <span className="flex items-center gap-1.5"><MapPin className="h-4 w-4 text-brand-700" /> {v.address}</span>
              <span className="flex items-center gap-1.5"><Clock className="h-4 w-4 text-brand-700" /> {v.opening_hours.open}–{v.opening_hours.close} · {v.opening_hours.days.map((d) => DAYS[d]).join(", ")}</span>
              {v.contact_phone && <a href={`tel:${v.contact_phone.replace(/\s/g, "")}`} className="flex items-center gap-1.5 hover:underline"><Phone className="h-4 w-4 text-brand-700" /> {v.contact_phone}</a>}
            </div>
          </div>
          <div className="flex flex-col items-start gap-2 md:items-end">
            <span className={`badge ${v.is_open_now ? "bg-brand-50 text-brand-800" : "bg-cream-200 text-ink-500"}`}>{v.is_open_now ? "Open now" : "Closed now"}</span>
            <span className="flex items-center gap-1.5 text-sm"><Stars value={v.avg_rating} /> <span className="muted">{v.review_count} verified reviews</span></span>
          </div>
        </div>
      </section>
      <section>
        <h2 className="section-title mb-3">Products ({v.products.length})</h2>
        {v.products.length ? <ProductGrid products={v.products} /> : <EmptyState title="No products listed yet" />}
      </section>
    </div>
  );
}
