/**
 * VoiceIntentProcessor — the role-aware router behind POST /api/voice/intent.
 *
 *   transcript ─► normalise (en/hi/kn) ─► pending "yes/no"? ─► role command table
 *              ─► shopping parser ─► processors (same rules as the UI) ─► reply + ui_actions
 *
 * It owns only conversation concerns: role checks, spoken confirmations for
 * destructive or financial actions (2-minute server-side tokens), short-lived
 * "this/it" context, and the audit log. All business logic stays in the processors.
 * To add a command, append a VoiceCommand to one of the modules in ./voice/handlers.
 */
import type { Role, User, VoiceLogStatus, VoiceTurnResponse, VoiceUiAction } from "../types";
import { AppError, badRequest } from "../utils/errors";
import { newId } from "../utils/ids";
import type { CheckoutItem } from "./OrderProcessor";
import { adminCommands } from "./voice/handlers/admin";
import { customerCommands } from "./voice/handlers/customer";
import { generalCommands } from "./voice/handlers/general";
import { vendorCommands } from "./voice/handlers/vendor";
import { detectLanguage, normalize, stripFiller } from "./voice/language";
import { handleShopping, parseShopping } from "./voice/shopping";
import type { Audience, ConfirmOptions, HandlerResult, VoiceCommand, VoiceDeps, VoiceMemory, VoiceTurn } from "./voice/types";

const CONFIRM_TTL_MS = 2 * 60_000;
const MEMORY_TTL_MS = 15 * 60_000;
const MAX_REPLY = 360;

const YES = /^(yes|yeah|yep|yup|ya|confirm|confirmed|sure|ok|okay|go ahead|do it|place it|post it|haan|ji)( please| confirm| go ahead| do it| place it| post it)*(?<share> and share( it)?| share it)?(?<private>,? (but |and )?(don t|do not|dont|without) shar(e|ing)( it)?| privately| keep it private)?$/;
const NO = /^(no|nope|nah|cancel|cancel it|stop|don t|do not|never mind|nevermind|not now|wait|no thanks)( thanks| it| that)?$/;

interface Pending {
  token: string;
  intent: string;
  expiresAt: number;
  run: (o: ConfirmOptions) => Promise<HandlerResult>;
}

export interface VoiceTurnInput {
  transcript?: unknown;
  current_route?: unknown;
  active_product_id?: unknown;
  lang?: unknown;
  confirm_token?: unknown;
  cart?: unknown;
}

const ROLE_NAMES: Record<Audience, string> = { guest: "signed-out visitors", customer: "customers", vendor: "shop owners", admin: "admins" };

export class VoiceIntentProcessor {
  private pending = new Map<string, Pending>();
  private memory = new Map<string, VoiceMemory>();
  private readonly lead: VoiceCommand[];
  private readonly roleCommands: VoiceCommand[];
  private readonly tail: VoiceCommand[];

  constructor(private d: VoiceDeps) {
    const pick = (names: string[]) => generalCommands.filter((c) => names.includes(c.name));
    this.lead = pick(["stop", "help", "greet", "logout"]);
    this.roleCommands = [...adminCommands, ...vendorCommands, ...customerCommands];
    this.tail = pick(["navigate", "auth_demo", "auth_email", "auth_code", "select_role"]);
  }

  /** Every command, in matching order (exposed for docs and tests). */
  get commands(): VoiceCommand[] {
    return [...this.lead, ...this.roleCommands, ...this.tail];
  }

  /**
   * Handle one spoken (or typed) turn. `user` comes from the session cookie only;
   * `convKey` identifies the conversation for "this/it" context.
   */
  async handleTurn(input: VoiceTurnInput, user: User | null, convKey: string): Promise<VoiceTurnResponse> {
    const transcript = typeof input.transcript === "string" ? input.transcript.trim() : "";
    if (!transcript) throw badRequest("Say or type what you'd like to do.");
    if (transcript.length > 300) throw badRequest("Please keep voice requests under 300 characters.");

    const turn = this.buildTurn(input, transcript, user, convKey);
    let result: HandlerResult;
    let confirmation: VoiceTurnResponse["confirmation"];
    try {
      result = await this.route(turn, input.confirm_token);
      if (result.confirm) {
        if (!user) {
          result = { intent: result.intent, status: "denied", reply: "Please sign in first." };
        } else {
          const token = newId("vc");
          const expiresAt = this.d.ctx.clock().getTime() + CONFIRM_TTL_MS;
          this.pending.set(user.id, { token, intent: result.intent, expiresAt, run: result.confirm.run });
          confirmation = { token, prompt: result.confirm.prompt, expires_at: new Date(expiresAt).toISOString() };
          result.status = "needs_confirmation";
          result.actions = [...(result.actions ?? []), { type: "modal", modal: "confirm", title: "Say “yes” to confirm", body: result.confirm.prompt }];
        }
      }
    } catch (err) {
      result = this.fromError(err);
    }

    if (result.remember) {
      this.memory.set(convKey, { ...turn.memory, ...result.remember, at: this.d.ctx.clock().getTime() });
    }
    const actions: VoiceUiAction[] = result.actions ?? [];
    const status: VoiceLogStatus = result.status ?? "success";
    const reply = result.reply.length > MAX_REPLY ? `${result.reply.slice(0, MAX_REPLY - 1).trimEnd()}…` : result.reply;

    await this.d.logs.log({
      user_id: user?.id ?? null, role: turn.role, route: turn.route, transcript,
      detected_intent: result.intent, status, spoken_reply: reply,
    }).catch((e) => console.warn("[voice] could not write voice log:", (e as Error).message));

    return {
      transcript, language: turn.language, intent: result.intent, status,
      spoken_reply: reply, ui_action: actions[0] ?? null, ui_actions: actions,
      data: result.data ?? {}, confirmation, mutated: Boolean(result.mutated),
    };
  }

