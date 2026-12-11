import assert from "node:assert/strict";
import path from "node:path";
import { chromium, devices } from "playwright-core";

const base = process.env.HIGHWAY_TEST_URL;
const username = process.env.DEMO_ACCESS_USER;
const password = process.env.DEMO_ACCESS_PASSWORD;
if (!base || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base) || !username || !password) throw new Error("驗收只允許本機 Demo");

const browser = await chromium.launch({ channel: process.env.HIGHWAY_TEST_BROWSER ?? "msedge" });
const context = await browser.newContext({ ...devices["Pixel 7"], httpCredentials: { username, password, origin: base, send: "always" } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.name));
const fileAt = (value) => new URL(value, base).href;
const state = async () => (await (await context.request.get(base + "/api/state")).json()).data;
try {
  await page.goto(base);
  await page.getByRole("button", { name: "以工程司身分切入" }).click();
  await page.getByRole("button", { name: /第三階段一般案件/ }).click();
  await page.getByText("Gemini 差異建議，請核對前後版原文", { exact: true }).waitFor();
  const original = page.getByRole("link", { name: "V1 實體第 1 頁", exact: true }).first();
  const revised = page.getByRole("link", { name: "V2 實體第 2 頁", exact: true }).first();
  for (const source of [original, revised]) {
    const pdf = await context.request.get(fileAt(await source.getAttribute("href")));
    assert.equal(pdf.status(), 200);
    assert.match(pdf.headers()["content-type"], /application\/pdf/);
  }
  await page.getByText("契約逐條檢核", { exact: true }).click();
  await page.getByRole("link", { name: /V-P01 · 契約實體/ }).waitFor();
  await page.getByText("有符合證據", { exact: false }).first().waitFor();
  const data = await state();
  const submission = data.submissions.find(({ doc_title }) => doc_title === "第三階段一般案件");
  const v2 = data.submission_versions.find(({ submission_id, version_label }) => submission_id === submission.submission_id && version_label === "V2");
  const item = data.review_findings.find(({ version_id, risk_level }) => version_id === v2.version_id && risk_level === "RED");
  await page.getByRole("button").filter({ hasText: item.finding_id }).click();
  await page.getByText(/原文證據 · PDF 實體第 [23] 頁/).waitFor();
  await page.route("**/api/findings", (route) => route.request().method() === "PATCH"
    ? route.fulfill({ status: 500, json: { error: "驗收注入寫入失敗" } }) : route.continue());
  await page.getByRole("button", { name: "採納 AI", exact: true }).click();
  await page.getByText("存檔失敗，請重試", { exact: true }).waitFor();
  const unchanged = (await state()).review_findings.find(({ finding_id }) => finding_id === item.finding_id);
  assert.equal(unchanged.engineer_decision, item.engineer_decision);
  await page.unroute("**/api/findings");

  for (const kind of ["whole-document", "unresolved"]) {
    await page.route("**/api/state", async (route) => {
      const response = await route.fetch();
      const result = await response.json();
      const injected = result.data.review_findings.find(({ finding_id }) => finding_id === item.finding_id);
      injected.vendor_page = 0;
      injected.ai_evidence = { kind, physical_page: null, reported_anchor: null, reported_quote: null, reported_clause: null };
      injected.evidence_status = "unconfirmed";
      await route.fulfill({ response, json: result });
    });
    await page.reload();
    await page.getByRole("button", { name: /第三階段一般案件/ }).click();
    await page.getByRole("button").filter({ hasText: item.finding_id }).click();
    const label = kind === "whole-document" ? "全件缺漏待確認" : "未定位 · 待人工確認";
    assert.ok(await page.getByText(label, { exact: true }).first().isVisible());
    assert.equal(await page.getByText("本文件無此段落（整章或簽證頁缺漏）", { exact: true }).count(), 0);
    await page.unroute("**/api/state");
  }
  assert.deepEqual(errors, []);
  const artifact = path.resolve(".test-runs", process.env.HIGHWAY_TEST_LABEL);
  await page.screenshot({ path: path.join(artifact, "phase3-evidence-state.png"), fullPage: true });
  console.log("PASS 第三階段 Pixel 7 模擬｜差異與原文、逐條檢核、存檔失敗提示及兩種待確認狀態");
} finally {
  await browser.close();
}
