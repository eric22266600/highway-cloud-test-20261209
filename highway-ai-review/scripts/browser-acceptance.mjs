import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const base = process.env.HIGHWAY_TEST_URL;
const username = process.env.DEMO_ACCESS_USER;
const password = process.env.DEMO_ACCESS_PASSWORD;
const target = base && new URL(base);
const local = target && ["127.0.0.1", "localhost"].includes(target.hostname);
const cloud = target && process.argv.includes("--cloud-demo") && target.protocol === "https:" && !target.port &&
  /^highway-ai-review-demo\.[a-z0-9-]+\.workers\.dev$/.test(target.hostname);
if (!target || base !== target.origin || !username || !password || (!local && !cloud)) {
  throw new Error("僅能驗收本機測試環境，或以 --cloud-demo 驗收已授權的 highway-ai-review-demo。");
}
const expectedPageErrors = [];
const browser = await chromium.launch({ channel: process.env.HIGHWAY_TEST_BROWSER ?? "msedge", headless: true });
const artifact = path.resolve(".test-runs", process.env.HIGHWAY_TEST_LABEL || "browser");
await fs.mkdir(artifact, { recursive: true });
try {
  const context = await browser.newContext({ httpCredentials: { username, password, origin: base, send: "always" },
    viewport: { width: 1500, height: 1160 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => expectedPageErrors.push(error.message));
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  const logout = async () => {
    await page.getByTitle("切換角色與登出").click();
    await page.getByRole("button", { name: "以工程司身分切入" }).waitFor();
  };
  const observe = async (route, method, action, expected) => {
    const [actual] = await Promise.all([
      page.waitForResponse((response) => new URL(response.url()).pathname === route && response.request().method() === method),
      action(),
    ]);
    assert.equal(actual.status(), expected, actual.status() === expected ? "" : await actual.text());
    return actual;
  };

  assert.equal((await fetch(base + "/")).status, 401);
  assert.equal((await fetch(base + "/api/state")).status, 401);
  assert.equal((await fetch(base + "/", { headers: { Authorization: "Basic " + btoa("invalid:invalid") } })).status, 401);
  await page.goto(base);
  const script = await page.locator('script[src*="/_next/static/"]').first().getAttribute("src");
  assert.equal((await fetch(new URL(script, base))).status, 401);
  assert.equal((await context.request.get(base + "/api/files/demo-vendor-v1")).status(), 401);
  if (process.argv.includes("--access-only")) {
    await click("以工程司身分切入");
    await page.getByRole("banner").getByRole("button", { name: "雙視窗覆核儀表板", exact: true }).waitFor();
    assert.equal((await context.request.get(base + "/api/files/demo-vendor-v1")).status(), 200);
    console.log("PASS AUTH-01 | 網站、API 和靜態資源需通過存取管制");
    process.exitCode = 0;
  } else {
    await click("以工程司身分切入");
    await page.getByRole("banner").getByRole("button", { name: "契約標準答案庫", exact: true }).click();
    await page.locator('input[type="file"]').setInputFiles("fixtures/demo-pdfs/contract_03310.pdf");
    await page.getByLabel("確認這是獲准用於 Demo 的測試 PDF").check();
    await click("手動新增條文");
    await page.getByLabel("章節條號").fill("第 2.1.3 節");
    await page.getByLabel("原文頁碼").fill("2");
    await page.getByLabel("條文原文").fill("僅供瀏覽器驗收的人工核對條文。");
    await observe("/api/contracts", "POST", () => click("已人工核對，確認匯入"), 201);
    await page.getByText("僅供瀏覽器驗收的人工核對條文。", { exact: true }).waitFor();
    console.log("PASS AUTH-01、PDF-01 | 網站保護與契約匯入後讀回");

    await page.getByRole("banner").getByRole("button", { name: "雙視窗覆核儀表板", exact: true }).click();
    await page.locator('iframe[title="Vendor Submission PDF"]').waitFor();
    await page.locator('iframe[title="Contract Spec PDF"]').waitFor();
    const v1Source = await page.locator('iframe[title="Vendor Submission PDF"]').getAttribute("src");
    const contractSource = await page.locator('iframe[title="Contract Spec PDF"]').getAttribute("src");
    assert.match(v1Source, /demo-vendor-v1#page=/);
    assert.match(contractSource, /demo-contract-03310#page=/);
    const v1 = await context.request.get(new URL(v1Source, base).href);
    assert.equal(v1.status(), 200);
    assert.match(v1.headers()["content-type"], /application\/pdf/);
    const originalV1 = await v1.body();
    assert.equal((await context.request.get(new URL(contractSource, base).href)).status(), 200);
    // The embedded PDF viewer can keep a connection open after the documents are readable.
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(artifact, "dual-review.png"), animations: "disabled" });

    for (let index = 1; index <= 7; index++) {
      const id = "FND-" + String(index).padStart(3, "0");
      await page.locator("button").filter({ hasText: id }).click();
      await observe("/api/findings", "PATCH", () => click(index === 1 ? "採納 AI" : "駁回 (誤判)"), 200);
      await page.getByText("已自動存檔於手稿庫", { exact: true }).waitFor();
    }
    const downloadPending = page.waitForEvent("download");
    await page.getByRole("link", { name: /匯出 Word 意見表/ }).click();
    const download = await downloadPending;
    assert.match(download.suggestedFilename(), /\.docx$/);
    assert.equal((await fs.readFile(await download.path())).subarray(0, 4).toString("hex"), "504b0304");
    const csv = await context.request.get(base + "/api/export?submission_id=SUB-2026-001&version_id=VER-001&format=csv");
    assert.equal(csv.status(), 200);
    assert.match(await csv.text(), /請依施工技術規範第03310章修正為 280/);
    await observe("/api/submissions/decision", "POST", () => click("退請修正"), 200);
    await logout();
    console.log("PASS FLOW-02 | 雙視窗、人工裁決、Word 下載、退請修正");

    await click("以隔離廠商身分進入");
    await page.getByText("承攬廠商預檢與送審作業台", { exact: true }).waitFor();
    const forbidden = await context.request.get(base + "/api/files/demo-vendor-v1");
    assert.equal(forbidden.status(), 404);
    await logout();
    await click("以廠商身分進入");
    await page.getByRole("link", { name: /下載 Demo 用 V2/ }).waitFor();
    await page.locator('input[type="file"]').setInputFiles("fixtures/demo-pdfs/vendor_v2_plan.pdf");
    await page.getByLabel("確認這是獲准用於 Demo 的測試 PDF").check();
    await page.getByLabel("使用固定 Demo 範本離線展示").check();
    const uploaded = await observe("/api/submissions/precheck", "POST",
      () => page.getByRole("button", { name: /上傳並執行 AI 預檢/ }).click(), 201);
    const { version } = await uploaded.json();
    await page.getByText("已保存草稿並載入固定 Demo 範本的展示意見。", { exact: true }).waitFor();
    const send = () => page.getByRole("button", { name: /^正式提送高工局審查/ }).click();
    await observe("/api/submissions/submit", "POST", send, 422);
    const notes = page.getByPlaceholder("請填寫工法佐證說明、預計修正頁碼或變更理由...");
    for (const note of await notes.all()) {
      await note.fill("本段為 Demo 差異說明，請人工對照修正範本原文。");
    }
    await observe("/api/submissions/submit", "POST", send, 200);
    await page.getByText("已正式提送並鎖定唯讀", { exact: true }).waitFor();
    assert.ok(await notes.first().isDisabled());
    await logout();
    await click("以工程司身分切入");
    await page.getByText("固定 Demo 範本差異", { exact: true }).waitFor();
    await page.getByText(/新版|原意見/).first().waitFor();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(artifact, "version-comparison.png"), animations: "disabled" });
    const picker = page.getByLabel(/正式版次/);
    await picker.selectOption({ label: "V1" });
    assert.match(await page.locator('iframe[title="Vendor Submission PDF"]').getAttribute("src"), /demo-vendor-v1/);
    await picker.selectOption({ label: "V2" });
    await page.reload();
    await page.getByText("固定 Demo 範本差異", { exact: true }).waitFor();
    const savedV1 = await context.request.get(base + "/api/files/demo-vendor-v1");
    const savedV2 = await context.request.get(base + "/api/files/" + version.drive_file_id);
    assert.equal(savedV1.status(), 200);
    assert.equal(savedV2.status(), 200);
    assert.deepEqual(await savedV1.body(), originalV1);
    assert.deepEqual(await savedV2.body(), await fs.readFile("fixtures/demo-pdfs/vendor_v2_plan.pdf"));
    assert.deepEqual(expectedPageErrors, []);
    console.log("PASS AUTH-01、FLOW-01、FLOW-03 | 跨標案限制、紅燈守門、正式鎖定、V1/V2 切換與重載");
  }
} finally {
  await browser.close();
}

