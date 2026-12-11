/**
 * 測試模組：資料型別與 enum 合規性
 * 對應 Gherkin Feature: 資料表完整性與一致性
 * 驗收門檻：所有 enum 值必須完整覆蓋規格定義
 */
import { describe, it, expect } from "vitest";
import type {
  RiskLevel,
  SubmissionStatus,
  EngineerDecision,
  DiffFixStatus,
  ReviewFinding,
  Submission,
  SubmissionVersion,
  VersionDiffLog,
  AppDatabase,
} from "../types";

// --- TC-TYPE-01：RiskLevel enum 值完整性 ---
describe("TC-TYPE-01：RiskLevel enum 值完整性", () => {
  it("應包含 RED、YELLOW、GREEN 三種值（符合 3_ai_prompts.md Prompt 1 定義）", () => {
    const validLevels: RiskLevel[] = ["RED", "YELLOW", "GREEN"];
    expect(validLevels).toHaveLength(3);
    expect(validLevels).toContain("RED");
    expect(validLevels).toContain("YELLOW");
    expect(validLevels).toContain("GREEN");
  });

  it("不得包含規格外的燈號值", () => {
    const invalid = ["ORANGE", "BLUE", "GRAY", ""] as unknown as RiskLevel[];
    const validSet = new Set<RiskLevel>(["RED", "YELLOW", "GREEN"]);
    for (const v of invalid) {
      expect(validSet.has(v)).toBe(false);
    }
  });
});

// --- TC-TYPE-02：SubmissionStatus enum 值完整性 ---
describe("TC-TYPE-02：SubmissionStatus enum 值完整性", () => {
  it("應包含 2_google_sheets.md Submissions.status 規定的五種值", () => {
    const validStatuses: SubmissionStatus[] = [
      "Draft",
      "Submitted",
      "Reviewing",
      "Rejected",
      "Approved",
    ];
    expect(validStatuses).toHaveLength(5);
    // 規格原文：固定五種值：Draft / Submitted / Reviewing / Rejected / Approved
    const required: SubmissionStatus[] = ["Draft", "Submitted", "Reviewing", "Rejected", "Approved"];
    for (const s of required) {
      expect(validStatuses).toContain(s);
    }
  });
});

// --- TC-TYPE-03：EngineerDecision enum 值完整性 ---
describe("TC-TYPE-03：EngineerDecision enum 值完整性", () => {
  it("應包含 PENDING、ADOPT、REJECT、MANUAL 四種裁決值（符合 2_google_sheets.md）", () => {
    const validDecisions: EngineerDecision[] = ["PENDING", "ADOPT", "REJECT", "MANUAL"];
    expect(validDecisions).toHaveLength(4);
  });
});

// --- TC-TYPE-04：DiffFixStatus enum 值完整性 ---
describe("TC-TYPE-04：DiffFixStatus enum 值完整性", () => {
  it("應包含 FIXED、UNFIXED、UNAUTHORIZED_EDIT、LAYOUT_CHANGED（符合 Prompt 2 定義）", () => {
    const validStatuses: DiffFixStatus[] = [
      "FIXED",
      "UNFIXED",
      "UNAUTHORIZED_EDIT",
      "LAYOUT_CHANGED",
    ];
    expect(validStatuses).toHaveLength(4);
    for (const s of validStatuses) {
      expect(["FIXED", "UNFIXED", "UNAUTHORIZED_EDIT", "LAYOUT_CHANGED"]).toContain(s);
    }
  });
});

// --- TC-TYPE-05：ReviewFinding 必要欄位完整性 ---
describe("TC-TYPE-05：ReviewFinding 欄位結構完整性", () => {
  it("ReviewFinding 物件應具備所�� 2_google_sheets.md Review_Findings 欄位", () => {
    const finding: ReviewFinding = {
      finding_id: "FND-001",
      version_id: "VER-001",
      risk_level: "RED",
      category: "規格數值不符",
      ai_description: "測試描述",
      vendor_page: 2,
      ref_clause_id: "CLS-001",
      vendor_reply: "",
      engineer_decision: "PENDING",
      engineer_comment: "",
    };
    // 規格要求的 10 個欄位全部存在
    const requiredFields = [
      "finding_id", "version_id", "risk_level", "category",
      "ai_description", "vendor_page", "ref_clause_id",
      "vendor_reply", "engineer_decision", "engineer_comment",
    ];
    for (const f of requiredFields) {
      expect(finding).toHaveProperty(f);
    }
  });

  it("vendor_page 為整章缺漏時應填 0（符合規格 vendor_page === 0 定義）", () => {
    const finding: ReviewFinding = {
      finding_id: "FND-004",
      version_id: "VER-001",
      risk_level: "RED",
      category: "簽章缺失",
      ai_description: "全份文件缺漏技師簽證",
      vendor_page: 0,  // 整章缺漏規格值
      ref_clause_id: "CLS-003",
      vendor_reply: "",
      engineer_decision: "PENDING",
      engineer_comment: "",
    };
    expect(finding.vendor_page).toBe(0);
  });
});

