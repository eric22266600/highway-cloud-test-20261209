
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium } from "playwright-core";

const base = "https://highway-ai-review-test.eric22660.workers.dev";
const password = process.env.HIGHWAY_TEST_PASSWORD;
const tag = process.env.HIGHWAY_RESUME_SYNTHETIC;
assert.ok(password);
assert.match(tag, /^[0-9a-f]{8}$/);
const result = { at: new Date().toISOString(), checks: {}, tag };
const browser = await chromium.launch({ channel: "msedge" });
let exit = 0;
try {
  const context = await browser.newContext({ httpCredentials: { username: "test-reviewer", password, origin: base, send: "always" },
    acceptDownloads: true, viewport: { width: 1440, height: 1000 } });
  context.setDefaultTimeout(10_000);
  context.setDefaultNavigationTimeout(12_000);
  const page = await context.newPage();
  assert.equal((await page.goto(base, { waitUntil: "domcontentloaded" })).status(), 200);
  const team = await context.request.get(base + "/api/state");
  assert.equal((await team.json()).user, null);
  const response = page.waitForResponse(x => new URL(x.url()).pathname === "/api/session" && x.request().method() === "POST");
  await page.getByRole("button", { name: "以工程司身分切入" }).click();
  assert.equal((await response).status(), 200);
  result.checks.edgePrivateSignIn = "PASS";
  console.log("Edge signed in");
  await page.getByRole("button", { name: new RegExp("合成雲端驗收 " + tag) }).click();
  await page.getByText("逐條預審差異，請核對前後版原文", { exact: true }).waitFor();
  const v1 = page.getByRole("link", { name: /V1 實體第 1 頁/ }).first();
  const v2 = page.getByRole("link", { name: /V2 實體第 2 頁/ }).first();
  for (const match of [v1, v2]) {
    const href = await match.getAttribute("href");
    const file = await context.request.get(new URL(href, base).href);
    assert.equal(file.status(), 200);
    assert.match(file.headers()["content-type"], /application\/pdf/);
  }
  result.checks.pageLinksAndWorkerAi = "PASS";
  console.log("Edge displayed V1 and V2 evidence links");

  await page.getByRole("combobox", { name: /正式版次/ }).selectOption({ label: "V1" });
  const exporter = page.getByRole("link", { name: "匯出 Word 意見表 (.docx)", exact: true });
  const downloaded = page.waitForEvent("download", { timeout: 10_000 });
  await exporter.click({ noWaitAfter: true });
  const file = await downloaded;
  await file.saveAs("../../evidence/cloud-edge-review-v1.docx");
  const out = await fs.readFile("../../evidence/cloud-edge-review-v1.docx");
  assert.equal(out.subarray(0, 2).toString(), "PK");
  result.checks.browserWordDownload = "PASS";
} catch (error) {
  result.error = error.message;
  exit = 1;
} finally {
  await fs.writeFile("../../evidence/cloud-edge-render.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  await Promise.race([browser.close(), new Promise(r => setTimeout(r, 2500))]);
  process.exit(exit);
}
