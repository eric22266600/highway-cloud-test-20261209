import { afterEach, beforeEach, expect, test, vi } from "vitest";
import path from "node:path";
import fs from "node:fs/promises";
import { getConfigStatus, loadDatabase, mutateDatabase, readPdfBuffer, resetDemoDatabase } from "../storage";

let directory: string;
beforeEach(async () => {
  await fs.mkdir(".test-runs", { recursive: true });
  directory = await fs.mkdtemp(path.resolve(".test-runs", "storage-"));
  vi.stubEnv("DEMO_STORAGE", "local");
  vi.stubEnv("DEMO_LOCAL_DIR", directory);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const file of await fs.readdir(directory)) await fs.unlink(path.join(directory, file));
  await fs.rmdir(directory);
});

test("AUTH-02 | Google 設定不會啟用 Demo 雲端介接", () => {
  vi.stubEnv("GOOGLE_SPREADSHEET_ID", "fixture");
  vi.stubEnv("DEMO_ALLOW_GEMINI", "false");
  vi.stubEnv("GEMINI_API_KEY", "fixture");
  expect(getConfigStatus()).toMatchObject({ mode: "demo", hasGoogleSheets: false, hasGoogleDrive: false, hasGeminiKey: false });
});

test("PDF-01 | 儲存層可讀回原始資料，重複檔案 ID 無法覆寫", async () => {
  const id = "pdf-" + crypto.randomUUID();
  const initial = Buffer.from("原文件資料");
  await mutateDatabase((db) => { db.submissions[0].doc_title = "已寫入"; }, { id, bytes: initial });
  expect((await loadDatabase()).submissions[0].doc_title).toBe("已寫入");
  await expect(mutateDatabase((db) => { db.submissions[0].doc_title = "失敗"; },
    { id, bytes: Buffer.from("替換內容") })).rejects.toMatchObject({ code: "EEXIST" });
  expect((await loadDatabase()).submissions[0].doc_title).toBe("已寫入");
  expect(await readPdfBuffer(id)).toEqual(initial);
  expect(await readPdfBuffer("../db.json")).toBeNull();
});

test("AUTH-02、PDF-01 | 本機 Demo 重置可還原；毀損檔保留並回報錯誤", async () => {
  await mutateDatabase((db) => { db.submissions[0].doc_title = "變更"; });
  await resetDemoDatabase();
  expect((await loadDatabase()).submissions[0].doc_title).not.toBe("變更");
  await fs.writeFile(path.join(directory, "db.json"), "{");
  await expect(loadDatabase()).rejects.toBeInstanceOf(SyntaxError);
  expect(await fs.readFile(path.join(directory, "db.json"), "utf8")).toBe("{");
});
