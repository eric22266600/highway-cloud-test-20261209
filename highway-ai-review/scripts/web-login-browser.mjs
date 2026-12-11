import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { strFromU8, unzipSync } from "fflate";

const origin = "https://highway-ai-review-test.eric22660.workers.dev";
const username = "test-reviewer";
const password = process.env.HIGHWAY_TEST_PASSWORD;
assert.ok(password, "測試站密碼未載入");
const override = process.env.HIGHWAY_LOGIN_CANDIDATE;
if (override) assert.match(override, /^[a-f0-9-]{36}$/);
const headers = override ? { "Cloudflare-Workers-Version-Overrides": 'highway-ai-review-test="' + override + '"' } : {};
const output = path.resolve("../../evidence/web-login", override ? "candidate" : "published");
await fs.mkdir(output, { recursive: true });
const record = { origin, candidate: override || null, browser: "Microsoft Edge / 新瀏覽器工作階段", checks: [] };
const browser = await chromium.launch({ channel: "msedge", headless: false });
let stage = "登入入口";
const mark = (name) => { record.checks.push(name); console.log(name + " PASS"); };
const cookieName = "__Host-highway_test";
const context = await browser.newContext({ extraHTTPHeaders: headers, viewport: { width: 1366, height: 768 }, acceptDownloads: true });
const page = await context.newPage();
page.setDefaultTimeout(20000);
async function openHome() {
  for (const delay of [0, 2000, 4000]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    const response = await page.goto(origin, { waitUntil: "domcontentloaded" });
    if (![502, 503, 504].includes(response?.status())) return response;
  }
  throw new Error("測試站入口連續暫時無法讀取");
}
async function credentials(value) {
  await page.getByLabel("帳號", { exact: true }).fill(username);
  await page.getByLabel("密碼", { exact: true }).fill(value);
  const result = page.waitForResponse(res => res.url() === origin + "/login" && res.request().method() === "POST");
  await page.getByRole("button", { name: "登入", exact: true }).click();
  return result;
}
try {
  const landing = await openHome();
  assert.equal(landing.status(), 200);
  assert.equal(new URL(page.url()).pathname, "/login");
  assert.equal(landing.headers()["www-authenticate"], undefined);
  await page.getByRole("heading", { name: "登入測試站", exact: true }).waitFor();
  await page.screenshot({ path: path.join(output, "登入畫面.png") });
  mark("匿名首頁進入網頁表單");

  stage = "錯誤帳密與受保護資源";
  if (override) {
    const bad = await credentials("incorrect intentionally");
    record.loginPostOrigin = await bad.request().headerValue("origin");
    assert.equal(bad.status(), 401);
    assert.equal(bad.headers()["www-authenticate"], undefined);
    await page.getByRole("alert").filter({ hasText: "帳號或密碼不正確" }).waitFor();
    assert.ok(!(await context.cookies()).some(cookie => cookie.name === cookieName));
  }
  for (const endpoint of ["/api/state", "/api/files/demo-contract-03310", "/api/export", "/workshop-demo-files.zip"]) {
    const denied = await context.request.get(origin + endpoint, { maxRedirects: 0 });
    assert.equal(denied.status(), 401, endpoint);
    assert.equal(denied.headers()["www-authenticate"], undefined);
  }
  mark("匿名API、原文、匯出及ZIP維持拒絕");

  stage = "正確帳密與角色";
  const success = await credentials(password);
  assert.equal(success.status(), 303);
  await page.getByRole("button", { name: "以工程司身分切入", exact: true }).waitFor();
  const site = (await context.cookies()).find(cookie => cookie.name === cookieName);
  assert.ok(site?.secure && site.httpOnly && site.path === "/" && site.sameSite === "Lax");
  const noRole = await context.request.get(origin + "/api/files/demo-contract-03310");
  assert.equal(noRole.status(), 401);
  await page.getByRole("button", { name: "以工程司身分切入", exact: true }).click();
  await page.getByRole("heading", { name: "標案管理", exact: true }).waitFor();
  mark("既有帳密與角色驗證成功");

  stage = "既有案件與文件";
  const res = await context.request.get(origin + "/api/state");
  assert.equal(res.status(), 200);
  const { config, user, data } = await res.json();
  assert.equal(config.websiteLogin, true);
  assert.equal(user.role, "engineer");
  const caseProject = data.projects.find(project => project.procurement_number === "WORKSHOP-154f4cc1");
  assert.ok(caseProject && caseProject.workspace_id);
  await page.getByLabel("展示工作區", { exact: true }).selectOption(caseProject.workspace_id);
  await page.getByRole("button", { name: "開啟標案 " + caseProject.project_name, exact: true }).click();
  const caseFile = data.submissions.find(submission => submission.project_id === caseProject.project_id &&
    submission.doc_title === "夜間經常巡查報告｜工作坊主案");
  const versions = data.submission_versions.filter(version => version.submission_id === caseFile?.submission_id);
  assert.deepEqual(versions.map(version => version.version_label), ["V1", "V2"]);
  const v1 = versions[0];
  const pdf = await context.request.get(origin + "/api/files/" + v1.drive_file_id, { timeout: 65000 });
  assert.equal(pdf.status(), 200);
  assert.equal((await pdf.body()).subarray(0, 4).toString("ascii"), "%PDF");
  const zip = await context.request.head(origin + "/workshop-demo-files.zip", { maxRedirects: 0 });
  assert.equal(zip.status(), 200);
  const nav = page.getByRole("navigation", { name: "工程司工作區" });
  await nav.getByRole("button", { name: "送審文件審查", exact: true }).click();
  await page.getByLabel("正式版次", { exact: true }).selectOption({ label: "V1" });
  const waitWord = page.waitForEvent("download");
  await page.getByRole("link", { name: "匯出 Word 意見表", exact: true }).press("Enter");
  const exportPath = path.join(output, "workshop-v1.docx");
  await (await waitWord).saveAs(exportPath);
  assert.ok(strFromU8(unzipSync(await fs.readFile(exportPath))["word/document.xml"]).includes("QA-FORM-022"));
  await page.getByLabel("正式版次", { exact: true }).selectOption({ label: "V2" });
  await page.getByText("證據不足，待人工確認", { exact: true }).first().waitFor();
  mark("原案件V1／V2、PDF原檔、Word及ZIP回歸");

  stage = "跨標案隔離與登出";
  if (override) {
    await page.getByRole("button", { name: "切換角色", exact: true }).click();
    await page.getByRole("button", { name: "以隔離廠商身分進入", exact: true }).click();
    await page.getByRole("navigation", { name: "廠商工作區" }).waitFor();
    const foreign = await context.request.get(origin + "/api/files/" + v1.drive_file_id, { maxRedirects: 0 });
    assert.equal(foreign.status(), 404);
    mark("跨標案文件仍回404");
  }
  const logoutButton = page.getByRole("button", { name: "登出測試站", exact: true });
  await Promise.all([page.waitForURL(origin + "/login"), logoutButton.click()]);
  assert.ok(!(await context.cookies()).some(cookie => cookie.name === cookieName));
  const second = await browser.newContext({ extraHTTPHeaders: headers });
  await second.addCookies([site]);
  const replay = await second.request.get(origin + "/api/state", { maxRedirects: 0 });
  assert.equal(replay.status(), 401);
  await second.close();
  mark("登出後原工作階段即失效");
} catch (error) {
  record.failure = { stage, detail: error.message.replaceAll(password, "[受保護]").slice(0, 900) };
  console.error(JSON.stringify(record.failure));
  process.exitCode = 1;
} finally {
  await fs.writeFile(path.join(output, "receipt.json"), JSON.stringify(record, null, 2));
  await browser.close();
}
