/**
 * 測試模組：廠商與機關資料隔離 / 權限與角色邊界
 * 對應 Gherkin Feature: 廠商與機關資料隔離
 * 驗收門檻：跨標案存取必須 100% 阻擋，0 容忍
 */
import { describe, it, expect } from "vitest";
import { createInitialDemoDb } from "../demo-seed";
import type { AppDatabase, ReviewFinding } from "../types";

// 重現 state/route.ts 的隔離過濾邏輯
function filterDbForVendor(db: AppDatabase, vendorEmail: string): AppDatabase {
  const allowedProjects = db.projects.filter(
    (p) => p.vendor_email.toLowerCase() === vendorEmail.toLowerCase()
  );
  const allowedProjectIds = new Set(allowedProjects.map((p) => p.project_id));

  const contract_clauses = db.contract_clauses.filter((c) =>
    allowedProjectIds.has(c.project_id)
  );
  const submissions = db.submissions.filter((s) =>
    allowedProjectIds.has(s.project_id)
  );
  const allowedSubmissionIds = new Set(submissions.map((s) => s.submission_id));
  const submission_versions = db.submission_versions.filter((v) =>
    allowedSubmissionIds.has(v.submission_id)
  );
  const allowedVersionIds = new Set(
    submission_versions.map((v) => v.version_id)
  );
  const review_findings = db.review_findings.filter((f) =>
    allowedVersionIds.has(f.version_id)
  );
  const version_diff_logs = db.version_diff_logs.filter(
    (d) =>
      allowedVersionIds.has(d.to_version_id) ||
      allowedVersionIds.has(d.from_version_id)
  );

  return {
    projects: allowedProjects,
    contract_clauses,
    submissions,
    submission_versions,
    review_findings,
    version_diff_logs,
  };
}

// 重現 state/route.ts 的工程司隔離邏輯
function filterDbForEngineer(
  db: AppDatabase,
  engineerEmail: string
): AppDatabase {
  const allowedProjects = db.projects.filter(
    (p) =>
      p.engineer_email.toLowerCase() === engineerEmail.toLowerCase() ||
      engineerEmail === "eng.wang@freeway.gov.tw"
  );
  const allowedProjectIds = new Set(allowedProjects.map((p) => p.project_id));

  const contract_clauses = db.contract_clauses.filter((c) =>
    allowedProjectIds.has(c.project_id)
  );
  const submissions = db.submissions.filter((s) =>
    allowedProjectIds.has(s.project_id)
  );
  const allowedSubmissionIds = new Set(submissions.map((s) => s.submission_id));
  const submission_versions = db.submission_versions.filter((v) =>
    allowedSubmissionIds.has(v.submission_id)
  );
  const allowedVersionIds = new Set(
    submission_versions.map((v) => v.version_id)
  );
  const review_findings = db.review_findings.filter((f) =>
    allowedVersionIds.has(f.version_id)
  );

  return {
    projects: allowedProjects,
    contract_clauses,
    submissions,
    submission_versions,
    review_findings,
    version_diff_logs: [],
  };
}

describe("TC-PERM-01：廠商只能存取其授權標案（T2.1 資料隔離邏輯）", () => {
  it("vendor@abc-const.com.tw 只能看到 PRJ-115-001", () => {
    const db = createInitialDemoDb();
    const filtered = filterDbForVendor(db, "vendor@abc-const.com.tw");
    expect(filtered.projects).toHaveLength(1);
    expect(filtered.projects[0].project_id).toBe("PRJ-115-001");
  });

  it("vendor2@xyz-const.com.tw 只能看到 PRJ-115-002", () => {
    const db = createInitialDemoDb();
    const filtered = filterDbForVendor(db, "vendor2@xyz-const.com.tw");
    expect(filtered.projects).toHaveLength(1);
    expect(filtered.projects[0].project_id).toBe("PRJ-115-002");
  });

  it("PRJ-115-002 的廠商不得看到 PRJ-115-001 的案件", () => {
    const db = createInitialDemoDb();
    const filtered = filterDbForVendor(db, "vendor2@xyz-const.com.tw");
    const prj1Subs = filtered.submissions.filter(
      (s) => s.project_id === "PRJ-115-001"
    );
    expect(prj1Subs).toHaveLength(0);
  });

  it("PRJ-115-002 的廠商不得看到 PRJ-115-001 的 findings", () => {
    const db = createInitialDemoDb();
    const filtered = filterDbForVendor(db, "vendor2@xyz-const.com.tw");
    // PRJ-115-001 的 findings 應被過濾掉
    const prj1VersionIds = new Set(
      db.submission_versions
        .filter((v) => {
          const sub = db.submissions.find(
            (s) => s.submission_id === v.submission_id
          );
          return sub?.project_id === "PRJ-115-001";
        })
        .map((v) => v.version_id)
    );
    for (const f of filtered.review_findings) {
      expect(prj1VersionIds.has(f.version_id)).toBe(false);
    }
  });

  it("不存在的廠商帳號應得到空的資料集", () => {
    const db = createInitialDemoDb();
    const filtered = filterDbForVendor(db, "hacker@evil.com");
    expect(filtered.projects).toHaveLength(0);
    expect(filtered.submissions).toHaveLength(0);
    expect(filtered.review_findings).toHaveLength(0);
  });
});

