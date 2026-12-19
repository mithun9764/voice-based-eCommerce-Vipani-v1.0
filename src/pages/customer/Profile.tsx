import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, LogOut, ShieldCheck } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import { useApi } from "../../hooks/useAsync";
import { useToast } from "../../hooks/useToast";
import { api, ApiError } from "../../utils/api";
import type { PrivacySettings, Review, UgcPostView, User, Vendor } from "../../types";
import { Field, LocalityPill, Modal, Toggle } from "../../components/ui";
import { MediaPicker } from "../../components/forms";

type Me = { user: User; vendor: Vendor | null };

export default function Profile() {
  const { user, setMe, logout } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const { data: meta } = useApi<{ interests: string[] }>("/meta");
  const { data: posts } = useApi<UgcPostView[]>("/me/posts");
  const { data: reviews } = useApi<Review[]>("/me/reviews");
  const [name, setName] = useState(user!.name);
  const [interests, setInterests] = useState(user!.interests);
  const [budget, setBudget] = useState(user!.budget_band);
  const [busy, setBusy] = useState(false);
  const [withdrawAsk, setWithdrawAsk] = useState<PrivacySettings | null>(null);
  if (!user) return null;

  const save = async (path: string, body: unknown, msg: string) => {
    setBusy(true);
    try { setMe(await api<Me>(path, { method: path === "/me/avatar" ? "POST" : "PATCH", body })); toast(msg); }
    catch (e) { toast((e as ApiError).message, "error"); }
    finally { setBusy(false); }
  };

  const setPrivacy = (key: keyof PrivacySettings, v: boolean) => {
    const next = { ...user.privacy, [key]: v };
    if (key === "share_purchases_to_feed" && !v) setWithdrawAsk(next);
    else void save("/me/privacy", { privacy: next }, "Privacy updated");
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-2xl font-extrabold md:text-3xl">Profile &amp; privacy</h1>

      <section className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Profile</h2><LocalityPill compact /></div>
        <MediaPicker label="Profile photo (optional avatar; not identity verification)" value={user.avatar_url} onChange={(url) => save("/me/avatar", { url }, url ? "Photo updated" : "Photo removed")} />
        <Field label="Display name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div>
          <span className="label">Interests</span>
          <div className="flex flex-wrap gap-2">
            {(meta?.interests ?? []).map((i) => {
              const on = interests.includes(i);
              return <button key={i} type="button" aria-pressed={on} className={`chip ${on ? "chip-active" : ""}`} onClick={() => setInterests(on ? interests.filter((x) => x !== i) : [...interests, i])}>{on && <Check className="h-3 w-3" />}{i}</button>;
            })}
          </div>
        </div>
        <div>
          <span className="label">Typical budget</span>
          <div className="flex flex-wrap gap-2">
            {([[null, "No preference"], ["budget", "Under ₹500"], ["mid", "₹500–1,500"], ["premium", "Any budget"]] as const).map(([v, l]) => (
              <button key={l} type="button" aria-pressed={budget === v} className={`chip ${budget === v ? "chip-active" : ""}`} onClick={() => setBudget(v)}>{l}</button>
            ))}
          </div>
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={() => save("/me/profile", { name, interests, budget_band: budget }, "Profile saved")}>Save profile</button>
      </section>

      <section data-voice-target="privacy" className="card p-5">
        <h2 className="flex items-center gap-2 font-bold"><ShieldCheck className="h-5 w-5 text-brand-700" /> Privacy</h2>
        <div className="mt-2 divide-y divide-cream-200">
          <Toggle label="Pre-tick “count in Sector 2 trends” at checkout" description="Shared purchases send neighbours a live alert and count toward totals shown once 3 or more buy. You still choose at every checkout." checked={user.privacy.share_purchases_to_feed} disabled={busy} onChange={(v) => setPrivacy("share_purchases_to_feed", v)} />
          <Toggle label="Show my first name on new posts" description="Otherwise your posts show “A neighbour in Sector 2”." checked={user.privacy.show_name_on_posts} disabled={busy} onChange={(v) => setPrivacy("show_name_on_posts", v)} />
          <Toggle label="Show my first name in purchase alerts" description="Neighbours see “Priya N. just bought…” instead of “A neighbour in Sector 2 just bought…”. Turning it off hides your name on earlier alerts too." checked={Boolean(user.privacy.show_name_in_proof)} disabled={busy} onChange={(v) => setPrivacy("show_name_in_proof", v)} />
          <Toggle label="People Like Me recommendations" description="Use your interests, anonymously, to match products popular with similar neighbours." checked={user.privacy.allow_people_like_me} disabled={busy} onChange={(v) => setPrivacy("allow_people_like_me", v)} />
        </div>
      </section>

      <section className="card grid grid-cols-2 gap-3 p-5 text-center">
        <div><div className="text-2xl font-bold">{posts?.length ?? "–"}</div><div className="text-xs muted">community posts</div></div>
        <div><div className="text-2xl font-bold">{reviews?.length ?? "–"}</div><div className="text-xs muted">verified reviews</div></div>
      </section>

      <button className="btn btn-secondary w-full" onClick={async () => { await logout(); nav("/"); }}><LogOut className="h-4 w-4" /> Sign out</button>

      <Modal open={Boolean(withdrawAsk)} onClose={() => setWithdrawAsk(null)} title="Stop sharing purchases?" footer={<>
        <button className="btn btn-secondary" onClick={() => { void save("/me/privacy", { privacy: withdrawAsk }, "Future purchases won't be pre-ticked"); setWithdrawAsk(null); }}>Future purchases only</button>
        <button className="btn btn-primary" onClick={() => { void save("/me/privacy", { privacy: withdrawAsk, withdraw_past: true }, "Your past purchases no longer count in trends"); setWithdrawAsk(null); }}>Also remove past purchases</button>
      </>}>
        <p className="text-sm text-ink-700">We'll stop pre-ticking sharing at checkout. You can also remove every past purchase from community trends right now; the totals update straight away.</p>
      </Modal>
    </div>
  );
}
