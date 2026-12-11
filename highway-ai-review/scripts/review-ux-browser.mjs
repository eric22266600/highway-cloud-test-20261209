import assert from "node:assert/strict";
import { createHash, X509Certificate } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { connect } from "node:tls";
import { chromium } from "playwright-core";
import { unzipSync, strFromU8 } from "fflate";

const host = "highway-review-ux.invalid";
const base = "https://" + host;
const folder = process.env.HIGHWAY_UX_EVIDENCE ?? "../../evidence/review-ux";
const snap = JSON.parse(await fs.readFile(".test-runs/review-ux/snapshot.json", "utf8"));
await fs.mkdir(folder, { recursive: true });
const certificatePin = await new Promise((resolve, reject) => {
  const socket = connect({ host: "127.0.0.1", port: 38417, rejectUnauthorized: false }, () => {
    try {
      const cert = new X509Certificate(socket.getPeerCertificate().raw);
      resolve(createHash("sha256").update(cert.publicKey.export({ type: "spki", format: "der" })).digest("base64"));
    } catch (error) {
      reject(error);
    } finally {
      socket.end();
    }
  });
  socket.on("error", reject);
  socket.setTimeout(5000, () => socket.destroy(new Error("本機測試站 TLS 連線逾時")));
});
const browser = await chromium.launch({
  channel: "msedge", headless: process.env.HIGHWAY_UX_HEADED !== "1", timeout: 15000,
  args: ["--no-proxy-server", "--window-size=2000,1230", "--host-resolver-rules=MAP " + host + " 127.0.0.1:38417",
    "--ignore-certificate-errors-spki-list=" + certificatePin],
});
const evidence = { environment: "Edge InPrivate / OpenNext Workerd preview / isolated D1", project: snap.project, results: [] };
let exit = 0;