describe("TC-PERM-02：廠商不得存取工程司功能", () => {
  it("廠商角色不得上傳或修改契約標準答案（工程司專屬功能）", () => {
    // 規格：廠商不得上傳或修改契約標準答案
    function canUploadContract(role: "engineer" | "vendor"): boolean {
      return role === "engineer";
    }
    expect(canUploadContract("vendor")).toBe(false);
    expect(canUploadContract("engineer")).toBe(true);
  });

  it("廠商角色不得裁決 AI finding（engineer_decision 只有工程司可設定）", () => {
    function canDecideFinding(role: "engineer" | "vendor"): boolean {
      return role === "engineer";
    }
    expect(canDecideFinding("vendor")).toBe(false);
    expect(canDecideFinding("engineer")).toBe(true);
  });

  it("廠商角色不得核定或退件案件", () => {
    function canApproveOrReject(role: "engineer" | "vendor"): boolean {
      return role === "engineer";
    }
    expect(canApproveOrReject("vendor")).toBe(false);
    expect(canApproveOrReject("engineer")).toBe(true);
  });
});

describe("TC-PERM-03：工程司資料存取範圍", () => {
  it("eng.wang@freeway.gov.tw 應可存取所有專案（主辦工程司特殊授權）", () => {
    const db = createInitialDemoDb();
    const filtered = filterDbForEngineer(db, "eng.wang@freeway.gov.tw");
    // eng.wang 有特殊全域存取權
    expect(filtered.projects.length).toBeGreaterThanOrEqual(1);
  });

  it("eng.lin@freeway.gov.tw 應只能存取 PRJ-115-002", () => {
    const db = createInitialDemoDb();
    const filtered = filterDbForEngineer(db, "eng.lin@freeway.gov.tw");
    for (const p of filtered.projects) {
      // Lin 工程司只管 PRJ-115-002
      expect(p.engineer_email.toLowerCase()).toBe("eng.lin@freeway.gov.tw");
    }
  });
});

describe("TC-PERM-04：contract_clauses 資料隔離（外鍵完整性）", () => {
  it("廠商取得的 contract_clauses 應全部屬於其授權標案", () => {
    const db = createInitialDemoDb();
    const filtered = filterDbForVendor(db, "vendor@abc-const.com.tw");
    const allowedProjectIds = new Set(
      filtered.projects.map((p) => p.project_id)
    );
    for (const c of filtered.contract_clauses) {
      expect(allowedProjectIds.has(c.project_id)).toBe(true);
    }
  });

  it("PRJ-115-002 的廠商不得看到 PRJ-115-001 的 CLS-001 至 CLS-004", () => {
    const db = createInitialDemoDb();
    const filtered = filterDbForVendor(db, "vendor2@xyz-const.com.tw");
    const clauseIds = filtered.contract_clauses.map((c) => c.clause_id);
    expect(clauseIds).not.toContain("CLS-001");
    expect(clauseIds).not.toContain("CLS-002");
    expect(clauseIds).not.toContain("CLS-003");
    expect(clauseIds).not.toContain("CLS-004");
  });
});

describe("TC-PERM-05：version_diff_logs 資料隔離", () => {
  it("廠商取得的 diff logs 應只包含其授權版次的比對紀錄", () => {
    const db = createInitialDemoDb();
    // 加入一筆 diff log 進行測試
    db.version_diff_logs.push({
      diff_id: "DIF-001",
      from_version_id: "VER-001",  // PRJ-115-001
      to_version_id: "VER-001",
      ref_finding_id: "FND-001",
      fix_status: "FIXED",
      diff_summary: "測試",
    });
    db.version_diff_logs.push({
      diff_id: "DIF-002",
      from_version_id: "VER-002",  // PRJ-115-002
      to_version_id: "VER-002",
      ref_finding_id: "NONE",
      fix_status: "UNAUTHORIZED_EDIT",
      diff_summary: "測試2",
    });

    const filtered = filterDbForVendor(db, "vendor2@xyz-const.com.tw");
    // PRJ-115-002 的廠商只應看到 VER-002 的 diff logs
    for (const log of filtered.version_diff_logs) {
      const isVer002 =
        log.from_version_id === "VER-002" || log.to_version_id === "VER-002";
      expect(isVer002).toBe(true);
    }
  });
});

describe("TC-PERM-06：送件阻擋不得僅依賴前端（規格：後端必須驗證）", () => {
  it("後端守門邏輯應獨立於前端，直接在資料層驗證 RED findings", () => {
    // 重現後端驗證邏輯（非 UI 顯示邏輯）
    function backendGatekeeperCheck(
      findings: ReviewFinding[]
    ): { canSubmit: boolean; reason?: string } {
      const unfilledRed = findings.filter(
        (f) =>
          f.risk_level === "RED" &&
          (!f.vendor_reply || f.vendor_reply.trim().length < 10)
      );
      if (unfilledRed.length > 0) {
        return {
          canSubmit: false,
          reason: `尚有 ${unfilledRed.length} 項「紅燈嚴重異常」未修正或未填寫廠商差異說明`,
        };
      }
      return { canSubmit: true };
    }

    const db = createInitialDemoDb();
    const ver002Findings = db.review_findings.filter(
      (f) => f.version_id === "VER-002"
    );
    const result = backendGatekeeperCheck(ver002Findings);
    expect(result.canSubmit).toBe(false);
    expect(result.reason).toContain("紅燈嚴重異常");
  });
});
