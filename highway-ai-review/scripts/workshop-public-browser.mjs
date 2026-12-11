import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { unzipSync, strFromU8 } from "fflate";

const origin = "https://highway-ai-review-workshop.eric22660.workers.dev";
const token = process.env.HIGHWAY_WORKSHOP_ACCEPTANCE;
const smoke = process.env.HIGHWAY_WORKSHOP_SMOKE === "1";
const override = process.env.HIGHWAY_WORKSHOP_VERSION;
const large = process.env.HIGHWAY_WORKSHOP_LARGE === "1";
const largeOnly = process.env.HIGHWAY_WORKSHOP_LARGE_ONLY === "1";
const reviewAdoption = process.env.HIGHWAY_WORKSHOP_REVIEW_ADOPT === "1";
const wantedSizes = new Set((process.env.HIGHWAY_WORKSHOP_MATRIX_SIZES ?? "30,100,50,10").split(",").map(Number));
const extraHTTPHeaders = {
  ...(token && { "x-workshop-acceptance": token }),
  ...(override && { "Cloudflare-Workers-Version-Overrides": 'highway-ai-review-workshop="' + override + '"' }),
};
const dir = process.env.HIGHWAY_WORKSHOP_EVIDENCE
  ? path.resolve(process.env.HIGHWAY_WORKSHOP_EVIDENCE)
  : path.resolve("../../evidence/public-workshop", smoke ? "public" : "candidate");
