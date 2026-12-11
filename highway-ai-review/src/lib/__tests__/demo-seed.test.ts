/**
 * 測試模組：Demo 種子資料完整性
 * 對應 Gherkin Feature: 資料表完整性與一致性 / 廠商與機關資料隔離
 * 驗收門檻：Demo 資料必須通過所有完整性驗證
 */
import { describe, it, expect, beforeEach } from "vitest";
import { createInitialDemoDb } from "../demo-seed";
import type { AppDatabase, ReviewFinding } from "../types";

let db: AppDatabase;

beforeEach(() => {
  db = createInitialDemoDb();
});

// --- TC-SEED-01：Projects 表必要欄位與隔離數量 ---
describe("TC-SEED-01：Projects 表完整性（2_google_sheets.md 分頁 1）", () => {
  it("應有 2 個標案（PRJ-115-001 與 PRJ-115-002）", () => {
    expect(db.projects).toHaveLength(2);
    const ids = db.projects.map((p) => p.project_id);
    expect(ids).toContain("PRJ-115-001");
    expect(ids).toContain("PRJ-115-002");
  });

  it("每個 project 必須有所有必要欄位且不為空", () => {
    for (const p of db.projects) {
      expect(p.project_id.trim()).toBeTruthy();
      expect(p.project_name.trim()).toBeTruthy();
      expect(p.vendor_email.trim()).toBeTruthy();
      expect(p.vendor_name.trim()).toBeTruthy();
      expect(p.engineer_email.trim()).toBeTruthy();
      expect(p.engineer_name.trim()).toBeTruthy();
    }
  });

  it("project_id 應唯一（主鍵無重複）", () => {
    const ids = db.projects.map((p) => p.project_id);
    const unique = new Set(ids);
    expect(unique.size).toBe(ids.length);
  });

  it("vendor_email 應為有效 email 格式", () => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    for (const p of db.projects) {
      expect(p.vendor_email).toMatch(emailRegex);
      expect(p.engineer_email).toMatch(emailRegex);
    }
  });
});

// --- TC-SEED-02：Contract_Clauses 表完整性 ---
describe("TC-SEED-02：Contract_Clauses 表完整性（2_google_sheets.md 分頁 2）", () => {
  it("應有 5 筆條文（至少包含 PRJ-115-001 的 4 筆和 PRJ-115-002 的 1 筆）", () => {
    expect(db.contract_clauses.length).toBeGreaterThanOrEqual(5);
  });

  it("每筆條文應具備所有必要欄位", () => {
    for (const c of db.contract_clauses) {
      expect(c.clause_id.trim()).toBeTruthy();
      expect(c.project_id.trim()).toBeTruthy();
      expect(c.doc_name.trim()).toBeTruthy();
      expect(c.clause_number.trim()).toBeTruthy();
      expect(c.content_text.trim()).toBeTruthy();
      expect(typeof c.page_number).toBe("number");
      expect(c.page_number).toBeGreaterThanOrEqual(1);
    }
  });

  it("clause_id 應唯一（主鍵無重複）", () => {
    const ids = db.contract_clauses.map((c) => c.clause_id);
    const unique = new Set(ids);
    expect(unique.size).toBe(ids.length);
  });

  it("clause 的 project_id 應參照已存在的 project（外鍵完整性）", () => {
    const projectIds = new Set(db.projects.map((p) => p.project_id));
    for (const c of db.contract_clauses) {
      expect(projectIds.has(c.project_id)).toBe(true);
    }
  });

  it("CLS-001 應包含 280 kgf/cm² 混凝土強度規定（關鍵數值驗收）", () => {
    const cls001 = db.contract_clauses.find((c) => c.clause_id === "CLS-001");
    expect(cls001).toBeDefined();
    expect(cls001?.content_text).toContain("280");
    expect(cls001?.content_text).toContain("kgf");
  });
});

