import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { extractText, getDocumentProxy } from "unpdf";
import { normalizeEvidenceText, type IndexedPage } from "../src/lib/pdf-index";
import { verifyCorpus } from "./corpus";

export async function indexPdf(bytes: Uint8Array, expectedPages: number): Promise<IndexedPage[]> {
  if (expectedPages < 1 || expectedPages > 60) throw new Error("頁數超出逐頁擷取範圍");
  const doc = await getDocumentProxy(Uint8Array.from(bytes), {
    maxImageSize: 4_000_000, useWorkerFetch: false,
    useSystemFonts: false, disableFontFace: true, stopAtErrors: true,
  });
  try {
    if (doc.numPages !== expectedPages) throw new Error("PDF 頁數不符");
    const { text } = await extractText(doc, { mergePages: false });
    const pages = text.map((content, index) => ({
      page: index + 1, anchor: "P" + (index + 1).toString().padStart(3, "0"),
      text: normalizeEvidenceText(content),
    }));
    if (pages.length !== expectedPages || pages.some((item) => !item.text || item.text.includes("\uFFFD")) ||
        Buffer.byteLength(JSON.stringify(pages)) > 24_000) {
      throw new Error("PDF 缺可用文字層或超出預審文字上限");
    }
    return pages;
  } finally {
    await doc.cleanup();
  }
}

async function build() {
  const index: Record<string, IndexedPage[]> = {};
  for (const name of ["v1", "page-index-v1", "version-pair-v1"]) {
    const folder = new URL("./corpus/" + name + "/", import.meta.url);
    const { manifest } = await verifyCorpus(fileURLToPath(folder));
    for (const entry of manifest.documents) {
      const bytes = await readFile(new URL("pdfs/" + entry.file, folder));
      index[entry.sha256] = await indexPdf(bytes, entry.pages);
    }
  }
  await writeFile(new URL("../src/lib/ai-page-index.json", import.meta.url), JSON.stringify(index, null, 2) + "\n");
  console.log(`已驗證並索引 ${Object.keys(index).length} 份合成文件`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  build().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
}
