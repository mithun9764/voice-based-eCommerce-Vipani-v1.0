import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../utils/errors";
import { StorageValidationError } from "../../store/JsonStorageAdapter";

/** Basic hardening headers. The CSP is only applied to the production bundle. */
export function securityHeaders(isProd: boolean) {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "microphone=(self), camera=(), geolocation=()");
    if (isProd) {
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; img-src 'self' https: data: blob:; media-src 'self' https: blob:; " +
          "style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
      );
    }
    next();
  };
}

/**
 * CSRF mitigation: state-changing API calls must carry a custom header. Browsers
 * cannot send it cross-site without a CORS preflight, which this server never grants.
 */
export function requireClientHeader(req: Request, _res: Response, next: NextFunction) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (req.get("x-vipani-client") !== "web") {
    return next(new AppError(403, "csrf", "Missing client header. Reload the page and try again."));
  }
  next();
}

/** Tiny in-memory sliding-window rate limiter (single-server MVP). */
export function rateLimit(opts: { windowMs: number; max: number; key?: (req: Request) => string }) {
  const hits = new Map<string, number[]>();
  return (req: Request, _res: Response, next: NextFunction) => {
    const k = opts.key ? opts.key(req) : `${req.ip}:${req.auth?.user.id ?? "anon"}`;
    const now = Date.now();
    const list = (hits.get(k) ?? []).filter((t) => now - t < opts.windowMs);
    if (list.length >= opts.max) return next(new AppError(429, "rate_limited", "Too many requests. Please slow down."));
    list.push(now);
    hits.set(k, list);
    if (hits.size > 5000) hits.clear();
    next();
  };
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  const e = err as { type?: string; status?: number; code?: string; message?: string };
  if (e?.type === "entity.parse.failed") {
    return res.status(400).json({ error: { code: "bad_json", message: "Request body is not valid JSON." } });
  }
  if (e?.type === "entity.too.large" || e?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: { code: "too_large", message: "That file or request is too large." } });
  }
  if (err instanceof StorageValidationError) {
    console.error("[storage]", err.message);
    return res.status(500).json({ error: { code: "storage", message: "The data store rejected an invalid update. Nothing was saved." } });
  }
  console.error(err);
  res.status(500).json({ error: { code: "internal", message: "Something went wrong on our side. Please try again." } });
}
