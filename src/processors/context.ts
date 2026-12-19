import type { JsonStorageAdapter } from "../store/JsonStorageAdapter";
import type { User } from "../types";
import { forbidden, unauthorized } from "../utils/errors";

export interface Settings {
  localityId: string;
  /** Illustrative CPM in INR used to estimate the value of organic impressions. */
  cpmInr: number;
  /** Minimum distinct consenting buyers before a purchase count is shown. */
  proofThreshold: number;
  proofWindowDays: number;
  sessionTtlHours: number;
  maxQtyPerOrder: number;
  otpTtlMinutes: number;
  /** n-th order growth: default share of organic exposure that converts (admin simulator slider). */
  conversionFactor: number;
  /** Illustrative paid-ads funnel used to estimate "traditional ad spend" (percent). */
  paidCtrPct: number;
  paidCvrPct: number;
}

export const DEFAULT_SETTINGS: Settings = {
  localityId: "loc_hsr_s2",
  cpmInr: 100,
  proofThreshold: 3,
  proofWindowDays: 7,
  sessionTtlHours: 24,
  maxQtyPerOrder: 10,
  otpTtlMinutes: 10,
  conversionFactor: 0.15,
  paidCtrPct: 1,
  paidCvrPct: 2,
};

export interface ProcessorContext {
  store: JsonStorageAdapter;
  clock: () => Date;
  settings: Settings;
}

/** The authenticated caller. Processors re-check roles and ownership themselves. */
export type Actor = Pick<User, "id" | "role" | "vendor_id" | "status">;

export function requireActor(actor: Actor | null | undefined): Actor {
  if (!actor) throw unauthorized();
  if (actor.status !== "active") throw forbidden("This account is suspended.");
  return actor;
}

export function requireRole(actor: Actor | null | undefined, ...roles: Array<NonNullable<User["role"]>>): Actor {
  const a = requireActor(actor);
  if (!a.role || !roles.includes(a.role)) throw forbidden();
  return a;
}

export const nowIso = (ctx: ProcessorContext) => ctx.clock().toISOString();
