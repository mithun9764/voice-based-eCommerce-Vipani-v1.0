/**
 * JsonStorageAdapter — the only module that touches /json.
 *
 * Guarantees
 *  - Typed reads (deep-cloned, so callers cannot mutate the cache by accident).
 *  - Every mutation runs through a single in-process FIFO queue → no lost updates.
 *  - Collections are validated before they are written.
 *  - Each file is replaced atomically (write temp file → fsync → rename).
 *  - Multi-file transactions write a recovery journal first. If the process dies
 *    part-way, the journal is replayed (rolled forward) before any further write
 *    is accepted, so orders/stock/ads never end up half-applied.
 *  - resetDemoData() restores every collection from /seed and clears sessions.
 */
import fs from "node:fs";
import path from "node:path";
import { COLLECTION_NAMES, type CollectionName, type Collections } from "../types";
import { validateCollection } from "./schemas";
import { newId } from "../utils/ids";

export interface StorageOptions {
  dataDir: string;
  seedDir: string;
  clock?: () => Date;
  /** Test-only fault injection to simulate a crash mid-transaction. */
  faultInjection?: { crashAfter: "journal" | "first_file" } | null;
}

type Draft<K extends CollectionName> = { [P in K]: Collections[P] };

interface Journal {
  id: string;
  started_at: string;
  files: Partial<Collections>;
}

const JOURNAL = ".journal.json";

export class StorageValidationError extends Error {
  constructor(public problems: string[]) {
    super(`Refusing to write invalid data: ${problems.join("; ")}`);
  }
}

export class JsonStorageAdapter {
  readonly dataDir: string;
  readonly seedDir: string;
  private clock: () => Date;
  private cache = new Map<CollectionName, { mtimeMs: number; data: unknown[] }>();
  private queue: Promise<unknown> = Promise.resolve();
  faultInjection: StorageOptions["faultInjection"];

  constructor(opts: StorageOptions) {
    this.dataDir = path.resolve(opts.dataDir);
    this.seedDir = path.resolve(opts.seedDir);
    this.clock = opts.clock ?? (() => new Date());
    this.faultInjection = opts.faultInjection ?? null;
  }

  /* ------------------------------------------------------------------ setup */

  /** Recover an interrupted transaction, then make sure every collection exists. */
  init(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.cleanupTempFiles();
    this.recoverJournal();
    const missing = COLLECTION_NAMES.filter((n) => !fs.existsSync(this.file(n)));
    if (missing.length === COLLECTION_NAMES.length) {
      this.applySync(this.loadSeed());
    } else if (missing.length) {
      const seed = this.loadSeed();
      const partial: Partial<Collections> = {};
      for (const n of missing) (partial as any)[n] = (n === "sessions" || n === "voice_logs") ? [] : seed[n];
      this.applySync(partial);
    }
    for (const n of COLLECTION_NAMES) {
      const problems = validateCollection(n, this.readRaw(n));
      if (problems.length) throw new StorageValidationError(problems);
    }
  }

  /* ------------------------------------------------------------------ reads */

  read<K extends CollectionName>(name: K): Collections[K] {
    return structuredClone(this.readRaw(name)) as Collections[K];
  }

  findById<K extends CollectionName>(name: K, id: string): Collections[K][number] | undefined {
    const rec = (this.readRaw(name) as Array<{ id: string }>).find((r) => r.id === id);
    return rec ? (structuredClone(rec) as Collections[K][number]) : undefined;
  }

  /* ----------------------------------------------------------------- writes */

  /** Replace a whole collection. */
  write<K extends CollectionName>(name: K, records: Collections[K]): Promise<void> {
    return this.transaction([name], (d) => {
      (d as any)[name] = records;
    });
  }

  insert<K extends CollectionName>(name: K, record: Collections[K][number]): Promise<Collections[K][number]> {
    return this.transaction([name], (d) => {
      const list = d[name] as Array<{ id: string }>;
      if (list.some((r) => r.id === (record as { id: string }).id)) throw new StorageValidationError([`duplicate id ${(record as any).id}`]);
      list.push(record as any);
      return record;
    });
  }

  update<K extends CollectionName>(
    name: K,
    id: string,
    patch: Partial<Collections[K][number]> | ((rec: Collections[K][number]) => void),
  ): Promise<Collections[K][number] | undefined> {
    return this.transaction([name], (d) => {
      const rec = (d[name] as Array<{ id: string }>).find((r) => r.id === id) as Collections[K][number] | undefined;
      if (!rec) return undefined;
      if (typeof patch === "function") patch(rec);
      else Object.assign(rec as object, patch);
      return rec;
    });
  }

  delete<K extends CollectionName>(name: K, id: string): Promise<boolean> {
    return this.transaction([name], (d) => {
      const list = d[name] as Array<{ id: string }>;
      const i = list.findIndex((r) => r.id === id);
      if (i < 0) return false;
      list.splice(i, 1);
      return true;
    });
  }

