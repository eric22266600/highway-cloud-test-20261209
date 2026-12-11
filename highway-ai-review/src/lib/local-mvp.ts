import { normalizeEvidenceText, type IndexedPage } from "./pdf-index";
import { onlinePageLimit, onlinePdfLimit, onlineTestEnabled, onlineTestRequest } from "./online-test";
import type { ReviewFinding, VersionDiffLog } from "./types";

export function localMvpEnabled() {
  return process.env.HIGHWAY_LOCAL_MVP === "true" && process.env.HIGHWAY_MODE === "demo" &&
    process.env.DEMO_STORAGE === "local" && process.env.DEMO_ALLOW_GEMINI === "false";
}

export function localMvpRequest(req: Request) {
  const host = req.headers.get("host") ?? "";
  return localMvpEnabled() && ["127.0.0.1", "localhost"].includes(new URL(req.url).hostname) &&
    /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(host);
}

export function documentMvpRequest(req: Request) {
  return localMvpRequest(req) || onlineTestRequest(req);
}

export class PdfIndexError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

export async function localPdfIndex(bytes: Buffer): Promise<IndexedPage[]> {
  const online = onlineTestEnabled();
  if (!localMvpEnabled() && !online) throw new Error("文件索引未啟用");
  if (online && bytes.length > onlinePdfLimit) throw new Error("PDF 超出線上索引容量");
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(Uint8Array.from(bytes), {
    maxImageSize: 4_000_000, useWorkerFetch: false, useSystemFonts: false, disableFontFace: true, stopAtErrors: true,
  }).catch((error) => {
    console.warn("pdf-text-open-rejected", error instanceof Error ? error.name : "Unknown");
    throw new PdfIndexError("PDF_TEXT_OPEN", "PDF 的文字索引無法開啟，請回報 PDF_TEXT_OPEN。");
  });
  try {
    if (pdf.numPages < 1 || pdf.numPages > (online ? onlinePageLimit : 60)) throw new Error("PDF 超出索引頁數");
    if (online) {
      let length = 0;
      const result: IndexedPage[] = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const extracted = await page.getTextContent();
        const lines = extracted.items.flatMap((item) => "str" in item ? [item.str + (item.hasEOL ? "\n" : "")] : [])
          .join("").split("\n").map(normalizeEvidenceText).filter(Boolean);
        const text = normalizeEvidenceText(lines.join(" "));
        if (text.includes("\uFFFD")) throw new PdfIndexError("PDF_TEXT_ENCODING", "PDF 文字含無法識別的字元，請回報 PDF_TEXT_ENCODING。");
        length += Buffer.byteLength(text);
        if (length > 1_200_000) throw new PdfIndexError("PDF_TEXT_LIMIT", "PDF 文字量超出索引上限。");
        result.push({ page: n, anchor: "P" + String(n).padStart(3, "0"), text, lines });
        page.cleanup();
      }
      if (!result.some((page) => page.text)) throw new PdfIndexError("PDF_TEXT_MISSING", "PDF 找不到可讀的文字層。");
      return result;
    }
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = text.map((value, index) => ({
      page: index + 1, anchor: "P" + String(index + 1).padStart(3, "0"), text: normalizeEvidenceText(value),
    }));
    if (pages.length !== pdf.numPages || !pages.some((page) => page.text.trim()) ||
        pages.some((page) => page.text.includes("\uFFFD")) || Buffer.byteLength(JSON.stringify(pages)) > 24_000) {
      throw new Error("PDF 缺少可用的文字層或超出索引上限");
    }
    return pages;
  } catch (error) {
    if (error instanceof PdfIndexError) throw error;
    console.warn("pdf-index-rejected", error instanceof Error ? error.name : "Unknown");
    throw new PdfIndexError("PDF_TEXT_PARSE", "PDF 文字層解析失敗，請回報 PDF_TEXT_PARSE。");
  } finally {
    await pdf.cleanup();
  }
}

