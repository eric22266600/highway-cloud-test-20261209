import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument } from "pdf-lib";
import { strToU8, zipSync } from "fflate";

const source = process.argv[2] ?? ".test-runs/cloud-live-workshop";
const output = process.argv[3] ?? "public/workshop-demo-files.zip";
const sourceFiles = [
  ["public-ch2-inspection.pdf", "01-公開規範-養路巡查.pdf", "6d28d6bb263896648a9987076c279d6ba06f488aaca92ee62abce95e57b3a2ea"],
  ["synthetic-inspection-report-8_6mib.pdf", "03-合成報告-D1-有缺失.pdf", "c43006fcdd14223967e6da90637a98f368a8ed08ea2e613657a5c1a3dad3d919"],
  ["synthetic-inspection-report-v2.pdf", "04-合成報告-D2-修正後.pdf", "baa360b3308f8666e2364ff8c8dff5cf9514f373c1817003e3fba713554369f5"],
];
const contents = {};
for (const [name, label, expected] of sourceFiles) {
  const bytes = await fs.readFile(path.join(source, name));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), expected, "來源雜湊不符：" + name);
  contents[label] = bytes;
}
const date = new Date("2026-12-10T00:00:00Z");
const doc = await PDFDocument.create();
doc.setCreationDate(date);
doc.setModificationDate(date);
doc.registerFontkit(fontkit);
const font = await doc.embedFont(await fs.readFile(process.env.HIGHWAY_DEMO_FONT ?? "C:/Windows/Fonts/kaiu.ttf"), { subset: true });
const first = doc.addPage();
first.drawText("工作坊全合成文件：機關收文處理程序", { x: 55, y: 775, size: 16, font });
first.drawText("第一條　機關承辦人應於收件後兩個工作日內登錄收文。", { x: 55, y: 735, size: 12, font });
first.drawText("系統維護期間，得於服務恢復後補登。", { x: 55, y: 708, size: 12, font });
first.drawText("本文件適用於機關承辦人，不構成廠商契約義務。", { x: 55, y: 669, size: 12, font });
contents["02-合成SOP-機關內部程序.pdf"] = await doc.save();
// Preserve the full original negative sample. In the separate corrected sample,
// explicitly include every applicable condition so a cautious reviewer can verify the report.
const correctionName = "04-合成報告-D2-修正後.pdf";
const correction = await PDFDocument.load(contents[correctionName]);
correction.registerFontkit(fontkit);
correction.setModificationDate(date);
const correctedFont = await correction.embedFont(await fs.readFile(process.env.HIGHWAY_DEMO_FONT ?? "C:/Windows/Fonts/kaiu.ttf"), { subset: true });
const pageSize = correction.getPage(1).getSize();
correction.removePage(1);
const correctedPage = correction.insertPage(1, [pageSize.width, pageSize.height]);
const lines = [
  "工作坊合成文件　夜間經常巡查月報（修正後）",
  "",
  "本月夜間經常巡查共執行 1 次，由養護單位正主管",
  "指派完成訓練的工程司，兩人一組攜帶巡查設備",
  "共乘一輛巡查車，依日間經常巡查方式巡視，",
  "實際檢查道路照明、標誌、標線並記錄，",
  "並已於國道巡查管理資訊系統填具夜間經常巡查報告表（表 2-2）。",
  "",
  "表 2-2 紀錄摘錄",
  "巡查日期：2026 年 11 月 13 日　22:10–23:05",
  "報告編號：QA-FORM-022　工作班別：夜間",
  "檢核結果：照明正常、標誌清晰、標線可辨識。",
];
for (const [i, line] of lines.entries()) {
  if (line) correctedPage.drawText(line, { x: 55, y: pageSize.height - 70 - 28 * i, size: i === 0 ? 17 : 13, font: correctedFont });
}
contents[correctionName] = await correction.save();
assert.ok(contents[correctionName].length <= 10 * 1024 * 1024, "修正報告超過展示站的 PDF 大小上限");

contents["00-展示步驟.txt"] = strToU8([
  "工程文件 AI 預審工作坊｜展示文件包",
  "",
  "1. 在獨立線上測試站使用既有憑證，進入工程司標案管理。",
  "2. 按「開始空白展示」，再按「建立新標案」。填一組僅供展示用的廠商電子郵件。",
  "3. 同時選取 01 公開規範及 02 合成 SOP。01 選養護手冊、112 年 9 月版、廠商契約義務，擷取並人工確認夜間巡查條文。02 選 SOP、展示第 1 版、機關內部程序。",
  "4. 按「切換為本案廠商」。上傳 03 並同意執行預審。第 2 頁的夜間巡查為 0 次，未達本次展示條文要求。",
  "5. 上傳 04 作為同一案件的修正草稿。第 2 頁改為 1 次。再次執行真實 AI 預審後提送，正式版次為 V1。",
  "6. 切回工程司並開啟同一標案，確認或新增意見後匯出 Word。",
  "",
  "02 至 04 均為合成文件。案例判定以當次真實推論與人工核對為準。",
  "公開規範原始來源：https://www.freeway.gov.tw/Upload/DownloadFiles/CH2_%E9%A4%8A%E8%B7%AF%E5%B7%A1%E6%9F%A5%28112.9%29.pdf",
].join("\r\n"));
const archive = zipSync(contents, { level: 0, mtime: date });
assert.ok(archive.length <= 25 * 1024 * 1024, "展示文件包超出單一 Workers 靜態檔的上限");
await fs.mkdir(path.dirname(output), { recursive: true });
await fs.writeFile(output, archive);
console.log("Workshop download ready", archive.length, createHash("sha256").update(archive).digest("hex"));
