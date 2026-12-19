import { useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Check, Lock, MapPin, ShoppingBag, Store } from "lucide-react";
import { api, ApiError } from "../utils/api";
import { homePathFor, useAuth } from "../hooks/useAuth";
import { useApi } from "../hooks/useAsync";
import type { User, Vendor } from "../types";
import { DemoBanner, Logo } from "../components/layout";
import { Field, Spinner, Toggle } from "../components/ui";
import { MediaPicker, ShopForm, emptyShop } from "../components/forms";
import { VoiceHintChip } from "../components/VoiceHintChip";

type Me = { user: User; vendor: Vendor | null };

export default function Onboarding() {
  const { user, loading, setMe } = useAuth();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role && user.onboarding_complete) return <Navigate to={homePathFor(user)} replace />;

  const run = async (fn: () => Promise<Me>, then?: (m: Me) => void) => {
    setBusy(true); setError(null);
    try { const m = await fn(); setMe(m); then?.(m); }
    catch (e) { setError((e as ApiError).message); window.scrollTo({ top: 0, behavior: "smooth" }); }
    finally { setBusy(false); }
  };

  return (
    <div className="min-h-dvh pb-16">
      <DemoBanner />
      <div className="mx-auto max-w-2xl px-4 py-8">
        <Logo />
        <VoiceHintChip className="mt-3" />
        {error && <p role="alert" className="mt-6 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{error}</p>}
        {!user.role && <RoleStep busy={busy} preferVendor={params.get("role") === "vendor"} onPick={(role) => run(() => api<Me>("/auth/role", { body: { role } }))} />}
        {user.role === "customer" && (
          <CustomerStep user={user} busy={busy} onSubmit={(body) => run(() => api<Me>("/onboarding/customer", { body }), () => nav("/home", { replace: true }))} />
        )}
        {user.role === "vendor" && (
          <VendorStep busy={busy} onSubmit={(body) => run(async () => {
            await api("/vendors", { body });
            return api<Me>("/auth/me");
          }, () => nav("/vendor", { replace: true }))} />
        )}
      </div>
    </div>
  );
}

function RoleStep({ onPick, busy, preferVendor }: { onPick: (r: "customer" | "vendor") => void; busy: boolean; preferVendor: boolean }) {
  const opts = [
    { role: "customer" as const, icon: ShoppingBag, title: "I'm a neighbour", body: "Shop local stores, see what Sector 2 is buying and share your experiences." },
    { role: "vendor" as const, icon: Store, title: "I run a shop in Sector 2", body: "List your products, manage stock and get discovered through real neighbour purchases." },
  ];
  if (preferVendor) opts.reverse();
  return (
    <section className="mt-8">
      <h1 className="text-3xl font-extrabold">How will you use Vipani?</h1>
      <p className="mt-2 text-ink-700">You can't change this later for this account.</p>
      <div className="mt-6 grid gap-3">
        {opts.map(({ role, icon: Icon, title, body }) => (
          <button key={role} disabled={busy} onClick={() => onPick(role)} className="card flex items-start gap-4 p-5 text-left transition hover:border-brand-600 hover:shadow-[var(--shadow-lift)]">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700"><Icon className="h-6 w-6" /></span>
            <span><span className="block text-lg font-bold">{title}</span><span className="mt-1 block text-sm text-ink-700">{body}</span></span>
          </button>
        ))}
      </div>
      <p className="mt-4 text-xs muted">Admin access is never self-assigned.</p>
    </section>
  );
}

