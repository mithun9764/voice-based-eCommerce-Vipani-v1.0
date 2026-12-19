import express from "express";
import cookieParser from "cookie-parser";
import fs from "node:fs";
import path from "node:path";
import type { Container } from "../processors";
import type { AppConfig } from "./config";
import { ElevenLabsService } from "./elevenlabs";
import { attachSession } from "./middleware/auth";
import { errorHandler, requireClientHeader, securityHeaders } from "./middleware/security";
import { authRoutes } from "./routes/auth";
import { catalogRoutes } from "./routes/catalog";
import { commerceRoutes } from "./routes/commerce";
import { adminRoutes, vendorRoutes } from "./routes/dashboards";
import { mediaRoutes } from "./routes/media";
import { notFound } from "../utils/errors";

export function createApp(c: Container, cfg: AppConfig) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");
  app.use(securityHeaders(cfg.isProd));
  app.use(express.json({ limit: "200kb" }));
  app.use(cookieParser());

  const eleven = new ElevenLabsService(cfg.elevenlabs);
  const clearUploads = () => {
    if (!fs.existsSync(cfg.uploadsDir)) return;
    for (const f of fs.readdirSync(cfg.uploadsDir)) if (f !== ".gitkeep") fs.rmSync(path.join(cfg.uploadsDir, f), { force: true });
  };

  const api = express.Router();
  api.use(requireClientHeader);
  api.use(attachSession(c));
  api.get("/health", (_req, res) => res.json({ ok: true, time: c.ctx.clock().toISOString() }));
  api.use(authRoutes(c, cfg));
  api.use(catalogRoutes(c));
  api.use(commerceRoutes(c));
  api.use(mediaRoutes(c, eleven, cfg.uploadsDir));
  api.use("/vendor", vendorRoutes(c));
  api.use("/admin", adminRoutes(c, { clearUploads }));
  api.use((_req, _res, next) => next(notFound("API endpoint")));
  app.use("/api", api);

  // User uploads only. The /json data directory is never served.
  app.use("/uploads", express.static(cfg.uploadsDir, { dotfiles: "deny", index: false, maxAge: "7d" }));

  // Production: serve the built SPA (with client-side routing fallback).
  if (fs.existsSync(cfg.clientDist)) {
    app.use(express.static(cfg.clientDist, { index: false, maxAge: "1h" }));
    app.get(/^\/(?!api|uploads).*/, (_req, res) => res.sendFile(path.join(cfg.clientDist, "index.html")));
  }

  app.use(errorHandler);
  return app;
}
