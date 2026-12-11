import assert from "node:assert/strict";
import { createHash, randomUUID, X509Certificate } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { connect } from "node:tls";
import { chromium } from "playwright-core";
import { PDFDocument, StandardFonts } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { strFromU8, unzipSync } from "fflate";

const live = process.env.HIGHWAY_FLOW_LIVE === "1";
const host = live ? "highway-ai-review-test.eric22660.workers.dev" : "highway-review-flow.invalid";
const origin = "https://" + host;
const resume = process.env.HIGHWAY_FLOW_RESUME;
const tag = resume ?? randomUUID().slice(0, 8);
assert.match(tag, /^[a-f0-9]{8}$/);
const projectName = "工作坊展示｜養路巡查送審 " + tag;
const vendor = "workshop-" + tag + "@example.test";
const password = live ? process.env.HIGHWAY_TEST_PASSWORD : "p".repeat(64);
assert.ok(password, "既有測試站憑證未載入");
const auth = { username: live ? "test-reviewer" : "preview-only", password, origin, send: "always" };
const evidence = path.resolve("../../evidence/workshop-workspaces", live ? "live" : "preview", tag);
const input = path.resolve(".test-runs/cloud-live-workshop");
await fs.mkdir(evidence, { recursive: true });
const record = resume ? JSON.parse(await fs.readFile(path.join(evidence, "receipt.json"), "utf8")) : { environment: live ? "Cloudflare / Edge" : "Local Workerd / Workers AI / Edge", projectName, vendor, checks: {} };
if (resume && record.failure) {
  record.previousFailures = [...(record.previousFailures ?? []), record.failure];
}
const col = (label) => label + ".png";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const packaged = unzipSync(await fs.readFile("public/workshop-demo-files.zip"));
const filenames = ["03-合成報告-D1-有缺失.pdf", "04-合成報告-D2-修正後.pdf"];
const inputs = filenames.map((name) => Buffer.from(packaged[name]));
const vendorFiles = filenames.map((name) => path.join(evidence, name));
for (const [index, file] of vendorFiles.entries()) {
  if (!resume) await fs.writeFile(file, inputs[index]);
}
const existingHistoryOnly = live && resume && process.env.HIGHWAY_FLOW_EXISTING_HISTORY === "1";
const manualPending = live && resume && process.env.HIGHWAY_FLOW_PENDING_MANUAL === "1";
const publishedPendingRead = live && resume && process.env.HIGHWAY_FLOW_PUBLISHED_READBACK === "1";
const candidateVersion = process.env.HIGHWAY_FLOW_CANDIDATE_VERSION;
if (candidateVersion) assert.match(candidateVersion, /^[a-f0-9-]{36}$/);
const versionHeaders = candidateVersion ? { "Cloudflare-Workers-Version-Overrides": 'highway-ai-review-test="' + candidateVersion + '"' } : {};
const receiptPath = path.join(evidence, publishedPendingRead ? "pending-published-browser.json" : manualPending ? "pending-manual-browser.json" : existingHistoryOnly ? "history-regression.json" : "receipt.json");
const expandedEvidence = resume && process.env.HIGHWAY_FLOW_EXPANDED_EVIDENCE === "1";
let correctionBytes = inputs[1];
let correctionFile = vendorFiles[1];
if (expandedEvidence) {
  correctionFile = path.join(evidence, "合成修正報告-含適用範圍及巡查紀錄.pdf");
  correctionBytes = await fs.readFile(correctionFile).catch(async (error) => {
    if (error.code !== "ENOENT") throw error;
    const correction = await PDFDocument.load(inputs[1]);
    correction.registerFontkit(fontkit);
    const font = await correction.embedFont(await fs.readFile("C:/Windows/Fonts/kaiu.ttf"), { subset: true });
    const { width, height } = correction.getPage(1).getSize();
    correction.removePage(1);
    const proof = correction.insertPage(1, [width, height]);
    const lines = [
      "工作坊合成文件｜2026 年 11 月夜間經常巡查月報",
      "本月夜間經常巡查共執行 1 次。契約將本標段夜間巡查委由",
      "本案廠商執行，適用高速公路養護手冊第 2.3.1 節每月至少",
      "一次的要求，本月以整個標段為範圍，沒有申請頻率例外。",
      "2026 年 11 月 13 日 22:10 至 23:05，由養護單位正主管",
      "在開始前指派完成訓練的工程司及巡查員，兩人一組攜帶巡查",
      "設備共乘巡查車，依同一標段日間經常巡查的路線、車巡方式",
      "及既定查核表完成巡視，並實際核對照明、標誌、標線。",
      "當日 23:18 已將夜間經常巡查報告表（表 2-2）完整登錄",
      "國道巡查管理資訊系統。登錄編號 QA-FORM-022。",
      "佐證欄：指派單 QA-DUTY-013，車巡工作記錄 QA-ROUTE-013。",
      "巡視結果：照明正常、標誌清晰、標線可辨識。",
    ];
    for (const [index, line] of lines.entries()) {
      proof.drawText(line, { x: 50, y: height - 75 - 30 * index, size: index === 0 ? 16 : 13, font });
    }
    const bytes = Buffer.from(await correction.save());
    await fs.writeFile(correctionFile, bytes);
    return bytes;
  });
}
const v2file = path.join(evidence, expandedEvidence ? "synthetic-joint-review-expanded.pdf" : "synthetic-joint-review.pdf");
const v2pdf = await fs.readFile(v2file).catch(async (error) => {
  if (error.code !== "ENOENT") throw error;
  const revision = await PDFDocument.load(correctionBytes);
  const appendix = revision.addPage();
  const font = await revision.embedFont(StandardFonts.Helvetica);
  appendix.drawText("Synthetic workshop receipt / joint review", { x: 52, y: 780, size: 17, font });
  appendix.drawText("Joint review record: QA-12011-JOINT-2. Reviewer: Workshop exercise.", { x: 52, y: 740, size: 13, font });
  const bytes = Buffer.from(await revision.save());
  await fs.writeFile(v2file, bytes);
  return bytes;
});
assert.ok(v2pdf.byteLength < 10 * 1024 * 1024);

const args = ["--no-proxy-server", "--window-size=2000,1230"];
if (!live) {
  const pin = await new Promise((resolve, reject) => {
    const socket = connect({ host: "127.0.0.1", port: 38418, rejectUnauthorized: false }, () => {
      const cert = new X509Certificate(socket.getPeerCertificate().raw);
      resolve(createHash("sha256").update(cert.publicKey.export({ type: "spki", format: "der" })).digest("base64"));
      socket.end();
    });
    socket.on("error", reject);
    socket.setTimeout(5000, () => socket.destroy(new Error("本機 TLS 測試站無回應")));
  });
  args.push("--host-resolver-rules=MAP " + host + " 127.0.0.1:38418", "--ignore-certificate-errors-spki-list=" + pin);
}

