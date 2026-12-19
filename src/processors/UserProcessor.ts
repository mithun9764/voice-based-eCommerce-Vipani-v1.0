/**
 * UserProcessor — DEMO authentication (email + one-time code shown on screen),
 * onboarding, profile, privacy and server-side sessions.
 *
 * Security notes
 *  - OTPs are kept hashed, in memory only, expire, and allow limited attempts.
 *  - Session tokens are 256-bit random values; only their SHA-256 is persisted.
 *  - Nobody can become admin through the API: the admin account is seeded.
 */
import type { PrivacySettings, Session, User } from "../types";
import { newId, secureToken, sha256 } from "../utils/ids";
import { AppError, badRequest, conflict, forbidden, notFound, unauthorized } from "../utils/errors";
import { nowIso, type ProcessorContext } from "./context";
import { isSafeMediaUrl } from "./validation";
import type { FeedAdProcessor } from "./FeedAdProcessor";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DEFAULT_PRIVACY: PrivacySettings = {
  share_purchases_to_feed: false,
  show_name_on_posts: false,
  allow_people_like_me: false,
  show_name_in_proof: false,
};
export const INTEREST_OPTIONS = [
  "Fresh groceries", "Home essentials", "Footwear", "Coffee & snacks", "Organic living", "Gadgets",
  "Monsoon prep", "Fitness", "Cooking", "Work from home", "Gifting", "Kids & family",
];

interface OtpChallenge { hash: string; expiresAt: number; attempts: number; requests: number[] }

export interface AuthResult { user: User; token: string; is_new: boolean; session: Session }

export class UserProcessor {
  private otps = new Map<string, OtpChallenge>();
  feedAds?: FeedAdProcessor;

  constructor(private ctx: ProcessorContext) {}

  private normalizeEmail(email: unknown): string {
    if (typeof email !== "string" || !EMAIL_RE.test(email.trim())) throw badRequest("Enter a valid email address.");
    return email.trim().toLowerCase();
  }

  /** Step 1 of demo auth. Returns the code so the demo UI can display it (no email is sent). */
  requestOtp(emailInput: unknown): { email: string; demo_otp: string; expires_in_seconds: number; existing_account: boolean } {
    const email = this.normalizeEmail(emailInput);
    const now = this.ctx.clock().getTime();
    const prev = this.otps.get(email);
    const recent = (prev?.requests ?? []).filter((t) => now - t < 10 * 60_000);
    if (recent.length >= 5) throw new AppError(429, "rate_limited", "Too many codes requested. Wait a few minutes and try again.");
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const ttl = this.ctx.settings.otpTtlMinutes * 60;
    this.otps.set(email, { hash: sha256(`${email}:${code}`), expiresAt: now + ttl * 1000, attempts: 0, requests: [...recent, now] });
    const existing = this.ctx.store.read("users").some((u) => u.email === email);
    return { email, demo_otp: code, expires_in_seconds: ttl, existing_account: existing };
  }

  private consumeOtp(email: string, otp: unknown) {
    const ch = this.otps.get(email);
    if (!ch || ch.expiresAt < this.ctx.clock().getTime()) throw unauthorized("That code has expired. Request a new one.");
    if (ch.attempts >= 5) throw new AppError(429, "rate_limited", "Too many wrong attempts. Request a new code.");
    if (typeof otp !== "string" || sha256(`${email}:${otp.trim()}`) !== ch.hash) {
      ch.attempts += 1;
      throw unauthorized("That code is incorrect.");
    }
    this.otps.delete(email);
  }

