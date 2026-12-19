import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { useApi } from "../../hooks/useAsync";
import type { ProductCardView } from "../../types";
import { CATEGORIES } from "../../utils/catalog";
import { ProductGrid } from "../../components/commerce";
import { EmptyState, ErrorState, SkeletonGrid } from "../../components/ui";

const BUDGETS = [["", "Any price"], ["500", "Under ₹500"], ["1200", "Under ₹1,200"], ["2000", "Under ₹2,000"]] as const;
const USE_CASES = ["monsoon commute", "work from home", "fitness", "cooking", "gifting", "kids", "breakfast", "daily wear"];

/** Locality catalogue with search, category, budget, "People Like Me" use-case filters and sort. */
export default function Shop() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [showFilters, setShowFilters] = useState(false);
  useEffect(() => setQ(params.get("q") ?? ""), [params]);

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
  };
  const query = useMemo(() => {
    const s = new URLSearchParams();
    for (const k of ["q", "category", "max_price_inr", "sort_by", "use_case", "in_stock"]) if (params.get(k)) s.set(k, params.get(k)!);
    return `/products?${s}`;
  }, [params]);
  const { data, error, loading, reload } = useApi<ProductCardView[]>(query);
  const active = ["category", "max_price_inr", "use_case", "in_stock"].filter((k) => params.get(k)).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold md:text-3xl">Shop Sector 2</h1>
          <p className="text-sm muted">Every product here is sold by a shop in HSR Layout Sector 2.</p>
        </div>
        <select aria-label="Sort products" className="input !w-auto !rounded-full !py-2" value={params.get("sort_by") ?? ""} onChange={(e) => set("sort_by", e.target.value)}>
          <option value="">Best match</option>
          <option value="local_popularity">Popular with neighbours</option>
          <option value="price_asc">Price: low to high</option>
          <option value="price_desc">Price: high to low</option>
          <option value="rating">Top rated</option>
          <option value="newest">Newest</option>
        </select>
      </div>

      <form role="search" onSubmit={(e) => { e.preventDefault(); set("q", q.trim()); }} className="flex gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Search products</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
          <input className="input !rounded-full pl-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products, shops or tags" />
        </label>
        <button className="btn btn-primary">Search</button>
        <button type="button" className="btn btn-secondary md:hidden" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
          <SlidersHorizontal className="h-4 w-4" />{active > 0 && <span className="badge bg-brand-700 text-white">{active}</span>}
        </button>
      </form>

      <div className={`${showFilters ? "block" : "hidden"} space-y-3 md:block`}>
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          <button className={`chip ${!params.get("category") ? "chip-active" : ""}`} onClick={() => set("category", "")}>All</button>
          {CATEGORIES.filter((c) => c !== "Other" && c !== "Stationery & Books").map((c) => (
            <button key={c} className={`chip whitespace-nowrap ${params.get("category") === c ? "chip-active" : ""}`} onClick={() => set("category", params.get("category") === c ? "" : c)}>{c}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {BUDGETS.map(([v, l]) => (
            <button key={l} className={`chip ${(params.get("max_price_inr") ?? "") === v ? "chip-active" : ""}`} onClick={() => set("max_price_inr", v)}>{l}</button>
          ))}
          <span className="mx-1 h-5 w-px bg-cream-300" aria-hidden />
          <label className="chip cursor-pointer">
            <input type="checkbox" className="accent-brand-700" checked={params.get("in_stock") === "true"} onChange={(e) => set("in_stock", e.target.checked ? "true" : "")} /> In stock
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-ink-500">People like me use it for:</span>
          {USE_CASES.map((u) => (
            <button key={u} className={`chip ${params.get("use_case") === u ? "chip-active" : ""}`} onClick={() => set("use_case", params.get("use_case") === u ? "" : u)}>{u}</button>
          ))}
        </div>
        {(active > 0 || params.get("q")) && (
          <button className="btn btn-ghost btn-sm" onClick={() => setParams({}, { replace: true })}><X className="h-3.5 w-3.5" /> Clear all</button>
        )}
      </div>

      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <SkeletonGrid n={8} /> : data && data.length === 0 ? (
        <EmptyState title="Nothing matches yet" body="Try a wider budget, another category, or ask the voice assistant." />
      ) : data ? (
        <>
          <p className="text-sm muted" aria-live="polite">{data.length} product{data.length === 1 ? "" : "s"}</p>
          <ProductGrid products={data} />
        </>
      ) : null}
    </div>
  );
}