export function traceLocalChanges(previous: ReviewFinding[], current: ReviewFinding[], from: string, to: string, stage: "formal" | "draft" = "formal"): VersionDiffLog[] {
  const logs: VersionDiffLog[] = [];
  const add = (prior: ReviewFinding, next: ReviewFinding | undefined, status: VersionDiffLog["fix_status"], summary: string) => {
    const verified = (finding?: ReviewFinding) => {
      const quote = finding?.ai_evidence?.verified_quote;
      const page = finding?.ai_evidence?.physical_page;
      return page && quote ? { page, quote } : undefined;
    };
    logs.push({ diff_id: "DIF-" + crypto.randomUUID(), from_version_id: from, to_version_id: to,
      ref_finding_id: status === "NEW_ISSUE" ? "NONE" : prior.finding_id, fix_status: status,
      diff_summary: summary, before: verified(prior), after: verified(next) });
  };
  const adopted = previous.filter(({ engineer_decision, risk_level }) => stage === "draft"
    ? risk_level === "RED" : engineer_decision === "MANUAL" || (engineer_decision === "ADOPT" && risk_level !== "GREEN"));
  const lookup = (id: string) => {
    const matches = current.filter((item) => id && item.ref_clause_id === id && item.ai_evidence?.verified_quote && item.ai_evidence.physical_page);
    return matches.length === 1 ? matches[0] : undefined;
  };
  for (const prior of adopted) {
    const next = lookup(prior.ref_clause_id);
    if (!next || !prior.ai_evidence?.verified_quote || next.risk_level === "YELLOW" ||
        (next.risk_level === "GREEN" && next.ai_evidence?.verified_quote === prior.ai_evidence.verified_quote)) {
      add(prior, next, "LAYOUT_CHANGED", "兩版缺少可比對的證據或引用位置不明，請人工確認修正狀態。");
    } else if (next.risk_level === "GREEN") add(prior, next, "FIXED", "新版的逐條預審及核驗引文顯示此條款已修正。");
    else add(prior, next, "UNFIXED", "新版的逐條預審及核驗引文仍顯示此條款不符。");
  }
  for (const prior of previous.filter(({ risk_level }) => risk_level === "GREEN")) {
    if (!prior.ai_evidence?.verified_quote || adopted.some((item) => item.ref_clause_id === prior.ref_clause_id)) continue;
    const next = lookup(prior.ref_clause_id);
    if (next?.risk_level === "RED" && next.ai_evidence?.verified_quote !== prior.ai_evidence.verified_quote) {
      add(prior, next, "NEW_ISSUE", "前版有符合證據，新版引文有差異且預審判為不符，請人工確認。");
    }
  }
  for (const next of current.filter(({ risk_level }) => risk_level === "RED")) {
    if (next.ref_clause_id && !previous.some((prior) => prior.ref_clause_id === next.ref_clause_id) &&
        lookup(next.ref_clause_id) === next) {
      logs.push({ diff_id: "DIF-" + crypto.randomUUID(), from_version_id: from, to_version_id: to,
        ref_finding_id: "NONE", fix_status: "NEW_ISSUE", diff_summary: "新版依新增或前版未檢核的條款發現問題，請人工確認。",
        after: { page: next.ai_evidence!.physical_page!, quote: next.ai_evidence!.verified_quote! } });
    }
  }
  return logs;
}

const generic = new Set(["本合", "合成", "本計", "計畫", "不得", "實測", "第工", "應於", "至少", "日曆", "曆天", "公尺", "公分", "毫米", "小時"]);

function evidencePassages(text: string, lines?: readonly string[]) {
  const passages = Array.from(text.matchAll(/[^。！？；]+[。！？；]?/gu), match => ({
    start: match.index, end: match.index + match[0].length,
  }));
  if (!lines?.length || !passages.some(({ start, end }) => end - start > 300)) return passages;

  let cursor = 0;
  const lineRanges = lines.flatMap(line => {
    const start = text.indexOf(line, cursor);
    if (start < 0) return [];
    cursor = start + line.length;
    return [{ start, end: cursor }];
  });
  return passages.flatMap(passage => passage.end - passage.start <= 300 ? [passage]
    : lineRanges.filter(line => line.end > passage.start && line.start < passage.end).map(line => ({
        start: Math.max(line.start, passage.start), end: Math.min(line.end, passage.end),
      })));
}

export function findLocalEvidence(pages: IndexedPage[], clause: string, withContext = false) {
  const han = (text: string) => (text.match(/\p{Script=Han}+/gu) ?? []).join("");
  const rule = han(clause);
  const grams = new Set(Array.from({ length: Math.max(0, rule.length - 1) }, (_, i) => rule.slice(i, i + 2))
    .filter((gram) => !generic.has(gram)));
  const candidates = pages.flatMap(({ anchor, text, lines }) => {
    const sentences = evidencePassages(text, lines);
    return sentences.map(({ start, end }, index) => {
      const quote = text.slice(start, end).trim();
      const body = han(quote);
      return { anchor, text, quote, score: Array.from(grams).filter((gram) => body.includes(gram)).length, sentences, index };
    });
  })
    .filter(({ quote, score }) => score > 0 && quote.length >= 8 && quote.length <= 300)
    .sort((a, b) => b.score - a.score);
  const output: { anchor: string; quote: string; score: number }[] = [];
  for (const { anchor, text, quote, score, sentences, index } of candidates) {
    let context = quote;
    if (withContext) {
      // Keep one contiguous, independently verifiable excerpt on the same physical page.
      const excerpt = (first: number, last: number) =>
        text.slice(sentences[first].start, sentences[last].end).trim();
      let first = index;
      let last = index;
      while (true) {
        const before = first > 0 ? excerpt(first - 1, last) : "";
        if (before && before.length <= 300) {
          first--;
          context = before;
          continue;
        }
        const after = last + 1 < sentences.length ? excerpt(first, last + 1) : "";
        if (!after || after.length > 300) break;
        last++;
        context = after;
      }
      if (output.some((existing) => existing.anchor === anchor && existing.quote.includes(quote))) continue;
    }
    output.push({ anchor, quote: context, score });
    if (output.length === 8) break;
  }
  return output;
}
