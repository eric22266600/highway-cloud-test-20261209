import { PDFDocument, PDFName, PDFString } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { pdfPages } from "../pdf";
import { findLocalEvidence, traceLocalChanges } from "../local-mvp";
import type { ReviewFinding } from "../types";
import { contractExcerpts, verifyContractExcerpt } from "../contract-index";
import { isMissingObservation, verifyPageQuote, type IndexedPage } from "../pdf-index";

describe("線上文件匯入守門", () => {
  it("區分無效標頭與受限的主動 PDF 內容", async () => {
    await expect(pdfPages(Buffer.from("plain text"))).rejects.toMatchObject({ details: { code: "PDF_HEADER" } });
    const pdf = await PDFDocument.create();
    pdf.addPage();
    pdf.catalog.set(PDFName.of("OpenAction"), pdf.context.obj({ S: PDFName.of("JavaScript"), JS: PDFString.of("blocked test") }));
    await expect(pdfPages(Buffer.from(await pdf.save()))).rejects.toMatchObject({
      details: { code: "PDF_ACTIVE_CONTENT" },
    });
  });
  it("新版容量允許 36 實體頁，超過上限另有錯誤代碼", async () => {
    for (const [key, value] of Object.entries({
      HIGHWAY_ONLINE_TEST: "true", HIGHWAY_MODE: "demo", DEMO_STORAGE: "d1", DEMO_ALLOW_GEMINI: "false",
      DEMO_ALLOW_RESET: "false", HIGHWAY_ONLINE_HOST: "highway-ai-review-test.eric22660.workers.dev",
    })) vi.stubEnv(key, value);
    try {
      const pdf = await PDFDocument.create();
      for (let i = 0; i < 36; i++) pdf.addPage();
      await expect(pdfPages(Buffer.from(await pdf.save()))).resolves.toBe(36);
      for (let i = 36; i < 120; i++) pdf.addPage();
      await expect(pdfPages(Buffer.from(await pdf.save()))).resolves.toBe(120);
      pdf.addPage();
      await expect(pdfPages(Buffer.from(await pdf.save()))).rejects.toMatchObject({ details: { code: "PDF_PAGE_LIMIT" } });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("線上契約跨頁原文", () => {
  const page = (n: number, ...lines: string[]): IndexedPage => ({
    page: n, anchor: "P00" + n, lines, text: lines.join(" "),
  });
  const index = [
    page(1, "第十二條 間距不得大於三公尺。"),
    page(2, "但既有設施得經核准調整。", "第十三條 紀錄應留存三年。"),
  ];
  it("跨頁範圍保留後頁例外並核驗段落兩端", () => {
    const { excerpts, omitted } = contractExcerpts(index);
    expect(omitted).toBe(0);
    expect(excerpts).toHaveLength(2);
    expect(excerpts[0]).toMatchObject({
      page_number: 1, page_end: 2, content_text: "第十二條 間距不得大於三公尺。 但既有設施得經核准調整。",
    });
    const { content_text } = excerpts[0];
    expect(verifyContractExcerpt(index, 1, 2, content_text)).toBe(true);
    expect(verifyContractExcerpt(index, 2, 2, content_text)).toBe(false);
    expect(verifyContractExcerpt(index, 1, 2, content_text.replace("三公尺", "四公尺"))).toBe(false);
  });
  it("缺資料記載進待確認，具體數值未達下限仍可判為不符合", () => {
    expect(isMissingObservation("機組加速度資料尚未記錄。")).toBe(true);
    expect(isMissingObservation("現場查無有效實測數據。")).toBe(true);
    expect(isMissingObservation("採樣值為 40 lux，未達所需 60 lux。")).toBe(false);
  });
  it("候選超長或最後一段疑似未完結時留下人工確認數量", () => {
    const result = contractExcerpts([page(1,
      "第十二條 文件應" + "保存。".repeat(1200),
      "第十三條 檢查應包含下列項目")]);
    expect(result.excerpts).toHaveLength(0);
    expect(result.omitted).toBe(2);
  });
});

describe("送審版次的引文追蹤", () => {
  function finding(id: string, clause: string, risk: ReviewFinding["risk_level"], quote?: string): ReviewFinding {
    return {
      finding_id: id, version_id: "VER", risk_level: risk, category: "合成查核", ai_description: "",
      vendor_page: quote ? 2 : 0, ref_clause_id: clause, engineer_decision: "ADOPT",
      engineer_comment: "", vendor_reply: "已改善",
      ai_evidence: { kind: quote ? "located" : "unresolved", physical_page: quote ? 2 : null,
        verified_quote: quote, reported_anchor: null, reported_quote: null, reported_clause: null },
    };
  }

  it("依兩版引文呈現改善、未改善、證據不足和新增問題", () => {
    const previous = [
      finding("fixed", "C1", "RED", "完成巡查 0 次。"),
      finding("unfixed", "C2", "RED", "照度只有 40 lux。"),
      finding("unresolved", "C3", "RED", "初次樣本沒有紀錄編號。"),
      finding("new", "C4", "GREEN", "厚度為 8 公分。"),
    ];
    const next = [
      finding("a", "C1", "GREEN", "完成巡查 1 次。"),
      finding("b", "C2", "RED", "照度只有 40 lux。"),
      finding("c", "C3", "YELLOW"),
      finding("d", "C4", "RED", "厚度為 5 公分。"),
    ];
    const changes = traceLocalChanges(previous, next, "V1", "V2");
    expect(changes.map((row) => row.fix_status)).toEqual(["FIXED", "UNFIXED", "LAYOUT_CHANGED", "NEW_ISSUE"]);
    expect(changes[0].after).toEqual({ page: 2, quote: "完成巡查 1 次。" });
    expect(changes[1].after).toEqual(changes[1].before);
    expect(changes[2].after).toBeUndefined();
    expect(changes[3].before?.quote).toBe("厚度為 8 公分。");
  });

  it("比較未提送草稿中的紅燈，正式版排除機關已不採納的意見", () => {
    const existing = { ...finding("prior", "C1", "RED", "巡查 0 次。"), engineer_decision: "REJECT" as const };
    const updated = finding("new", "C1", "GREEN", "巡查 1 次。");
    expect(traceLocalChanges([existing], [updated], "V1", "V2")).toEqual([]);
    expect(traceLocalChanges([existing], [updated], "D1", "D2", "draft")[0]?.fix_status).toBe("FIXED");
  });
});


it("AI-06 | 同頁檢索保留數值及後續適用證據，可從原文核驗", () => {
  const pages = [
    { page: 1, anchor: "P001", text: "承辦紀錄結束。" },
    { page: 2, anchor: "P002", text: "本月定期抽驗共執行 3 次。主管指派驗收人員攜帶量測工具依規定抽驗。本月已在驗收平台登錄紀錄，未適用抽驗例外。" },
    { page: 3, anchor: "P003", text: "附件說明：上月定期抽驗共執行 8 次。" },
  ];
  const rule = "定期抽驗每月至少 2 次；主管指派驗收人員攜帶量測工具並在驗收平台登錄紀錄。";
  const best = findLocalEvidence(pages, rule, true)[0];
  expect(best.anchor).toBe("P002");
  expect(best.quote).toContain("共執行 3 次");
  expect(best.quote).toContain("未適用抽驗例外");
  expect(best.quote).not.toContain("8 次");
  expect(verifyPageQuote(pages, best.anchor, best.quote)).toMatchObject({ page: 2, quote: best.quote });
});


it("AI-06 | 雙語長頁採用原始行界，定位最後一頁的直接量測證據", () => {
  const header = [
    "Pavement survey log and field equipment summary. ".repeat(3).trim(),
    "Photographic record and survey location. ".repeat(5).trim(),
    "Surface profile recorded by inspection crew. ".repeat(4).trim(),
  ];
  const tail = "夜間經常巡查：本月實際完成 0 次，查核日期為月底。";
  const lines = [...header, tail];
  const pages: IndexedPage[] = [
    { page: 499, anchor: "P499", lines: header, text: header.join(" ") },
    { page: 500, anchor: "P500", lines, text: lines.join(" ") },
  ];
  const best = findLocalEvidence(pages, "夜間經常巡查每月至少 1 次。", true)[0];
  expect(best?.quote).toContain(tail);
  expect(verifyPageQuote(pages, best?.anchor, best?.quote)).toMatchObject({ page: 500 });
});