  /* ---------------------------------------------------------------- routing */

  private async route(turn: VoiceTurn, confirmToken: unknown): Promise<HandlerResult> {
    const key = turn.user?.id;
    const pending = key ? this.pending.get(key) : undefined;
    const yes = YES.exec(turn.text);
    const no = NO.test(turn.text);

    if (pending && key) {
      this.pending.delete(key); // answered, or replaced by a new request
      if (yes || no) {
        if (pending.expiresAt < this.d.ctx.clock().getTime()) {
          return { intent: pending.intent, status: "error", reply: "That confirmation timed out, so nothing was changed. Please ask again." };
        }
        if (no) return { intent: pending.intent, status: "cancelled", reply: "Okay, cancelled. Nothing was changed.", actions: [{ type: "toast", message: "Cancelled", tone: "info" }] };
        if (typeof confirmToken === "string" && confirmToken && confirmToken !== pending.token) {
          return { intent: pending.intent, status: "error", reply: "That confirmation is out of date, so nothing was changed. Please ask again." };
        }
        const share = yes!.groups?.private ? false : yes!.groups?.share ? true : undefined;
        const res = await pending.run({ share });
        return { ...res, status: res.status ?? "confirmed" };
      }
    } else if (yes || (no && turn.text !== "stop" && turn.text !== "cancel")) {
      return { intent: "confirm_none", reply: "There's nothing waiting for a yes or no right now." };
    }

    // 1) Commands the caller's role may run.
    for (const cmd of [...this.lead, ...this.roleCommands, ...this.tail]) {
      if (!cmd.roles.includes(turn.role)) continue;
      for (const re of cmd.patterns) {
        const m = re.exec(turn.text);
        if (!m) continue;
        const res = await cmd.handler(this.d, turn, m);
        if (res) return res;
      }
    }
    // 2) A specific command meant for another role → polite refusal.
    for (const cmd of this.roleCommands) {
      if (cmd.weak || cmd.roles.includes(turn.role)) continue;
      if (cmd.patterns.some((re) => re.test(turn.text))) {
        const who = cmd.roles.map((r) => ROLE_NAMES[r]).join(" and ");
        const demo = cmd.roles.includes("admin") ? "admin" : cmd.roles.includes("vendor") ? "vendor" : "customer";
        return {
          intent: cmd.name, status: "denied",
          reply: turn.role === "guest"
            ? `That's only for ${who}. Say “sign in as the demo ${demo}” to continue.`
            : `That's only for ${who}, and you're signed in as a ${turn.role}.`,
        };
      }
    }
    // 3) Shopping and discovery, for everyone.
    const intent = parseShopping(this.d, turn.transcript, turn.text, turn.language);
    const res = await handleShopping(this.d, turn, intent);
    return { ...res, data: { ...res.data, parsed: intent } };
  }

  private buildTurn(input: VoiceTurnInput, transcript: string, user: User | null, convKey: string): VoiceTurn {
    const now = this.d.ctx.clock().getTime();
    const route = typeof input.current_route === "string" && /^\/[\w\-/?=&%.#]{0,200}$/.test(input.current_route) ? input.current_route : "/";
    const role: Audience = (user?.role as Role | null) ?? "guest";
    const mem = this.memory.get(convKey);
    const memory: VoiceMemory = mem && now - mem.at < MEMORY_TTL_MS ? mem : { at: now };
    if (this.memory.size > 2000) this.memory.clear();

    const exists = (id: unknown): id is string => typeof id === "string" && Boolean(this.d.ctx.store.findById("products", id));
    const fromRoute = /^\/product\/([\w-]+)/.exec(route)?.[1];
    const productId = exists(input.active_product_id) ? input.active_product_id : exists(fromRoute) ? fromRoute : memory.productId;
    const orderId = /^\/review\/([\w-]+)/.exec(route)?.[1];

    const cart: CheckoutItem[] = Array.isArray(input.cart)
      ? input.cart.slice(0, 20)
        .filter((l): l is CheckoutItem => typeof l === "object" && l !== null && typeof (l as CheckoutItem).product_id === "string")
        .map((l) => ({ product_id: l.product_id, qty: Number(l.qty) }))
      : [];

    return {
      turnId: newId("turn"),
      transcript,
      text: stripFiller(normalize(transcript)),
      language: detectLanguage(transcript, typeof input.lang === "string" ? input.lang : undefined),
      actor: user, user, role, route, productId, orderId, cart, memory,
    };
  }

  private fromError(err: unknown): HandlerResult {
    if (err instanceof AppError) {
      return { intent: "error", status: err.status === 401 || err.status === 403 ? "denied" : "error", reply: err.message };
    }
    console.error("[voice] handler failed:", err);
    return { intent: "error", status: "error", reply: "Sorry, something went wrong. Please try again." };
  }
}
