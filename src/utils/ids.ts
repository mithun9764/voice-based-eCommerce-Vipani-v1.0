import { randomBytes, createHash } from "node:crypto";

/** Unique, unguessable record id with a readable prefix, e.g. `ord_k3x9...`. */
export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(9).toString("base64url").replace(/[-_]/g, "x").toLowerCase()}`;
}

export function secureToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