  /**
   * Serialized read-modify-write over one or more collections.
   * `fn` receives private copies; if it throws, nothing is written.
   */
  transaction<K extends CollectionName, T>(names: K[], fn: (draft: Draft<K>) => T | Promise<T>): Promise<T> {
    const run = async () => {
      this.recoverJournal();
      const draft = {} as Draft<K>;
      for (const n of names) (draft as any)[n] = this.read(n);
      const result = await fn(draft);
      const changes: Partial<Collections> = {};
      for (const n of names) (changes as any)[n] = draft[n];
      this.applySync(changes);
      return result;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  /** Restore every collection from /seed (time-shifted to "now") and clear all sessions. */
  resetDemoData(): Promise<void> {
    return this.transaction([...COLLECTION_NAMES], (d) => {
      const seed = this.loadSeed();
      for (const n of COLLECTION_NAMES) (d as any)[n] = seed[n];
    });
  }

  /* -------------------------------------------------------------- internals */

  private file(name: CollectionName) {
    return path.join(this.dataDir, `${name}.json`);
  }

  private readRaw(name: CollectionName): unknown[] {
    const f = this.file(name);
    const stat = fs.statSync(f);
    const cached = this.cache.get(name);
    if (cached && cached.mtimeMs === stat.mtimeMs) return cached.data;
    let data: unknown;
    try {
      data = JSON.parse(fs.readFileSync(f, "utf8"));
    } catch (e) {
      throw new StorageValidationError([`${name}.json is not valid JSON (${(e as Error).message}). Run "npm run reset".`]);
    }
    if (!Array.isArray(data)) throw new StorageValidationError([`${name}.json must contain an array`]);
    this.cache.set(name, { mtimeMs: stat.mtimeMs, data });
    return data;
  }

  private atomicWrite(target: string, content: string) {
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    const fd = fs.openSync(tmp, "w");
    try {
      fs.writeSync(fd, content);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, target);
  }

  /** Validate → journal (if multi-file) → atomically replace each file → drop journal. */
  private applySync(changes: Partial<Collections>) {
    const names = Object.keys(changes) as CollectionName[];
    const problems = names.flatMap((n) => validateCollection(n, changes[n]));
    if (problems.length) throw new StorageValidationError(problems);

    const journalPath = path.join(this.dataDir, JOURNAL);
    const multi = names.length > 1;
    if (multi) {
      const journal: Journal = { id: newId("txn"), started_at: this.clock().toISOString(), files: changes };
      this.atomicWrite(journalPath, JSON.stringify(journal));
      if (this.faultInjection?.crashAfter === "journal") throw new Error("Simulated crash after journal write");
    }
    names.forEach((n, i) => {
      this.atomicWrite(this.file(n), JSON.stringify(changes[n], null, 2));
      this.cache.delete(n);
      if (multi && i === 0 && this.faultInjection?.crashAfter === "first_file") {
        throw new Error("Simulated crash after first file");
      }
    });
    if (multi) fs.rmSync(journalPath, { force: true });
  }

  /** Roll an interrupted multi-file transaction forward. Returns true if one was replayed. */
  recoverJournal(): boolean {
    const journalPath = path.join(this.dataDir, JOURNAL);
    if (!fs.existsSync(journalPath)) return false;
    let journal: Journal;
    try {
      journal = JSON.parse(fs.readFileSync(journalPath, "utf8"));
    } catch {
      // A torn journal means the rename never happened, so no data file was touched.
      fs.rmSync(journalPath, { force: true });
      return false;
    }
    const fault = this.faultInjection;
    this.faultInjection = null;
    try {
      for (const n of Object.keys(journal.files) as CollectionName[]) {
        this.atomicWrite(this.file(n), JSON.stringify(journal.files[n], null, 2));
        this.cache.delete(n);
      }
      fs.rmSync(journalPath, { force: true });
    } finally {
      this.faultInjection = fault;
    }
    console.warn(`[storage] Recovered interrupted transaction ${journal.id} from ${journal.started_at}`);
    return true;
  }

  private cleanupTempFiles() {
    for (const f of fs.readdirSync(this.dataDir)) if (f.endsWith(".tmp")) fs.rmSync(path.join(this.dataDir, f), { force: true });
  }

  /**
   * Seed fixtures are immutable. Their timestamps are anchored at seed/meta.json `anchor`
   * and shifted so the demo always looks "recent" (e.g. the 7-day purchase window).
   */
  loadSeed(): Collections {
    const meta = JSON.parse(fs.readFileSync(path.join(this.seedDir, "meta.json"), "utf8")) as { anchor: string };
    const delta = this.clock().getTime() - Date.parse(meta.anchor);
    const out = {} as Collections;
    for (const n of COLLECTION_NAMES) {
      const f = path.join(this.seedDir, `${n}.json`);
      const data = (n === "sessions" || n === "voice_logs") || !fs.existsSync(f) ? [] : JSON.parse(fs.readFileSync(f, "utf8"));
      (out as any)[n] = shiftTimestamps(data, delta);
    }
    return out;
  }
}

function shiftTimestamps<T>(value: T, deltaMs: number): T {
  if (Array.isArray(value)) return value.map((v) => shiftTimestamps(v, deltaMs)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = k.endsWith("_at") && typeof v === "string" && !Number.isNaN(Date.parse(v))
        ? new Date(Date.parse(v) + deltaMs).toISOString()
        : shiftTimestamps(v, deltaMs);
    }
    return out as T;
  }
  return value;
}
