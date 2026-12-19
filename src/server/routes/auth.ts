import { Router, type CookieOptions } from "express";
import type { Container } from "../../processors";
import type { AppConfig } from "../config";
import { SESSION_COOKIE, mustActor, requireAuth } from "../middleware/auth";
import { rateLimit } from "../middleware/security";
import { INTEREST_OPTIONS } from "../../processors/UserProcessor";
import { CATEGORIES } from "../../utils/catalog";

export function authRoutes(c: Container, cfg: AppConfig) {
  const r = Router();
  const cookieOpts = (): CookieOptions => ({
    httpOnly: true,
    sameSite: "lax",
    secure: cfg.isProd,
    path: "/",
    maxAge: c.ctx.settings.sessionTtlHours * 3600_000,
  });

  /** Public view of the signed-in user (+ their shop if vendor). */
  const me = (userId: string) => {
    const user = c.users.getUser(userId);
    const vendor = user.role === "vendor" ? c.store.read("vendors").find((v) => v.owner_user_id === user.id) ?? null : null;
    return { user, vendor };
  };

  r.get("/meta", (_req, res) => {
    res.json({ interests: INTEREST_OPTIONS, categories: CATEGORIES, settings: {
      cpm_inr: c.ctx.settings.cpmInr, proof_threshold: c.ctx.settings.proofThreshold,
      proof_window_days: c.ctx.settings.proofWindowDays, max_qty: c.ctx.settings.maxQtyPerOrder,
    } });
  });

  r.post("/auth/request-otp", rateLimit({ windowMs: 60_000, max: 10, key: (req) => `otp:${req.ip}` }), (req, res) => {
    res.json(c.users.requestOtp(req.body?.email));
  });

  r.post("/auth/verify", rateLimit({ windowMs: 60_000, max: 20, key: (req) => `verify:${req.ip}` }), async (req, res) => {
    const result = await c.users.registerWithOtpOrEmail(req.body?.email, req.body?.otp);
    res.cookie(SESSION_COOKIE, result.token, cookieOpts());
    res.json({ ...me(result.user.id), is_new: result.is_new });
  });

  r.post("/auth/logout", async (req, res) => {
    await c.users.logout(req.cookies?.[SESSION_COOKIE]);
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.json({ ok: true });
  });

  r.get("/auth/me", (req, res) => {
    if (!req.auth) return res.json({ user: null, vendor: null });
    res.json(me(req.auth.user.id));
  });

  r.post("/auth/role", requireAuth, async (req, res) => {
    const user = await c.users.selectRole(mustActor(req).id, req.body?.role);
    res.json(me(user.id));
  });

  r.post("/onboarding/customer", requireAuth, async (req, res) => {
    const user = await c.users.completeCustomerOnboarding(mustActor(req).id, req.body ?? {});
    res.json(me(user.id));
  });

  r.patch("/me/profile", requireAuth, async (req, res) => {
    const user = await c.users.updateProfile(mustActor(req).id, req.body ?? {});
    res.json(me(user.id));
  });

  r.patch("/me/privacy", requireAuth, async (req, res) => {
    const user = await c.users.updatePrivacySettings(mustActor(req).id, req.body?.privacy, req.body?.withdraw_past === true);
    res.json(me(user.id));
  });

  r.post("/me/avatar", requireAuth, async (req, res) => {
    const user = await c.users.uploadIdentityPhoto(mustActor(req).id, req.body?.url ?? null);
    res.json(me(user.id));
  });

  return r;
}
