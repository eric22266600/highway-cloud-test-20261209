import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession, hasDemoAccess, openWorkshop, readSession, siteSessionCookie, workshopCookie } from "../demo-auth";
import { inWorkshop, loadDatabase, mutateDatabase, remainingWorkersAiCalls, reserveWorkersAiCall } from "../storage";
import { readPdfUpload } from "../pdf";
import { POST as startProject } from "../../app/api/local-projects/route";
import { POST as upload, PUT as part } from "../../app/api/workshop-uploads/route";
import { legacyD1PartBytes } from "../workshop-upload-protocol";
import { serveWorkshopUpload, workshopIndex, workshopUpload } from "../workshop-uploads";
import { readWorkshop } from "../demo-auth";

const runtime = vi.hoisted(() => ({ env: {} }));
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => runtime }));
const secret = "isolated-workshop-test-secret-32-bytes";
const origin = "https://workshop.example.test";
let sql: DatabaseSync;
function bindStatement(query: string, args: (string | number)[] = []) {
  return {
    bind: (...values: (string | number)[]) => bindStatement(query, values),
    first: async () => sql.prepare(query).get(...args) ?? null,
    all: async () => ({ results: sql.prepare(query).all(...args) }),
    run: async () => ({ meta: sql.prepare(query).run(...args) }),
  };
}
beforeEach(() => {
  for (const [key, value] of Object.entries({ HIGHWAY_PUBLIC_WORKSHOP: "true", DEMO_SESSION_SECRET: secret, DEMO_STORAGE: "d1" })) {
    vi.stubEnv(key, value);
  }
  sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("../../../migrations-workshop/0001_workshop.sql", import.meta.url), "utf8"));
  sql.exec(readFileSync(new URL("../../../migrations-workshop/0002_document_uploads.sql", import.meta.url), "utf8"));
  runtime.env = { DEMO_DB: {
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
  } };
});
afterEach(() => { vi.unstubAllEnvs(); sql.close(); });

it("WORKSHOP-01 | 新匿名訪客免驗證，站點及角色憑證皆依工作階段驗證", async () => {
  const a = await openWorkshop(secret);
  const b = await openWorkshop(secret);
  const req = (value: string) => new Request(origin, { headers: { cookie: value } });
  const tokenA = workshopCookie + "=" + a.token;
  const tokenB = workshopCookie + "=" + b.token;
  expect(await hasDemoAccess(req(siteSessionCookie + "=old-private-cookie"))).toBe(false);
  expect(await hasDemoAccess(req(tokenA))).toBe(true);
  expect(await hasDemoAccess(req(tokenA + "bad"))).toBe(false);
  expect((await readSession(req(tokenA)))?.role).toBe("engineer");
  const role = await createSession("vendor@workshop.example.test", "vendor", req(tokenA));
  expect((await readSession(req(tokenA + "; highway_demo_session=" + role)))?.role).toBe("vendor");
  expect(await readSession(req(tokenB + "; highway_demo_session=" + role))).toBeNull();
});

it("WORKSHOP-02 | 真實 SQLite 交易隔離資料、回絕無工作階段與共同重置", async () => {
  await inWorkshop("visitor-a", () => mutateDatabase(db => {
    db.demo_epoch = "visitor-a-data";
  }));
  const a = await inWorkshop("visitor-a", loadDatabase);
  expect(a.demo_epoch).toBe("visitor-a-data");
  const b = await inWorkshop("visitor-b", loadDatabase);
  expect(b.demo_epoch).toBeUndefined();
  await expect(loadDatabase()).rejects.toThrow("workspace is missing");
  await expect(inWorkshop("visitor-b", () => mutateDatabase(() => null, undefined, true))).rejects.toThrow("disabled");
});

it("WORKSHOP-03 | 核准文件防線與工作階段、全站 AI 使用上限", async () => {
  const form = new FormData();
  form.set("file", new File(["%PDF-1.7 test"], "unauthorized.pdf", { type: "application/pdf" }));
  await expect(readPdfUpload(form)).rejects.toMatchObject({ status: 422, details: { code: "WORKSHOP_PDF_SCOPE" } });
  for (const owner of ["a", "b", "c"]) {
    await inWorkshop(owner, async () => {
      for (let i = 0; i < 10; i++) expect(await reserveWorkersAiCall()).toBe(true);
      expect(await reserveWorkersAiCall()).toBe(false);
      expect(await remainingWorkersAiCalls()).toBe(0);
    });
  }
  expect(await inWorkshop("new-visitor", reserveWorkersAiCall)).toBe(false);
});


