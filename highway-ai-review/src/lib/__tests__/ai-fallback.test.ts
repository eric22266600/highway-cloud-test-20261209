import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AiUnavailable, indexedPromptVersion, parseContractPdfWithAi, polishCommentWithAi, runPrecheckWithAi, runV2DiffWithAi } from "../ai";
import { chargeGemini } from "../ai-budget";
import pageIndex from "../ai-page-index.json";
import { createInitialDemoDb } from "../demo-seed";
import { evidenceLabel, verifyPageQuote, type IndexedPage } from "../pdf-index";
import { loadDatabase, resetDemoDatabase } from "../storage";
import { buildVersionComparison, comparisonRows } from "../version-comparison";
import manifest from "../../../evaluation/corpus/page-index-v1/manifest.json";
import groundTruth from "../../../evaluation/corpus/page-index-v1/ground-truth.json";
import checks from "../../../evaluation/corpus/page-index-v1/page-expectations.json";

const upload = manifest.documents[0];
const input = readFileSync(new URL("../../../evaluation/corpus/page-index-v1/pdfs/review-01.pdf", import.meta.url));
const original = readFileSync(new URL("../../../evaluation/corpus/page-index-v1/pdfs/synthetic-contract.pdf", import.meta.url));
const refs = manifest.clauses.map((clause) => ({
  clause_id: clause.clauseId, project_id: "TEST", drive_file_id: "TEST", doc_name: "工程自訂標題",
  clause_number: clause.clauseId, content_text: clause.text, page_number: clause.physicalPage,
  allow_ai_reference: true, ai_source_sha256: manifest.contract.sha256,
}));
const quote = groundTruth.cases[0].defects[0].evidence;
const result = (body: unknown) => Response.json({
  modelVersion: "device-verified", responseId: "TEST-RESPONSE", usageMetadata: { totalTokenCount: 705 },
  candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(body) }] } }],
});
const finding = { risk_level: "RED", category: "數值", ai_description: "間距超出上限", page_anchor: "P002",
  evidence_kind: "QUOTE", evidence_quote: quote, ref_clause_id: refs[0].clause_id };
let temp: string;

beforeEach(async () => {
  temp = await mkdtemp(path.join(tmpdir(), "highway-ai-"));
  vi.stubEnv("HIGHWAY_MODE", "demo");
  vi.stubEnv("DEMO_STORAGE", "local");
  vi.stubEnv("DEMO_LOCAL_DIR", temp);
  vi.stubEnv("DEMO_ALLOW_GEMINI", "true");
  vi.stubEnv("GEMINI_MODEL", "gemini-3.5-flash-lite");
  vi.stubEnv("GEMINI_API_KEY", "local-boundary-test");
});
afterEach(async () => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); await rm(temp, { recursive: true, force: true }); });

function precheck() { return runPrecheckWithAi(input, upload.pages, "不得送出的專案名稱", refs, "VER-TEST"); }

