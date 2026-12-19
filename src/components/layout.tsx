import { useState, type ReactNode } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Home, LayoutGrid, Mic, Package, Search, ShoppingBag, Store, TrendingUp, Users, LogOut, ShieldCheck } from "lucide-react";
import type { Role } from "../types";
import { homePathFor, useAuth } from "../hooks/useAuth";
import { useCart } from "../hooks/useCart";
import { Avatar, LocalityPill, Spinner } from "./ui";
import { DEMO_DISCLAIMER } from "../utils/catalog";
import { VoiceHintChip } from "./VoiceHintChip";
import { NotificationBell } from "./NotificationCenter";

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2" aria-label="Vipani home">
      <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${light ? "bg-cream-50 text-brand-800" : "bg-brand-700 text-cream-50"}`}>
        <svg viewBox="0 0 64 64" className="h-5 w-5" aria-hidden><path d="M16 18l16 30 16-30" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
      <span className={`text-xl font-extrabold tracking-tight ${light ? "text-cream-50" : "text-ink-900"}`}>Vipani</span>
    </Link>
  );
}

export function DemoBanner() {
  return (
    <div className="bg-ink-900 px-4 py-1.5 text-center text-[11px] font-medium text-cream-200">
      {DEMO_DISCLAIMER}
    </div>
  );
}

const customerNav = [
  { to: "/home", label: "Home", icon: Home },
  { to: "/shop", label: "Shop", icon: LayoutGrid },
  { to: "/voice", label: "Ask", icon: Mic, primary: true },
  { to: "/community", label: "Community", icon: Users },
  { to: "/orders", label: "Orders", icon: Package },
];

export function CustomerLayout() {
  const { user } = useAuth();
  const cart = useCart();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const loc = useLocation();

  return (
    <div className="min-h-dvh pb-24 md:pb-10">
      <DemoBanner />
      <header className="sticky top-0 z-40 border-b border-cream-200 bg-cream-100/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Logo />
          <div className="hidden md:block"><LocalityPill /></div>
          <form role="search" className="ml-auto hidden flex-1 md:flex md:max-w-sm" onSubmit={(e) => { e.preventDefault(); nav(`/shop?q=${encodeURIComponent(q)}`); }}>
            <label className="relative w-full">
              <span className="sr-only">Search Sector 2 shops</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search sandals, cold brew, milk…" className="input !rounded-full !py-2 pl-9" />
            </label>
          </form>
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
            {[{ to: "/trending", label: "Trending" }, { to: "/vendors", label: "Shops" }, { to: "/community", label: "Community" }, ...(user?.role === "customer" ? [{ to: "/locality/feed", label: "Live" }] : [])].map((n) => (
              <NavLink key={n.to} to={n.to} className={({ isActive }) => `btn btn-ghost btn-sm ${isActive ? "!bg-cream-200 !text-ink-900" : ""}`}>{n.label}</NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1 md:ml-0">
            <Link to="/voice" className="btn btn-ghost !p-2 md:hidden" aria-label="Voice assistant"><Mic className="h-5 w-5" /></Link>
            <NotificationBell />
            <Link to="/cart" className="btn btn-ghost relative !p-2" aria-label={`Cart, ${cart.count} items`}>
              <ShoppingBag className="h-5 w-5" />
              {cart.count > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-700 px-1 text-[10px] font-bold text-white">{cart.count}</span>}
            </Link>
            {user ? (
              <Link to="/profile" className="rounded-full p-0.5 hover:ring-2 hover:ring-brand-200" aria-label="Profile and privacy"><Avatar name={user.name} src={user.avatar_url} size={34} /></Link>
            ) : (
              <Link to="/login" state={{ from: loc.pathname }} className="btn btn-primary btn-sm">Sign in</Link>
            )}
          </div>
        </div>
        <div className="mx-auto max-w-6xl px-4 pb-2 md:hidden"><LocalityPill compact /></div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5">
        <VoiceHintChip className="mb-4" />
        <Outlet />
      </main>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-cream-200 bg-cream-50/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <ul className="mx-auto grid max-w-md grid-cols-5">
          {customerNav.map(({ to, label, icon: Icon, primary }) => (
            <li key={to}>
              <NavLink to={to} className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${isActive ? "text-brand-800" : "text-ink-500"}`}>
                {primary ? (
                  <span className="-mt-6 flex h-12 w-12 items-center justify-center rounded-full bg-brand-700 text-white shadow-[var(--shadow-lift)]"><Icon className="h-5 w-5" /></span>
                ) : <Icon className="h-5 w-5" />}
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

export function DashboardLayout({ title, subtitle, nav, children }: {
  title: string; subtitle?: ReactNode; nav?: ReactNode; children: ReactNode;
}) {
  const { user, logout } = useAuth();
  const go = useNavigate();
  return (
    <div className="min-h-dvh bg-cream-100">
      <DemoBanner />
      <header className="border-b border-cream-200 bg-cream-50">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <Logo />
          <span className="badge bg-ink-900 text-white">{user?.role === "admin" ? <><ShieldCheck className="h-3 w-3" /> Admin</> : <><Store className="h-3 w-3" /> Vendor</>}</span>
          <LocalityPill compact />
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-sm muted sm:inline">{user?.name}</span>
            <button className="btn btn-secondary btn-sm" onClick={async () => { await logout(); go("/"); }}><LogOut className="h-3.5 w-3.5" /> Sign out</button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold md:text-3xl">{title}</h1>
            {subtitle && <div className="mt-1 text-sm muted">{subtitle}</div>}
            <VoiceHintChip className="mt-2" />
          </div>
          {nav}
        </div>
        {children}
      </main>
    </div>
  );
}

/** Route guard. The server enforces the same rules independently. */
export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (!user.role || !user.onboarding_complete) return <Navigate to="/onboarding" replace />;
  if (!roles.includes(user.role)) return <Navigate to={homePathFor(user)} replace />;
  return <>{children}</>;
}

export const navIcons = { TrendingUp, Store };