  /** Verify the OTP; creates the account if the email is new. */
  async registerWithOtpOrEmail(emailInput: unknown, otp: unknown): Promise<AuthResult> {
    const email = this.normalizeEmail(emailInput);
    this.consumeOtp(email, otp);
    return this.ctx.store.transaction(["users", "sessions"], (d) => {
      const at = nowIso(this.ctx);
      let user = d.users.find((u) => u.email === email);
      let isNew = false;
      if (!user) {
        isNew = true;
        user = {
          id: newId("usr"), email, name: email.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
          role: null, locality_id: null, avatar_url: null, interests: [], budget_band: null,
          privacy: { ...DEFAULT_PRIVACY }, onboarding_complete: false, vendor_id: null, status: "active",
          is_demo: false, created_at: at, updated_at: at,
        };
        d.users.push(user);
      }
      if (user.status !== "active") throw forbidden("This account is suspended.");
      const { session, token } = this.newSession(user.id);
      d.sessions = d.sessions.filter((s) => !s.revoked_at && Date.parse(s.expires_at) > this.ctx.clock().getTime());
      d.sessions.push(session);
      return { user, token, is_new: isNew, session };
    });
  }

  /** Login for an existing account only. */
  async login(emailInput: unknown, otp: unknown): Promise<AuthResult> {
    const email = this.normalizeEmail(emailInput);
    if (!this.ctx.store.read("users").some((u) => u.email === email)) throw notFound("Account");
    return this.registerWithOtpOrEmail(email, otp);
  }

  private newSession(userId: string): { session: Session; token: string } {
    const token = secureToken();
    const now = this.ctx.clock();
    return {
      token,
      session: {
        id: newId("ses"), token_hash: sha256(token), user_id: userId, created_at: now.toISOString(),
        expires_at: new Date(now.getTime() + this.ctx.settings.sessionTtlHours * 3600_000).toISOString(),
        last_seen_at: now.toISOString(), revoked_at: null,
      },
    };
  }

  validateSession(token: string | undefined | null): { user: User; session: Session } | null {
    if (!token || typeof token !== "string" || token.length > 200) return null;
    const hash = sha256(token);
    const session = this.ctx.store.read("sessions").find((s) => s.token_hash === hash);
    if (!session || session.revoked_at || Date.parse(session.expires_at) <= this.ctx.clock().getTime()) return null;
    const user = this.ctx.store.findById("users", session.user_id);
    if (!user || user.status !== "active") return null;
    return { user, session };
  }

  async logout(token: string | undefined | null): Promise<void> {
    if (!token) return;
    const hash = sha256(token);
    await this.ctx.store.transaction(["sessions"], (d) => {
      const s = d.sessions.find((x) => x.token_hash === hash);
      if (s && !s.revoked_at) s.revoked_at = nowIso(this.ctx);
    });
  }

  /** Choose customer or vendor once, after first sign-in. Admin can never be self-assigned. */
  async selectRole(userId: string, role: unknown): Promise<User> {
    if (role === "admin") throw forbidden("The admin role cannot be self-assigned.");
    if (role !== "customer" && role !== "vendor") throw badRequest("Role must be customer or vendor.");
    return this.mutateUser(userId, (u) => {
      if (u.role && u.role !== role) throw conflict(`This account is already registered as a ${u.role}.`);
      u.role = role;
    });
  }

  async completeCustomerOnboarding(userId: string, input: {
    name?: unknown; accept_locality?: unknown; interests?: unknown; privacy?: unknown; avatar_url?: unknown; budget_band?: unknown;
  }): Promise<User> {
    if (input.accept_locality !== true) throw badRequest("Please confirm HSR Layout Sector 2 as your locality to continue.");
    return this.mutateUser(userId, (u) => {
      if (u.role !== "customer") throw forbidden("Only customer accounts complete customer onboarding.");
      this.applyProfile(u, input);
      if (input.privacy !== undefined) u.privacy = this.parsePrivacy(input.privacy, u.privacy);
      if (input.avatar_url !== undefined) u.avatar_url = this.parseAvatar(input.avatar_url);
      u.locality_id = this.ctx.settings.localityId;
      u.onboarding_complete = true;
    });
  }

  async updateProfile(userId: string, input: { name?: unknown; interests?: unknown; budget_band?: unknown }): Promise<User> {
    return this.mutateUser(userId, (u) => this.applyProfile(u, input));
  }