const browser = await chromium.launch({ channel: "msedge", headless: false, args });
let stage = "init";
let exit = 0;
async function mark(name, details = "PASS") {
  record.checks[name] = details;
  await fs.writeFile(receiptPath, JSON.stringify(record, null, 2));
  console.log(name, "PASS");
}
async function go(name, task) {
  stage = name;
  console.log("Edge", name);
  return task();
}
async function make(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, httpCredentials: auth, extraHTTPHeaders: versionHeaders,
    ignoreHTTPSErrors: !live, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(18000);
  await page.addInitScript(() => {
    if (window !== window.top) return;
    window.flowWrites = [];
    const fetchOriginal = window.fetch.bind(window);
    window.fetch = async (url, options) => {
      const track = options?.method && ["POST", "PATCH"].includes(options.method);
      const route = track ? new URL(url, window.location.href).pathname : null;
      try {
        const response = await fetchOriginal(url, options);
        if (track) {
          response.clone().json().catch(async () => {
            const detail = await response.clone().text().catch(() => "");
            const code = detail.match(/\b(?:error code\s*[:=]?\s*)?(?:1101|1102|1015|1027|1033)\b/i)?.[0];
            const ray = response.headers.get("cf-ray");
            return { error: ["伺服器未傳回 JSON", code, ray && "CF-Ray " + ray].filter(Boolean).join(" · ") };
          }).then((body) => {
            window.flowWrites.push({ route, status: response.status, body });
          });
        }
        return response;
      } catch (error) {
        if (track) window.flowWrites.push({ route, status: 0, body: { error: error.name + " " + error.message } });
        throw error;
      }
    };
  });
  let res;
  for (const delay of [0, 1500, 3500]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    res = await page.goto(origin, { waitUntil: "domcontentloaded", timeout: 30000 });
    if (![502, 503, 504].includes(res?.status())) break;
    console.log("Edge entry", res.status(), "retry read only");
  }
  assert.equal(res?.status(), 200, "讀取展示入口");
  return page;
}
async function write(page, route, interact, status = 200) {
  await page.bringToFront();
  const count = await page.evaluate(() => window.flowWrites.length);
  console.log("Edge submitting", route);
  await interact();
  const result = await (await page.waitForFunction(({ route, count }) =>
    window.flowWrites.slice(count).find((entry) => entry.route === route),
    { route, count }, { timeout: 115000 })).jsonValue();
  assert.equal(result.status, status, route + " " + (result.body?.error ?? ""));
  return result.body;
}
const btn = (page, name) => page.getByRole("button", { name, exact: typeof name === "string" });
const click = (page, name) => btn(page, name).press("Enter");
async function api(page, url) {
  return page.evaluate(async (route) => {
    const res = await fetch(route, { cache: "no-store" });
    if (res.ok && res.headers.get("content-type")?.includes("application/pdf")) {
      const bytes = await res.arrayBuffer();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        (byte) => byte.toString(16).padStart(2, "0")).join("");
      return { status: res.status, hash, size: bytes.byteLength, range: res.headers.get("content-range") };
    }
    const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : null;
    return { status: res.status, body };
  }, url);
}
async function database(page) { return (await api(page, "/api/state")).body.data; }
const engNav = (page, name) => page.getByRole("navigation", { name: "工程司工作區" }).getByRole("button", { name, exact: true });
async function engineer(page) {
  await click(page, "以工程司身分切入");
  await engNav(page, "送審文件審查").waitFor();
}
async function contractor(page, email) {
  await page.getByLabel("電子郵件", { exact: true }).fill(email);
  await click(page, "帳號登入");
  await page.getByRole("navigation", { name: "廠商工作區" }).waitFor();
}
async function selectProject(page, id) {
  const field = page.getByLabel("目前標案", { exact: true });
  if (await field.count() && await field.inputValue() === id) {
    await engNav(page, "送審文件審查").click();
    return;
  }
  await engNav(page, "標案管理").click();
  const project = (await database(page)).projects.find((row) => row.project_id === id);
  assert.ok(project);
  await page.getByLabel("展示工作區", { exact: true }).selectOption(project.workspace_id);
  await btn(page, "開啟標案 " + project.project_name).click();
  await engNav(page, "送審文件審查").click();
}

