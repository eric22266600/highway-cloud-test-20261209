import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFName, PDFString, rgb } from "pdf-lib";
import { readJson } from "./corpus";

const fixedDate = new Date("2026-11-25T00:00:00Z");

interface PageSource {
  label: string | null;
  title: string;
  lines: string[];
}

interface PageLabelRange {
  index: number;
  style: "D" | "r";
  start?: number;
  prefix?: string;
}

interface CorpusSource {
  corpusId: string;
  contract: { title: string; pageTitles: string[] };
  clauses: { clauseId: string; physicalPage: number; text: string }[];
  documents: { caseId: string; pages: PageSource[]; pageLabelRanges?: PageLabelRange[] }[];
}

async function writePdf(pdfDir: string, file: string, title: string, pages: PageSource[], fontBytes: Buffer,
  pageLabelRanges?: PageLabelRange[]) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.registerFontkit(fontkit);
  pdf.setTitle(title);
  pdf.setSubject("合成文件審查評估資料");
  pdf.setCreationDate(fixedDate);
  pdf.setModificationDate(fixedDate);
  const font = await pdf.embedFont(fontBytes, { subset: true });

  for (const { label, title: heading, lines } of pages) {
    const page = pdf.addPage([595.28, 841.89]);
    const draw = (line: string, y: number, size: number) => {
      if (font.widthOfTextAtSize(line, size) > 495) throw new Error(`PDF 行寬超限：${file}`);
      page.drawText(line, { x: 50, y, size, font, color: rgb(0.14, 0.17, 0.22) });
    };
    draw("合成文件審查評估資料", 790, 13);
    draw(title, 749, 22);
    if (lines.length > 14) throw new Error(`PDF 頁面內容超限：${file}`);
    draw(heading, 686, 18);
    lines.forEach((line, index) => draw(line, 632 - 31 * index, 14));
    if (label !== null) draw("印刷頁標：" + label, 45, 11);
  }

  if (pageLabelRanges) {
    const nums = pageLabelRanges.flatMap(({ index, style, start = 1, prefix }) => [index, pdf.context.obj({
      S: PDFName.of(style), St: start, ...(prefix === undefined ? {} : { P: PDFString.of(prefix) }),
    })]);
    pdf.catalog.set(PDFName.of("PageLabels"), pdf.context.obj({ Nums: nums }));
  }

  const bytes = await pdf.save();
  await writeFile(path.join(pdfDir, file), bytes);
  return { file, pages: pages.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true, options: { corpus: { type: "string" }, out: { type: "string" } },
  });
  const corpus = values.corpus ?? "v1";
  if (positionals.length > 1 || !["v1", "page-index-v1", "version-pair-v1"].includes(corpus)) {
    throw new Error("用法：generate-corpus.ts [字型路徑] [--corpus v1|page-index-v1|version-pair-v1] [--out 輸出目錄]");
  }
  const sourceDir = fileURLToPath(new URL(`./corpus/${corpus}/`, import.meta.url));
  const root = values.out ? path.resolve(values.out) : sourceDir;
  const pdfDir = path.join(root, "pdfs");
  const source = await readJson(path.join(sourceDir, "source.json")) as CorpusSource;
  const fontPath = positionals[0] || (process.platform === "win32" ? "C:\\Windows\\Fonts\\kaiu.ttf" : undefined);
  if (!fontPath) throw new Error("請提供可嵌入的繁體中文 TrueType 字型路徑");
  const font = await readFile(fontPath);
  await mkdir(pdfDir, { recursive: true });

  const pages = source.contract.pageTitles.map((title, index) => ({
    label: String(index + 1), title,
    lines: source.clauses.filter((clause) => clause.physicalPage === index + 1)
      .map((clause) => clause.clauseId + "  " + clause.text),
  }));
  const contract = await writePdf(pdfDir, "synthetic-contract.pdf", source.contract.title, pages, font);
  const documents = [];
  for (const [index, row] of source.documents.entries()) {
    const code = String(index + 1).padStart(2, "0");
    const pdf = await writePdf(pdfDir, "review-" + code + ".pdf", "合成送審文件 " + code, row.pages, font, row.pageLabelRanges);
    documents.push({ caseId: row.caseId, ...pdf });
  }
  const manifest = { schemaVersion: 1, corpusId: source.corpusId, contract, clauses: source.clauses, documents };
  await writeFile(path.join(root, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log(`已生成 ${documents.length + 1} 份合成 PDF 及 manifest`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
