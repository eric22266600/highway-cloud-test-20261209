import fs from "node:fs/promises";
import { AsyncLocalStorage } from "node:async_hooks";
import { publicWorkshop } from "./demo-auth";
import { isWorkshopDigest, workshopFileDigest } from "./workshop-files";
import path from "node:path";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { createInitialDemoDb } from "./demo-seed";
import fixtures from "./demo-pdfs.json";
import type { AppDatabase, SystemConfigStatus } from "./types";

const files: Record<string, keyof typeof fixtures> = {
  "demo-contract-03310": "contract_03310.pdf",
  "demo-vendor-v1": "vendor_v1_plan.pdf",
  "demo-vendor-v2": "vendor_v2_plan.pdf",
  "demo-contract-02742": "contract_02742.pdf",
  "demo-vendor-prj2": "vendor_prj2_plan.pdf",
};
const chunkSize = 512 * 1024;

interface Statement {
  bind(...values: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
interface DemoD1 {
  prepare(query: string): Statement;
  batch(statements: Statement[]): Promise<{ meta: { changes: number } }[]>;
}
type Mutation<T> = (db: AppDatabase) => T;
export type NewFile = { id: string; bytes: Buffer } | { id: string; uploadId: string };

export class StorageConflict extends Error {}

const workshopScope = new AsyncLocalStorage<string>();
export function inWorkshop<T>(id: string, handle: () => T) {
  return workshopScope.run(id, handle);
}

export function requireWorkshop() {
  const id = workshopScope.getStore();
  if (!id) throw new Error("Anonymous workspace is missing");
  return id;
}

function emptyWorkshop(): AppDatabase {
  return { projects: [], contract_clauses: [], submissions: [], submission_versions: [], review_findings: [], version_diff_logs: [] };
}

const workshopGlobalCalls = 30;
const workshopVisitorCalls = 10;

export function getConfigStatus(): SystemConfigStatus {
  return {
    mode: "demo",
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY && process.env.DEMO_ALLOW_GEMINI === "true"),
    hasGoogleSheets: false,
    hasGoogleDrive: false,
    resetEnabled: process.env.DEMO_ALLOW_RESET === "true",
  };
}

export function d1(): DemoD1 | null {
  if (process.env.DEMO_STORAGE === "local") return null;
  if (process.env.DEMO_STORAGE !== "d1") throw new Error("Missing Demo storage configuration");
  const env = getCloudflareContext().env as unknown as { DEMO_DB?: DemoD1 };
  if (!env.DEMO_DB) throw new Error("Missing Demo database binding");
  return env.DEMO_DB;
}

export async function remainingWorkersAiCalls() {
  const binding = d1();
  if (!binding) return undefined;
  const day = new Date().toISOString().slice(0, 10);
  if (publicWorkshop()) {
    const row = await binding.prepare("SELECT COALESCE(SUM(calls), 0) AS total, " +
      "COALESCE(MAX(CASE WHEN owner = ? THEN calls END), 0) AS own FROM workshop_ai_budget WHERE day = ?")
      .bind(requireWorkshop(), day).first<{ total: number; own: number }>();
    return row ? Math.max(0, Math.min(workshopGlobalCalls - row.total, workshopVisitorCalls - row.own)) : 0;
  }
  const row = await binding.prepare("SELECT calls FROM workers_ai_budget WHERE day = ?").bind(day).first<{ calls: number }>();
  return 50 - (row?.calls ?? 0);
}

export async function reserveWorkersAiCall() {
  const binding = d1();
  if (!binding) return false;
  const today = new Date().toISOString().slice(0, 10);
  if (publicWorkshop()) {
    const result = await binding.prepare(
      "INSERT INTO workshop_ai_budget (day, owner, calls) SELECT ?, ?, 1 " +
      "WHERE (SELECT COALESCE(SUM(calls), 0) FROM workshop_ai_budget WHERE day = ?) < ? " +
      "ON CONFLICT(day, owner) DO UPDATE SET calls = calls + 1 WHERE calls < ? RETURNING calls"
    ).bind(today, requireWorkshop(), today, workshopGlobalCalls, workshopVisitorCalls).first();
    return Boolean(result);
  }
  const result = await binding.prepare(
    "INSERT INTO workers_ai_budget (day, calls) VALUES (?, 1) " +
    "ON CONFLICT(day) DO UPDATE SET calls = calls + 1 WHERE calls < 50 RETURNING calls"
  ).bind(today).first<{ calls: number }>();
  return !!result;
}

function localDirectory() {
  const dir = process.env.DEMO_LOCAL_DIR;
  if (!dir || !path.isAbsolute(dir)) throw new Error("Missing absolute Demo data directory");
  return dir;
}

function initial() {
  return createInitialDemoDb();
}

async function localDatabase(): Promise<AppDatabase> {
  try {
    return JSON.parse(await fs.readFile(path.join(localDirectory(), "db.json"), "utf8")) as AppDatabase;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return initial();
  }
}

async function snapshot(binding: DemoD1) {
  if (publicWorkshop()) {
    const row = await binding.prepare("SELECT revision, document FROM workshop_state WHERE id = ?")
      .bind(requireWorkshop()).first<{ revision: number; document: string | null }>();
    return { revision: row?.revision ?? 0, db: row?.document ? JSON.parse(row.document) as AppDatabase : emptyWorkshop() };
  }
  const row = await binding.prepare("SELECT revision, document FROM demo_state WHERE id = 1")
    .first<{ revision: number; document: string | null }>();
  if (!row) throw new Error("Demo migration required");
  return { revision: row.revision, db: row.document ? JSON.parse(row.document) as AppDatabase : initial() };
}

export async function loadDatabase() {
  const binding = d1();
  return binding ? (await snapshot(binding)).db : localDatabase();
}

function serialize(db: AppDatabase) {
  const text = JSON.stringify(db);
  if (Buffer.byteLength(text) > 1_750_000) throw new Error("Demo database capacity reached");
  return text;
}

const lock = Symbol.for("highway-demo-local-mutations");
const globals = globalThis as typeof globalThis & { [lock]?: Promise<unknown> };

export async function mutateDatabase<T>(change: Mutation<T>, file?: NewFile, reset = false): Promise<T> {
  const binding = d1();
  if (binding) {
    if (publicWorkshop()) {
      if (reset) throw new Error("Anonymous workspace reset is disabled");
      const owner = requireWorkshop();
      await binding.prepare("INSERT OR IGNORE INTO workshop_state(id, revision, document) VALUES (?, 0, NULL)").bind(owner).run();
      const { db, revision } = await snapshot(binding);
      const result = change(db);
      const statements: Statement[] = [];
      if (file) {
        const digest = "uploadId" in file ? "upload:" + file.uploadId : workshopFileDigest(file.bytes);
        if ("bytes" in file && !isWorkshopDigest(digest)) throw new Error("Unapproved workshop document");
        statements.push(binding.prepare(
          "INSERT INTO workshop_files (owner, file_id, digest) SELECT ?, ?, ? WHERE EXISTS " +
          "(SELECT 1 FROM workshop_state WHERE id = ? AND revision = ?)"
        ).bind(owner, file.id, digest, owner, revision));
      }
      statements.push(binding.prepare("UPDATE workshop_state SET revision = revision + 1, document = ? WHERE id = ? AND revision = ?")
        .bind(serialize(db), owner, revision));
      if ((await binding.batch(statements)).at(-1)?.meta.changes !== 1) throw new StorageConflict();
      return result;
    }
    if (file && "uploadId" in file) throw new Error("Workshop upload outside workshop");
    const { db, revision } = await snapshot(binding);
    const result = change(db);
    const statements: Statement[] = [];
    if (reset) {
      statements.push(binding.prepare("DELETE FROM demo_files WHERE EXISTS (SELECT 1 FROM demo_state WHERE id = 1 AND revision = ?)").bind(revision));
    }
    if (file) {
      for (let offset = 0; offset < file.bytes.length; offset += chunkSize) {
        const chunk = file.bytes.subarray(offset, offset + chunkSize).toString("base64");
        statements.push(binding.prepare(
          "INSERT INTO demo_files (file_id, part, bytes) SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM demo_state WHERE id = 1 AND revision = ?)"
        ).bind(file.id, offset / chunkSize, chunk, revision));
      }
    }
    statements.push(binding.prepare(
      "UPDATE demo_state SET revision = revision + 1, document = ? WHERE id = 1 AND revision = ?"
    ).bind(serialize(db), revision));
    const results = await binding.batch(statements);
    if (results.at(-1)?.meta.changes !== 1) throw new StorageConflict();
    return result;
  }

  if (file && "uploadId" in file) throw new Error("Workshop upload outside workshop");
  const operation = (globals[lock] ?? Promise.resolve()).then(async () => {
    const dir = localDirectory();
    const db = await localDatabase();
    const result = change(db);
    const text = serialize(db);
    await fs.mkdir(dir, { recursive: true });
    const pending = path.join(dir, "pending-" + crypto.randomUUID());
    const filePath = file ? path.join(dir, file.id + ".pdf") : null;
    let createdFile = false;
    try {
      if (file && filePath) {
        const handle = await fs.open(filePath, "wx");
        createdFile = true;
        try { await handle.writeFile(file.bytes); } finally { await handle.close(); }
      }
      await fs.writeFile(pending, text, { flag: "wx" });
      await fs.rename(pending, path.join(dir, "db.json"));
    } catch (error) {
      if (createdFile && filePath) await fs.unlink(filePath).catch(() => {});
      throw error;
    } finally {
      await fs.unlink(pending).catch(() => {});
    }
    return result;
  });
  globals[lock] = operation.catch(() => {});
  return operation;
}

export async function resetDemoDatabase() {
  return mutateDatabase((db) => Object.assign(db, initial(), { demo_epoch: crypto.randomUUID() }), undefined, true);
}

export function isDemoFixture(id: string) {
  return Object.hasOwn(files, id);
}

export async function readPdfBuffer(id: string): Promise<Buffer | null> {
  if (isDemoFixture(id)) return publicWorkshop() ? null : Buffer.from(fixtures[files[id]], "base64");
  if (!/^pdf-[\da-f-]{36}$/.test(id)) return null;
  const binding = d1();
  if (binding) {
    if (publicWorkshop()) {
      const row = await binding.prepare("SELECT digest FROM workshop_files WHERE owner = ? AND file_id = ?")
        .bind(requireWorkshop(), id).first<{ digest: string }>();
      if (!row || !isWorkshopDigest(row.digest)) return null;
      const { ASSETS } = getCloudflareContext().env as unknown as { ASSETS: { fetch(input: Request): Promise<Response> } };
      const response = await ASSETS.fetch(new Request("https://" + process.env.HIGHWAY_ONLINE_HOST + "/workshop-fixtures/" + row.digest + ".pdf"));
      return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
    }
    const { results } = await binding.prepare("SELECT bytes FROM demo_files WHERE file_id = ? ORDER BY part")
      .bind(id).all<{ bytes: string }>();
    return results.length ? Buffer.concat(results.map(({ bytes }) => Buffer.from(bytes, "base64"))) : null;
  }
  try {
    return await fs.readFile(path.join(localDirectory(), id + ".pdf"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return null;
  }
}