it("WORKSHOP-04 | 分段上傳、重試、末頁索引、續傳及原文 Range 均使用正式端點和 SQLite", async () => {
  vi.stubEnv("HIGHWAY_ONLINE_TEST", "true");
  vi.stubEnv("HIGHWAY_MODE", "demo");
  vi.stubEnv("DEMO_ALLOW_GEMINI", "false");
  vi.stubEnv("DEMO_ALLOW_RESET", "false");
  vi.stubEnv("HIGHWAY_ONLINE_HOST", new URL(origin).host);
  const session = await openWorkshop(secret);
  const other = await openWorkshop(secret);
  const request = (body: Record<string, unknown>, visitor = session) => new Request(origin, {
    method: "POST", headers: { cookie: workshopCookie + "=" + visitor.token, origin, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const created = await startProject(request({ project_name: "合成標案", vendor_name: "合成廠商" }));
  expect(created.status).toBe(201);
  const { project } = await created.json();
  const project_id = project.project_id;
  const bytes = Buffer.alloc(legacyD1PartBytes + 7, 42);
  bytes.write("%PDF-1.7\n");
  const first = await upload(request({ action: "begin", project_id, name: "合成.pdf", bytes: bytes.length, pages: 500, sha: "a".repeat(64) }));
  const { id } = await first.json();
  expect(id).toMatch(/^[\da-f-]{36}$/);
  const packet = (number: number) => new Request(origin + "/?project=" + project_id + "&id=" + id + "&part=" + number, {
    method: "PUT", headers: { cookie: workshopCookie + "=" + session.token, origin },
    body: new Uint8Array(bytes.subarray(number * legacyD1PartBytes, (number + 1) * legacyD1PartBytes)),
  });
  expect((await part(packet(0))).status).toBe(200);
  expect((await part(packet(0))).status).toBe(200);
  const resumed = await upload(request({ action: "begin", project_id, name: "合成.pdf", bytes: bytes.length, pages: 500, sha: "a".repeat(64) }));
  expect(await resumed.json()).toMatchObject({ id, partBytes: legacyD1PartBytes, parts: [0], indexed: [] });
  expect((await upload(request({ action: "finish", project_id, id }))).status).toBe(409);
  expect((await upload(request({ action: "finish", project_id, id }, other))).status).toBe(404);
  expect((await part(packet(1))).status).toBe(200);
  for (let start = 1; start <= 500; start += 16) {
    const items = Array.from({ length: Math.min(16, 501 - start) }, (_, index) => ({
      page: start + index, lines: start + index === 500 ? ["末頁夜間經常巡查完成 0 次。"] : [],
    }));
    expect((await upload(request({ action: "index", project_id, id, items }))).status).toBe(200);
  }
  expect((await upload(request({ action: "finish", project_id, id }))).status).toBe(200);
  const scope = (await readWorkshop(request({}, session)))!;
  await inWorkshop(scope, async () => {
    const staged = await workshopUpload(id, project_id, "engineer");
    const index = await workshopIndex(staged);
    expect(index.at(-1)).toMatchObject({ page: 500, text: "末頁夜間經常巡查完成 0 次。" });
    const file = "pdf-" + crypto.randomUUID();
    await mutateDatabase(() => null, { id: file, uploadId: id });
    sql.exec(readFileSync(new URL("../../../migrations-workshop/0003_r2_uploads.sql", import.meta.url), "utf8"));
    const entire = await serveWorkshopUpload(new Request(origin), file);
    expect(Buffer.from(await entire!.arrayBuffer())).toEqual(bytes);
    const response = await serveWorkshopUpload(new Request(origin, { headers: { range: "bytes=-9" } }), file);
    expect(response?.status).toBe(206);
    expect(response?.headers.get("content-range")).toBe("bytes " + (bytes.length - 9) + "-" + (bytes.length - 1) + "/" + bytes.length);
    expect(Buffer.from(await response!.arrayBuffer())).toEqual(bytes.subarray(-9));
  });
});