  /** Optional profile avatar (NOT identity verification). Pass null to remove. */
  async uploadIdentityPhoto(userId: string, url: unknown): Promise<User> {
    return this.mutateUser(userId, (u) => { u.avatar_url = this.parseAvatar(url); });
  }

  /**
   * Update privacy. When `withdraw_past` is true and purchase sharing is turned off,
   * consent is withdrawn from every past order and purchase proof is recomputed.
   */
  async updatePrivacySettings(userId: string, privacy: unknown, withdrawPast = false): Promise<User> {
    const user = await this.mutateUser(userId, (u) => { u.privacy = this.parsePrivacy(privacy, u.privacy); });
    if (withdrawPast && !user.privacy.share_purchases_to_feed && this.feedAds) {
      await this.feedAds.withdrawPurchaseConsent(userId, "all");
    }
    return user;
  }

  getUser(userId: string): User {
    const u = this.ctx.store.findById("users", userId);
    if (!u) throw notFound("User");
    return u;
  }

  listUsers(): User[] {
    return this.ctx.store.read("users");
  }

  async setUserStatus(targetId: string, status: unknown): Promise<User> {
    if (status !== "active" && status !== "suspended") throw badRequest("Invalid status.");
    return this.ctx.store.transaction(["users", "sessions"], (d) => {
      const u = d.users.find((x) => x.id === targetId);
      if (!u) throw notFound("User");
      if (u.role === "admin") throw forbidden("Admin accounts cannot be suspended.");
      u.status = status;
      u.updated_at = nowIso(this.ctx);
      if (status === "suspended") for (const s of d.sessions) if (s.user_id === u.id && !s.revoked_at) s.revoked_at = nowIso(this.ctx);
      return u;
    });
  }

  /* ---------------------------------------------------------------- helpers */

  private async mutateUser(userId: string, fn: (u: User) => void): Promise<User> {
    return this.ctx.store.transaction(["users"], (d) => {
      const u = d.users.find((x) => x.id === userId);
      if (!u) throw notFound("User");
      fn(u);
      u.updated_at = nowIso(this.ctx);
      return u;
    });
  }

  private applyProfile(u: User, input: { name?: unknown; interests?: unknown; budget_band?: unknown }) {
    if (input.name !== undefined) {
      if (typeof input.name !== "string" || input.name.trim().length < 2 || input.name.trim().length > 60) {
        throw badRequest("Name must be 2–60 characters.");
      }
      u.name = input.name.trim();
    }
    if (input.interests !== undefined) {
      if (!Array.isArray(input.interests) || input.interests.length > 12) throw badRequest("Choose up to 12 interests.");
      u.interests = [...new Set(input.interests.filter((i): i is string => typeof i === "string" && INTEREST_OPTIONS.includes(i)))];
    }
    if (input.budget_band !== undefined) {
      if (![null, "budget", "mid", "premium"].includes(input.budget_band as string | null)) throw badRequest("Invalid budget preference.");
      u.budget_band = input.budget_band as User["budget_band"];
    }
  }

  private parsePrivacy(input: unknown, current: PrivacySettings): PrivacySettings {
    if (typeof input !== "object" || input === null) throw badRequest("Invalid privacy settings.");
    const out = { ...current };
    for (const key of Object.keys(DEFAULT_PRIVACY) as Array<keyof PrivacySettings>) {
      const v = (input as Record<string, unknown>)[key];
      if (v !== undefined) {
        if (typeof v !== "boolean") throw badRequest(`Privacy setting ${key} must be true or false.`);
        out[key] = v;
      }
    }
    return out;
  }

  private parseAvatar(url: unknown): string | null {
    if (url === null || url === "") return null;
    if (!isSafeMediaUrl(url, "image")) throw badRequest("Avatar must be an uploaded image or an https image URL.");
    return url as string;
  }
}