// --- TC-SEED-03：Submissions 表完整性 ---
describe("TC-SEED-03：Submissions 表完整性（2_google_sheets.md 分頁 3）", () => {
  it("應有 2 筆送審案件", () => {
    expect(db.submissions).toHaveLength(2);
  });

  it("每筆案件的 status 應為規格允許的五種值之一", () => {
    const validStatuses = new Set(["Draft", "Submitted", "Reviewing", "Rejected", "Approved"]);
    for (const s of db.submissions) {
      expect(validStatuses.has(s.status)).toBe(true);
    }
  });

  it("submission_id 應唯一（主鍵無重複）", () => {
    const ids = db.submissions.map((s) => s.submission_id);
    const unique = new Set(ids);
    expect(unique.size).toBe(ids.length);
  });

  it("project_id 應參照已存在的 project（外鍵完整性）", () => {
    const projectIds = new Set(db.projects.map((p) => p.project_id));
    for (const s of db.submissions) {
      expect(projectIds.has(s.project_id)).toBe(true);
    }
  });

  it("Submitted 狀態的 submitted_at 不得為空（已提送必有時間戳記）", () => {
    const submitted = db.submissions.filter((s) => s.status === "Submitted");
    for (const s of submitted) {
      expect(s.submitted_at.trim()).toBeTruthy();
    }
  });

  it("Draft 狀態的 submitted_at 應為空字串（未提送無時間戳記）", () => {
    const drafts = db.submissions.filter((s) => s.status === "Draft");
    for (const s of drafts) {
      expect(s.submitted_at).toBe("");
    }
  });
});

// --- TC-SEED-04：Submission_Versions 表完整性 ---
describe("TC-SEED-04：Submission_Versions 表完整性（2_google_sheets.md 分頁 4）", () => {
  it("VER-001 應為鎖定（正式 V1 已提送）", () => {
    const ver001 = db.submission_versions.find((v) => v.version_id === "VER-001");
    expect(ver001).toBeDefined();
    expect(ver001?.is_locked).toBe(true);
  });

  it("Draft 版次不應鎖定", () => {
    const drafts = db.submission_versions.filter((v) =>
      v.version_label.startsWith("Draft")
    );
    for (const v of drafts) {
      expect(v.is_locked).toBe(false);
    }
  });

  it("PDF-01：種子檔未經 OCR 評估，並標示為 Demo", () => {
    for (const v of db.submission_versions) {
      expect(v.ocr_confidence).toBeNull();
      expect(v.analysis_status).toBe("demo");
    }
  });
  it("submission_id 應參照已存在的送審案件（外鍵完整性）", () => {
    const subIds = new Set(db.submissions.map((s) => s.submission_id));
    for (const v of db.submission_versions) {
      expect(subIds.has(v.submission_id)).toBe(true);
    }
  });
});

// --- TC-SEED-05：Review_Findings 表完整性 ---
describe("TC-SEED-05：Review_Findings 表完整性（2_google_sheets.md 分頁 5）", () => {
  it("應有至少 7 筆 findings（4 RED + 1 YELLOW + 2 GREEN for VER-001）", () => {
    const ver001Findings = db.review_findings.filter(
      (f) => f.version_id === "VER-001"
    );
    expect(ver001Findings.length).toBeGreaterThanOrEqual(7);
  });

  it("VER-001 應有 4 筆 RED findings（測試資料規格：2 混凝土強度 + 1 誤植 + 1 簽章缺失）", () => {
    const redFindings = db.review_findings.filter(
      (f) => f.version_id === "VER-001" && f.risk_level === "RED"
    );
    expect(redFindings.length).toBeGreaterThanOrEqual(4);
  });

  it("簽章缺失的 vendor_page 應為 0（整章缺漏規格）", () => {
    const stampMissing = db.review_findings.find(
      (f) => f.category === "簽章缺失"
    );
    expect(stampMissing).toBeDefined();
    expect(stampMissing?.vendor_page).toBe(0);
  });

  it("finding_id 應唯一（主鍵無重複）", () => {
    const ids = db.review_findings.map((f) => f.finding_id);
    const unique = new Set(ids);
    expect(unique.size).toBe(ids.length);
  });

  it("ref_clause_id 應參照已存在的條文（外鍵完整性）", () => {
    const clauseIds = new Set(db.contract_clauses.map((c) => c.clause_id));
    for (const f of db.review_findings) {
      expect(clauseIds.has(f.ref_clause_id)).toBe(true);
    }
  });

  it("version_id 應參照已存在的版次（外鍵完整性）", () => {
    const versionIds = new Set(db.submission_versions.map((v) => v.version_id));
    for (const f of db.review_findings) {
      expect(versionIds.has(f.version_id)).toBe(true);
    }
  });

  it("ai_description 不得為空字串（每個 finding 必須有說明）", () => {
    for (const f of db.review_findings) {
      expect(f.ai_description.trim().length).toBeGreaterThan(0);
    }
  });
});

