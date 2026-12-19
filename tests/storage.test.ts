import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { JsonStorageAdapter } from "../src/store/JsonStorageAdapter";
import { SEED_DIR, tempDir } from "./helpers";

const dirs: string[] = [];
const fresh = () => {
  const d = tempDir();
  dirs.push(d);
  const s = new JsonStorageAdapter({ dataDir: d, seedDir: SEED_DIR });
  s.init();
  return { s, d };
};
afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

describe("JsonStorageAdapter", () => {
  it("initialises every collection from seed with no sessions", () => {
    const { s } = fresh();
    expect(s.read("vendors").length).toBe(7);
    expect(s.read("products").length).toBe(24);
    expect(s.read("sessions")).toEqual([]);
    expect(s.findById("localities", "loc_hsr_s2")?.is_locked).toBe(true);
  });

  it("shifts seed timestamps so the newest data is recent", () => {
    const { s } = fresh();
    const newest = Math.max(...s.read("orders").map((o) => Date.parse(o.created_at)));
    expect(Date.now() - newest).toBeLessThan(24 * 3600_000);
  });

  it("serializes concurrent writes without losing updates", async () => {
    const { s } = fresh();
    const before = s.findById("products", "prd_milk")!.stock;
    await Promise.all(Array.from({ length: 25 }, () =>
      s.transaction(["products"], (d) => { d.products.find((p) => p.id === "prd_milk")!.stock -= 1; })));
    expect(s.findById("products", "prd_milk")!.stock).toBe(before - 25);
  });

  it("refuses invalid data and leaves files untouched", async () => {
    const { s } = fresh();
    await expect(s.update("products", "prd_milk", { price_inr: 10.5 } as never)).rejects.toThrow(/invalid/i);
    expect(s.findById("products", "prd_milk")!.price_inr).toBe(62);
  });

  it("rolls an interrupted multi-file transaction forward from the journal", async () => {
    const { s, d } = fresh();
    s.faultInjection = { crashAfter: "first_file" };
    await expect(s.transaction(["products", "orders"], (dr) => {
      dr.products.find((p) => p.id === "prd_milk")!.stock = 1;
      dr.orders[0].qty = 9;
    })).rejects.toThrow(/Simulated crash/);
    expect(fs.existsSync(path.join(d, ".journal.json"))).toBe(true);
    // A new adapter (server restart) completes the transaction before accepting writes.
    s.faultInjection = null;
    const restarted = new JsonStorageAdapter({ dataDir: d, seedDir: SEED_DIR });
    restarted.init();
    expect(restarted.findById("products", "prd_milk")!.stock).toBe(1);
    expect(restarted.read("orders")[0].qty).toBe(9);
    expect(fs.existsSync(path.join(d, ".journal.json"))).toBe(false);
  });

  it("a crash before the journal is committed changes nothing", async () => {
    const { s, d } = fresh();
    fs.writeFileSync(path.join(d, ".journal.json"), "{ torn");
    const restarted = new JsonStorageAdapter({ dataDir: d, seedDir: SEED_DIR });
    restarted.init();
    expect(restarted.findById("products", "prd_milk")!.stock).toBe(80);
    expect(s.read("products").length).toBe(24);
  });

  it("resetDemoData restores seeds and clears sessions", async () => {
    const { s } = fresh();
    await s.update("products", "prd_milk", { stock: 0 });
    await s.insert("sessions", { id: "ses_x", token_hash: "h", user_id: "usr_c01", created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 1e6).toISOString(), last_seen_at: new Date().toISOString(), revoked_at: null });
    await s.resetDemoData();
    expect(s.findById("products", "prd_milk")!.stock).toBe(80);
    expect(s.read("sessions")).toEqual([]);
  });
});
