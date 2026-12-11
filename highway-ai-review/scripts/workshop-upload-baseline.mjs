import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { unzipSync } from "fflate";

const site = "https://highway-ai-review-workshop.eric22660.workers.dev";
const dir = path.resolve("../../evidence/workshop-large");
await fs.mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: false });
let page = await browser.newPage({ acceptDownloads: true });
page.setDefaultTimeout(35000);
const checks = [];
try {
  await page.goto(site);
  const packageFile = path.join(dir, "workshop-demo-files.zip");
  const dl = page.waitForEvent("download");
  await page.getByRole("link", { name: "下載展示文件包" }).press("Enter");
  await (await dl).saveAs(packageFile);
  const entries = unzipSync(await fs.readFile(packageFile));
  const button = (name) => page.getByRole("button", { name, exact: true });
  const original = Object.entries(entries).filter(([name]) => /合成報告.*pdf$/.test(name));
  const boundary = "survey-30MB-300p.pdf";
  const sample = await fs.readFile(path.join(dir, boundary)).catch(() => null);
  for (const [name, bytes] of [...original, ...(sample ? [[boundary, sample]] : [])]) {
    const f = path.join(dir, name);
    await fs.writeFile(f, bytes);
    await page.context().close();
    page = await browser.newPage();
    page.setDefaultTimeout(35000);
    await page.goto(site);
    await button("開始空白展示").click();
    await page.getByRole("heading", { name: /空白展示.*工作區/ }).waitFor();
    await button("建立新標案").click();
    await page.getByLabel("工程名稱").fill("容量重現用合成標案 " + Date.now());
    await page.getByLabel("廠商名稱").fill("合成展示廠商");
    await button("建立標案").click();
    await button("切換為本案廠商").click();
    await page.getByLabel("文件名稱", { exact: true }).fill("原始展示包 " + name);
    await page.locator("input[type=file]").setInputFiles(f);
    await page.getByRole("checkbox", { name: /確認文件已獲授權上傳/ }).check();
    const waiting = page.waitForResponse(res => res.url() === site + "/api/submissions/precheck" &&
      res.request().method() === "POST", { timeout: 120000 });
    await button("上傳並執行 AI 預審").press("Enter").catch(error => { void waiting.catch(() => {}); throw error; });
    const res = await waiting;
    const body = await res.json().catch(() => null);
    const result = { name, fileBytes: bytes.length, status: res.status(), pages: body?.version?.page_count,
      error: body?.error, wireBytes: (await res.request().allHeaders())["content-length"] };
    checks.push(result);
    console.log(JSON.stringify(result));
    assert.ok(res.status() === 201 || res.status() === 413 || res.status() === 503);
  }
} finally {
  await fs.writeFile(path.join(dir, "production-baseline.json"), JSON.stringify(checks,null,2));
  await browser.close();
}
