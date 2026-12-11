import fs from "fs/promises";
import path from "path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb } from "pdf-lib";

const OUT_DIR = path.join(process.cwd(), "fixtures", "demo-pdfs");
const FONT_PATH = "C:\\Windows\\Fonts\\kaiu.ttf";

function wrapText(text, maxChars = 34) {
  const lines = [];
  for (const para of text.split("\n")) {
    let cur = "";
    for (const ch of para) {
      cur += ch;
      if (cur.length >= maxChars) {
        lines.push(cur);
        cur = "";
      }
    }
    if (cur) lines.push(cur);
  }
  return lines;
}

async function createPdf(fileName, docTitle, pages, fontBytes) {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  const kaiFont = await pdfDoc.embedFont(fontBytes, { subset: true });

  pages.forEach((p, idx) => {
    const page = pdfDoc.addPage([595.28, 841.89]); // A4
    const { height, width } = page.getSize();

    // Header bar
    page.drawRectangle({
      x: 40,
      y: height - 70,
      width: width - 80,
      height: 36,
      color: rgb(0.09, 0.23, 0.48),
    });

    page.drawText(`${docTitle}   |   第 ${idx + 1} 頁 / 共 ${pages.length} 頁`, {
      x: 52,
      y: height - 57,
      size: 11,
      font: kaiFont,
      color: rgb(1, 1, 1),
    });

    // Section title
    page.drawText(p.heading, {
      x: 48,
      y: height - 110,
      size: 16,
      font: kaiFont,
      color: rgb(0.08, 0.14, 0.28),
    });

    page.drawLine({
      start: { x: 48, y: height - 120 },
      end: { x: width - 48, y: height - 120 },
      thickness: 1.2,
      color: rgb(0.75, 0.8, 0.88),
    });

    let cursorY = height - 150;
    for (const block of p.blocks) {
      if (block.highlight) {
        const lines = wrapText(block.text, 34);
        const boxHeight = lines.length * 22 + 16;
        page.drawRectangle({
          x: 44,
          y: cursorY - boxHeight + 18,
          width: width - 88,
          height: boxHeight,
          color: block.highlight === "red" ? rgb(1, 0.92, 0.92) : rgb(0.92, 0.96, 1),
          borderColor: block.highlight === "red" ? rgb(0.85, 0.2, 0.2) : rgb(0.2, 0.45, 0.85),
          borderWidth: 1,
        });
      }

      const lines = wrapText(block.text, 34);
      for (const line of lines) {
        page.drawText(line, {
          x: 52,
          y: cursorY,
          size: 12.5,
          font: kaiFont,
          color: block.highlight === "red" ? rgb(0.7, 0.1, 0.1) : rgb(0.15, 0.18, 0.24),
        });
        cursorY -= 22;
      }
      cursorY -= 14;
    }

    page.drawText(`交通部高速公路局送審文件 AI 預審系統 Demo 範本 — 第 ${idx + 1} 頁`, {
      x: 48,
      y: 36,
      size: 9.5,
      font: kaiFont,
      color: rgb(0.45, 0.5, 0.58),
    });
  });

  const bytes = await pdfDoc.save();
  await fs.writeFile(path.join(OUT_DIR, fileName), bytes);
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const fontBytes = await fs.readFile(FONT_PATH);

  // 1. Contract 03310
  await createPdf(
    "contract_03310.pdf",
    "契約基準規範（PRJ-115-001）",
    [
      {
        heading: "封面：國道1號五股至楊梅段拓寬工程 施工技術規範",
        blocks: [
          { text: "工程名稱：國道1號五股至楊梅段拓寬工程（標案代碼：PRJ-115-001）" },
          { text: "適用範圍：橋梁下部結構（基礎、橋墩、墩柱及帽梁）施工與品管基準。" },
          { text: "本文件作為廠商送審施工計畫書 AI 自動比對之標準契約依據。" },
        ],
      },
      {
        heading: "第03310章 第 2.1.3 節 結構用混凝土抗壓強度規定",
        blocks: [
          {
            highlight: "blue",
            text: "【CLS-001】橋梁下部結構（含橋墩、墩柱及帽梁）結構用混凝土 28 天設計抗壓強度不得低於 280 kgf/cm²，拌合配比應於施工前送審核定。",
          },
          { text: "施工廠商應於計畫書中明確分列橋墩柱及帽梁之設計強度數值，不得低於契約設計值。" },
        ],
      },
      {
        heading: "第03210章 第 3.4.1 節 竹節鋼筋進場檢驗頻率",
        blocks: [
          {
            highlight: "blue",
            text: "【CLS-002】竹節鋼筋進場抗拉及抗彎試驗頻率，每批或每 200 公噸應至少取樣 1 組送 TAF 認證實驗室檢驗。",
          },
          { text: "未附出廠證明及檢驗合格報告之鋼筋，嚴禁綁紮澆置。" },
        ],
      },
      {
        heading: "高公局工程計畫書審查作業要點 第 5.2 條",
        blocks: [
          {
            highlight: "blue",
            text: "【CLS-003】施工計畫書內載之標案名稱須與契約完全相符（不得誤植其他工程名稱），且須附具執業土木或結構技師親筆簽名及執業圖記，並填列正確預定工期（180日曆天）。",
          },
        ],
      },
      {
        heading: "第03310章 第 3.2.4 節 混凝土養護規定",
        blocks: [
          {
            highlight: "blue",
            text: "【CLS-004】混凝土澆置後應於 12 小時內開始進行濕治養護，連續養護期間至少 7 天，避免塑性收縮裂縫。",
          },
        ],
      },
    ],
    fontBytes
  );

  // 2. Vendor V1 Plan (with deliberate competition demo defects)
  await createPdf(
    "vendor_v1_plan.pdf",
    "橋梁下部結構施工計畫書 (V1)",
    [
      {
        heading: "第1章 工程概要（大安營造股份有限公司）",
        blocks: [
          { text: "標案名稱：國道1號五股至楊梅段拓寬工程" },
          { text: "送審文件：橋梁下部結構施工計畫書（版次：V1）" },
          { text: "本計畫書說明橋梁下部結構之材料規格、施工順序及品質管制計畫。" },
        ],
      },
      {
        heading: "第2章 材料與配比設計 — 橋墩柱混凝土",
        blocks: [
          {
            highlight: "red",
            text: "2.1 橋墩柱混凝土規格：本工程橋墩柱採用預拌混凝土，28天設計抗壓強度為 210 kgf/cm²，坍度 15±2.5 cm。",
          },
          { text: "（註：此處故意埋入低於契約 280 kgf/cm² 之錯誤數值供 AI 抓錯展示）" },
        ],
      },
      {
        heading: "第3章 帽梁混凝土與鋼筋進場檢驗",
        blocks: [
          {
            highlight: "red",
            text: "3.1 帽梁混凝土強度：帽梁部位設計抗壓強度採用 245 kgf/cm²。",
          },
          {
            text: "3.2 竹節鋼筋進場試驗：每批或每 200 公噸取樣 1 組送 TAF 認證實驗室辦理抗拉及抗彎試驗。（符合契約）",
          },
        ],
      },
      {
        heading: "第4章 品質查核表與行政文件",
        blocks: [
          {
            highlight: "red",
            text: "4.1 品質自主檢查表表頭：國道3號龍潭段工程施工品質查核表（誤植他案名稱！）",
          },
          { text: "4.2 執業技師簽證欄：（本版次 V1 漏附結構技師親筆簽名及執業圖記）" },
        ],
      },
      {
        heading: "第5章 養護作業與預定工期",
        blocks: [
          { text: "5.1 混凝土養護：澆置完成後依現場氣候狀況適時灑水養護。（未載明連續 7 天）" },
          { text: "5.2 預定工期里程碑：橋梁下部結構工程預定施工工期為 180 日曆天。" },
        ],
      },
    ],
    fontBytes
  );

  // 3. Vendor V2 Plan (Fixed #1 & #3 & #4, Unfixed #2, Unauthorized schedule & rebar edits)
  await createPdf(
    "vendor_v2_plan.pdf",
    "橋梁下部結構施工計畫書 (V2 修正版)",
    [
      {
        heading: "第1章 工程概要（大安營造股份有限公司 V2 修正版）",
        blocks: [
          { text: "標案名稱：國道1號五股至楊梅段拓寬工程" },
          { text: "送審文件：橋梁下部結構施工計畫書（版次：V2 修正版）" },
          { text: "本版次依據工程司 V1 審查意見辦理修正。" },
        ],
      },
      {
        heading: "第2章 材料與配比設計 — 橋墩柱混凝土（已修正）",
        blocks: [
          {
            highlight: "blue",
            text: "2.1 橋墩柱混凝土規格：本工程橋墩柱採用預拌混凝土，28天設計抗壓強度已修正為 280 kgf/cm²。",
          },
        ],
      },
      {
        heading: "第3章 帽梁混凝土與鋼筋檢驗（部分未修正＋擅自更動）",
        blocks: [
          {
            highlight: "red",
            text: "3.1 帽梁混凝土強度：帽梁部位設計抗壓強度寫為 260 kgf/cm²（仍低於契約 280 kgf/cm²，未完全修正！）。",
          },
          {
            highlight: "red",
            text: "3.2 竹節鋼筋進場試驗：每批或每 500 公噸取樣 1 組送驗。（擅自將每200噸放寬為每500噸！）",
          },
        ],
      },
      {
        heading: "第4章 品質查核表與技師簽證（已補正）",
        blocks: [
          {
            highlight: "blue",
            text: "4.1 品質自主檢查表表頭：國道1號五股至楊梅段拓寬工程品質查核表（已更正）。",
          },
          {
            highlight: "blue",
            text: "4.2 執業技師簽證：陳建宏 結構技師（執照字號：技證字第008812號）[已簽名用印]",
          },
        ],
      },
      {
        heading: "第5章 養護作業與預定工期（擅自更動工期）",
        blocks: [
          { text: "5.1 混凝土養護：澆置後 12 小時內開始濕治養護，連續養護至少 7 天。" },
          {
            highlight: "red",
            text: "5.2 預定工期里程碑：橋梁下部結構工程預定施工工期為 240 日曆天。（擅自將180日曆天延長為240日曆天！）",
          },
        ],
      },
    ],
    fontBytes
  );

  // 4. Project 2 Contract & Plan
  await createPdf(
    "contract_02742.pdf",
    "契約基準規範（PRJ-115-002）",
    [
      {
        heading: "國道3號中和交流道改善工程 第02742章 改質瀝青鋪面規範",
        blocks: [
          {
            highlight: "blue",
            text: "【CLS-005】改質瀝青混凝土壓實度試驗應達設計馬歇爾密度之 96% 以上，每日施工至少鑽心取樣 2 點。",
          },
        ],
      },
    ],
    fontBytes
  );

  await createPdf(
    "vendor_prj2_plan.pdf",
    "中和交流道AC鋪面改善施工計畫書",
    [
      {
        heading: "中和交流道AC鋪面施工計畫書（信義工程）",
        blocks: [
          { text: "標案名稱：國道3號中和交流道改善工程（PRJ-115-002）" },
        ],
      },
      {
        heading: "第2章 壓實度品管標準",
        blocks: [
          {
            highlight: "red",
            text: "2.1 壓實度標準：現場滾壓完成後壓實度達 93% 以上即可開放通車。（低於規範 96%）",
          },
        ],
      },
    ],
    fontBytes
  );

  const assets = Object.fromEntries(await Promise.all((await fs.readdir(OUT_DIR))
    .filter((name) => name.endsWith(".pdf")).sort().map(async (name) =>
      [name, (await fs.readFile(path.join(OUT_DIR, name))).toString("base64")])));
  await fs.writeFile(path.join(process.cwd(), "src", "lib", "demo-pdfs.json"), JSON.stringify(assets));
  console.log("Generated all 5 demo PDFs in", OUT_DIR);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});


