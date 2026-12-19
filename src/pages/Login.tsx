import { useState } from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { KeyRound, Mail, ShieldCheck, Store, UserRound } from "lucide-react";
import { api, ApiError } from "../utils/api";
import { homePathFor, useAuth } from "../hooks/useAuth";
import type { User, Vendor } from "../types";
import { DemoBanner, Logo } from "../components/layout";
import { DemoNote, Field, LocalityPill } from "../components/ui";
import { VoiceHintChip } from "../components/VoiceHintChip";

const DEMO_ACCOUNTS = [
  { group: "Customers", icon: UserRound, items: [
    { email: "ananya@vipani.demo", note: "Hero demo: buy RainGrip sandals" },
    { email: "rahul@vipani.demo", note: "Has orders & posts" },
    { email: "meera@vipani.demo", note: "Bought RainGrip sandals" },
  ] },
  { group: "Vendors", icon: Store, items: [
    { email: "footwear@vipani.demo", note: "HSR Footwear Studio" },
    { email: "urbanbrew@vipani.demo", note: "Urban Brew Corner" },
    { email: "stationery@vipani.demo", note: "Pending approval" },
  ] },
  { group: "Admin", icon: ShieldCheck, items: [{ email: "admin@vipani.demo", note: "Platform admin" }] },
];

export default function Login() {
  const { user, setMe } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [demoOtp, setDemoOtp] = useState<string | null>(null);
  const [step, setStep] = useState<"email" | "otp">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (user) return <Navigate to={homePathFor(user)} replace />;

  const requestOtp = async (addr = email) => {
    setBusy(true); setError(null);
    try {
      const r = await api<{ email: string; demo_otp: string }>("/auth/request-otp", { body: { email: addr } });
      setEmail(r.email); setDemoOtp(r.demo_otp); setOtp(""); setStep("otp");
    } catch (e) { setError((e as ApiError).message); } finally { setBusy(false); }
  };

  const verify = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await api<{ user: User; vendor: Vendor | null }>("/auth/verify", { body: { email, otp } });
      setMe(r);
      const from = (loc.state as { from?: string } | null)?.from;
      const dest = homePathFor(r.user);
      nav(dest === "/onboarding" ? `/onboarding${params.get("role") ? `?role=${params.get("role")}` : ""}` : from && r.user.role === "customer" ? from : dest, { replace: true });
    } catch (err) { setError((err as ApiError).message); } finally { setBusy(false); }
  };

  return (
    <div className="min-h-dvh">
      <DemoBanner />
      <div className="mx-auto grid max-w-5xl gap-8 px-4 py-8 md:grid-cols-2 md:py-14">
        <div>
          <Logo />
          <h1 className="mt-8 text-3xl font-extrabold">Sign in to your neighbourhood</h1>
          <p className="mt-2 text-ink-700">New here? The same steps create your account.</p>
          <div className="mt-4"><LocalityPill /></div>
          <VoiceHintChip className="mt-3" />

          <div className="card mt-6 p-5">
            {step === "email" ? (
              <form onSubmit={(e) => { e.preventDefault(); void requestOtp(); }} className="space-y-4">
                <Field label="Email">
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
                    <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input pl-9" placeholder="you@example.com" />
                  </div>
                </Field>
                {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
                <button className="btn btn-primary w-full" disabled={busy || !email}>{busy ? "Sending…" : "Send one-time code"}</button>
              </form>
            ) : (
              <form onSubmit={verify} className="space-y-4">
                <p className="text-sm">We sent a 6-digit code to <strong>{email}</strong>.</p>
                {demoOtp && (
                  <DemoNote>
                    <strong>Demo authentication:</strong> no email is actually sent. Your code is{" "}
                    <button type="button" className="font-mono text-sm font-bold underline" onClick={() => setOtp(demoOtp)}>{demoOtp}</button> (tap to fill).
                  </DemoNote>
                )}
                <Field label="One-time code">
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
                    <input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} className="input pl-9 font-mono tracking-[0.4em]" placeholder="••••••" autoFocus />
                  </div>
                </Field>
                {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
                <button className="btn btn-primary w-full" disabled={busy || otp.length !== 6}>{busy ? "Verifying…" : "Verify & continue"}</button>
                <div className="flex justify-between text-sm">
                  <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={() => setStep("email")}>Change email</button>
                  <button type="button" className="font-semibold text-brand-700 hover:underline" disabled={busy} onClick={() => requestOtp()}>Resend code</button>
                </div>
              </form>
            )}
          </div>
        </div>

        <aside className="card h-fit p-5">
          <h2 className="font-bold">Demo accounts</h2>
          <p className="mt-1 text-xs muted">Fictional people and shops. Pick one to get a demo code instantly.</p>
          <div className="mt-4 space-y-4">
            {DEMO_ACCOUNTS.map(({ group, icon: Icon, items }) => (
              <div key={group}>
                <h3 className="label flex items-center gap-1.5"><Icon className="h-3.5 w-3.5" /> {group}</h3>
                <ul className="space-y-1.5">
                  {items.map((a) => (
                    <li key={a.email}>
                      <button className="flex w-full items-center justify-between gap-2 rounded-xl border border-cream-200 bg-white px-3 py-2 text-left text-sm hover:border-brand-600"
                        onClick={() => { setEmail(a.email); void requestOtp(a.email); }} disabled={busy}>
                        <span className="font-mono text-xs">{a.email}</span>
                        <span className="text-xs muted">{a.note}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs muted">Other customers: priya, karthik, arjun, sneha, vikram, divya, rohan, fatima, nikhil @vipani.demo. Vendors: freshbasket, nammahome, greennest, techhub @vipani.demo.</p>
        </aside>
      </div>
    </div>
  );
}