async function checkViewport(width, height) {
  const result = { width, height, checks: {} };
  evidence.results.push(result);
  const ctx = await browser.newContext({ viewport: { width, height }, acceptDownloads: true,
    httpCredentials: { username: "preview-only", password: "p".repeat(64), origin: base, send: "always" } });
  ctx.setDefaultTimeout(14000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.name + ": " + error.message.slice(0, 180)));
  await page.addInitScript(() => {
    if (window.top !== window) return;
    window.uiTestReceipts = [];
    const nativeFetch = window.fetch.bind(window);
    window.fetch = async (resource, init) => {
      const res = await nativeFetch(resource, init);
      if (init?.method && ["PATCH", "POST"].includes(init.method)) {
        const route = new URL(res.url).pathname;
        const decision = typeof init.body === "string" ? JSON.parse(init.body).engineer_decision : undefined;
        res.clone().json().then(data => window.uiTestReceipts.push({ method: init.method, route, data, status: res.status, decision })).catch(() => {});
      }
      return res;
    };
  });
  async function mutate(route, method, action, status = 200, decision = null) {
    const offset = await page.evaluate(() => window.uiTestReceipts.length);
    await action();
    const r = await (await page.waitForFunction(({ offset, route, method, decision }) =>
      window.uiTestReceipts.slice(offset).find(item => item.route === route && item.method === method &&
        (!decision || item.decision === decision)),
    { offset, route, method, decision })).jsonValue();
    assert.equal(r.status, status, route + " " + JSON.stringify(r.data));
    return r.data;
  }
  const oneRisk = name => page.getByRole("region", { name, exact: true }).getByRole("button");
  const reader = page.getByRole("region", { name: "PDF 閱讀區" });
  const iframe = name => reader.locator('iframe[title="' + name + ' PDF 原文"]');
  const modes = reader.getByRole("group", { name: "PDF 閱讀模式" });
  const version = page.getByLabel("正式版次", { exact: true });
  const outcomeFile = path.join(folder, width + "x" + height + "-workbench.png");
  const compareFile = path.join(folder, width + "x" + height + "-compare.png");

  async function readPdf(url) {
    return page.evaluate(async (href) => {
      const res = await fetch(href);
      if (!res.ok || !res.headers.get("content-type")?.includes("application/pdf")) throw new Error("PDF " + res.status);
      const bytes = await res.arrayBuffer();
      const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(byte => byte.toString(16).padStart(2, "0")).join("");
      return { sha, bytes: bytes.byteLength };
    }, url);
  }
  async function anchored(name, pageNumber, zoom = "view=FitH") {
    await iframe(name).waitFor();
    const src = await iframe(name).getAttribute("src");
    assert.match(src, new RegExp("#page=" + pageNumber + "&" + zoom + "$"));
    return src;
  }

  try {
    assert.equal((await page.goto(base, { waitUntil: "domcontentloaded", timeout: 15000 })).status(), 200);
    await mutate("/api/session", "POST", () => page.getByRole("button", { name: "以工程司身分切入" }).click());
    assert.equal(await page.getByLabel("目前標案").inputValue(), snap.projectId);
    await version.selectOption({ label: "V1" });
    const red = oneRisk("不符").first();
    await red.click({ noWaitAfter: true });
    await page.getByText(/本月夜間經常巡查共執行 0 次/).first().waitFor();
    const v1src = await anchored("廠商文件", 2);
    assert.equal((await readPdf(v1src)).sha, snap.files.find(file => file.version === "V1").sha256);
    assert.equal(await page.getByRole("button", { name: "採納此意見", exact: true }).isDisabled(), true);
    result.checks.v1ReadOnlyCitation = "PASS";

    const dimensions = await page.evaluate(() => {
      const list = document.querySelector(".review-item-list").getBoundingClientRect();
      const second = document.querySelector(".review-workbench > div").getBoundingClientRect();
      const body = document.documentElement;
      const frame = document.querySelector(".review-pdf-frame").getBoundingClientRect();
      return { outsideOverflow: body.scrollWidth - body.clientWidth, list: list.width, work: second.width,
        share: Number((list.width / (list.width + second.width)).toFixed(3)), readerHeight: frame.height };
    });
    assert.equal(dimensions.outsideOverflow, 0);
    assert.ok(dimensions.share >= 0.23 && dimensions.share <= 0.29);
    assert.ok(dimensions.readerHeight >= 450);
    result.dimensions = dimensions;
    result.checks.responsiveLayout = "PASS";

    await page.screenshot({ path: outcomeFile, animations: "disabled", timeout: 15000 });
    await page.getByRole("button", { name: "收合側邊導覽" }).click();
    assert.equal(await page.getByRole("button", { name: "展開側邊導覽" }).getAttribute("aria-expanded"), "false");
    assert.ok((await page.evaluate(() => document.querySelector(".review-workbench > div").getBoundingClientRect().width)) > dimensions.work);
    await page.getByRole("button", { name: "展開側邊導覽" }).click();
    result.checks.collapseNavigation = "PASS";

    await modes.getByRole("button", { name: "契約及規範原文", exact: true }).click();
    assert.equal(await iframe("廠商文件").count(), 0);
    const contractUrl = await anchored("契約及規範原文", 1);
    assert.equal((await readPdf(contractUrl)).sha, snap.files.find(file => file.version === "official").sha256);
    await modes.getByRole("button", { name: "並排比較" }).click();
    await anchored("廠商文件", 2);
    await anchored("契約及規範原文", 1);
    const boxes = await reader.locator("iframe").evaluateAll(frames => frames.map(frame => frame.getBoundingClientRect().x));
    assert.ok(boxes[1] > boxes[0]);
    await reader.getByLabel("縮放").selectOption("150");
    await anchored("廠商文件", 2, "zoom=150");
    await anchored("契約及規範原文", 1, "zoom=150");
    await reader.getByRole("button", { name: "全螢幕", exact: true }).click();
    await page.waitForFunction(() => document.fullscreenElement?.getAttribute("aria-label") === "PDF 閱讀區");
    await reader.getByLabel("縮放").selectOption("fit");
    await page.waitForFunction(() => [...document.querySelectorAll(".review-pdf-frame")]
      .every(frame => frame.contentDocument?.querySelector('embed[type="application/pdf"]')));
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(folder, width + "x" + height + "-pdf-fullscreen.png"), timeout: 15000 });
    await reader.getByRole("button", { name: "結束全螢幕" }).click();
    await page.waitForFunction(() => document.fullscreenElement === null);
    await reader.getByLabel("縮放").selectOption("fit");
    await reader.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.querySelectorAll(".review-pdf-frame")]
      .every(frame => frame.contentDocument?.querySelector('embed[type="application/pdf"]')));
    await page.waitForTimeout(900);
    await page.screenshot({ path: compareFile, animations: "disabled", timeout: 15000 });
    result.checks.pdfModesZoomAndFullscreen = "PASS";

    await version.selectOption({ label: "V2" });
    const night = oneRisk("合格").filter({ hasText: "夜間經常巡查" });
    await night.click({ noWaitAfter: true });
    await page.getByText(/本月夜間經常巡查共執行 1 次/).first().waitFor();
    const v2src = await anchored("廠商文件", 2);
    assert.equal((await readPdf(v2src)).sha, snap.files.find(file => file.version === "V2").sha256);
    const diff = page.getByRole("region", { name: "版本差異比對" });
    await diff.getByText("已改善", { exact: true }).waitFor();
    for (const which of ["V1", "V2"]) {
      const href = await diff.getByRole("link", { name: which + " 實體第 2 頁" }).getAttribute("href");
      assert.match(href, /#page=2$/);
      assert.equal((await readPdf(href)).sha, snap.files.find(file => file.version === which).sha256);
    }
    result.checks.v2DifferenceAndSourceVerification = "PASS";

    if (width === 1366) {
      const note = "介面回歸驗收：已核對夜間巡查證據。 " + new Date().toISOString();
      await page.locator("summary").filter({ hasText: /^機關審查意見/ }).click();
      const field = page.getByRole("textbox", { name: "機關審查意見" });
      await field.fill(note);
      await page.getByRole("button", { name: "收合側邊導覽" }).click();
      assert.equal(await field.inputValue(), note);
      const accepted = await mutate("/api/findings", "PATCH",
        () => page.getByRole("button", { name: "採納此意見", exact: true }).press("Enter"), 200, "ADOPT");
      assert.equal(accepted.finding.engineer_decision, "ADOPT");
      assert.equal(accepted.finding.engineer_comment, note);
      const download = page.waitForEvent("download", { timeout: 15000 });
      await page.getByRole("link", { name: "匯出 Word 意見表", exact: true }).click({ noWaitAfter: true });
      const docx = path.join(folder, "review-ux-word.docx");
      await (await download).saveAs(docx);
      const parts = unzipSync(await fs.readFile(docx));
      assert.ok(strFromU8(parts["word/document.xml"]).includes(note));
      result.checks.manualReviewAndWordContent = "PASS";
      const dismissed = await mutate("/api/findings", "PATCH",
        () => page.getByRole("button", { name: "不採納此意見", exact: true }).press("Enter"), 200, "REJECT");
      assert.equal(dismissed.finding.engineer_decision, "REJECT");
      await page.getByRole("button", { name: "新增意見", exact: true }).click();
      await page.getByRole("textbox", { name: "機關審查意見" }).first().fill("本機驗收的獨立補充意見。");
      const added = await mutate("/api/findings", "POST",
        () => page.getByRole("button", { name: "儲存新增意見", exact: true }).click({ noWaitAfter: true }), 201);
      assert.equal(added.finding.engineer_decision, "MANUAL");
      result.checks.dismissAndCreateFinding = "PASS";
    }

    await page.getByRole("navigation", { name: "工程司工作區" }).getByRole("button", { name: "審查基準管理" }).click();
    await page.getByRole("heading", { name: "上傳契約或規範" }).waitFor();
    await page.getByRole("navigation", { name: "工程司工作區" }).getByRole("button", { name: "歷次審查紀錄" }).click();
    await page.getByRole("heading", { name: "歷次審查紀錄" }).waitFor();
    assert.ok(await page.getByText("V2", { exact: true }).count() >= 1);
    result.checks.contractAndVersionHistoryNavigation = "PASS";
    assert.deepEqual(errors, []);
  } catch (error) {
    result.error = error.message;
    result.lastMutations = await page.evaluate(() => window.uiTestReceipts?.map(
      ({ method, route, status, decision }) => ({ method, route, status, decision }))).catch(() => undefined);
    result.lastSaveStatus = await page.getByRole("status").first().innerText({ timeout: 1200 }).catch(() => undefined);
    exit = 1;
  } finally {
    const log = JSON.stringify(evidence, null, 2);
    await fs.writeFile(path.join(folder, "browser-receipt.json"), log);
    console.log(JSON.stringify({ width, height, checks: result.checks, error: result.error }));
    await Promise.race([ctx.close(), new Promise(resolve => setTimeout(resolve, 1000))]);
  }
}

try {
  for (const [width, height] of [[1366, 768], [1920, 1080]]) await checkViewport(width, height);
} finally {
  await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 2000))]);
  process.exit(exit);
}
