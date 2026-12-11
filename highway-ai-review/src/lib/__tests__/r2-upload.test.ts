import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as startProject } from "../../app/api/local-projects/route";
import { POST as upload, PUT as part } from "../../app/api/workshop-uploads/route";
import { createSession, openWorkshop, readWorkshop, workshopCookie } from "../demo-auth";
import type { R2BucketLike, R2ObjectBodyLike, R2ObjectLike, R2UploadedPartLike } from "../r2-storage";
import { getConfigStatus, inWorkshop, mutateDatabase, readPdfBuffer, StorageConflict } from "../storage";
import { maxUploadBytes, workshopPartBytes } from "../workshop-upload-protocol";
import { serveWorkshopUpload } from "../workshop-uploads";

class MockR2Bucket implements R2BucketLike {
  objects = new Map<string, Buffer>();
  multiparts = new Map<string, { key: string; parts: Map<number, { etag: string; data: Buffer }> }>();
  aborted: string[] = [];

  async head(key: string): Promise<R2ObjectLike | null> {
    const data = this.objects.get(key);
    if (!data) return null;
    return { key, size: data.length, etag: `etag-${key}`, httpEtag: `"etag-${key}"` };
  }

  async get(
    key: string,
    options?: { range?: { offset?: number; length?: number; suffix?: number } }
  ): Promise<R2ObjectBodyLike | null> {
    const data = this.objects.get(key);
    if (!data) return null;
    let slice = data;
    if (options?.range) {
      const offset = options.range.offset ?? 0;
      const end = options.range.length !== undefined ? offset + options.range.length : data.length;
      slice = data.subarray(offset, end);
    }
    const copy = Buffer.from(slice);
    return {
      key,
      size: copy.length,
      etag: `etag-${key}`,
      httpEtag: `"etag-${key}"`,
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(copy));
          controller.close();
        },
      }),
      arrayBuffer: async () => copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength),
    };
  }

  async put(
    key: string,
    value: ArrayBuffer | Uint8Array | ReadableStream<Uint8Array> | string | Blob
  ): Promise<R2ObjectLike | null> {
    const buf = value instanceof Uint8Array
      ? Buffer.from(value)
      : value instanceof ArrayBuffer
        ? Buffer.from(value)
        : typeof value === "string"
          ? Buffer.from(value)
          : Buffer.from(await (value as Blob).arrayBuffer());
    this.objects.set(key, buf);
    return { key, size: buf.length, etag: `put-${key}-${buf.length}`, httpEtag: `"put-${key}-${buf.length}"` };
  }

  async delete(keys: string | string[]): Promise<void> {
    for (const k of Array.isArray(keys) ? keys : [keys]) this.objects.delete(k);
  }

  async list(options?: { limit?: number; prefix?: string; cursor?: string }) {
    const prefix = options?.prefix ?? "";
    const objects: R2ObjectLike[] = [];
    for (const [key, data] of this.objects.entries()) {
      if (key.startsWith(prefix)) objects.push({ key, size: data.length, etag: `etag-${key}` });
    }
    return { objects, truncated: false };
  }

  async createMultipartUpload(key: string) {
    const uploadId = "mp-" + crypto.randomUUID();
    this.multiparts.set(uploadId, { key, parts: new Map() });
    return this.resumeMultipartUpload(key, uploadId);
  }

  resumeMultipartUpload(key: string, uploadId: string) {
    const state = this.multiparts.get(uploadId);
    return {
      key,
      uploadId,
      uploadPart: async (partNumber: number, value: ArrayBuffer | Uint8Array | ReadableStream<Uint8Array> | string | Blob): Promise<R2UploadedPartLike> => {
        if (!state || state.key !== key) throw new Error("Unknown multipart upload");
        const buf = value instanceof Uint8Array ? Buffer.from(value) : Buffer.from(value as ArrayBuffer);
        const etag = `part-${partNumber}-${buf.length}-${crypto.randomUUID().slice(0, 8)}`;
        state.parts.set(partNumber, { etag, data: buf });
        return { partNumber, etag };
      },
      abort: async () => {
        this.aborted.push(uploadId);
        this.multiparts.delete(uploadId);
      },
      complete: async (uploadedParts: R2UploadedPartLike[]): Promise<R2ObjectLike> => {
        if (!state || state.key !== key) throw new Error("Unknown multipart upload");
        const sorted = [...uploadedParts].sort((a, b) => a.partNumber - b.partNumber);
        const buffers: Buffer[] = [];
        for (const item of sorted) {
          const stored = state.parts.get(item.partNumber);
          if (!stored || stored.etag !== item.etag) throw new Error("Part ETag mismatch: " + item.partNumber);
          buffers.push(stored.data);
        }
        const merged = Buffer.concat(buffers);
        this.objects.set(key, merged);
        this.multiparts.delete(uploadId);
        return { key, size: merged.length, etag: `mp-done-${merged.length}`, httpEtag: `"mp-done-${merged.length}"` };
      },
    };
  }
}

