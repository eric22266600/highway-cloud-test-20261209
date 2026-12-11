import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium, devices } from "playwright-core";

const base = process.env.HIGHWAY_TEST_URL;
const username = process.env.DEMO_ACCESS_USER;
const password = process.env.DEMO_ACCESS_PASSWORD;
if (!base || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base) || !username || !password) {
  throw new Error("手機驗收只允許本機測試入口");
}
const folder = path.resolve("evaluation/corpus/page-index-v1");
const manifest = JSON.parse(await fs.readFile(path.join(folder, "manifest.json"), "utf8"));
const truth = JSON.parse(await fs.readFile(path.join(folder, "ground-truth.json"), "utf8"));
const fixture = manifest.documents[0];
const file = path.join(folder, "pdfs", fixture.file);
const title = "手機實體頁驗收";
const artifact = path.resolve(".test-runs", process.env.HIGHWAY_TEST_LABEL || "phase2-browser");
const browser = await chromium.launch({ channel: process.env.HIGHWAY_TEST_BROWSER ?? "msedge", headless: true });
const context = await browser.newContext({ ...devices["Pixel 7"], httpCredentials: { username, password, origin: base, send: "always" } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.name));
const click = (name) => page.getByRole("button", { name, exact: true }).click();
const observe = async (route, method, action, status) => {
  const [response] = await Promise.all([
    page.waitForResponse((res) => new URL(res.url()).pathname === route && res.request().method() === method, { timeout: 45_000 }),
    action(),
  ]);
  assert.equal(response.status(), status, status === response.status() ? undefined : await response.text());
  return response;
};
const logout = () => page.getByTitle("切換角色與登出").click();
try {
  assert.equal((await fetch(base + "/api/state")).status, 401);
  await page.goto(base);
  let report;
  if (process.env.HIGHWAY_TEST_RESUME) {
    report = JSON.parse(await fs.readFile(path.join(artifact, "phase2-actual-response.json"), "utf8"));
    await click("以廠商身分進入");
    await page.getByRole("button", { name: new RegExp(title) }).click();
  } else {
    await click("以工程司身分切入");
    await page.getByRole("banner").getByRole("button", { name: "契約標準答案庫", exact: true }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(folder, "pdfs", manifest.contract.file));
    await page.getByLabel("確認這是獲准用於 Demo 的測試 PDF").check();
    await page.getByLabel("同意已確認的測試條文供 Gemini 預檢比對").check();
    for (const [index, clause] of manifest.clauses.entries()) {
      await click("手動新增條文");
      await page.getByLabel("章節條號").nth(index).fill(clause.clauseId);
      await page.getByLabel("原文頁碼").nth(index).fill(String(clause.physicalPage));
      await page.getByLabel("條文原文").nth(index).fill(clause.text);
    }
    await observe("/api/contracts", "POST", () => click("已人工核對，確認匯入"), 201);
    await logout();
    await click("以廠商身分進入");
    await click("新增送審文件");
    await page.getByPlaceholder("例：橋梁上部結構施工計畫書").fill(title);
    await page.locator('input[type="file"]').setInputFiles(file);
    await page.getByLabel("確認這是獲准用於 Demo 的測試 PDF").check();
    await page.getByLabel("同意將核准合成 PDF 的文字交給 Gemini 預檢").check();
    const uploaded = await observe("/api/submissions/precheck", "POST", () =>
      page.getByRole("button", { name: /上傳並執行 AI 預檢/ }).click(), 201);
    report = await uploaded.json();
    await fs.writeFile(path.join(artifact, "phase2-actual-response.json"), JSON.stringify(report, null, 2));
  }
  assert.equal(report.usedAi, true, report.notice);
  assert.equal(report.version.ai_review.document_sha256, fixture.sha256);
  assert.equal(report.version.ai_review.prompt_version, "precheck-indexed-v2");
  const ground = truth.cases[0].defects[0];
  const correct = report.findings.find((f) => f.risk_level === "RED" && f.vendor_page === ground.pages[0] &&
    f.ai_evidence?.verified_quote && /2\.10/.test(f.ai_evidence.verified_quote));
  assert.ok(correct, "真正 Gemini 審查需找到立柱間距及可核實的實體頁");
  const current = await (await context.request.get(base + "/api/state")).json();
  const savedVersion = current.data.submission_versions.find((version) => version.version_id === report.version.version_id);
  assert.ok(savedVersion && savedVersion.ai_review.document_sha256 === fixture.sha256);
  if (!savedVersion.is_locked) {
    const notes = await page.locator("textarea:not([disabled])").and(
      page.getByPlaceholder("請填寫工法佐證說明、預計修正頁碼或變更理由...")).all();
    assert.ok(notes.length, "必須選中預審成功的草稿");
    for (const note of notes) await note.fill("已依合成契約說明異常並送請人工核對。");
    await observe("/api/submissions/submit", "POST", () =>
      page.getByRole("button", { name: /^正式提送高工局審查/ }).click(), 200);
    await page.getByText("已正式提送並鎖定唯讀", { exact: true }).waitFor();
  }
  await logout();
  await click("以工程司身分切入");
  await page.getByRole("button", { name: new RegExp(title) }).click();
  await page.getByRole("button").filter({ hasText: correct.finding_id }).click();
  await page.getByText("原文證據 · PDF 實體第 2 頁", { exact: true }).waitFor();
  await page.getByText(correct.ai_evidence.verified_quote, { exact: true }).waitFor();
  const url = await page.getByRole("link", { name: "另開送審 PDF 原文" }).getAttribute("href");
  assert.ok(url && url.endsWith("#page=2"));
  const downloadPdf = await context.request.get(new URL(url, base).href);
  assert.equal(downloadPdf.status(), 200);
  assert.deepEqual(await downloadPdf.body(), await fs.readFile(file));
  await observe("/api/findings", "PATCH", () => click("採納 AI"), 200);
  await page.getByText("已自動存檔於手稿庫", { exact: true }).waitFor();
  const downloader = page.waitForEvent("download");
  await page.getByRole("link", { name: /匯出 Word 意見表/ }).click();
  const download = await downloader;
  assert.equal((await fs.readFile(await download.path())).subarray(0, 4).toString("hex"), "504b0304");
  const csv = await context.request.get(base + "/api/export?format=csv&submission_id=" + report.submission.submission_id +
    "&version_id=" + report.version.version_id);
  assert.equal(csv.status(), 200);
  assert.match(await csv.text(), /2\.10|間距/);
  assert.deepEqual(errors, []);
  console.log("PASS Pixel 7 行動瀏覽器模擬｜實際 Gemini、PDF 實體頁、人工採納、Word 與 CSV");
} finally {
  await browser.close();
}
