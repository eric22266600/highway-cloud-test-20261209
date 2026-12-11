
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const base = "https://highway-ai-review-test.eric22660.workers.dev";
const username = "test-reviewer";
const password = process.env.HIGHWAY_TEST_PASSWORD;
assert.ok(password, "需要獨立測試站憑證");
const evidence = path.resolve("../../evidence");
const corpus = "evaluation/corpus/version-pair-v1";
const manifest = JSON.parse(await fs.readFile(corpus + "/manifest.json", "utf8"));
const ground = JSON.parse(await fs.readFile(corpus + "/ground-truth.json", "utf8"));
const pdfPath = (file) => path.resolve(corpus, "pdfs", file);
const report = { at: new Date().toISOString(), browser: "Edge / isolated browser contexts", base, checks: {} };
const browser = await chromium.launch({ channel: "msedge" });
const authorized = { username, password, origin: base, send: "always" };
const context = () => browser.newContext({ httpCredentials: authorized, acceptDownloads: true });
const tag = randomUUID().slice(0, 8);
const title = "合成雲端驗收 " + tag;
const vendorEmail = "vendor-" + tag + "@example.test";

async function call(ctx, url, opts = {}, expected = 200) {
  const response = await ctx.request.fetch(base + url, { timeout: 105_000, maxRedirects: 0,
    headers: { origin: base, ...opts.headers }, ...opts });
  const detail = response.status() === expected ? "" : (await response.text()).slice(0, 260);
  assert.equal(response.status(), expected, url + " " + detail);
  return response;
}
const state = async (ctx) => (await call(ctx, "/api/state")).json();
const waitMutation = async (page, route, method, interact, status = 200) => {
  console.log("Edge " + method + " " + route);
  const response = page.waitForResponse(r => new URL(r.url()).pathname === route && r.request().method() === method, { timeout: 105_000 });
  await interact();
  const r = await response;
  assert.equal(r.status(), status, route + " " + (r.status() === status ? "" : (await r.text()).slice(0, 260)));
  return r.json();
};
function multipart(bytes, fields) {
  return { ...fields, online_authorized: "yes", file: { name: "synthetic.pdf", mimeType: "application/pdf", buffer: bytes } };
}
async function checkBytes(ctx, id, bytes) {
  const read = await call(ctx, "/api/files/" + id);
  assert.match(read.headers()["content-type"], /application\/pdf/);
  assert.deepEqual(await read.body(), bytes);
}
const summaries = (output, ids) => output.findings.map(f => ({ id: ids[f.ref_clause_id], risk: f.risk_level,
  page: f.vendor_page, kind: f.ai_evidence?.kind, quote: f.ai_evidence?.verified_quote }));