function CustomerStep({ user, busy, onSubmit }: { user: User; busy: boolean; onSubmit: (b: unknown) => void }) {
  const { data: meta } = useApi<{ interests: string[] }>("/meta");
  const [name, setName] = useState(user.name);
  const [accept, setAccept] = useState(false);
  const [interests, setInterests] = useState<string[]>(user.interests);
  const [avatar, setAvatar] = useState<string | null>(user.avatar_url);
  const [budget, setBudget] = useState<User["budget_band"]>(null);
  const [privacy, setPrivacy] = useState(user.privacy);

  return (
    <form className="mt-8 space-y-6" onSubmit={(e) => { e.preventDefault(); onSubmit({ name, accept_locality: accept, interests, privacy, avatar_url: avatar, budget_band: budget }); }}>
      <div>
        <h1 className="text-3xl font-extrabold">Welcome, neighbour</h1>
        <p className="mt-2 text-ink-700">A few details and you're in.</p>
      </div>

      <section className="card p-5">
        <h2 className="font-bold">1. Your locality</h2>
        <label className={`mt-3 flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-4 transition ${accept ? "border-brand-600 bg-brand-50" : "border-cream-300"}`}>
          <input type="checkbox" className="h-5 w-5 accent-brand-700" checked={accept} onChange={(e) => setAccept(e.target.checked)} required />
          <MapPin className="h-5 w-5 text-brand-700" />
          <span className="flex-1"><span className="block font-semibold">HSR Layout Sector 2, Bengaluru</span><span className="text-xs muted">PIN 560102 · the only locality in this MVP</span></span>
          <Lock className="h-4 w-4 text-ink-300" aria-label="Locked" />
        </label>
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="font-bold">2. Profile</h2>
        <Field label="Display name"><input className="input" required minLength={2} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <MediaPicker label="Profile photo (optional; not used for identity verification)" value={avatar} onChange={setAvatar} />
      </section>

      <section className="card p-5">
        <h2 className="font-bold">3. What do you shop for?</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {(meta?.interests ?? []).map((i) => {
            const on = interests.includes(i);
            return <button type="button" key={i} aria-pressed={on} className={`chip ${on ? "chip-active" : ""}`} onClick={() => setInterests(on ? interests.filter((x) => x !== i) : [...interests, i])}>{on && <Check className="h-3 w-3" />}{i}</button>;
          })}
        </div>
        <p className="label mt-5">Typical budget (optional)</p>
        <div className="flex flex-wrap gap-2">
          {([[null, "No preference"], ["budget", "Under ₹500"], ["mid", "₹500–1,500"], ["premium", "Any budget"]] as const).map(([v, l]) => (
            <button type="button" key={l} aria-pressed={budget === v} className={`chip ${budget === v ? "chip-active" : ""}`} onClick={() => setBudget(v)}>{l}</button>
          ))}
        </div>
      </section>

      <section className="card p-5">
        <h2 className="font-bold">4. Privacy</h2>
        <p className="mt-1 text-xs muted">Everything optional is off by default. Change it any time in your profile.</p>
        <div className="mt-2 divide-y divide-cream-200">
          <Toggle label="Pre-tick “share to community” at checkout" description="Shared purchases send neighbours a live alert (“A neighbour in Sector 2 just bought…”) and count toward totals shown once 3 or more buy. Your name stays hidden unless you choose to show it. You still confirm each time." checked={privacy.share_purchases_to_feed} onChange={(v) => setPrivacy({ ...privacy, share_purchases_to_feed: v })} />
          <Toggle label="Show my first name on my posts" description="Otherwise posts show “A neighbour in Sector 2”." checked={privacy.show_name_on_posts} onChange={(v) => setPrivacy({ ...privacy, show_name_on_posts: v })} />
          <Toggle label="People Like Me suggestions" description="Use my interests for anonymous recommendations based on neighbours who share them." checked={privacy.allow_people_like_me} onChange={(v) => setPrivacy({ ...privacy, allow_people_like_me: v })} />
        </div>
      </section>

      <button className="btn btn-primary w-full !py-3 text-base" disabled={busy || !accept}>{busy ? "Saving…" : "Start exploring Sector 2"}</button>
    </form>
  );
}

function VendorStep({ busy, onSubmit }: { busy: boolean; onSubmit: (b: unknown) => void }) {
  const [shop, setShop] = useState(emptyShop());
  return (
    <form className="mt-8 space-y-6" onSubmit={(e) => { e.preventDefault(); onSubmit(shop); }}>
      <div>
        <h1 className="text-3xl font-extrabold">Register your shop</h1>
        <p className="mt-2 text-ink-700">An admin reviews every shop before it can publish products. Most reviews take under a day.</p>
      </div>
      <section className="card p-5"><ShopForm value={shop} onChange={setShop} /></section>
      <button className="btn btn-primary w-full !py-3 text-base" disabled={busy}>{busy ? "Submitting…" : "Submit for approval"}</button>
    </form>
  );
}
