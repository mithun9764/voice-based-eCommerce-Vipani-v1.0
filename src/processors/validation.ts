/** Shared input validation helpers used by processors. */
import { badRequest } from "../utils/errors";

/**
 * Media URLs may be: files uploaded through /api/uploads (/uploads/...), bundled demo
 * media (/media/...), or https URLs. Anything else (javascript:, data:, http:) is refused.
 */
export function isSafeMediaUrl(url: unknown, _kind: "image" | "video" | "any" = "any"): boolean {
  if (typeof url !== "string" || url.length > 500) return false;
  if (/^\/(uploads|media)\/[\w./-]+$/.test(url) && !url.includes("..")) return true;
  try {
    const u = new URL(url);
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

export function str(v: unknown, field: string, opts: { min?: number; max?: number; optional?: boolean } = {}): string {
  const { min = 1, max = 500, optional = false } = opts;
  if ((v === undefined || v === null || v === "") && optional) return "";
  if (typeof v !== "string") throw badRequest(`${field} is required.`);
  const t = v.trim();
  if (t.length < min || t.length > max) throw badRequest(`${field} must be ${min}–${max} characters.`);
  return t;
}

export function int(v: unknown, field: string, opts: { min?: number; max?: number } = {}): number {
  const { min = 0, max = 10_000_000 } = opts;
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) {
    throw badRequest(`${field} must be a whole number between ${min} and ${max}.`);
  }
  return n;
}

export function bool(v: unknown, field: string): boolean {
  if (typeof v !== "boolean") throw badRequest(`${field} must be true or false.`);
  return v;
}

export function stringList(v: unknown, field: string, maxItems = 12, maxLen = 40): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > maxItems) throw badRequest(`${field} must be a list of up to ${maxItems} items.`);
  return [...new Set(v.map((x) => {
    if (typeof x !== "string" || !x.trim() || x.length > maxLen) throw badRequest(`Each ${field} entry must be 1–${maxLen} characters.`);
    return x.trim().toLowerCase();
  }))];
}