describe("AI-02～05 | 雲端合成資料預審的本機驗證", () => {
  test("API 關閉、未知 PDF、人工自由文字與非核准條文均不外送", async () => {
    const mock = vi.fn();
    vi.stubGlobal("fetch", mock);
    vi.stubEnv("DEMO_ALLOW_GEMINI", "false");
    await expect(precheck()).rejects.toMatchObject({ reason: "disabled" });
    vi.stubEnv("DEMO_ALLOW_GEMINI", "true");
    await expect(runPrecheckWithAi(original, 2, "測試", refs, "VER")).rejects.toMatchObject({ reason: "scope" });
    await expect(runPrecheckWithAi(input, upload.pages, "測試", [{ ...refs[0], content_text: "任意條文" }], "VER"))
      .rejects.toMatchObject({ reason: "scope" });
    await expect(polishCommentWithAi("原始手稿", undefined, 0)).rejects.toMatchObject({ reason: "scope" });
    await expect(runV2DiffWithAi(input, original, [], "a", "b")).rejects.toMatchObject({ reason: "scope" });
    expect(mock).not.toHaveBeenCalled();
  });

  test("用唯一原文及頁錨定位 PDF 第 2 張，另外保存模型來源", async () => {
    const mock = vi.fn(async (_url: string, _options: RequestInit) => result([finding]));
    vi.stubGlobal("fetch", mock);
    const actual = await precheck();
    expect(actual.findings[0]).toMatchObject({ vendor_page: 2, evidence_status: "candidate",
      ai_evidence: { kind: "located", physical_page: 2, reported_anchor: "P002", verified_quote: quote } });
    expect(actual.review).toMatchObject({ prompt_version: indexedPromptVersion, total_tokens: 705,
      response_id: "TEST-RESPONSE", model_version: "device-verified", document_sha256: upload.sha256 });
    const options = mock.mock.calls[0][1];
    expect(options.redirect).toBe("error");
    expect(options.body).not.toContain("不得送出的專案名稱");
    expect(options.body).not.toContain("工程自訂標題");
    expect(options.body).not.toContain("inlineData");
  });

  test("未知錨點與錯誤條款轉待確認，整份缺漏另有標記", async () => {
    vi.stubGlobal("fetch", async () => result([
      { ...finding, risk_level: "GREEN", ref_clause_id: "UNKNOWN", page_anchor: "P001" },
      { ...finding, evidence_kind: "WHOLE_DOCUMENT", page_anchor: "", evidence_quote: "" },
    ]));
    const { findings } = await precheck();
    expect(findings[0]).toMatchObject({ risk_level: "YELLOW", ref_clause_id: "", vendor_page: 0, evidence_status: "unconfirmed",
      ai_evidence: { kind: "unresolved", physical_page: null, reported_clause: "UNKNOWN" } });
    expect(findings[1]).toMatchObject({ vendor_page: 0, evidence_status: "unconfirmed",
      ai_evidence: { kind: "whole-document", physical_page: null } });
    expect(findings.map(evidenceLabel)).toEqual(["未定位 · 待人工確認", "全件缺漏待確認"]);
  });

  test("第三階段拒絕圍欄、額外欄位、空值與未知證據種類", async () => {
    const { evidence_kind: _kind, ...missing } = finding;
    const invalid = [[missing], [{ ...finding, page_anchor: null }], [{ ...finding, outside: "extra" }],
      [{ ...finding, evidence_kind: "NONE" }], [{ ...finding, evidence_kind: "UNRESOLVED" }]];
    for (const row of invalid) {
      vi.stubGlobal("fetch", async () => result(row));
      await expect(precheck()).rejects.toMatchObject({ reason: "invalid" });
    }
    vi.stubGlobal("fetch", async () => Response.json({ candidates: [{ finishReason: "STOP", content: {
      parts: [{ text: "```json\n" + JSON.stringify([finding]) + "\n```" }],
    } }] }));
    // 用獨立測試時鐘外的另一個儲存目錄，這筆編碼拒絕不共用已扣完的預算。
    vi.stubEnv("DEMO_LOCAL_DIR", path.join(temp, "markdown"));
    await expect(precheck()).rejects.toMatchObject({ reason: "invalid" });
  });

  test("第三階段逐條列出符合、有異常與沒有回傳證據的條款", async () => {
    vi.stubGlobal("fetch", async () => result([finding, { ...finding, risk_level: "GREEN",
      ref_clause_id: refs[1].clause_id, evidence_quote: "夜間導引標誌照度 65 lux。" }]));
    const resultData = await precheck();
    expect(resultData.clauses.map((item) => item.status)).toEqual([
      "CONCERN", "COMPLIANT", "UNRESOLVED", "UNRESOLVED", "UNRESOLVED",
    ]);
  });

  test("第三階段拒絕跨版錯誤型別與未知意見，保留無結果的前版意見為待查", async () => {
    vi.stubGlobal("fetch", async () => result([finding]));
    const prior = (await precheck()).findings;
    const indexed = (pageIndex as Record<string, IndexedPage[]>)[upload.sha256];
    const comparison = buildVersionComparison(indexed, indexed, prior, refs);
    const row = { item: "R1", status: "FIXED", summary: "同一段落沒有修正", before_anchor: "P002", before_quote: quote,
      after_anchor: "P002", after_quote: quote };
    expect(comparisonRows([{ ...row, after_quote: null }], comparison, "V1", "V2")).toBeNull();
    expect(comparisonRows([{ ...row, item: "R99" }], comparison, "V1", "V2")).toBeNull();
    expect(comparisonRows([row], comparison, "V1", "V2")?.[0].fix_status).toBe("LAYOUT_CHANGED");
    expect(comparisonRows([], comparison, "V1", "V2")?.[0]).toMatchObject({
      ref_finding_id: prior[0].finding_id, fix_status: "LAYOUT_CHANGED",
    });
  });

  test("503 有限重試並各扣額度，429 或逾時不重試", async () => {
    const mock = vi.fn<() => Promise<Response>>().mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(result([])).mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockRejectedValueOnce(new DOMException("Timeout", "TimeoutError"));
    vi.stubGlobal("fetch", mock);
    expect((await precheck()).review.attempts).toBe(2);
    await expect(precheck()).rejects.toMatchObject({ reason: "quota" });
    await expect(precheck()).rejects.toMatchObject({ reason: "transport" });
    expect(mock).toHaveBeenCalledTimes(4);
    expect((await loadDatabase()).gemini_usage?.count).toBe(4);
    await resetDemoDatabase();
    expect((await loadDatabase()).gemini_usage?.count).toBe(4);
  });

  test("附件索引不是全件缺漏所在的實體頁，保留原始頁錨供人工確認", async () => {
    const doc = manifest.documents[3];
    const bytes = readFileSync(new URL("../../../evaluation/corpus/page-index-v1/pdfs/" + doc.file, import.meta.url));
    vi.stubGlobal("fetch", async () => result([{ ...finding, ref_clause_id: "I-P05",
      evidence_quote: "附件 M 材料出廠證明。", ai_description: "電子水平儀校正紀錄未隨案附送" }]));
    const { findings } = await runPrecheckWithAi(bytes, doc.pages, "測試", refs, "VER");
    expect(findings[0]).toMatchObject({ vendor_page: 0, evidence_status: "unconfirmed", ai_evidence: {
      kind: "whole-document", physical_page: null, reported_anchor: "P002", reported_quote: "附件 M 材料出廠證明。",
    } });
  });

  test("限制同一分鐘請求與每日總量", async () => {
    const db = createInitialDemoDb();
    const now = Date.parse("2026-11-26T16:00:00Z");
    for (let i = 0; i < 40; i++) expect(chargeGemini(db, now + Math.floor(i / 5) * 60_001)).toBe(true);
    expect(chargeGemini(db, now + 60 * 60_000)).toBe(false);
    expect(chargeGemini(db, now + 24 * 60 * 60_000)).toBe(true);
    expect(db.gemini_usage?.count).toBe(1);
  });

  test("拒絕非法燈號或無法核對的契約候選", async () => {
    vi.stubGlobal("fetch", async () => result([{ risk_level: "BLUE", clause_number: "1", content_text: "條文", page_number: 500 }]));
    await expect(precheck()).rejects.toBeInstanceOf(AiUnavailable);
    await expect(parseContractPdfWithAi(original, "測試", manifest.contract.pages)).rejects.toBeInstanceOf(AiUnavailable);
  });

  test("獨立 PDF 的定位包含封面、不同印刷頁標與重複引文", () => {
    const index: Record<string, IndexedPage[]> = pageIndex;
    for (const item of checks.checks) {
      const doc = manifest.documents.find((entry) => entry.caseId === item.caseId)!;
      const pages = index[doc.sha256];
      const result = pages.map(({ anchor }) => verifyPageQuote(pages, anchor, item.query))
        .flatMap((located) => located ? [located.page] : []);
      expect(result, item.caseId).toEqual(item.decision === "located" ? item.expectedPhysicalPages : []);
    }
  });
});
