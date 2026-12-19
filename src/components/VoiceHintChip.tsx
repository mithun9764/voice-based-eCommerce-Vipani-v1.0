import { Mic } from "lucide-react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useVoice } from "../hooks/useVoice";
import { hintsFor, type HintRole } from "../utils/voiceHints";

/**
 * "Try saying: …" chip. Hints default to the current role and route; clicking one
 * runs it through the voice assistant exactly as if it had been spoken.
 */
export function VoiceHintChip({ hints, max = 2, className = "", tone = "light" }: {
  hints?: string[]; max?: number; className?: string; tone?: "light" | "dark";
}) {
  const { user } = useAuth();
  const loc = useLocation();
  const voice = useVoice();
  const role: HintRole = (user?.role as HintRole | null) ?? "guest";
  const list = (hints ?? hintsFor(role, `${loc.pathname}${loc.search}`)).slice(0, max);
  if (!list.length) return null;
  const dark = tone === "dark";
  return (
    <p className={`flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs ${dark ? "text-brand-100" : "text-ink-500"} ${className}`}>
      <Mic aria-hidden className={`h-3.5 w-3.5 ${dark ? "text-saffron-500" : "text-brand-700"}`} />
      <span className="font-semibold">Try saying:</span>
      {list.map((h, i) => (
        <span key={h} className="inline-flex items-center gap-1.5">
          {i > 0 && <span aria-hidden>or</span>}
          <button
            type="button"
            onClick={() => void voice.send(h)}
            className={`rounded-full px-2 py-0.5 font-semibold transition ${dark ? "bg-white/10 text-white hover:bg-white/20" : "bg-brand-50 text-brand-800 hover:bg-brand-100"}`}
            title="Run this voice command"
          >
            “{h}”
          </button>
        </span>
      ))}
    </p>
  );
}
