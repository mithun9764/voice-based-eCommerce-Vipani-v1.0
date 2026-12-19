/**
 * VoiceLogProcessor — append-only audit trail of voice commands in /json/voice_logs.json.
 * Transcripts and replies are redacted (emails, one-time codes, long digit runs) before
 * they are stored, and the log is capped so the demo file never grows without bound.
 */
import type { Role, VoiceLog, VoiceLogStatus } from "../types";
import { newId } from "../utils/ids";
import { nowIso, requireRole, type Actor, type ProcessorContext } from "./context";

const MAX_LOGS = 1000;
const STATUSES: VoiceLogStatus[] = ["success", "needs_confirmation", "confirmed", "cancelled", "denied", "error", "unrecognized"];

export interface VoiceLogInput {
  user_id: string | null;
  role: Role | "guest";
  route: string;
  transcript: string;
  detected_intent: string;
  status: VoiceLogStatus;
  spoken_reply: string;
}

/** Remove things that must never sit in an audit log in clear text. */
export function redact(text: string): string {
  return text
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
    .replace(/\b[\w.+-]+\s+at\s+[\w-]+\s+dot\s+\w+(\s+dot\s+\w+)?\b/gi, "[email]")
    .replace(/\b(\d[\s-]?){6,}\b/g, "[number]")
    .replace(/\b(code|otp|pin)(\s+is)?\s+[\w\s]{1,40}$/gi, "$1 [redacted]");
}

export class VoiceLogProcessor {
  constructor(private ctx: ProcessorContext) {}

  async log(input: VoiceLogInput): Promise<VoiceLog> {
    const entry: VoiceLog = {
      id: newId("vlog"),
      user_id: input.user_id,
      role: input.role,
      route: input.route.slice(0, 120) || "/",
      transcript: redact(input.transcript).slice(0, 300),
      detected_intent: input.detected_intent.slice(0, 60),
      status: input.status,
      spoken_reply: redact(input.spoken_reply).slice(0, 500),
      created_at: nowIso(this.ctx),
    };
    await this.ctx.store.transaction(["voice_logs"], (d) => {
      d.voice_logs.push(entry);
      if (d.voice_logs.length > MAX_LOGS) d.voice_logs.splice(0, d.voice_logs.length - MAX_LOGS);
    });
    return entry;
  }

  /** Admin only. Newest first, with optional filters. */
  list(actor: Actor | null, opts: { limit?: number; status?: unknown; role?: unknown; q?: unknown } = {}): VoiceLog[] {
    requireRole(actor, "admin");
    const limit = Math.min(Math.max(Number(opts.limit) || 200, 1), MAX_LOGS);
    const q = typeof opts.q === "string" ? opts.q.trim().toLowerCase() : "";
    return this.ctx.store.read("voice_logs")
      .filter((l) => !opts.status || (STATUSES.includes(opts.status as VoiceLogStatus) && l.status === opts.status))
      .filter((l) => !opts.role || l.role === opts.role)
      .filter((l) => !q || l.transcript.toLowerCase().includes(q) || l.detected_intent.includes(q))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
  }

  /** Aggregate counts for the admin summary. */
  stats(actor: Actor | null, sinceIso?: string) {
    requireRole(actor, "admin");
    const logs = this.ctx.store.read("voice_logs").filter((l) => !sinceIso || l.created_at >= sinceIso);
    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, logs.filter((l) => l.status === s).length])) as Record<VoiceLogStatus, number>;
    return { total: logs.length, by_status: byStatus };
  }
}