function checkTruth(output, ids, index) {
  assert.equal(output.version.analysis_status, "workers-ai", output.notice);
  assert.equal(output.version.ai_review?.model, "@cf/qwen/qwen3.8-27b");
  assert.ok(output.version.ai_review.attempts > 0);
  const rows = summaries(output, ids);
  report["v" + (index + 1)] = { rows, metadata: output.version.ai_review };
  assert.equal(rows.length, ground.cases[index].defects.length + 1);
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length);
  for (const r of rows) {
    const target = ground.cases[index].defects.find(x => x.clauseIds.includes(r.id));
    assert.equal(r.risk, target ? "RED" : "GREEN", r.id + " 實際分類有差異");
    assert.equal(r.kind, "located");
    assert.ok(r.quote);
    if (target) assert.ok(target.pages.includes(r.page), r.id + " 實體頁碼");
  }
}
try {
  const anon = await browser.newContext();
  const bad = await browser.newContext({ httpCredentials: { ...authorized, password: "incorrect-synthetic-password" } });
  for (const route of ["/", "/api/state", "/api/files/demo-contract-03310", "/api/export"]) {
    await call(anon, route, {}, 401);
    await call(bad, route, {}, 401);
  }
  await call(anon, "/api/submissions/precheck", { method: "POST", data: {} }, 401);
  report.checks.anonymousAndWrongPassword = "PASS";
  await anon.close();
  await bad.close();

  const engineer = await context();
  const ep = await engineer.newPage();
  ep.setDefaultTimeout(12_000);
  const start = await ep.goto(base, { waitUntil: "domcontentloaded", timeout: 12_000 });
  assert.equal(start.status(), 200);
  assert.equal((await state(engineer)).config.onlineTest, true);
  await ep.getByRole("button", { name: "以工程司身分切入" }).click();
  await ep.getByRole("navigation", { name: "工程司工作區" }).getByRole("button", { name: "契約標準答案庫" }).click();
  await ep.getByText("新增本機測試標案", { exact: true }).click();
  await ep.getByLabel("標案名稱", { exact: true }).fill(title);
  await ep.getByLabel("廠商名稱", { exact: true }).fill("雲端合成廠商");
  await ep.getByLabel("廠商識別帳號", { exact: true }).fill(vendorEmail);
  const { project } = await waitMutation(ep, "/api/local-projects", "POST",
    () => ep.getByRole("button", { name: "建立本機標案" }).click(), 201);
  report.projectId = project.project_id;
  report.checks.edgeLoginAndProject = "PASS";
  const projectId = project.project_id;
  const rows = manifest.clauses.map(({ clauseId, physicalPage, text }) =>
    ({ clause_number: clauseId, content_text: text, page_number: physicalPage }));
  const contract = await fs.readFile(pdfPath(manifest.contract.file));
  const uploadContract = (bytes, clauses) => ({ method: "POST", multipart: multipart(bytes, {
    action: "confirm", project_id: projectId, doc_name: "合成契約", allow_ai_reference: "yes", clauses: JSON.stringify(clauses) }) });
  await call(engineer, "/api/contracts", uploadContract(contract, [{ ...rows[0], content_text: "不存在的合成錯誤引文" }]), 422);
  report.checks.invalidContractQuote = "PASS";
  await ep.locator("input[type=file]").setInputFiles(pdfPath(manifest.contract.file));
  await ep.getByRole("checkbox", { name: /確認文件已獲授權上傳/ }).check();
  await ep.getByRole("checkbox", { name: /所選條文原文交給/ }).check();
  for (const [i, row] of rows.entries()) {
    await ep.getByRole("button", { name: "手動新增條文" }).click();
    await ep.getByLabel("章節條號").nth(i).fill(row.clause_number);
    await ep.getByLabel("原文頁碼").nth(i).fill(String(row.page_number));
    await ep.getByLabel("條文原文", { exact: true }).nth(i).fill(row.content_text);
  }
  const imported = await waitMutation(ep, "/api/contracts", "POST",
    () => ep.getByRole("button", { name: "已人工核對，確認匯入" }).click(), 201);
  await checkBytes(engineer, imported.driveFileId, contract);
  report.checks.edgeContract = "PASS";
  const ids = Object.fromEntries(imported.addedClauses.map(c => [c.clause_id, c.clause_number]));

  const vendor = await context();
  const vp = await vendor.newPage();
  vp.setDefaultTimeout(12_000);
  await vp.goto(base, { waitUntil: "domcontentloaded", timeout: 12_000 });
  await call(vendor, "/api/session", { method: "POST", data: { email: vendorEmail, role: "vendor" } });
  await vp.reload({ waitUntil: "domcontentloaded", timeout: 12_000 });
  await vp.getByRole("button", { name: "新增送審文件" }).click();
  await vp.getByPlaceholder("例：橋梁上部結構施工計畫書").fill(title);
  const runPrecheck = async (file) => {
    await vp.locator("input[type=file]").setInputFiles(pdfPath(file));
    await vp.getByRole("checkbox", { name: /確認文件已獲授權上傳/ }).check();
    await vp.getByRole("checkbox", { name: /逐頁文字片段交給/ }).check();
    return waitMutation(vp, "/api/submissions/precheck", "POST",
      () => vp.getByRole("button", { name: /上傳並執行 AI 預檢/ }).click(), 201);
  };
  const v1 = await runPrecheck(manifest.documents[0].file);
  report.v1Observed = { rows: summaries(v1, ids), notice: v1.notice, failure: v1.version.ai_failure };
  checkTruth(v1, ids, 0);
  assert.equal(v1.version.ai_review.document_sha256, createHash("sha256").update(await fs.readFile(pdfPath(manifest.documents[0].file))).digest("hex"));
  await checkBytes(vendor, v1.version.drive_file_id, await fs.readFile(pdfPath(manifest.documents[0].file)));
  await call(engineer, "/api/files/" + v1.version.drive_file_id, {}, 404);
  report.checks.edgeUploadAndRealInference = "PASS";

  const outside = await context();
  await call(outside, "/api/session", { method: "POST", data: { email: "vendor@abc-const.com.tw", role: "vendor" } });
  await call(outside, "/api/files/" + imported.driveFileId, {}, 404);
  await call(vendor, "/api/local-projects", { method: "POST", data: {} }, 403);
  await call(engineer, "/api/state", { method: "POST", data: { action: "reset-demo" } }, 403);
  await call(engineer, "/api/state", { method: "POST", headers: { origin: "https://example.test" }, data: {} }, 403);
  report.checks.projectRoleResetAndOrigin = "PASS";
  const submit = (out, replies, expected = 200) => call(vendor, "/api/submissions/submit", { method: "POST",
    data: { submission_id: out.submission.submission_id, version_id: out.version.version_id, replies } }, expected);
  await submit(v1, {}, 422);
  const replies = (out) => Object.fromEntries(out.findings.filter(x => x.risk_level === "RED")
    .map(x => [x.finding_id, "合成案件差異說明，請依原文及人工意見確認。"]));
  assert.equal((await (await submit(v1, replies(v1))).json()).formalLabel, "V1");
  await checkBytes(engineer, v1.version.drive_file_id, await fs.readFile(pdfPath(manifest.documents[0].file)));
  report.checks.lockedV1AndOriginalReadback = "PASS";
} catch (error) {
  report.error = String(error.message);
  process.exitCode = 1;
} finally {
  const name = "cloud-e2e-" + tag + ".json";
  await fs.writeFile(path.join(evidence, name), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ name, tag, checks: report.checks, error: report.error, v1: report.v1Observed }));
  await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 3000))]);
  process.exit(process.exitCode ?? 0);
}