const runtime = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => runtime }));

const secret = "r2-upload-test-secret-at-least-32-bytes";
const origin = "https://r2-test.example.test";
let sql: DatabaseSync;
let bucket: MockR2Bucket;

function bindStatement(query: string, args: unknown[] = []) {
  return {
    bind: (...values: unknown[]) => bindStatement(query, values),
    first: async () => sql.prepare(query).get(...(args as (string | number | null)[])) ?? null,
    all: async () => ({ results: sql.prepare(query).all(...(args as (string | number | null)[])) }),
    run: async () => ({ meta: sql.prepare(query).run(...(args as (string | number | null)[])) }),
  };
}

function makeD1() {
  return {
    prepare: bindStatement,
    batch: async (statements: ReturnType<typeof bindStatement>[]) => {
      sql.exec("BEGIN");
      try {
        const result = [];
        for (const statement of statements) result.push(await statement.run());
        sql.exec("COMMIT");
        return result;
      } catch (error) {
        sql.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

describe("Cloudflare R2 上傳與 100 MiB 容量限制", () => {
  beforeEach(() => {
    bucket = new MockR2Bucket();
    sql = new DatabaseSync(":memory:");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    sql.close();
  });

  it("R2-01 | 單段與多段 Multipart 上傳至 R2、中斷續傳、D1 不存檔體，並支援跨段 Range 206/416", async () => {
    for (const [k, v] of Object.entries({
      HIGHWAY_PUBLIC_WORKSHOP: "true",
      HIGHWAY_ONLINE_TEST: "true",
      HIGHWAY_MODE: "demo",
      DEMO_STORAGE: "d1",
      DEMO_ALLOW_GEMINI: "false",
      DEMO_ALLOW_RESET: "false",
      DEMO_SESSION_SECRET: secret,
      HIGHWAY_ONLINE_HOST: new URL(origin).host,
    })) vi.stubEnv(k, v);

    sql.exec(readFileSync(new URL("../../../migrations-workshop/0001_workshop.sql", import.meta.url), "utf8"));
    sql.exec(readFileSync(new URL("../../../migrations-workshop/0002_document_uploads.sql", import.meta.url), "utf8"));
    sql.exec(readFileSync(new URL("../../../migrations-workshop/0003_r2_uploads.sql", import.meta.url), "utf8"));
    runtime.env = { DEMO_DB: makeD1(), DOCUMENTS_BUCKET: bucket };

    expect(getConfigStatus()).toMatchObject({
      hasGoogleDrive: false,
      hasR2Storage: true,
      chunkedUpload: true,
      maxUploadBytes: 100 * 1024 * 1024,
    });

    const session = await openWorkshop(secret);
    const req = (body: Record<string, unknown>) => new Request(origin, {
      method: "POST",
      headers: { cookie: `${workshopCookie}=${session.token}`, origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    const created = await startProject(req({ project_name: "R2 測試標案", vendor_name: "測試廠商" }));
    expect(created.status).toBe(201);
    const { project } = await created.json();
    const project_id = project.project_id as string;

    // 1. 100 MiB 上限邊界測試：剛好 100 MiB 允許，超過 1 byte 回 413
    const over = await upload(req({ action: "begin", project_id, name: "too-big.pdf", bytes: maxUploadBytes + 1, pages: 10, sha: "f".repeat(64) }));
    expect(over.status).toBe(413);
    expect(await over.json()).toMatchObject({ code: "PDF_BYTES" });

    const exact = await upload(req({ action: "begin", project_id, name: "exact-100m.pdf", bytes: maxUploadBytes, pages: 10, sha: "e".repeat(64) }));
    expect(exact.status).toBe(200);

    // 2. 單段檔案（<= 5 MiB）直接 put 進 R2
    const smallBytes = Buffer.from("%PDF-1.7\nsmall-r2-content");
    const smallBegin = await upload(req({ action: "begin", project_id, name: "small.pdf", bytes: smallBytes.length, pages: 1, sha: "1".repeat(64) }));
    const { id: smallId } = await smallBegin.json();
    const smallPut = await part(new Request(`${origin}/?project=${project_id}&id=${smallId}&part=0`, {
      method: "PUT",
      headers: { cookie: `${workshopCookie}=${session.token}`, origin },
      body: new Uint8Array(smallBytes),
    }));
    expect(smallPut.status).toBe(200);
    expect(await smallPut.json()).toMatchObject({ saved: true, storage: "r2" });
    expect((await upload(req({ action: "index", project_id, id: smallId, items: [{ page: 1, lines: ["單段測試頁"] }] }))).status).toBe(200);
    expect((await upload(req({ action: "finish", project_id, id: smallId }))).status).toBe(200);

    // 3. 多段檔案（2 * 5 MiB + 123 bytes）走 R2 Multipart + 中斷續傳
    const multiBytes = Buffer.alloc(workshopPartBytes * 2 + 123, 0x41);
    multiBytes.write("%PDF-1.7\nHEADER");
    multiBytes.write("BOUNDARY-MARK", workshopPartBytes - 6);
    multiBytes.write("TAIL-END-1234", multiBytes.length - 13);

    const multiBegin = await upload(req({ action: "begin", project_id, name: "multi.pdf", bytes: multiBytes.length, pages: 2, sha: "2".repeat(64) }));
    const { id: multiId } = await multiBegin.json();
    const putChunk = (idx: number) => part(new Request(`${origin}/?project=${project_id}&id=${multiId}&part=${idx}`, {
      method: "PUT",
      headers: { cookie: `${workshopCookie}=${session.token}`, origin },
      body: new Uint8Array(multiBytes.subarray(idx * workshopPartBytes, (idx + 1) * workshopPartBytes)),
    }));

    expect((await putChunk(0)).status).toBe(200);
    expect((await putChunk(1)).status).toBe(200);
    // 模擬中斷後重新 begin 續傳
    const resumed = await upload(req({ action: "begin", project_id, name: "multi.pdf", bytes: multiBytes.length, pages: 2, sha: "2".repeat(64) }));
    expect(await resumed.json()).toMatchObject({ id: multiId, parts: [0, 1], indexed: [] });
    // 重傳第 1 段 + 補傳第 2 段
    expect((await putChunk(1)).status).toBe(200);
    expect((await putChunk(2)).status).toBe(200);
    expect((await upload(req({ action: "index", project_id, id: multiId, items: [{ page: 1, lines: ["第1頁"] }, { page: 2, lines: ["第2頁"] }] }))).status).toBe(200);
    expect((await upload(req({ action: "finish", project_id, id: multiId }))).status).toBe(200);

    // 驗證 D1 workshop_upload_parts 沒有存任何檔體 bytes
    const storedParts = sql.prepare("SELECT bytes, etag FROM workshop_upload_parts WHERE upload_id = ?").all(multiId) as { bytes: string; etag: string }[];
    expect(storedParts).toHaveLength(3);
    expect(storedParts.every((p) => p.bytes === "" && Boolean(p.etag))).toBe(true);

    // 驗證 R2 合併結果、跨段 Range 206 與 416
    const scope = (await readWorkshop(req({})))!;
    await inWorkshop(scope, async () => {
      const fileId = "pdf-" + crypto.randomUUID();
      await mutateDatabase(() => null, { id: fileId, uploadId: multiId });

      const full = await serveWorkshopUpload(new Request(origin), fileId);
      expect(full?.status).toBe(200);
      expect(Buffer.from(await full!.arrayBuffer()).equals(multiBytes)).toBe(true);

      const boundaryStart = workshopPartBytes - 6;
      const boundaryEnd = workshopPartBytes + 6;
      const partial = await serveWorkshopUpload(
        new Request(origin, { headers: { range: `bytes=${boundaryStart}-${boundaryEnd}` } }),
        fileId
      );
      expect(partial?.status).toBe(206);
      expect(partial?.headers.get("content-range")).toBe(`bytes ${boundaryStart}-${boundaryEnd}/${multiBytes.length}`);
      expect(Buffer.from(await partial!.arrayBuffer()).toString()).toBe("BOUNDARY-MARK");

      const suffix = await serveWorkshopUpload(new Request(origin, { headers: { range: "bytes=-13" } }), fileId);
      expect(suffix?.status).toBe(206);
      expect(Buffer.from(await suffix!.arrayBuffer()).toString()).toBe("TAIL-END-1234");

      const invalid = await serveWorkshopUpload(new Request(origin, { headers: { range: "bytes=999999999-" } }), fileId);
      expect(invalid?.status).toBe(416);

      // 驗證 readPdfBuffer 也能從 R2 讀出
      const buf = await readPdfBuffer(fileId);
      expect(buf?.equals(multiBytes)).toBe(true);
    });
  });

  it("R2-02 | 標準測試站（非公開工作坊）直接寫入 R2、衝突自動回滾且支援分段上傳", async () => {
    for (const [k, v] of Object.entries({
      HIGHWAY_ONLINE_TEST: "true",
      HIGHWAY_MODE: "demo",
      DEMO_STORAGE: "d1",
      DEMO_ALLOW_GEMINI: "false",
      DEMO_ALLOW_RESET: "false",
      DEMO_ACCESS_USER: "test-reviewer",
      DEMO_ACCESS_PASSWORD: "very-long-test-password-1234",
      DEMO_SESSION_SECRET: secret,
      HIGHWAY_ONLINE_HOST: new URL(origin).host,
    })) vi.stubEnv(k, v);

    sql.exec(readFileSync(new URL("../../../migrations/0001_demo_storage.sql", import.meta.url), "utf8"));
    sql.exec(readFileSync(new URL("../../../migrations/0002_workers_ai_budget.sql", import.meta.url), "utf8"));
    sql.exec(readFileSync(new URL("../../../migrations/0003_web_login.sql", import.meta.url), "utf8"));
    sql.exec(readFileSync(new URL("../../../migrations/0004_r2_uploads.sql", import.meta.url), "utf8"));
    runtime.env = { DEMO_DB: makeD1(), DOCUMENTS_BUCKET: bucket };

    // 1. 直傳檔案寫入 R2，不寫入 D1 demo_files
    const directId = "pdf-" + crypto.randomUUID();
    const directBytes = Buffer.from("%PDF-1.7\ndirect-r2-file");
    await mutateDatabase((db) => { db.demo_epoch = "r2-direct"; }, { id: directId, bytes: directBytes });

    const d1Rows = sql.prepare("SELECT COUNT(*) AS n FROM demo_files").get() as { n: number };
    expect(d1Rows.n).toBe(0);
    expect(bucket.objects.has(`files/${directId}.pdf`)).toBe(true);
    expect((await readPdfBuffer(directId))?.equals(directBytes)).toBe(true);

    // 2. 發生 StorageConflict 時自動刪除 R2 孤兒檔
    const conflictId = "pdf-" + crypto.randomUUID();
    await expect(
      mutateDatabase(() => {
        sql.prepare("UPDATE demo_state SET revision = revision + 1 WHERE id = 1").run();
      }, { id: conflictId, bytes: Buffer.from("%PDF-1.7\nconflict") })
    ).rejects.toBeInstanceOf(StorageConflict);
    expect(bucket.objects.has(`files/${conflictId}.pdf`)).toBe(false);

    // 3. 標準測試站也支援分段上傳至 R2（owner = 'site'）
    const authHeader = "Basic " + Buffer.from("test-reviewer:very-long-test-password-1234").toString("base64");
    const sessionToken = await createSession("eng.wang@freeway.gov.tw", "engineer");
    const headers = {
      authorization: authHeader,
      cookie: `highway_demo_session=${sessionToken}`,
      origin,
      "Content-Type": "application/json",
    };
    const siteBytes = Buffer.from("%PDF-1.7\nsite-chunked-r2");
    const beginRes = await upload(new Request(origin, {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "begin", project_id: "PRJ-115-001", name: "site.pdf", bytes: siteBytes.length, pages: 1, sha: "3".repeat(64) }),
    }));
    expect(beginRes.status).toBe(200);
    const { id: siteUploadId } = await beginRes.json();

    expect((await part(new Request(`${origin}/?project=PRJ-115-001&id=${siteUploadId}&part=0`, {
      method: "PUT",
      headers: { authorization: authHeader, cookie: `highway_demo_session=${sessionToken}`, origin },
      body: new Uint8Array(siteBytes),
    }))).status).toBe(200);
    expect((await upload(new Request(origin, {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "index", project_id: "PRJ-115-001", id: siteUploadId, items: [{ page: 1, lines: ["標準站分段上傳"] }] }),
    }))).status).toBe(200);
    expect((await upload(new Request(origin, {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "finish", project_id: "PRJ-115-001", id: siteUploadId }),
    }))).status).toBe(200);

    const linkedId = "pdf-" + crypto.randomUUID();
    await mutateDatabase(() => null, { id: linkedId, uploadId: siteUploadId });
    const streamed = await serveWorkshopUpload(new Request(origin), linkedId);
    expect(streamed?.status).toBe(200);
    expect(Buffer.from(await streamed!.arrayBuffer()).equals(siteBytes)).toBe(true);
  });
});
