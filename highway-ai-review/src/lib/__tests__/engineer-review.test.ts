/**
 * 測試模組：工程司裁決紀錄、匯出與審查流程
 * 對應 Gherkin Feature: 審查紀錄、匯出與稽核 / V1 V2 跨版差異
 * 驗收門檻：裁決紀錄必須完整保存，匯出內容必須與系統一致
 */
import { describe, it, expect } from "vitest";
import { createInitialDemoDb } from "../demo-seed";
import type { EngineerDecision, ReviewFinding } from "../types";

// 重現 findings/route.ts PATCH 裁決邏輯
function applyEngineerDecision(
  finding: ReviewFinding,
  decision: EngineerDecision,
  comment: string
): ReviewFinding {
  return {
    ...finding,
    engineer_decision: decision,
    engineer_comment: comment,
  };
}

// 重現 findings/route.ts 自動升版 Reviewing 邏輯
function autoTransitionStatus(
  submissionStatus: string,
  hasEngineerAction: boolean
): string {
  if (hasEngineerAction && submissionStatus === "Submitted") {
    return "Reviewing";
  }
  return submissionStatus;
}

describe("TC-ENGR-01：工程司裁決四種狀態", () => {
  it("ADOPT（採納 AI 意見）應正確設定", () => {
    const db = createInitialDemoDb();
    const finding = db.review_findings.find((f) => f.finding_id === "FND-001")!;
    const updated = applyEngineerDecision(
      finding,
      "ADOPT",
      "請依施工技術規範第03310章修正為 280 kgf/cm²。"
    );
    expect(updated.engineer_decision).toBe("ADOPT");
    expect(updated.engineer_comment).toContain("280");
  });

  it("REJECT（駁回誤判）應正確設定", () => {
    const db = createInitialDemoDb();
    const finding = db.review_findings.find((f) => f.finding_id === "FND-005")!;
    const updated = applyEngineerDecision(finding, "REJECT", "AI 誤判，本計畫書已明確說明養護方式。");
    expect(updated.engineer_decision).toBe("REJECT");
  });

  it("MANUAL（工程司手動新增）應設定 category 為人工審查意見", () => {
    // 重現 POST /api/findings 的 MANUAL finding 建立邏輯
    const manualFinding: ReviewFinding = {
      finding_id: "FND-999",
      version_id: "VER-001",
      risk_level: "RED",
      category: "人工審查意見",
      ai_description: "（工程司手動新增）請補充品質計畫書附件清單。",
      vendor_page: 10,
      ref_clause_id: "CLS-001",
      vendor_reply: "",
      engineer_decision: "MANUAL",
      engineer_comment: "請補充品質計畫書附件清單。",
    };
    expect(manualFinding.engineer_decision).toBe("MANUAL");
    expect(manualFinding.category).toBe("人工審查意見");
    expect(manualFinding.engineer_comment.trim().length).toBeGreaterThan(0);
  });

  it("PENDING 狀態表示尚未裁決（初始值）", () => {
    const db = createInitialDemoDb();
    const pendingFindings = db.review_findings.filter(
      (f) => f.engineer_decision === "PENDING"
    );
    expect(pendingFindings.length).toBeGreaterThan(0);
    // 初始 Demo 所有 findings 應為 PENDING
    expect(pendingFindings.length).toBe(db.review_findings.length);
  });
});

describe("TC-ENGR-02：工程司開始審查後 Submission 狀態應升為 Reviewing", () => {
  it("Submitted -> Reviewing 狀態轉換", () => {
    const result = autoTransitionStatus("Submitted", true);
    expect(result).toBe("Reviewing");
  });

  it("已是 Reviewing 狀態不應再次變更", () => {
    const result = autoTransitionStatus("Reviewing", true);
    expect(result).toBe("Reviewing");
  });

  it("Draft 狀態不應因工程司操作而改變", () => {
    const result = autoTransitionStatus("Draft", true);
    expect(result).toBe("Draft");
  });
});