const resume = process.env.HIGHWAY_WORKSHOP_RESUME_TOKEN;
const previous = resume ? JSON.parse(await fs.readFile(path.join(dir, "receipt.json"), "utf8")) : null;
const tag = previous?.tag ?? randomUUID().slice(0, 8);
const receipt = previous ?? { origin, checks: [], tag, smoke, override };
if (previous?.failure) {
  (receipt.previousFailures ??= []).push(receipt.failure);
  delete receipt.failure;
}
await fs.mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: process.env.HIGHWAY_WORKSHOP_HEADLESS === "1" });
const use = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true,
    extraHTTPHeaders });
  const page = await ctx.newPage();
  page.setDefaultTimeout(25000);
  return { ctx, page };
};
const { ctx, page } = await use();
const btn = (name, item = page) => item.getByRole("button", { name, exact: typeof name === "string" });
const click = (name) => btn(name).click();
const check = async (name, details = "PASS") => {
  receipt.checks.push({ name, details });
  await fs.writeFile(path.join(dir, "receipt.json"), JSON.stringify(receipt, null, 2));
  console.log(name, "PASS");
};
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const endpoint = (p) => origin + p;
async function state(context = ctx) {
  const response = await context.request.get(endpoint("/api/state"));
  assert.equal(response.status(), 200);
  return (await response.json()).data;
}
async function evaluateWrite(route, command, status = 200) {
  const response = page.waitForResponse(res => res.url() === endpoint(route) && res.request().method() !== "GET", { timeout: route.endsWith("/precheck") ? (large ? 480000 : 180000) : 45000 });
  void response.catch(() => {});
  await command();
  const result = await response;
  assert.equal(result.status(), status, route + " " + result.status() + " " + (await result.json().catch(() => null))?.error);
  return result.json();
}
async function open(page) {
  for (const delay of [0, 1800, 4000]) {
    if (delay) await page.waitForTimeout(delay);
    const response = await page.goto(origin, { waitUntil: "domcontentloaded" });
    if (response.status() === 200) return;
    if (![502, 503, 504].includes(response.status())) throw new Error("首頁 HTTP " + response.status());
  }
  throw new Error("無法讀取首頁");
}
let step = "入口";
try {
  let sources, project, other;
  if (!resume) {
  assert.equal((await ctx.cookies()).length, 0);
  await open(page);
  assert.equal(new URL(page.url()).pathname, "/");
  await page.getByRole("heading", { name: "標案管理", exact: true }).waitFor();
  assert.equal(await page.getByText("登入測試站", { exact: true }).count(), 0);
  assert.equal(await page.getByLabel("密碼", { exact: true }).count(), 0);
  assert.equal((await state()).projects.length, 0);
  const anon = (await ctx.cookies()).find(item => item.name === "__Host-highway_workshop");
  assert.ok(anon?.secure && anon.httpOnly);
  await page.screenshot({ path: path.join(dir, "公開首頁.png") });
  await check("全新Edge直接進首頁");

  step = "工作坊文件包";
  const waitZip = page.waitForEvent("download");
  await page.getByRole("link", { name: "下載展示文件包" }).press("Enter");
  const pack = path.join(dir, "展演文件.zip");
  await (await waitZip).saveAs(pack);
  const bytes = await fs.readFile(pack);
  assert.equal(sha(bytes), "2997dff81e2d28860b4bb9de47df2f9aee085e8b0483124bd4a5885954ad896b");
  sources = unzipSync(bytes);
  for (const [name, value] of Object.entries(sources)) if (name.endsWith(".pdf")) await fs.writeFile(path.join(dir, name), value);
  await check("公開展示包下載");

  step = "工作區及獨立訪客";
  await evaluateWrite("/api/local-projects", () => click("開始空白展示"), 201);
  await page.getByRole("heading", { name: /空白展示.*工作區/ }).waitFor();
  await click("建立新標案");
  await page.getByLabel("工程名稱").fill("公開驗收合成巡查 " + tag);
  await page.getByLabel("採購案號").fill("WORKSHOP-" + tag);
  await page.getByLabel("廠商名稱").fill("合成展示廠商");
  assert.equal(await page.getByText("廠商識別帳號（電子郵件）").count(), 0);
  ({ project } = await evaluateWrite("/api/local-projects", () => click("建立標案"), 201));
  receipt.project = { projectId: project.project_id, workspaceId: project.workspace_id };
  other = await use();
  await open(other.page);
  await other.page.getByRole("heading", { name: "標案管理", exact: true }).waitFor();
  assert.equal((await state(other.ctx)).projects.length, 0);
  const oldFile = "pdf-cadf99ec-8e1f-4b36-8fd6-d82341c228c4";
  assert.equal((await other.ctx.request.get(endpoint("/api/files/" + oldFile))).status(), 404);
  const isolated = await other.ctx.request.post(endpoint("/api/local-projects"), {
    headers: { origin }, data: { project_name: "隔離檢查", workspace_id: project.workspace_id, vendor_name: "合成測試" },
  });
  assert.equal(isolated.status(), 404);
  assert.equal((await state()).projects.length, 1);
  await check("匿名工作區建立及兩訪客讀寫隔離");

  } else {
    step = "續跑已保留的正式V1";
    await ctx.addCookies([{ name: "__Host-highway_workshop", value: resume, domain: new URL(origin).hostname,
      path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
    sources = unzipSync(await fs.readFile(path.join(dir, "展演文件.zip")));
    await open(page);
    await page.getByRole("heading", { name: "標案管理", exact: true }).waitFor();
    project = (await state()).projects.find(value => value.project_id === receipt.project.projectId);
    assert.ok(project);
    await page.getByLabel("展示工作區", { exact: true }).selectOption(project.workspace_id);
    await btn("開啟標案 " + project.project_name).click();
    other = await use();
    await open(other.page);
    await other.page.getByRole("heading", { name: "標案管理", exact: true }).waitFor();
  }

  if (!smoke) {
    if (!resume) {
    step = "公開規範及SOP";
    const regulation = Object.keys(sources).find(name => name.startsWith("01-"));
    const sop = Object.keys(sources).find(name => name.startsWith("02-"));
    await page.locator("input[type=file]").setInputFiles([path.join(dir, regulation), path.join(dir, sop)]);
    await page.getByRole("checkbox", { name: "確認這批文件已獲授權上傳", exact: true }).check();
    await click("檢查佇列文件");
    await page.waitForFunction(() => [...document.querySelectorAll('section[aria-label="審查依據文件佇列"] li [role="status"]')]
      .filter(element => element.textContent.includes("待擷取")).length === 2, undefined, { timeout: 90000 });
    async function contract(file, type, audience) {
      await click(file);
      await page.getByLabel("文件類型").filter({ visible: true }).selectOption(type);
      await page.getByLabel("文件版本", { exact: true }).filter({ visible: true }).fill("工作坊展示版");
      await page.getByLabel("適用對象").filter({ visible: true }).selectOption(audience);
      await page.getByRole("checkbox", { name: /確認文件已獲授權上傳|支援文字型 PDF 分段上傳/ }).check();
      await page.getByRole("checkbox", { name: "同意將候選原文片段交給 Workers AI 擷取", exact: true }).check();
      const extracted = await evaluateWrite("/api/contracts", () => click("以 Workers AI 擷取條文"));
      assert.ok(extracted.candidates.length);
      const candidates = page.locator("fieldset").filter({ has: page.getByRole("checkbox", { name: "匯入此條", exact: true }) }).filter({ visible: true });
      const chosen = audience === "vendor" ? candidates.filter({ hasText: /夜間經常巡查.*每月/s }).first() : candidates.first();
      assert.ok(await chosen.count(), "缺少夜間巡查的真實候選");
      await chosen.getByRole("checkbox", { name: "匯入此條", exact: true }).check();
      if (audience === "vendor") await page.getByRole("checkbox", { name: /同意將所選條文原文/ }).check();
      const imported = await evaluateWrite("/api/contracts", () => click("已人工核對，確認匯入"), 201);
      assert.equal(imported.addedClauses[0].reference_audience, audience);
      return imported.addedClauses[0];
    }
    const rule = await contract(regulation, "manual", "vendor");
    assert.match(rule.content_text, /每月至少/);
    assert.equal(rule.page_number, 1);
    const internal = await contract(sop, "sop", "agency");
    await check("兩份PDF實際AI擷取及人工確認");
    const crossFile = await other.ctx.request.get(endpoint("/api/files/" + rule.drive_file_id));
    assert.equal(crossFile.status(), 404);
    const unauthorized = await ctx.request.post(endpoint("/api/contracts"), { headers: { origin }, multipart: {
      project_id: project.project_id, online_authorized: "yes", action: "inspect",
      file: { name: "未核准.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 unauthorized synthetic test") },
    } });
    assert.equal(unauthorized.status(), 422);
    assert.equal((await unauthorized.json()).code, "WORKSHOP_PDF_SCOPE");

    step = "廠商草稿及正式送審";
    await click("切換為本案廠商");
    await page.getByRole("navigation", { name: "廠商工作區" }).waitFor();
    assert.equal((await ctx.request.get(endpoint("/api/files/" + internal.drive_file_id))).status(), 404);
    }
    const getReadyDraft = async prefix => {
      const report = Object.keys(sources).find(name => name.startsWith(prefix));
      await page.locator("input[type=file]").setInputFiles(path.join(dir, report));
      await page.getByRole("checkbox", { name: /確認文件已獲授權上傳|支援文字型 PDF 分段上傳/ }).check();
      await page.getByRole("checkbox", { name: /同意將逐頁文字片段/ }).check();
      const precheckButton = btn("上傳並執行 AI 預審");
      assert.equal(await precheckButton.isDisabled(), false, "完成上傳同意後，預審按鈕仍停用");
      console.log("Edge 實際送出", prefix);
      const started = performance.now();
      const draft = await evaluateWrite("/api/submissions/precheck", () => precheckButton.click(), 201);
      draft.elapsedMs = Math.round(performance.now() - started);
      assert.equal(draft.version.ai_review?.document_sha256, sha(sources[report]));
      assert.ok(draft.version.ai_review?.model?.startsWith("@cf/"));
      assert.ok(draft.findings.length);
      return draft;
    };
    async function submit(label, evidencePage = 2) {
      const button = page.getByRole("button", { name: /^(提送人工審查|例外提送|正式提送)$/ });
      await button.waitFor();
      const labelText = await button.innerText();
      if (labelText !== "正式提送") {
        await page.getByLabel("例外提送理由").fill("合成案例，請機關人工核對巡查頻率與適用條款。");
        await page.getByLabel("例外提送佐證或出處").fill("送審 PDF 實體第 " + evidencePage + " 頁及公開規範第 2.3.1 節。");
      }
      await page.getByRole("checkbox", { name: /^我已核對原檔/ }).check();
      const formal = await evaluateWrite("/api/submissions/submit", () => button.press("Enter"));
      assert.equal(formal.formalLabel, label);
      assert.ok(formal.version.is_locked);
      return formal.version;
    }
    if (!largeOnly) {
    let v1;
    if (!resume) {
    await page.getByLabel("文件名稱", { exact: true }).fill("匿名合成送審 " + tag);
    const first = await getReadyDraft("03-");
    assert.equal(first.version.version_label, "D1");
    await check("實際Workers AI廠商預審", { bytes: sources[Object.keys(sources).find(name => name.startsWith("03-"))].length, pages: first.version.page_count, elapsedMs: first.elapsedMs, status: first.version.analysis_status, findings: first.findings.map(f => ({ risk: f.risk_level, page: f.vendor_page })) });
    await page.getByRole("heading", { name: "正式送審", exact: true }).waitFor();
      v1 = await submit("V1");
      await click("切換角色");
      await page.getByRole("heading", { name: "標案管理", exact: true }).waitFor();
    } else {
      const current = await state();
      const submission = current.submissions.find(item => item.doc_title === "匿名合成送審 " + tag);
      v1 = current.submission_versions.find(item => item.submission_id === submission?.submission_id && item.version_label === "V1");
      assert.ok(v1?.is_locked);
    }
    await page.bringToFront();
    const nav = page.getByRole("navigation", { name: "工程司工作區" });
    await nav.getByRole("button", { name: "送審文件審查", exact: true }).click();
    await page.getByLabel("正式版次").selectOption({ label: "V1" });
    if (!receipt.checks.some(item => item.name === "PDF雙視窗及全螢幕")) {
    const reader = page.getByRole("region", { name: "PDF 閱讀區" });
    await reader.getByRole("button", { name: "並排比較", exact: true }).click();
    assert.equal(await reader.locator("iframe").count(), 2);
    await reader.getByRole("button", { name: "全螢幕", exact: true }).press("Enter");
    await reader.getByRole("button", { name: "結束全螢幕", exact: true }).waitFor();
    await reader.getByRole("button", { name: "結束全螢幕", exact: true }).press("Enter");
    await check("PDF雙視窗及全螢幕");
    }
    if (!receipt.checks.some(item => item.name === "V1原檔雜湊")) {
      const pdf = await ctx.request.get(endpoint("/api/files/" + v1.drive_file_id), { timeout: 65000 });
      assert.equal(pdf.status(), 200);
      assert.equal(sha(await pdf.body()), v1.ai_review.document_sha256);
      await check("V1原檔雜湊");
    }
    const beforeReview = (await state()).review_findings.filter(row => row.version_id === v1.version_id);
    const opinion = reviewAdoption ? beforeReview.find(row => row.risk_level === "RED")?.ai_description
      : "人工核對夜間巡查頻率，請補送修正版。";
    assert.ok(opinion);
    const word = path.join(dir, "V1-人工審查意見.docx");
    const savedExport = resume && await fs.stat(word).then(() => true, () => false);
    if (!savedExport) {
      const existingFindings = beforeReview;
      if (existingFindings.some(row => row.engineer_decision === "PENDING")) {
        step = reviewAdoption ? "V1 人工採納意見" : "V1 人工不採納意見";
        const accepted = await evaluateWrite("/api/findings", () => click(reviewAdoption ? "採納此意見" : "不採納此意見"));
        if (reviewAdoption) assert.match(JSON.stringify(accepted), /ADOPT/);
      }
      if (!reviewAdoption && !existingFindings.some(row => row.engineer_comment === opinion)) {
        step = "V1 人工新增意見";
        await click("新增意見");
        const form = page.locator("form").filter({ has: page.getByRole("heading", { name: "新增機關審查意見", exact: true }) });
        await form.getByRole("spinbutton", { name: "送審文件實體頁碼" }).fill("2");
        await form.getByRole("textbox", { name: "機關審查意見", exact: true }).fill(opinion);
        assert.equal(await form.evaluate(value => value.checkValidity()), true);
        await evaluateWrite("/api/findings", () => form.getByRole("button", { name: "儲存新增意見" }).click(), 201);
      }
      step = "Word匯出";
      const link = page.getByRole("link", { name: "匯出 Word 意見表", exact: true });
      const target = await link.getAttribute("href");
      assert.ok(target?.startsWith("/api/export?"));
      const [download] = await Promise.all([page.waitForEvent("download", { timeout: 45000 }), link.click()]);
      await download.saveAs(word);
    }
    assert.ok(strFromU8(unzipSync(await fs.readFile(word))["word/document.xml"]).includes(opinion));
    assert.equal((await other.ctx.request.get(endpoint("/api/files/" + v1.drive_file_id), { timeout: 15000 })).status(), 404);
    await check("V1正式提送、原檔、人工審查及Word", "V1 PDF SHA-256 相符。從 Edge 的匯出連結取得真實 DOCX，核對人工意見。");
    step = "退回及V2";
    const beforeRetry = await state();
    const submission = beforeRetry.submissions.find(item => item.submission_id === v1.submission_id);
    assert.ok(submission);
    if (submission.status !== "Rejected") {
      page.once("dialog", dialog => dialog.accept());
      const returned = await evaluateWrite("/api/submissions/decision", () => click("退回修正"));
      assert.equal(returned.submission.status, "Rejected");
    }
    await check("V1退回修正");
    await click("切換角色");
    await page.getByRole("navigation", { name: "廠商工作區" }).waitFor();
    console.log("Edge 修正版文件選取與真實 Workers AI");
    const vendorState = await state();
    const preserved = vendorState.submission_versions.find(row => row.submission_id === v1.submission_id && row.version_label === "D2");
    const revised = preserved ? { version: preserved } : await getReadyDraft("04-");
    assert.equal(revised.version.version_label, "D2");
    assert.ok(revised.version.ai_review?.model?.startsWith("@cf/"));
    await check("D2修正版Workers AI", { status: revised.version.analysis_status, model: revised.version.ai_review.model });
    await page.getByLabel("檢視版次").selectOption({ label: "D2 · 廠商草稿" });
    const v2 = await submit("V2");
    assert.equal(v2.source_draft_label, "D2");
    await check("退回、修正後AI重審及V2重送");
    }
    if (large) {
      for (const [mb, pages] of [[30, 300], [100, 500], [50, 500], [10, 120]].filter(([mb]) => wantedSizes.has(mb))) {
        step = "大型 PDF " + mb + " MB／" + pages + " 頁";
        console.log("Edge 開始", step);
        const file = path.resolve("../../evidence/workshop-large/survey-" + mb + "MB-" + pages + "p.pdf");
        await click("新增送審文件");
        await page.getByLabel("文件名稱", { exact: true }).fill(step);
        await page.locator("input[type=file]").setInputFiles(file);
        await page.getByRole("checkbox", { name: /確認文件已獲授權上傳|支援文字型 PDF 分段上傳/ }).check();
        await page.getByRole("checkbox", { name: /同意將逐頁文字片段/ }).check();
        const started = performance.now();
        const draft = await evaluateWrite("/api/submissions/precheck", () => click("上傳並執行 AI 預審"), 201);
        const elapsedMs = Math.round(performance.now() - started);
        const bytes = (await fs.stat(file)).size;
        const finding = draft.findings.find(item => item.ai_evidence?.physical_page === pages);
        await check(step + " 原檔及索引", { bytes, pages: draft.version.page_count, elapsedMs,
          status: draft.version.analysis_status, lastPageEvidence: finding?.ai_evidence });
        assert.equal(draft.version.page_count, pages);
        const suffix = await ctx.request.get(endpoint("/api/files/" + draft.version.drive_file_id), {
          headers: { Range: "bytes=-8192" }, timeout: 35000,
        });
        assert.equal(suffix.status(), 206);
        assert.equal(suffix.headers()["content-range"], "bytes " + (bytes - 8192) + "-" + (bytes - 1) + "/" + bytes);
        const original = await fs.open(file);
        const end = Buffer.alloc(8192);
        try { await original.read(end, 0, end.length, bytes - end.length); } finally { await original.close(); }
        assert.deepEqual(await suffix.body(), end);
        assert.equal((await other.ctx.request.get(endpoint("/api/files/" + draft.version.drive_file_id))).status(), 404);
        assert.ok(draft.version.ai_review?.model?.startsWith("@cf/") && finding,
          "未在最後一頁取得真實 Workers AI 引用，實際狀態 " + draft.version.analysis_status + " " + draft.notice);
        assert.equal(finding.risk_level, "RED");
        await check(step + " 原文尾段與真實 AI 末頁證據");
        if (mb === 100) {
          await submit("V1", pages);
          await click("切換角色");
          await page.getByRole("navigation", { name: "工程司工作區" }).getByRole("button", { name: "送審文件審查", exact: true }).click();
          const selected = page.getByRole("combobox", { name: "送審文件", exact: true });
          await selected.selectOption(draft.submission.submission_id);
          await page.getByText("PDF 實體第 " + pages + " 頁", { exact: true }).first().waitFor();
          const reader = page.getByRole("region", { name: "PDF 閱讀區" });
          assert.match(await reader.locator("iframe").getAttribute("src"), /#page=500(?:&|$)/);
          await page.screenshot({ path: path.join(dir, "大型 PDF 末頁審查.png") });
          await evaluateWrite("/api/findings", () => click("採納此意見"));
          const wordLink = page.getByRole("link", { name: "匯出 Word 意見表", exact: true });
          const waiting = page.waitForEvent("download");
          await wordLink.press("Enter");
          const output = path.join(dir, "100MB-500p-V1-審查意見.docx");
          await (await waiting).saveAs(output);
          const xml = strFromU8(unzipSync(await fs.readFile(output))["word/document.xml"]);
          assert.match(xml, /500/);
          await check("100 MB V1 末頁定位、機關確認及瀏覽器 Word 匯出", { page: pages, bytes });
          await click("切換角色");
          await page.getByRole("navigation", { name: "廠商工作區" }).waitFor();
        }
      }
    }
  } else {
    await click("切換為本案廠商");
    await page.getByRole("navigation", { name: "廠商工作區" }).waitFor();
    await click("切換角色");
    await page.getByRole("heading", { name: "標案管理", exact: true }).waitFor();
    await check("公開站角色切換");
  }
  await other.ctx.close();
} catch (error) {
  receipt.failure = { step, message: (token ? error.message.replaceAll(token, "[保護]") : error.message).slice(0, 850) };
  console.error(JSON.stringify(receipt.failure));
  await page.screenshot({ path: path.join(dir, "驗收中斷.png"), timeout: 3000 }).catch(() => {});
  process.exitCode = 1;
} finally {
  await fs.writeFile(path.join(dir, "receipt.json"), JSON.stringify(receipt, null, 2));
  await browser.close();
}