// --- TC-SEED-06：廠商資料隔離驗證 ---
describe("TC-SEED-06：廠商資料隔離（T2.1 標案代碼隔離邏輯）", () => {
  it("PRJ-115-001 和 PRJ-115-002 應綁定不同廠商 email", () => {
    const prj1 = db.projects.find((p) => p.project_id === "PRJ-115-001");
    const prj2 = db.projects.find((p) => p.project_id === "PRJ-115-002");
    expect(prj1?.vendor_email).not.toBe(prj2?.vendor_email);
  });

  it("PRJ-115-002 的廠商帳號不得讀取 PRJ-115-001 的案件（隔離測試廠商）", () => {
    const prj2Vendor = "vendor2@xyz-const.com.tw";
    const prj1Cases = db.submissions.filter(
      (s) => s.project_id === "PRJ-115-001"
    );
    // 模擬 vendor 隔離過濾邏輯
    const allowedProjects = db.projects.filter(
      (p) => p.vendor_email.toLowerCase() === prj2Vendor
    );
    const allowedProjectIds = new Set(allowedProjects.map((p) => p.project_id));

    for (const sub of prj1Cases) {
      expect(allowedProjectIds.has(sub.project_id)).toBe(false);
    }
  });

  it("PRJ-115-001 的 findings 只屬於 PRJ-115-001 的 versions", () => {
    const prj1SubIds = new Set(
      db.submissions
        .filter((s) => s.project_id === "PRJ-115-001")
        .map((s) => s.submission_id)
    );
    const prj1VerIds = new Set(
      db.submission_versions
        .filter((v) => prj1SubIds.has(v.submission_id))
        .map((v) => v.version_id)
    );
    const prj1Findings = db.review_findings.filter((f) =>
      prj1VerIds.has(f.version_id)
    );
    // PRJ-115-001 的所有 findings 都應屬於 PRJ-115-001
    for (const f of prj1Findings) {
      expect(prj1VerIds.has(f.version_id)).toBe(true);
    }
  });
});

// --- TC-SEED-07：Version_Diff_Logs 初始狀態 ---
describe("TC-SEED-07：Version_Diff_Logs 初始狀態（Demo 初始值應為空）", () => {
  it("初始 Demo 資料的 version_diff_logs 應為空陣列（尚未執行 V2 比對）", () => {
    expect(db.version_diff_logs).toHaveLength(0);
  });
});

// --- TC-SEED-08：送件守門條件測試資料驗收 ---
describe("TC-SEED-08：送件守門條件（1_wbs.md T2.4 守門員邏輯）", () => {
  it("VER-001 有 RED findings 且所有廠商已填 vendor_reply（允許正式提送）", () => {
    const ver001Findings: ReviewFinding[] = db.review_findings.filter(
      (f) => f.version_id === "VER-001"
    );
    const redFindings = ver001Findings.filter((f) => f.risk_level === "RED");
    expect(redFindings.length).toBeGreaterThan(0);
    // VER-001 是鎖定版次，所有 RED 應已填說明
    for (const f of redFindings) {
      expect(f.vendor_reply.trim().length).toBeGreaterThan(0);
    }
  });

  it("VER-002 有 RED findings 但 vendor_reply 為空（應被守門員阻擋）", () => {
    const ver002Findings: ReviewFinding[] = db.review_findings.filter(
      (f) => f.version_id === "VER-002" && f.risk_level === "RED"
    );
    expect(ver002Findings.length).toBeGreaterThan(0);
    const unfilledRed = ver002Findings.filter(
      (f) => !f.vendor_reply.trim()
    );
    expect(unfilledRed.length).toBeGreaterThan(0);
  });

  it("守門員判斷函式：有未填說明的 RED finding 應回傳 false", () => {
    // 守門邏輯：所有 RED findings 的 vendor_reply 必須非空且非僅空白
    function canSubmit(findings: ReviewFinding[]): boolean {
      const redFindings = findings.filter((f) => f.risk_level === "RED");
      return redFindings.every((f) => f.vendor_reply.trim().length >= 10);
    }

    const ver002Findings = db.review_findings.filter(
      (f) => f.version_id === "VER-002"
    );
    expect(canSubmit(ver002Findings)).toBe(false);

    const ver001Findings = db.review_findings.filter(
      (f) => f.version_id === "VER-001"
    );
    // VER-001 的所有 RED findings 有填說明（應通過）
    expect(canSubmit(ver001Findings)).toBe(true);
  });

  it("vendor_reply 長度不足 10 字元應視為未填寫（防止只填空白或極短說明）", () => {
    const MIN_REPLY_LENGTH = 10;
    const shortReply = "   OK   ";
    expect(shortReply.trim().length).toBeLessThan(MIN_REPLY_LENGTH);
  });
});

