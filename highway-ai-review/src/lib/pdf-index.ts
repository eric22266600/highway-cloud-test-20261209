import type { ReviewFinding } from "./types";

export interface IndexedPage {
  page: number;
  anchor: string;
  text: string;
  lines?: string[];
}

export function evidenceKind(finding: ReviewFinding) {
  if (finding.ai_evidence) return finding.ai_evidence.kind;
  return finding.vendor_page > 0 ? "located" : "unresolved";
}

export function evidenceLabel(finding: ReviewFinding) {
  const kind = evidenceKind(finding);
  if (kind === "whole-document") return "全件缺漏待確認";
  if (kind === "unresolved") return "未定位 · 待人工確認";
  return `PDF 實體第 ${finding.vendor_page} 頁`;
}

export function normalizeEvidenceText(text: string) {
  return text.normalize("NFC").replace(/\s+/gu, " ").trim();
}

export function isMissingObservation(text: string) {
  return /(?:尚未|未曾|並未|未)(?:提供|檢附|記錄|紀錄|量測|測量|實測|填寫|登錄)|(?:查無|無法取得|欠缺|缺乏)(?:[^。；]{0,12})(?:資料|數據|紀錄|記錄|實測值)|(?:資料|數據|紀錄|記錄|實測值)(?:尚缺|不足)|(?:not recorded|no data|not measured)/iu.test(normalizeEvidenceText(text));
}

export function missingRequiredAttachment(pages: readonly IndexedPage[], clause: string | undefined) {
  // 只處理明列附件名稱的測試條款，結果仍須人工確認。
  const name = clause && /^送審文件須包含(.{4,100})附件。$/u.exec(normalizeEvidenceText(clause))?.[1];
  return !!name && pages.length > 0 && pages.every((item) => !item.text.includes(name));
}

export function verifyPageQuote(pages: readonly IndexedPage[], anchor: unknown, quote: unknown) {
  if (typeof anchor !== "string" || typeof quote !== "string" || quote.length > 300) return null;
  const sought = normalizeEvidenceText(quote);
  if (Array.from(sought).length < 8) return null;
  const first = pages.find((item) => item.anchor === anchor);
  if (!first) return null;
  const matches = pages.filter((item) => item.text.includes(sought));
  if (matches.length !== 1 || matches[0] !== first) return null;
  const offset = first.text.indexOf(sought);
  return { page: first.page, anchor: first.anchor, quote: first.text.slice(offset, offset + sought.length) };
}