const label = (finding, projectClauseId) => finding.ref_clause_id === projectClauseId;
async function precheck(page, file, bytes, expect, labelName, projectClauseId) {
  await page.locator("input[type=file]").setInputFiles(file);
  await page.getByRole("checkbox", { name: /確認文件已獲授權上傳/ }).check();
  await page.getByRole("checkbox", { name: /同意將逐頁文字片段/ }).check();
  const button = btn(page, "上傳並執行 AI 預審");
  const form = page.locator("#vendor-draft form");
  await form.scrollIntoViewIfNeeded();
  const disabled = await button.isDisabled();
  assert.equal(disabled, false, "預審按鈕在完成必要勾選後仍停用");
  const out = await write(page, "/api/submissions/precheck", () => button.click(), 201);
  assert.equal(out.version.version_label, labelName);
  assert.equal(out.version.analysis_status, "workers-ai", out.notice ?? "需真實 Workers AI");
  assert.equal(out.version.ai_review.document_sha256, sha(bytes));
  const relevant = out.findings.find((finding) => label(finding, projectClauseId));
  assert.equal(relevant?.risk_level, expect, JSON.stringify(out.findings.map(({ risk_level, ai_description }) => ({ risk_level, ai_description }))));
  assert.equal(relevant.vendor_page, 2);
  assert.ok(relevant.ai_evidence?.verified_quote);
  assert.match(relevant.ai_evidence.verified_quote, expect === "RED" ? /共執行\s*0\s*次/ : /共執行\s*1\s*次/);
  const original = await api(page, "/api/files/" + out.version.drive_file_id);
  assert.equal(original.status, 200);
  assert.equal(original.hash, sha(bytes));
  record[out.submission.doc_title.includes("適用疑義") ? "disputeDraft" : labelName] = { sha256: sha(bytes), bytes: bytes.length, pages: out.version.page_count,
    risk: relevant.risk_level, physicalPage: relevant.vendor_page, quote: relevant.ai_evidence.verified_quote,
    model: out.version.ai_review.model, promptVersion: out.version.ai_review.prompt_version, aiLatencyMs: out.version.ai_review.latency_ms };
  return out;
}
async function submit(page, expected, exception) {
  if (exception) {
    await page.getByLabel("例外提送理由", { exact: true }).fill(exception.reason);
    await page.getByLabel("例外提送佐證或出處", { exact: true }).fill(exception.evidence);
  }
  await page.getByRole("checkbox", { name: /^我已核對原檔/ }).check();
  const res = await write(page, "/api/submissions/submit", () => click(page, exception ? "例外提送" : "正式提送"));
  assert.equal(res.formalLabel, expected);
  assert.ok(res.version.is_locked);
  return res.version;
}
async function screen(page, filename) {
  await page.screenshot({ path: path.join(evidence, col(filename)), animations: "disabled", timeout: 25000 });
}
async function workbench(page, width, height, v2view) {
  await page.bringToFront();
  await page.setViewportSize({ width, height });
  await page.getByLabel("正式版次").selectOption({ label: v2view ? "V2" : "V1" });
  const reader = page.getByRole("region", { name: "PDF 閱讀區" });
  const selection = page.getByRole("region", { name: "合格", exact: true }).getByRole("button").filter({ hasText: /夜間/ }).first();
  await selection.click();
  const iframe = (name) => reader.locator('iframe[title="' + name + ' PDF 原文"]');
  assert.match(await iframe("廠商文件").getAttribute("src"), /#page=2&/);
  await page.evaluate(() => window.scrollTo(0, 0));
  await screen(page, width + "x" + height + "-review");
  await reader.scrollIntoViewIfNeeded();
  await reader.getByRole("button", { name: "並排比較", exact: true }).click();
  assert.match(await iframe("契約及規範原文").getAttribute("src"), /#page=1&/);
  const size = await page.evaluate(() => {
    const left = document.querySelector(".review-item-list").getBoundingClientRect().width;
    const right = document.querySelector(".review-workbench > div").getBoundingClientRect().width;
    return { share: left / (left + right), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      pdfHeight: document.querySelector(".review-pdf-frame").getBoundingClientRect().height };
  });
  assert.equal(size.overflow, 0);
  assert.ok(size.share >= 0.20 && size.share <= 0.26);
  assert.ok(size.pdfHeight > 450);
  await reader.getByRole("button", { name: "全螢幕", exact: true }).press("Enter");
  await reader.getByRole("button", { name: "結束全螢幕", exact: true }).waitFor();
  await page.waitForFunction(() => document.fullscreenElement?.getAttribute("aria-label") === "PDF 閱讀區");
  console.log("原生 PDF 已進入全螢幕，等待文字渲染");
  await page.waitForFunction(() => {
    const frames = [...document.querySelectorAll(".review-pdf-frame")];
    return frames.length === 2 && frames.every((frame) => frame.contentDocument?.querySelector('embed[type="application/pdf"]'));
  }, undefined, { timeout: 25000 });
  await page.waitForTimeout(800);
  await screen(page, width + "x" + height + "-pdf");
  await reader.getByRole("button", { name: "結束全螢幕", exact: true }).press("Enter");
  await page.waitForFunction(() => !document.fullscreenElement);
  await reader.getByRole("button", { name: "廠商文件", exact: true }).click();
  await mark(width + "x" + height, size);
}
async function checkExistingHistory(page) {
  const saved = JSON.parse(await fs.readFile("../../evidence/review-flow/live/ec798b13/receipt.json", "utf8"));
  await page.getByRole("heading", { name: "標案管理", exact: true }).waitFor();
  await click(page, "既有示範案例");
  await click(page, "開啟標案 " + saved.projectName);
  await engNav(page, "送審文件審查").click();
  const before = await database(page);
  const formal = before.submission_versions.filter((row) => row.submission_id === saved.mainSubmissionId && row.is_locked);
  assert.deepEqual(formal.map((row) => row.version_label), ["V1", "V2"]);
  await page.getByLabel("送審文件", { exact: true }).selectOption(saved.mainSubmissionId);
  await workbench(page, 1366, 768, false);
  const pendingWord = page.waitForEvent("download");
  await page.getByRole("link", { name: "匯出 Word 意見表", exact: true }).press("Enter");
  const word = path.join(evidence, "existing-case-V1.docx");
  await (await pendingWord).saveAs(word);
  assert.match(strFromU8(unzipSync(await fs.readFile(word))["word/document.xml"]), /聯合審查紀錄編號/);
  await workbench(page, 1920, 1080, true);
  const current = await database(page);
  assert.ok(current.review_findings.some((row) => row.version_id === formal[1].version_id &&
    row.engineer_comment.includes("QA-12011-JOINT-2") && row.vendor_page === 67));
  assert.ok(current.version_diff_logs.some((row) => row.to_version_id === formal[1].version_id && row.fix_status === "LAYOUT_CHANGED"));
  await engNav(page, "歷次審查紀錄").click();
  await page.getByRole("heading", { name: "歷次審查紀錄", exact: true }).waitFor();
  await screen(page, "existing-case-history");
  record.historicalProject = saved.projectName;
  await mark("existingCaseV1V2AndWord");
  const anon = await browser.newContext();
  for (const endpoint of ["/", "/api/state", "/api/files/" + formal[0].drive_file_id, "/workshop-demo-files.zip"]) {
    const res = await anon.request.get(origin + endpoint, { timeout: 12000 });
    assert.equal(res.status(), 401);
  }
  await anon.close();
  await mark("anonymousReadRejected");
}
async function checkPendingManual(ep) {
  assert.equal(tag, "154f4cc1");
  const progress = await fs.readFile(receiptPath, "utf8").catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (progress) {
    Object.assign(record, JSON.parse(progress));
    if (record.failure) record.manualFlowFailures = [...(record.manualFlowFailures ?? []), record.failure];
  } else {
    record.checks = {};
  }
  record.candidateVersion = candidateVersion ?? "active";
  delete record.failure;
  await selectProject(ep, record.projectId);
  const vp = await make(1366, 768);
  await contractor(vp, vendor);
  const getVersion = async (label) => (await database(vp)).submission_versions.find(
    (row) => row.submission_id === main.submission_id && row.version_label === label);
  const main = (await database(vp)).submissions.find((row) => row.doc_title === "夜間經常巡查報告｜工作坊主案");
  assert.ok(main);
  const d1 = await getVersion("D1");
  assert.equal(d1.analysis_status, "workers-ai");
  const firstFinding = (await database(vp)).review_findings.find((row) => row.version_id === d1.version_id);
  assert.equal(firstFinding.vendor_page, 2);
  assert.match(firstFinding.ai_evidence.verified_quote, /共執行\s*0\s*次/);
  const expectedBytes = [inputs[1], inputs[1], correctionBytes];
  for (let i = 0; i < expectedBytes.length; i++) {
    const label = "D" + (i + 2);
    const version = await getVersion(label);
    assert.equal(version.analysis_status, "pending");
    assert.equal(version.ai_review.document_sha256, sha(expectedBytes[i]));
    if (record.checks[label + "OriginalAndModelHash"] === "PASS") continue;
    const file = await api(vp, "/api/files/" + (version.drive_file_id || version.archived_draft_file_id) + "?verify=whole");
    assert.equal(file.status, 200);
    assert.equal(file.hash, version.ai_review.document_sha256);
    await mark(label + "OriginalAndModelHash");
  }
  const firstReason = "第 2 頁載明本月夜間巡查 1 次，請人工核對巡查範圍、指派及表 2-2 登錄紀錄。";
  const firstEvidence = "送審 PDF 實體第 2 頁，登錄 QA-FORM-022；養路巡查公開規範實體第 1 頁，第 2.3.1 節。";
  async function submitManual(label, reason, evidenceText) {
    const button = btn(vp, "提送人工審查");
    await button.waitFor();
    const confirm = vp.getByRole("checkbox", { name: /^我已核對原檔/ });
    await confirm.check();
    assert.equal(await button.isDisabled(), true);
    await vp.getByLabel("例外提送理由", { exact: true }).fill(reason);
    assert.equal(await button.isDisabled(), true);
    await vp.getByLabel("例外提送佐證或出處", { exact: true }).fill(evidenceText);
    await button.scrollIntoViewIfNeeded();
    await screen(vp, label + "-廠商附佐證提送");
    const out = await write(vp, "/api/submissions/submit", () => button.press("Enter"));
    assert.equal(out.formalLabel, label);
    assert.equal(out.version.vendor_exception.reason, reason);
    assert.equal(out.version.vendor_exception.evidence, evidenceText);
    assert.ok(out.version.is_locked);
    return out.version;
  }
  stage = "pendingV1";
  let v1 = await getVersion("V1");
  if (!v1) {
    assert.ok(!(await database(ep)).submissions.some(row => row.submission_id === main.submission_id));
    v1 = await submitManual("V1", firstReason, firstEvidence);
  }
  assert.equal(v1.analysis_status, "pending");
  assert.equal(v1.source_draft_label, "D4");
  assert.equal(v1.vendor_exception.evidence, firstEvidence);
  await mark("V1SubmittedForManualReview");
  async function openFormal(label) {
    await ep.reload({ waitUntil: "domcontentloaded" });
    await selectProject(ep, record.projectId);
    await ep.getByLabel("正式版次").selectOption({ label });
  }
  async function addManual(page, note) {
    await click(ep, "新增意見");
    await ep.getByLabel("送審文件實體頁碼").fill(String(page));
    await ep.locator("form").filter({ has: ep.getByRole("heading", { name: "新增機關審查意見", exact: true }) })
      .getByRole("textbox", { name: "機關審查意見", exact: true }).fill(note);
    return (await write(ep, "/api/findings", () => click(ep, "儲存新增意見"), 201)).finding;
  }
  stage = "manualV1WordReturn";
  const note = "已核對第 2 頁當月夜間巡查 1 次及表 2-2 登錄。請在修正版補附指派與路線聯合審查紀錄。";
  await openFormal("V1");
  await ep.getByRole("region", { name: "本版例外提送" }).getByText(firstReason, { exact: true }).waitFor();
  if ((await database(ep)).submissions.find(row => row.submission_id === main.submission_id).status !== "Rejected" &&
      !(await getVersion("V2"))) {
    const findings = (await database(ep)).review_findings.filter((row) => row.version_id === v1.version_id);
    if (findings.some(row => row.engineer_decision === "PENDING")) {
      await write(ep, "/api/findings", () => click(ep, "不採納此意見"));
    }
    if (!findings.some(row => row.engineer_comment === note)) assert.equal((await addManual(2, note)).vendor_page, 2);
    const section = ep.getByRole("region", { name: "本版例外提送" });
    await section.scrollIntoViewIfNeeded();
    await screen(ep, "V1-機關核對廠商佐證");
    const wordPath = path.join(evidence, "154f4cc1-V1-審查意見.docx");
    const download = ep.waitForEvent("download");
    await ep.getByRole("link", { name: "匯出 Word 意見表", exact: true }).press("Enter");
    await (await download).saveAs(wordPath);
    const xml = strFromU8(unzipSync(await fs.readFile(wordPath))["word/document.xml"]);
    assert.ok(xml.includes(firstEvidence) && xml.includes(note));
    await mark("WordContainsBothEvidenceAndManualOpinion");
    ep.once("dialog", dialog => dialog.accept());
    const returned = await write(ep, "/api/submissions/decision", () => click(ep, "退回修正"));
    assert.equal(returned.submission.status, "Rejected");
  }
  await mark("V1ReviewedAndReturned");

  stage = "pendingV2";
  let v2 = await getVersion("V2");
  if (!v2) {
    const secondReason = "已於修正版補附聯合審查紀錄，請機關人工核對頁碼及紀錄編號。";
    const secondEvidence = "PDF 實體第 67 頁，聯合審查紀錄 QA-12011-JOINT-2；第 2 頁仍保留巡查次數與表 2-2 登錄。";
    await vp.reload({ waitUntil: "domcontentloaded" });
    const uploaded = (await database(vp)).submission_versions.find(row =>
      row.submission_id === main.submission_id && row.ai_review?.document_sha256 === sha(v2pdf) && !row.is_locked);
    if (!uploaded) {
      await vp.locator("input[type=file]").setInputFiles(v2file);
      await vp.getByRole("checkbox", { name: /確認文件已獲授權上傳/ }).check();
      await vp.getByRole("checkbox", { name: /同意將逐頁文字片段/ }).check();
      const response = await write(vp, "/api/submissions/precheck", () => click(vp, "上傳並執行 AI 預審"), 201);
      assert.equal(response.version.version_label, "D5");
      assert.equal(response.version.page_count, 67);
      assert.equal(response.version.ai_review?.document_sha256, sha(v2pdf), "必須取得真實模型預審紀錄");
      assert.equal(response.version.ai_review.prompt_version, "workers-ai-evidence-v4");
      record.D5 = { analysis: response.version.analysis_status, model: response.version.ai_review.model,
        promptVersion: response.version.ai_review.prompt_version, aiLatencyMs: response.version.ai_review.latency_ms,
        findings: response.findings.map((finding) => ({ risk: finding.risk_level, page: finding.vendor_page,
          quote: finding.ai_evidence?.verified_quote })), sha256: sha(v2pdf) };
      await mark("V2RevisionHasRealAI");
    }
    await vp.getByLabel("檢視版次", { exact: true }).selectOption({ label: "D5 · 廠商草稿" });
    await vp.getByRole("button", { name: /^(提送人工審查|例外提送|正式提送)$/ }).waitFor();
    if (await btn(vp, "提送人工審查").count()) v2 = await submitManual("V2", secondReason, secondEvidence);
    else if (await btn(vp, "例外提送").count()) v2 = await submit(vp, "V2", { reason: secondReason, evidence: secondEvidence });
    else v2 = await submit(vp, "V2");
  }
  stage = "manualV2Evidence";
  await openFormal("V2");
  assert.equal(v2.source_draft_label, "D5");
  const finalDB = await database(ep);
  const locked = finalDB.submission_versions.filter(row => row.submission_id === main.submission_id);
  assert.deepEqual(locked.map(row => row.version_label), ["V1", "V2"]);
  assert.ok(finalDB.version_diff_logs.some(row => row.to_version_id === v2.version_id && row.fix_status === "LAYOUT_CHANGED"));
  for (const [version, bytes] of [[v1, correctionBytes], [v2, v2pdf]]) {
    const original = await api(ep, "/api/files/" + version.drive_file_id + "?verify=whole");
    assert.equal(original.status, 200);
    assert.equal(original.hash, sha(bytes));
  }
  await ep.setViewportSize({ width: 1920, height: 1080 });
  const diffs = ep.getByText("證據不足，待人工確認", { exact: true }).first();
  await diffs.scrollIntoViewIfNeeded();
  await screen(ep, "V2-版本差異待核對");
  const v2Findings = finalDB.review_findings.filter(row => row.version_id === v2.version_id);
  if (v2Findings.some(row => row.engineer_decision === "PENDING")) await write(ep, "/api/findings", () => click(ep, "不採納此意見"));
  const verified = "已於實體第 67 頁核對聯合審查紀錄 QA-12011-JOINT-2。";
  if (!v2Findings.some(row => row.engineer_comment === verified)) assert.equal((await addManual(67, verified)).vendor_page, 67);
  await ep.getByRole("complementary", { name: "審查項目清單" }).getByRole("button", { name: /PDF 實體第 67 頁/ }).click();
  const reader = ep.getByRole("region", { name: "PDF 閱讀區" });
  await reader.scrollIntoViewIfNeeded();
  assert.match(await reader.locator('iframe[title="廠商文件 PDF 原文"]').getAttribute("src"), /#page=67&/);
  await ep.waitForTimeout(900);
  await screen(ep, "V2-原文與人工意見");
  await mark("V2ResubmittedAndChecked");
  const anon = await browser.newContext({ extraHTTPHeaders: versionHeaders });
  for (const endpoint of ["/", "/api/state", "/api/files/" + v1.drive_file_id]) {
    const res = await anon.request.get(origin + endpoint, { timeout: 10000 });
    assert.equal(res.status(), 401);
  }
  await anon.close();
  await mark("CandidateStillRequiresAuthentication");
  record.formalVersionIds = [v1.version_id, v2.version_id];
}
async function checkPublishedPending(page) {
  const proof = JSON.parse(await fs.readFile(path.join(evidence, "pending-manual-browser.json"), "utf8"));
  assert.ok(!candidateVersion && !proof.failure);
  record.checks = {};
  delete record.failure;
  await selectProject(page, proof.projectId);
  await page.getByLabel("正式版次").selectOption({ label: "V2" });
  await page.getByText("證據不足，待人工確認", { exact: true }).first().waitFor();
  const db = await database(page);
  const formal = db.submission_versions.filter(row => proof.formalVersionIds.includes(row.version_id));
  assert.deepEqual(formal.map(row => row.version_label), ["V1", "V2"]);
  assert.ok(formal.every(row => row.is_locked && row.analysis_status === "pending" && row.vendor_exception.evidence));
  const manual = db.review_findings.find(row => row.version_id === formal[1].version_id && row.engineer_decision === "MANUAL" && row.vendor_page === 67);
  assert.ok(manual?.engineer_comment.includes("QA-12011-JOINT-2"));
  await page.getByRole("complementary", { name: "審查項目清單" }).getByRole("button", { name: /PDF 實體第 67 頁/ }).click();
  const reader = page.getByRole("region", { name: "PDF 閱讀區" });
  assert.match(await reader.locator('iframe[title="廠商文件 PDF 原文"]').getAttribute("src"), /#page=67&/);
  await mark("PublishedV1V2AndManualEvidence");
  await page.setViewportSize({ width: 1920, height: 1080 });
  const item = page.getByRole("region", { name: "目前審查意見" });
  const opinion = item.getByText("機關審查意見（已有內容）", { exact: true });
  if (await opinion.count()) await opinion.click();
  await item.scrollIntoViewIfNeeded();
  await screen(page, "V2-人工意見和實體頁碼");
  await page.getByRole("region", { name: "版本差異比對" }).screenshot({ path: path.join(evidence, "V2-差異比對明細.png") });
  await reader.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('iframe[title="廠商文件 PDF 原文"]')
    ?.contentDocument?.querySelector('embed[type="application/pdf"]'), undefined, { timeout: 30000 });
  await page.waitForTimeout(8000);
  await screen(page, "V2-發布後PDF原文");
}
try {
  let ep = await go("login", () => make(1366, 768));
  await engineer(ep);
  if (publishedPendingRead) await go("publishedReadback", () => checkPublishedPending(ep));
  else if (manualPending) await go("pendingManual", () => checkPendingManual(ep));
  else if (existingHistoryOnly) await go("existingHistory", () => checkExistingHistory(ep));
  else {
  let project;
  let vp;
  let historicalVersions = [];
  if (!resume) {
  await ep.getByRole("heading", { name: "標案管理", exact: true }).waitFor();
  assert.equal(await ep.getByLabel("目前標案", { exact: true }).count(), 0);
  const originalState = await database(ep);
  const before = originalState.projects.map((row) => row.project_id);
  historicalVersions = originalState.submission_versions.map((row) => row.version_id);
  await click(ep, "既有示範案例");
  const examples = ep.getByRole("button", { name: /開啟標案.*五股/ });
  assert.ok(await examples.count());
  const knownExample = ep.getByRole("button", { name: /開啟標案 116年度國道養路巡查/ });
  const knownExists = (await database(ep)).projects.some((row) => row.procurement_number === "DEMO-116-001");
  if (knownExists) assert.equal(await knownExample.count(), 1);
  await click(ep, "一般標案");
  assert.equal(await examples.count(), 0);
  assert.equal(await knownExample.count(), 0);
  const pendingZip = ep.waitForEvent("download");
  await ep.getByRole("link", { name: "下載展示文件包", exact: true }).press("Enter");
  const pack = await pendingZip;
  const packPath = path.join(evidence, "workshop-demo-files.zip");
  await pack.saveAs(packPath);
  const zipped = unzipSync(await fs.readFile(packPath));
  assert.deepEqual(Object.keys(zipped).sort(), ["00-展示步驟.txt", "01-公開規範-養路巡查.pdf", "02-合成SOP-機關內部程序.pdf",
    "03-合成報告-D1-有缺失.pdf", "04-合成報告-D2-修正後.pdf"]);
  assert.equal(sha(zipped["03-合成報告-D1-有缺失.pdf"]), sha(inputs[0]));
  assert.equal(sha(zipped["04-合成報告-D2-修正後.pdf"]), sha(inputs[1]));
  const regulation = path.join(evidence, "01-公開規範-養路巡查.pdf");
  const sop = path.join(evidence, "02-合成SOP-機關內部程序.pdf");
  await fs.writeFile(regulation, zipped[path.basename(regulation)]);
  await fs.writeFile(sop, zipped[path.basename(sop)]);
  await mark("workshopDownload");
  const { workspace } = await write(ep, "/api/local-projects", () => click(ep, "開始空白展示"), 201);
  record.workspaceId = workspace.id;
  await ep.getByText("目前尚無標案。", { exact: true }).waitFor();
  assert.deepEqual((await database(ep)).projects.map((row) => row.project_id), before);
  await screen(ep, "blank-workspace");
  await mark("blankWorkspace");
  await click(ep, "建立新標案");
  await ep.getByLabel("工程名稱").fill(projectName);
  await ep.getByLabel("採購案號").fill("WORKSHOP-" + tag);
  await ep.getByLabel("契約編號").fill("QA-20261211-" + tag);
  await ep.getByLabel("廠商名稱").fill("合成養護巡查組");
  await ep.getByLabel(/廠商識別帳號/).fill(vendor);
  project = (await write(ep, "/api/local-projects", () => click(ep, "建立標案"), 201)).project;
  record.projectId = project.project_id;
  assert.equal(project.workspace_id, record.workspaceId);
  assert.ok(before.every((id) => id !== project.project_id));
  await go("officialContract", async () => {
    await ep.locator("input[type=file]").setInputFiles([regulation, sop]);
    await ep.getByRole("button", { name: path.basename(regulation), exact: true }).waitFor();
    await ep.getByRole("button", { name: path.basename(sop), exact: true }).waitFor();
    await ep.getByRole("checkbox", { name: "確認這批文件已獲授權上傳", exact: true }).check();
    await click(ep, "檢查佇列文件");
    await ep.waitForFunction(() => [...document.querySelectorAll('section[aria-label="審查依據文件佇列"] li [role="status"]')]
      .filter((element) => element.textContent.includes("待擷取")).length === 2, undefined, { timeout: 60000 });
    await ep.getByLabel("文件類型").filter({ visible: true }).selectOption("manual");
    await ep.getByLabel("文件版本", { exact: true }).filter({ visible: true }).fill("112 年 9 月版");
    await ep.getByLabel("適用對象").filter({ visible: true }).selectOption("vendor");
    await ep.getByRole("checkbox", { name: /確認文件已獲授權上傳/ }).check();
    await ep.getByRole("checkbox", { name: "同意將候選原文片段交給 Workers AI 擷取", exact: true }).check();
    await ep.getByRole("checkbox", { name: /同意將所選條文原文/ }).check();
    const extracted = await write(ep, "/api/contracts", () => click(ep, "以 Workers AI 擷取條文"));
    assert.ok(extracted.candidates.length > 0, "Workers AI 尚未提供可核對候選");
    record.extractedCandidates = extracted.candidates.length;
    await click(ep, "取消全選");
    const rows = ep.locator("label:has(input[aria-label='章節條號'])").locator("..");
    const night = rows.filter({ has: ep.locator("input[aria-label='章節條號'][value*='夜間']") }).first();
    if (await night.count() && await night.getByRole("checkbox").count()) {
      await night.getByRole("checkbox").check();
    } else {
      const approved = JSON.parse(await fs.readFile(path.join(input, "public-ch2-candidates-local.json"), "utf8"));
      const exact = approved.find((entry) => entry.content_text.includes("夜間經常巡查： 每月至少 1 次"));
      assert.ok(exact);
      await click(ep, "手動新增條文");
      await ep.getByLabel("章節條號", { exact: true }).last().fill("夜間經常巡查");
      await ep.getByLabel("原文頁碼", { exact: true }).last().fill(String(exact.page_number));
      await ep.getByLabel("結束實體頁", { exact: true }).last().fill(String(exact.page_end ?? exact.page_number));
      await ep.getByLabel("條文原文", { exact: true }).last().fill(exact.content_text);
      record.contractSelection = "Workers AI 擷取成功，夜間條文以經核實原文人工補入";
    }
    const imported = await write(ep, "/api/contracts", () => click(ep, "已人工核對，確認匯入"), 201);
    assert.equal(imported.addedClauses.length, 1);
    const approved = imported.addedClauses[0];
    assert.equal(approved.page_number, 1);
    assert.match(approved.content_text, /每月至少\s*1\s*次/);
    assert.equal(approved.document_revision, "112 年 9 月版");
    assert.equal(approved.reference_audience, "vendor");
    record.clause = approved;
    await click(ep, path.basename(sop));
    await ep.getByLabel("文件類型").filter({ visible: true }).selectOption("sop");
    await ep.getByLabel("文件版本", { exact: true }).filter({ visible: true }).fill("展示第 1 版");
    await ep.getByLabel("適用對象").filter({ visible: true }).selectOption("agency");
    await ep.getByRole("checkbox", { name: /確認文件已獲授權上傳/ }).check();
    await ep.getByRole("checkbox", { name: "同意將候選原文片段交給 Workers AI 擷取", exact: true }).check();
    assert.ok(await ep.getByRole("checkbox", { name: /同意將所選條文原文/ }).isDisabled());
    const internal = await write(ep, "/api/contracts", () => click(ep, "以 Workers AI 擷取條文"));
    assert.ok(internal.candidates.length > 0, "SOP 候選條文");
    const selected = ep.locator("fieldset").filter({ has: ep.getByRole("checkbox", { name: "匯入此條", exact: true }) }).filter({ visible: true }).first();
    await selected.getByRole("checkbox", { name: "匯入此條", exact: true }).check();
    await selected.getByLabel("人工確認的適用條件（選填）").fill("機關承辦人，限機關收文程序");
    const sopImport = await write(ep, "/api/contracts", () => click(ep, "已人工核對，確認匯入"), 201);
    record.internalClause = sopImport.addedClauses[0];
    assert.equal(record.internalClause.reference_audience, "agency");
    assert.equal(record.internalClause.allow_ai_reference, false);
    assert.equal(record.internalClause.application_conditions, "機關承辦人，限機關收文程序");
    assert.equal((await api(ep, "/api/files/" + record.internalClause.drive_file_id)).status, 200);
    await screen(ep, "multifile-approved");
    await mark("contract");
  });
  vp = ep;
  await click(vp, "切換為本案廠商");
  await vp.getByRole("navigation", { name: "廠商工作區" }).waitFor();
  assert.equal(await vp.getByLabel("目前標案", { exact: true }).inputValue(), project.project_id);
  ep = await make(1366, 768);
  await engineer(ep);
  await selectProject(ep, project.project_id);
  } else {
    const current = await database(ep);
    project = current.projects.find((row) => row.project_id === record.projectId);
    assert.ok(project && record.clause, "找不到續跑專案");
    const thisCaseIds = new Set(current.submissions.filter((row) => row.project_id === project.project_id).map((row) => row.submission_id));
    historicalVersions = current.submission_versions.filter((row) => !thisCaseIds.has(row.submission_id)).map((row) => row.version_id);
    await selectProject(ep, project.project_id);
    delete record.failure;
    vp = await make(1366, 768);
    await contractor(vp, vendor);
  }
  if (record.internalClause) {
    assert.equal((await database(vp)).contract_clauses.some((row) => row.clause_id === record.internalClause.clause_id), false);
    assert.equal((await api(vp, "/api/files/" + record.internalClause.drive_file_id)).status, 404);
    await mark("internalDocumentIsolation");
  }
  stage = "D1";
  let d1;
  const resumedDraftExists = resume && (await database(vp)).submissions.some((row) => row.doc_title === "夜間經常巡查報告｜工作坊主案");
  if (resumedDraftExists) {
    const db = await database(vp);
    const sub = db.submissions.find((row) => row.doc_title === "夜間經常巡查報告｜工作坊主案");
    const version = sub && db.submission_versions.find((row) => row.submission_id === sub.submission_id && row.version_label === "D1");
    const finding = version && db.review_findings.find((row) => row.version_id === version.version_id);
    assert.equal(finding?.risk_level, "RED");
    assert.equal(finding.vendor_page, 2);
    assert.equal((await api(vp, "/api/files/" + version.drive_file_id + "?verify=whole")).hash, sha(inputs[0]));
    d1 = { submission: sub, version };
    record.D1 = { sha256: sha(inputs[0]), bytes: inputs[0].length, pages: version.page_count,
      risk: finding.risk_level, physicalPage: finding.vendor_page, quote: finding.ai_evidence?.verified_quote,
      model: version.ai_review?.model, promptVersion: version.ai_review?.prompt_version };
  } else {
    await vp.getByLabel("文件名稱", { exact: true }).fill("夜間經常巡查報告｜工作坊主案");
    d1 = await precheck(vp, vendorFiles[0], inputs[0], "RED", "D1", record.clause.clause_id);
  }
  const mainId = d1.submission.submission_id;
  const findVersion = async (name) => (await database(vp)).submission_versions.find((version) =>
    version.submission_id === mainId && version.version_label === name);
  if (!record.checks.D1HiddenAndGrounded) {
    await vp.getByText("例外提送理由", { exact: true }).waitFor();
    await screen(vp, "D1-vendor-preview");
    assert.equal((await database(ep)).submissions.some((row) => row.submission_id === mainId), false);
    assert.equal((await api(ep, "/api/files/" + d1.version.drive_file_id)).status, 404);
    await engNav(ep, "送審文件審查").click();
    await ep.getByText("目前標案尚無正式提送的文件。").waitFor();
    await mark("D1HiddenAndGrounded");
  }
  async function reviewedDraft(file, bytes, stageName) {
    stage = stageName;
    const drafts = (await database(vp)).submission_versions.filter((version) =>
      version.submission_id === mainId && /^D\d+$/.test(version.version_label));
    const matchingDraft = drafts.at(-1);
    if (matchingDraft?.analysis_status === "workers-ai" && matchingDraft.ai_review?.document_sha256 === sha(bytes)) {
      const finding = (await database(vp)).review_findings.find((row) =>
        row.version_id === matchingDraft.version_id && label(row, record.clause.clause_id));
      assert.equal(finding?.risk_level, "GREEN");
      assert.equal(finding.vendor_page, 2);
      assert.match(finding.ai_evidence?.verified_quote ?? "", /共執行\s*1\s*次/);
      const original = await api(vp, "/api/files/" + matchingDraft.drive_file_id + "?verify=whole");
      assert.equal(original.status, 200);
      assert.equal(original.hash, sha(bytes));
      record[matchingDraft.version_label] = {
        sha256: original.hash, bytes: original.size, pages: matchingDraft.page_count,
        risk: finding.risk_level, physicalPage: finding.vendor_page, quote: finding.ai_evidence.verified_quote,
        model: matchingDraft.ai_review.model, promptVersion: matchingDraft.ai_review.prompt_version,
        aiLatencyMs: matchingDraft.ai_review.latency_ms,
      };
      return matchingDraft;
    }
    const nextLabel = "D" + (drafts.length + 1);
    if (matchingDraft?.analysis_status === "pending") {
      record.pendingDrafts = [...new Set([...(record.pendingDrafts ?? []), matchingDraft.version_label])];
    }
    return (await precheck(vp, file, bytes, "GREEN", nextLabel, record.clause.clause_id)).version;
  }
  let v1 = await findVersion("V1");
  if (!v1) {
    const draft = await reviewedDraft(correctionFile, correctionBytes, "correction");
    if (draft.version_label === "D2") {
      assert.ok(draft.draft_comparison?.some((row) => row.fix_status === "FIXED"));
      await vp.getByText("已改善", { exact: true }).waitFor();
    }
    await screen(vp, "corrected-vendor-preview");
    v1 = await submit(vp, "V1");
    const vendorDB = await database(vp);
    const labels = vendorDB.submission_versions.filter((row) => row.submission_id === mainId).map((row) => row.version_label);
    const draftCount = Number(draft.version_label.slice(1));
    assert.deepEqual(labels, [...Array.from({ length: draftCount }, (_, i) => "D" + (i + 1)), "V1"]);
    assert.equal(v1.source_draft_label, draft.version_label);
    record.v1SourceDraft = draft.version_label;
    record.v1File = path.basename(correctionFile);
    await mark("correctionAndV1");
  }
  assert.equal(v1.source_draft_label, record.v1SourceDraft ?? "D2");
  assert.equal(v1.review_basis.length, 1);
  await ep.reload({ waitUntil: "domcontentloaded" });
  await selectProject(ep, project.project_id);
  const note = "請在修正版補列聯合審查紀錄編號，以利查核巡查紀錄。";
  let manualId;
  if (!record.checks.manualReviewExportReturn) {
  await go("reviewV1", () => workbench(ep, 1366, 768, false));
  const v1finding = (await database(ep)).review_findings.find((row) => row.version_id === v1.version_id);
  assert.equal(v1finding.engineer_decision, "PENDING");
  const adopted = await write(ep, "/api/findings", () => click(ep, "採納此意見"));
  assert.equal(adopted.finding.engineer_decision, "ADOPT");
  assert.equal((await database(ep)).submissions.find((row) => row.submission_id === mainId).status, "Reviewing");
  await click(ep, "新增意見");
  await ep.getByLabel("送審文件實體頁碼").fill("2");
  const add = ep.locator("form").filter({ has: ep.getByRole("heading", { name: "新增機關審查意見", exact: true }) });
  await add.getByRole("textbox", { name: "機關審查意見", exact: true }).fill(note);
  const manual = await write(ep, "/api/findings", () => click(ep, "儲存新增意見"), 201);
  assert.equal(manual.finding.engineer_decision, "MANUAL");
  manualId = manual.finding.finding_id;
  const expectedDownload = ep.waitForEvent("download");
  await ep.getByRole("link", { name: "匯出 Word 意見表", exact: true }).press("Enter");
  const word = path.join(evidence, "workshop-review-v1.docx");
  await (await expectedDownload).saveAs(word);
  assert.ok(strFromU8(unzipSync(await fs.readFile(word))["word/document.xml"]).includes(note));
  ep.once("dialog", (dialog) => dialog.accept());
  const returned = await write(ep, "/api/submissions/decision", () => click(ep, "退回修正"));
  assert.equal(returned.submission.status, "Rejected");
  await mark("manualReviewExportReturn");
  } else {
    const saved = (await database(ep)).review_findings.find((row) => row.version_id === v1.version_id && row.engineer_comment === note);
    assert.ok(saved);
    manualId = saved.finding_id;
  }
  stage = "returnToVendor";
  await vp.bringToFront();
  await vp.reload({ waitUntil: "domcontentloaded" });
  if (!(await findVersion("V2"))) {
    await vp.getByLabel("檢視版次").selectOption({ label: "V1 · 正式版" });
    await vp.getByText(note).first().waitFor();
  }
  let v2 = await findVersion("V2");
  const v2Draft = v2 ? await findVersion(v2.source_draft_label) : await reviewedDraft(v2file, v2pdf, "correctionAfterReturn");
  if (!v2) v2 = await submit(vp, "V2");
  assert.equal(v2.source_draft_label, v2Draft.version_label);
  record.v2SourceDraft = v2Draft.version_label;
  await ep.reload({ waitUntil: "domcontentloaded" });
  await selectProject(ep, project.project_id);
  if (!record.checks.V2RetentionAndHumanVerification) {
  stage = "reviewV2";
  await workbench(ep, 1920, 1080, true);
  const finalDB = await database(ep);
  const formal = finalDB.submission_versions.filter((row) => row.submission_id === d1.submission.submission_id);
  assert.deepEqual(formal.map((row) => row.version_label), ["V1", "V2"]);
  const diff = finalDB.version_diff_logs.find((row) => row.to_version_id === v2.version_id && row.ref_finding_id === manualId);
  assert.equal(diff?.fix_status, "LAYOUT_CHANGED");
  await ep.getByText("證據不足，待人工確認", { exact: true }).waitFor();
  const persisted = await api(ep, "/api/files/" + v2.drive_file_id + "?verify=whole");
  assert.equal(persisted.status, 200, JSON.stringify(persisted));
  assert.equal(persisted.size, v2pdf.length, JSON.stringify(persisted));
  assert.equal(persisted.hash, sha(v2pdf), "V2 full PDF");
  const persistedV1 = await api(ep, "/api/files/" + v1.drive_file_id + "?verify=whole");
  assert.equal(persistedV1.status, 200, JSON.stringify(persistedV1));
  assert.equal(persistedV1.size, correctionBytes.length, JSON.stringify(persistedV1));
  assert.equal(persistedV1.hash, sha(correctionBytes), "V1 full PDF");
  assert.equal(v2Draft.page_count, 67);
  await click(ep, "採納此意見");
  await ep.getByText("審查進度 1／1", { exact: true }).waitFor();
  await click(ep, "新增意見");
  await ep.getByLabel("送審文件實體頁碼").fill("67");
  const verified = "已於實體第 67 頁核對聯合審查紀錄編號 QA-12011-JOINT-2。";
  await ep.locator("form").filter({ has: ep.getByRole("heading", { name: "新增機關審查意見", exact: true }) })
    .getByRole("textbox", { name: "機關審查意見", exact: true }).fill(verified);
  const confirmed = await write(ep, "/api/findings", () => click(ep, "儲存新增意見"), 201);
  assert.equal(confirmed.finding.vendor_page, 67);
  ep.once("dialog", (dialog) => dialog.accept());
  const complete = await write(ep, "/api/submissions/decision", () => click(ep, "記錄審查完成"));
  assert.equal(complete.submission.status, "Approved");
  await engNav(ep, "歷次審查紀錄").click();
  await ep.getByRole("heading", { name: "歷次審查紀錄", exact: true }).waitFor();
  await screen(ep, "history");
  await mark("V2RetentionAndHumanVerification");
  }
  record.mainSubmissionId = d1.submission.submission_id;

  stage = "scopeDispute";
  const disputeTitle = "適用疑義示例｜附理由提送";
  const priorDispute = (await database(vp)).submissions.find((row) => row.doc_title === disputeTitle);
  let disputed;
  if (!record.checks.disputeAndNonAdoption) {
  if (priorDispute) {
    await vp.getByRole("button", { name: /適用疑義示例/ }).first().press("Enter");
  } else {
    await click(vp, "新增送審文件");
    await vp.getByLabel("文件名稱", { exact: true }).fill(disputeTitle);
  }
  const draftNumber = (await database(vp)).submission_versions.filter((version) =>
    version.submission_id === priorDispute?.submission_id && !version.is_locked).length + 1;
  const separate = await precheck(vp, vendorFiles[0], inputs[0], "RED", "D" + draftNumber, record.clause.clause_id);
  const issueNote = "本次作為日間巡查補充送件；夜間月報另件提供。請確認本次提送範圍。";
  const reason = { reason: issueNote, evidence: "送審 PDF 實體第 1–3 頁及公開規範第 2.3.1 節。" };
  disputed = await submit(vp, "V1", reason);
  assert.equal(disputed.vendor_exception.reason, issueNote);
  await ep.reload({ waitUntil: "domcontentloaded" });
  await selectProject(ep, project.project_id);
  await ep.getByLabel("送審文件", { exact: true }).selectOption(separate.submission.submission_id);
  await ep.getByRole("region", { name: "本版例外提送" }).getByText(issueNote, { exact: true }).waitFor();
  const rejected = await write(ep, "/api/findings", () => click(ep, "不採納此意見"));
  assert.equal(rejected.finding.engineer_decision, "REJECT");
  assert.equal((await database(ep)).submissions.find((row) => row.submission_id === separate.submission.submission_id).status, "Reviewing");
  await screen(ep, "scope-dispute");
  await mark("disputeAndNonAdoption");
  } else {
    disputed = (await database(vp)).submission_versions.find((row) =>
      row.submission_id === priorDispute?.submission_id && row.is_locked);
    assert.ok(disputed?.vendor_exception);
  }
  stage = "authorizationAndIsolation";
  const other = await make(1366, 768);
  await contractor(other, "vendor2@xyz-const.com.tw");
  assert.equal((await api(other, "/api/files/" + disputed.drive_file_id)).status, 404);
  const anon = await browser.newContext({ ignoreHTTPSErrors: !live });
  for (const endpoint of ["/", "/api/state", "/api/files/" + v2.drive_file_id, "/workshop-demo-files.zip"]) {
    const res = await anon.request.get((live ? origin : "https://127.0.0.1:38418") + endpoint,
      { timeout: 10000, headers: live ? undefined : { host } });
    assert.equal(res.status(), 401);
  }
  await anon.close();
  await mark("authorizationAndIsolation");
  stage = "vendorDownload";
  await vp.bringToFront();
  await btn(vp, /夜間經常巡查報告/).first().press("Enter");
  await vp.getByLabel("檢視版次", { exact: true }).selectOption({ label: "D1 · 廠商草稿" });
  const pendingText = vp.waitForEvent("download");
  await click(vp, "下載審查結果");
  const textFile = path.join(evidence, "D1-審查結果.txt");
  await (await pendingText).saveAs(textFile);
  assert.match(await fs.readFile(textFile, "utf8"), /本月夜間經常巡查共執行\s*0\s*次/);
  await mark("vendorDownload");
  stage = "documentQueueControls";
  await ep.bringToFront();
  await engNav(ep, "審查基準管理").click();
  const queue = ep.getByRole("region", { name: "審查依據文件佇列" });
  const sopBytes = await fs.readFile(path.join(evidence, "02-合成SOP-機關內部程序.pdf"));
  await queue.evaluate((element, pdfBase64) => {
    const bytes = Uint8Array.from(atob(pdfBase64), (character) => character.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], "拖曳合成SOP.pdf", { type: "application/pdf" }));
    element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data }));
  }, sopBytes.toString("base64"));
  await queue.getByText("待處理", { exact: true }).waitFor();
  await queue.getByRole("button", { name: "從佇列移除 拖曳合成SOP.pdf", exact: true }).click();
  assert.equal(await queue.getByRole("button", { name: "拖曳合成SOP.pdf", exact: true }).count(), 0);
  assert.ok((await database(ep)).contract_clauses.some((row) => row.clause_id === record.internalClause.clause_id));
  await mark("dragAndRemoveFromQueue");
  if (historicalVersions.length) {
    const after = new Set((await database(ep)).submission_versions.map((row) => row.version_id));
    assert.ok(historicalVersions.every((id) => after.has(id)));
    record.previousFormalVersionsPreserved = historicalVersions.length;
    await mark("historicalRecordsPreserved");
  }
  }
} catch (error) {
  record.failure = { stage, location: error.stack?.split("\n").find((line) => /review-flow-browser.mjs:\d+/.test(line))?.trim(), message: error.message.split("\n").filter((line) => !/authorization:|cookie:|Basic [A-Za-z0-9+/=]+/i.test(line)).slice(0, 4).join("\n").slice(0, 700) };
  console.error(JSON.stringify(record.failure));
  exit = 1;
} finally {
  await fs.writeFile(receiptPath, JSON.stringify(record, null, 2));
  console.log("evidence", evidence);
  await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 3500))]);
  process.exit(exit);
}
