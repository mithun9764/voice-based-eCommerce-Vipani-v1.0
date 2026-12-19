import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { createContainer, type Container } from "../src/processors";
import { createApp } from "../src/server/app";
import { config } from "../src/server/config";

export const SEED_DIR = path.resolve("seed");

export function tempDir(prefix = "vipani-test-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export interface TestEnv {
  dir: string;
  c: Container;
  app: ReturnType<typeof createApp>;
  clock: { now: Date };
  cleanup: () => void;
}

export function makeEnv(): TestEnv {
  const dir = tempDir();
  const clock = { now: new Date() };
  const c = createContainer({ dataDir: path.join(dir, "json"), seedDir: SEED_DIR, clock: () => clock.now });
  const app = createApp(c, {
    ...config,
    isProd: false,
    dataDir: path.join(dir, "json"),
    uploadsDir: path.join(dir, "uploads"),
    clientDist: path.join(dir, "no-dist"),
    elevenlabs: { ...config.elevenlabs, apiKey: "" },
  });
  return { dir, c, app, clock, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

/** Sign in through the real demo OTP flow and return an authenticated supertest agent. */
export async function login(app: TestEnv["app"], email: string) {
  const agent = request.agent(app);
  const otp = await agent.post("/api/auth/request-otp").set("x-vipani-client", "web").send({ email });
  if (otp.status !== 200) throw new Error(`OTP failed: ${otp.status} ${JSON.stringify(otp.body)}`);
  const v = await agent.post("/api/auth/verify").set("x-vipani-client", "web").send({ email, otp: otp.body.demo_otp });
  if (v.status !== 200) throw new Error(`Verify failed: ${v.status} ${JSON.stringify(v.body)}`);
  const wrap = (m: "get" | "post" | "patch" | "delete") => (url: string) => agent[m](url).set("x-vipani-client", "web");
  return { agent, user: v.body.user, get: wrap("get"), post: wrap("post"), patch: wrap("patch"), del: wrap("delete") };
}

export const key = () => `test-${Math.random().toString(36).slice(2, 12)}`;