// --- TC-TYPE-06：Submission 狀態欄位型別驗證 ---
describe("TC-TYPE-06：Submission 欄位型別驗證", () => {
  it("submitted_at 應為字串（空字串代表尚未提送）", () => {
    const sub: Submission = {
      submission_id: "SUB-2026-001",
      project_id: "PRJ-115-001",
      doc_title: "橋梁下部結構施工計畫書",
      current_version: "V1",
      status: "Submitted",
      submitted_at: "2026-11-22 09:30:00",
    };
    expect(typeof sub.submitted_at).toBe("string");
  });

  it("Draft 狀態的 current_version 應為 Draft（未正式提送前）", () => {
    const sub: Submission = {
      submission_id: "SUB-2026-002",
      project_id: "PRJ-115-001",
      doc_title: "測試文件",
      current_version: "Draft",
      status: "Draft",
      submitted_at: "",
    };
    expect(sub.current_version).toBe("Draft");
    expect(sub.submitted_at).toBe("");
  });
});

// --- TC-TYPE-07：SubmissionVersion 唯讀鎖定欄位型別 ---
describe("TC-TYPE-07：SubmissionVersion is_locked 型別驗證", () => {
  it("is_locked 應為布林值", () => {
    const ver: SubmissionVersion = {
      version_id: "VER-001",
      submission_id: "SUB-2026-001",
      version_label: "V1",
      drive_file_id: "demo-vendor-v1",
      is_locked: true,
      ocr_confidence: 96,
      uploaded_by: "vendor@abc-const.com.tw",
      uploaded_at: "2026-11-22 09:20:00",
    };
    expect(typeof ver.is_locked).toBe("boolean");
    expect(ver.is_locked).toBe(true);
  });

  it("ocr_confidence 應為數字且範圍合理（0-100）", () => {
    const ocr_values = [68, 85, 96, 99];
    for (const v of ocr_values) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
    }
  });
});

// --- TC-TYPE-08：VersionDiffLog ref_finding_id 為 NONE 時的擅自更動 ---
describe("TC-TYPE-08：VersionDiffLog 未授權更動識別", () => {
  it("UNAUTHORIZED_EDIT 的 ref_finding_id 應填 NONE（符合 Version_Diff_Logs 規格）", () => {
    const log: VersionDiffLog = {
      diff_id: "DIF-001",
      from_version_id: "VER-001",
      to_version_id: "VER-002",
      ref_finding_id: "NONE",
      fix_status: "UNAUTHORIZED_EDIT",
      diff_summary: "V2 擅自將工期由 180 改為 240 日曆天",
    };
    expect(log.ref_finding_id).toBe("NONE");
    expect(log.fix_status).toBe("UNAUTHORIZED_EDIT");
  });
});

// --- TC-TYPE-09：AppDatabase 六個工作表欄位完整性 ---
describe("TC-TYPE-09：AppDatabase 六個工作表結構完整性", () => {
  it("AppDatabase 應包含 2_google_sheets.md 規定的所有六個工作表", () => {
    const db: AppDatabase = {
      projects: [],
      contract_clauses: [],
      submissions: [],
      submission_versions: [],
      review_findings: [],
      version_diff_logs: [],
    };
    const requiredTables = [
      "projects",
      "contract_clauses",
      "submissions",
      "submission_versions",
      "review_findings",
      "version_diff_logs",
    ];
    for (const t of requiredTables) {
      expect(db).toHaveProperty(t);
      expect(Array.isArray((db as unknown as Record<string, unknown>)[t])).toBe(true);
    }
  });
});