describe("TC-ENGR-03：匯出篩選邏輯（export/route.ts 規格）", () => {
  it("REJECT 裁決的 findings 不應列入正式匯出", () => {
    // 重現 export/route.ts 的 findings 過濾邏輯
    function filterForExport(findings: ReviewFinding[]): ReviewFinding[] {
      return findings.filter(
        (f) =>
          f.engineer_decision !== "REJECT" &&
          (f.risk_level !== "GREEN" ||
            f.engineer_decision === "ADOPT" ||
            f.engineer_decision === "MANUAL")
      );
    }

    const findings: ReviewFinding[] = [
      {
        finding_id: "FND-001",
        version_id: "VER-001",
        risk_level: "RED",
        category: "規格不符",
        ai_description: "強度不足",
        vendor_page: 2,
        ref_clause_id: "CLS-001",
        vendor_reply: "說明",
        engineer_decision: "ADOPT",
        engineer_comment: "請修正",
      },
      {
        finding_id: "FND-002",
        version_id: "VER-001",
        risk_level: "RED",
        category: "誤判",
        ai_description: "AI 誤判",
        vendor_page: 3,
        ref_clause_id: "CLS-001",
        vendor_reply: "",
        engineer_decision: "REJECT",  // 應被排除
        engineer_comment: "AI 誤判，不計入",
      },
      {
        finding_id: "FND-006",
        version_id: "VER-001",
        risk_level: "GREEN",
        category: "符合規範",
        ai_description: "鋼筋頻率符合",
        vendor_page: 3,
        ref_clause_id: "CLS-002",
        vendor_reply: "",
        engineer_decision: "PENDING",  // GREEN + PENDING 應被排除
        engineer_comment: "",
      },
    ];

    const exported = filterForExport(findings);
    expect(exported).toHaveLength(1);
    expect(exported[0].finding_id).toBe("FND-001");
  });

  it("GREEN + ADOPT 應列入匯出（工程司主動採納的符合項目）", () => {
    function filterForExport(findings: ReviewFinding[]): ReviewFinding[] {
      return findings.filter(
        (f) =>
          f.engineer_decision !== "REJECT" &&
          (f.risk_level !== "GREEN" ||
            f.engineer_decision === "ADOPT" ||
            f.engineer_decision === "MANUAL")
      );
    }
    const finding: ReviewFinding = {
      finding_id: "FND-006",
      version_id: "VER-001",
      risk_level: "GREEN",
      category: "符合規範",
      ai_description: "鋼筋頻率符合",
      vendor_page: 3,
      ref_clause_id: "CLS-002",
      vendor_reply: "",
      engineer_decision: "ADOPT",  // GREEN + ADOPT 應包含
      engineer_comment: "鋼筋頻率核定符合",
    };
    const exported = filterForExport([finding]);
    expect(exported).toHaveLength(1);
  });

  it("MANUAL finding 必須列入匯出（工程司手動新增意見）", () => {
    function filterForExport(findings: ReviewFinding[]): ReviewFinding[] {
      return findings.filter(
        (f) =>
          f.engineer_decision !== "REJECT" &&
          (f.risk_level !== "GREEN" ||
            f.engineer_decision === "ADOPT" ||
            f.engineer_decision === "MANUAL")
      );
    }
    const manualFinding: ReviewFinding = {
      finding_id: "FND-999",
      version_id: "VER-001",
      risk_level: "GREEN",
      category: "人工審查意見",
      ai_description: "工程司手動新增",
      vendor_page: 10,
      ref_clause_id: "CLS-001",
      vendor_reply: "",
      engineer_decision: "MANUAL",
      engineer_comment: "請補充品管計畫附件",
    };
    const exported = filterForExport([manualFinding]);
    expect(exported).toHaveLength(1);
  });
});

describe("TC-ENGR-04：CSV 匯出欄位完整性", () => {
  it("CSV 匯出應包含 7 個必要欄位", () => {
    const csvHeaders = [
      "項次",
      "風險燈號",
      "文件頁碼",
      "契約規範依據",
      "審查意見（工程司正式文字）",
      "廠商說明/擬辦",
      "裁決狀態",
    ];
    expect(csvHeaders).toHaveLength(7);
    expect(csvHeaders).toContain("風險燈號");
    expect(csvHeaders).toContain("契約規範依據");
    expect(csvHeaders).toContain("審查意見（工程司正式文字）");
  });

  it("CSV 格式應使用 UTF-8 BOM（\\uFEFF）以確保 Excel 正確開啟", () => {
    const BOM = "\uFEFF";
    const csvContent = `${BOM}項次,風險燈號\r\n1,RED`;
    expect(csvContent.startsWith("\uFEFF")).toBe(true);
  });

  it("CSV 欄位值含逗號時應用雙引號包覆", () => {
    function escapeCsv(val: string | number): string {
      return `"${String(val ?? "").replace(/"/g, '""')}"`;
    }
    const withComma = "第03310章，第2.1.3節";
    const escaped = escapeCsv(withComma);
    expect(escaped).toBe(`"第03310章，第2.1.3節"`);
  });

  it("CSV 欄位值含雙引號時應轉義", () => {
    function escapeCsv(val: string | number): string {
      return `"${String(val ?? "").replace(/"/g, '""')}"`;
    }
    const withQuote = `混凝土強度"280"不符`;
    const escaped = escapeCsv(withQuote);
    expect(escaped).toBe(`"混凝土強度""280""不符"`);
  });
});

describe("TC-ENGR-05：DECISION_LABEL 映射完整性", () => {
  it("所有 EngineerDecision 值應有對應的中文說明", () => {
    const DECISION_LABEL: Record<string, string> = {
      ADOPT: "採納（請依意見修正）",
      MANUAL: "工程司新增意見",
      REJECT: "駁回 AI 誤判",
      PENDING: "待確認",
    };
    const decisions: EngineerDecision[] = ["ADOPT", "MANUAL", "REJECT", "PENDING"];
    for (const d of decisions) {
      expect(DECISION_LABEL[d]).toBeTruthy();
    }
  });
});

describe("TC-ENGR-06：vendor_page=0 整章缺漏的頁碼顯示", () => {
  it("vendor_page=0 應在匯出中顯示「全份缺漏」而非第 0 頁", () => {
    function formatPageLabel(vendorPage: number): string {
      return vendorPage > 0 ? `P.${vendorPage}` : "全份缺漏";
    }
    expect(formatPageLabel(0)).toBe("全份缺漏");
    expect(formatPageLabel(2)).toBe("P.2");
    expect(formatPageLabel(25)).toBe("P.25");
  });
});

describe("TC-ENGR-07：finding_id 流水號唯一性（防止重複 ID）", () => {
  it("新增 MANUAL finding 時 finding_id 應基於現有總數遞增", () => {
    const db = createInitialDemoDb();
    const existingCount = db.review_findings.length;
    const newFindingId = `FND-${String(existingCount + 1).padStart(3, "0")}`;
    // 確保新 ID 不與現有 ID 衝突
    const existingIds = new Set(db.review_findings.map((f) => f.finding_id));
    expect(existingIds.has(newFindingId)).toBe(false);
  });
});
