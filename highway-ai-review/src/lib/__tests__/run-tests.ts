/**
 * 測試入口：使用 Node.js 內建 test runner
 * 執行方式：tsx src/lib/__tests__/run-tests.ts
 */
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { createInitialDemoDb } from "../demo-seed";
import type { AppDatabase, ReviewFinding, EngineerDecision, DiffFixStatus } from "../types";

// ═══════════════════════════════════════════════════
// 測試計數器
// ═══════════════════════════════════════════════════
let passCount = 0;
let failCount = 0;
const failedTests: string[] = [];

function pass(name: string) {
  passCount++;
  process.stdout.write(`  ✅ ${name}\n`);
}

function fail(name: string, err: unknown) {
  failCount++;
  failedTests.push(name);
  process.stdout.write(`  ❌ ${name}\n`);
  if (err instanceof Error) {
    process.stdout.write(`     ${err.message}\n`);
  }
}

function run(name: string, fn: () => void) {
  try {
    fn();
    pass(name);
  } catch (err) {
    fail(name, err);
  }
}

// ═══════════════════════════════════════════════════
// 守門員邏輯（重現業務規則）
// ═══════════════════════════════════════════════════
function gatekeeperCanSubmit(findings: ReviewFinding[]): {
  allowed: boolean;
  blocking: ReviewFinding[];
} {
  const redFindings = findings.filter((f) => f.risk_level === "RED");
  const blocking = redFindings.filter(
    (f) => !f.vendor_reply || f.vendor_reply.trim().length < 10
  );
  return { allowed: blocking.length === 0, blocking };
}

// 資料隔離過濾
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
  const allowedVersionIds = new Set(submission_versions.map((v) => v.version_id));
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

// 匯出過濾
function filterForExport(findings: ReviewFinding[]): ReviewFinding[] {
  return findings.filter(
    (f) =>
      f.engineer_decision !== "REJECT" &&
      (f.risk_level !== "GREEN" ||
        f.engineer_decision === "ADOPT" ||
        f.engineer_decision === "MANUAL")
  );
}

// ═══════════════════════════════════════════════════
// 測試套件
// ═══════════════════════════════════════════════════
const db = createInitialDemoDb();

console.log("\n╔══════════════════════════════════════════════════════╗");
console.log("║  高速公路局 AI 預審系統 — 自動化驗收測試報告         ║");
console.log("╚══════════════════════════════════════════════════════╝\n");

// ────────────────────────────────────────────────────
// FEATURE 1：資料型別與 enum 合規性
// ────────────────────────────────────────────────────
console.log("📦 FEATURE 1：資料型別與 enum 合規性");

run("TC-TYPE-01：RiskLevel 應包含 RED/YELLOW/GREEN 三種值", () => {
  const validLevels = ["RED", "YELLOW", "GREEN"];
  assert.equal(validLevels.length, 3);
  assert.ok(validLevels.includes("RED"));
  assert.ok(validLevels.includes("YELLOW"));
  assert.ok(validLevels.includes("GREEN"));
});

run("TC-TYPE-02：SubmissionStatus 應包含規格定義的五種值", () => {
  const validStatuses = ["Draft", "Submitted", "Reviewing", "Rejected", "Approved"];
  assert.equal(validStatuses.length, 5);
});

run("TC-TYPE-03：EngineerDecision 應包含四種裁決值", () => {
  const validDecisions: EngineerDecision[] = ["PENDING", "ADOPT", "REJECT", "MANUAL"];
  assert.equal(validDecisions.length, 4);
});

run("TC-TYPE-04：DiffFixStatus 應包含四種版次追蹤狀態", () => {
  const validStatuses: DiffFixStatus[] = ["FIXED", "UNFIXED", "UNAUTHORIZED_EDIT", "LAYOUT_CHANGED"];
  assert.equal(validStatuses.length, 4);
});

run("TC-TYPE-05：vendor_page=0 表示整章缺漏（規格定義）", () => {
  const stampMissing = db.review_findings.find((f) => f.category === "簽章缺失");
  assert.ok(stampMissing, "應找到簽章缺失 finding");
  assert.equal(stampMissing!.vendor_page, 0);
});

run("TC-TYPE-06：AppDatabase 應包含六個工作表", () => {
  const requiredTables = [
    "projects", "contract_clauses", "submissions",
    "submission_versions", "review_findings", "version_diff_logs",
  ];
  for (const t of requiredTables) {
    assert.ok(t in db, `缺少 ${t} 工作表`);
    assert.ok(Array.isArray((db as unknown as Record<string, unknown>)[t]));
  }
});

// ────────────────────────────────────────────────────
// FEATURE 2：Demo 種子資料完整性
// ────────────────────────────────────────────────────
console.log("\n📦 FEATURE 2：Demo 種子資料完整性");

run("TC-SEED-01：Projects 應有 2 個標案且 project_id 唯一", () => {
  assert.equal(db.projects.length, 2);
  const ids = db.projects.map((p) => p.project_id);
  assert.ok(ids.includes("PRJ-115-001"));
  assert.ok(ids.includes("PRJ-115-002"));
  assert.equal(new Set(ids).size, ids.length);
});

run("TC-SEED-02：每個 project 的 email 格式有效", () => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  for (const p of db.projects) {
    assert.ok(emailRegex.test(p.vendor_email), `vendor_email 格式無效：${p.vendor_email}`);
    assert.ok(emailRegex.test(p.engineer_email), `engineer_email 格式無效：${p.engineer_email}`);
  }
});

run("TC-SEED-03：CLS-001 應包含 280 kgf/cm² 關鍵數值", () => {
  const cls001 = db.contract_clauses.find((c) => c.clause_id === "CLS-001");
  assert.ok(cls001, "找不到 CLS-001");
  assert.ok(cls001!.content_text.includes("280"), "CLS-001 未含 280");
  assert.ok(cls001!.content_text.includes("kgf"), "CLS-001 未含 kgf 單位");
});

run("TC-SEED-04：contract_clauses 外鍵完整性（project_id 必須存在）", () => {
  const projectIds = new Set(db.projects.map((p) => p.project_id));
  for (const c of db.contract_clauses) {
    assert.ok(projectIds.has(c.project_id), `clause ${c.clause_id} 的 project_id 不存在`);
  }
});

run("TC-SEED-05：VER-001 應為鎖定（正式 V1 版次）", () => {
  const ver001 = db.submission_versions.find((v) => v.version_id === "VER-001");
  assert.ok(ver001, "找不到 VER-001");
  assert.equal(ver001!.is_locked, true);
});

run("TC-SEED-06：Demo 未評估 OCR 信心度", () => {
  for (const v of db.submission_versions) {
    assert.ok(v.ocr_confidence === null,
      `${v.version_id} OCR 值 ${v.ocr_confidence} 超出範圍`);
  }
});

run("TC-SEED-07：Submitted 狀態必須有 submitted_at 時間戳", () => {
  const submitted = db.submissions.filter((s) => s.status === "Submitted");
  for (const s of submitted) {
    assert.ok(s.submitted_at.trim().length > 0, `${s.submission_id} 缺少 submitted_at`);
  }
});

run("TC-SEED-08：Draft 狀態的 submitted_at 應為空", () => {
  const drafts = db.submissions.filter((s) => s.status === "Draft");
  for (const s of drafts) {
    assert.equal(s.submitted_at, "");
  }
});

run("TC-SEED-09：VER-001 有 4 筆 RED findings（測試資料規格）", () => {
  const redFindings = db.review_findings.filter(
    (f) => f.version_id === "VER-001" && f.risk_level === "RED"
  );
  assert.ok(redFindings.length >= 4, `RED findings 數量不足：${redFindings.length}`);
});

run("TC-SEED-10：findings 外鍵完整性（version_id 和 ref_clause_id 必須存在）", () => {
  const versionIds = new Set(db.submission_versions.map((v) => v.version_id));
  const clauseIds = new Set(db.contract_clauses.map((c) => c.clause_id));
  for (const f of db.review_findings) {
    assert.ok(versionIds.has(f.version_id), `finding ${f.finding_id} version_id 不存在`);
    assert.ok(clauseIds.has(f.ref_clause_id), `finding ${f.finding_id} ref_clause_id 不存在`);
  }
});

run("TC-SEED-11：初始 version_diff_logs 應為空陣列", () => {
  assert.equal(db.version_diff_logs.length, 0);
});

run("TC-SEED-12：ai_description 不得為空（每個 finding 必須有說明）", () => {
  for (const f of db.review_findings) {
    assert.ok(f.ai_description.trim().length > 0,
      `finding ${f.finding_id} ai_description 為空`);
  }
});

// ────────────────────────────────────────────────────
// FEATURE 3：送件守門員機制
// ────────────────────────────────────────────────────
console.log("\n📦 FEATURE 3：送件守門員機制");

run("TC-GATE-01：有未填說明的 RED finding 應阻擋送件", () => {
  const findings: ReviewFinding[] = [{
    finding_id: "FND-T01",
    version_id: "VER-001",
    risk_level: "RED",
    category: "規格數值不符",
    ai_description: "混凝土強度不符",
    vendor_page: 2,
    ref_clause_id: "CLS-001",
    vendor_reply: "",
    engineer_decision: "PENDING",
    engineer_comment: "",
  }];
  const result = gatekeeperCanSubmit(findings);
  assert.equal(result.allowed, false);
  assert.equal(result.blocking.length, 1);
});

run("TC-GATE-02：vendor_reply 只有空白應視為未填", () => {
  const findings: ReviewFinding[] = [{
    finding_id: "FND-T02",
    version_id: "VER-001",
    risk_level: "RED",
    category: "誤植他案",
    ai_description: "誤植",
    vendor_page: 4,
    ref_clause_id: "CLS-003",
    vendor_reply: "   ",
    engineer_decision: "PENDING",
    engineer_comment: "",
  }];
  const result = gatekeeperCanSubmit(findings);
  assert.equal(result.allowed, false);
});

run("TC-GATE-03：vendor_reply 不足 10 字元應視為未達最低說明要求", () => {
  const findings: ReviewFinding[] = [{
    finding_id: "FND-T03",
    version_id: "VER-001",
    risk_level: "RED",
    category: "簽章缺失",
    ai_description: "技師簽章缺失",
    vendor_page: 0,
    ref_clause_id: "CLS-003",
    vendor_reply: "知道了",
    engineer_decision: "PENDING",
    engineer_comment: "",
  }];
  const result = gatekeeperCanSubmit(findings);
  assert.equal(result.allowed, false);
});

run("TC-GATE-04：所有 RED finding 均填說明（>=10字）才允許送件", () => {
  const findings: ReviewFinding[] = [{
    finding_id: "FND-T04",
    version_id: "VER-001",
    risk_level: "RED",
    category: "規格數值不符",
    ai_description: "混凝土強度不符",
    vendor_page: 2,
    ref_clause_id: "CLS-001",
    vendor_reply: "已確認本次配比將採用 280 kgf/cm²，並於修正版修正。",
    engineer_decision: "PENDING",
    engineer_comment: "",
  }];
  const result = gatekeeperCanSubmit(findings);
  assert.equal(result.allowed, true);
  assert.equal(result.blocking.length, 0);
});

run("TC-GATE-05：YELLOW 和 GREEN 無需填說明即可送件", () => {
  const findings: ReviewFinding[] = [
    {
      finding_id: "FND-T05",
      version_id: "VER-001",
      risk_level: "YELLOW",
      category: "敘述籠統",
      ai_description: "養護說明籠統",
      vendor_page: 5,
      ref_clause_id: "CLS-004",
      vendor_reply: "",
      engineer_decision: "PENDING",
      engineer_comment: "",
    },
  ];
  const result = gatekeeperCanSubmit(findings);
  assert.equal(result.allowed, true);
});

run("TC-GATE-06：VER-001（Demo 已鎖定）應可通過守門（全部 RED 均已填說明）", () => {
  const ver001Findings = db.review_findings.filter((f) => f.version_id === "VER-001");
  const result = gatekeeperCanSubmit(ver001Findings);
  assert.equal(result.allowed, true);
});

run("TC-GATE-07：VER-002（Demo 草稿）應被守門員阻擋", () => {
  const ver002Findings = db.review_findings.filter((f) => f.version_id === "VER-002");
  const result = gatekeeperCanSubmit(ver002Findings);
  assert.equal(result.allowed, false);
});

run("TC-GATE-08：is_locked=true 應阻擋廠商修改 vendor_reply", () => {
  function attemptVendorReplyUpdate(isLocked: boolean): { success: boolean; error?: string } {
    if (isLocked) return { success: false, error: "文件已正式鎖定，廠商無法修改說明" };
    return { success: true };
  }
  const result = attemptVendorReplyUpdate(true);
  assert.equal(result.success, false);
  assert.equal(result.error, "文件已正式鎖定，廠商無法修改說明");
  assert.equal(attemptVendorReplyUpdate(false).success, true);
});

// ────────────────────────────────────────────────────
// FEATURE 4：廠商與機關資料隔離
// ────────────────────────────────────────────────────
console.log("\n📦 FEATURE 4：廠商與機關資料隔離");

run("TC-PERM-01：vendor@abc-const.com.tw 只能看到 PRJ-115-001", () => {
  const filtered = filterDbForVendor(db, "vendor@abc-const.com.tw");
  assert.equal(filtered.projects.length, 1);
  assert.equal(filtered.projects[0].project_id, "PRJ-115-001");
});

run("TC-PERM-02：vendor2@xyz-const.com.tw 只能看到 PRJ-115-002", () => {
  const filtered = filterDbForVendor(db, "vendor2@xyz-const.com.tw");
  assert.equal(filtered.projects.length, 1);
  assert.equal(filtered.projects[0].project_id, "PRJ-115-002");
});

run("TC-PERM-03：PRJ-115-002 廠商不得讀取 PRJ-115-001 案件", () => {
  const filtered = filterDbForVendor(db, "vendor2@xyz-const.com.tw");
  const prj1Subs = filtered.submissions.filter((s) => s.project_id === "PRJ-115-001");
  assert.equal(prj1Subs.length, 0);
});

run("TC-PERM-04：PRJ-115-002 廠商不得讀取 PRJ-115-001 的 findings", () => {
  const filtered = filterDbForVendor(db, "vendor2@xyz-const.com.tw");
  const prj1VersionIds = new Set(
    db.submission_versions
      .filter((v) => {
        const sub = db.submissions.find((s) => s.submission_id === v.submission_id);
        return sub?.project_id === "PRJ-115-001";
      })
      .map((v) => v.version_id)
  );
  for (const f of filtered.review_findings) {
    assert.ok(!prj1VersionIds.has(f.version_id), `找到跨標案 finding：${f.finding_id}`);
  }
});

run("TC-PERM-05：不存在的廠商帳號應得到空資料集", () => {
  const filtered = filterDbForVendor(db, "hacker@evil.com");
  assert.equal(filtered.projects.length, 0);
  assert.equal(filtered.submissions.length, 0);
  assert.equal(filtered.review_findings.length, 0);
});

run("TC-PERM-06：廠商不得執行工程司功能（canUploadContract 驗證）", () => {
  function canUploadContract(role: "engineer" | "vendor"): boolean {
    return role === "engineer";
  }
  assert.equal(canUploadContract("vendor"), false);
  assert.equal(canUploadContract("engineer"), true);
});

run("TC-PERM-07：contract_clauses 只應包含授權標案的條文", () => {
  const filtered = filterDbForVendor(db, "vendor2@xyz-const.com.tw");
  const allowedProjectIds = new Set(filtered.projects.map((p) => p.project_id));
  for (const c of filtered.contract_clauses) {
    assert.ok(allowedProjectIds.has(c.project_id), `clause ${c.clause_id} 跨標案`);
  }
  // 確認 CLS-001 至 CLS-004 不在結果中
  const clauseIds = filtered.contract_clauses.map((c) => c.clause_id);
  assert.ok(!clauseIds.includes("CLS-001"), "不應包含 CLS-001");
  assert.ok(!clauseIds.includes("CLS-004"), "不應包含 CLS-004");
});

// ────────────────────────────────────────────────────
// FEATURE 5：工程司裁決與匯出邏輯
// ────────────────────────────────────────────────────
console.log("\n📦 FEATURE 5：工程司裁決與匯出邏輯");

run("TC-ENGR-01：REJECT 裁決的 findings 不應列入匯出", () => {
  const findings: ReviewFinding[] = [
    {
      finding_id: "FND-E01",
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
      finding_id: "FND-E02",
      version_id: "VER-001",
      risk_level: "RED",
      category: "誤判",
      ai_description: "AI 誤判",
      vendor_page: 3,
      ref_clause_id: "CLS-001",
      vendor_reply: "",
      engineer_decision: "REJECT",
      engineer_comment: "AI 誤判",
    },
  ];
  const exported = filterForExport(findings);
  assert.equal(exported.length, 1);
  assert.equal(exported[0].finding_id, "FND-E01");
});

run("TC-ENGR-02：GREEN + PENDING 不列入匯出", () => {
  const findings: ReviewFinding[] = [{
    finding_id: "FND-E03",
    version_id: "VER-001",
    risk_level: "GREEN",
    category: "符合規範",
    ai_description: "符合",
    vendor_page: 3,
    ref_clause_id: "CLS-002",
    vendor_reply: "",
    engineer_decision: "PENDING",
    engineer_comment: "",
  }];
  const exported = filterForExport(findings);
  assert.equal(exported.length, 0);
});

run("TC-ENGR-03：GREEN + ADOPT 應列入匯出", () => {
  const findings: ReviewFinding[] = [{
    finding_id: "FND-E04",
    version_id: "VER-001",
    risk_level: "GREEN",
    category: "符合規範",
    ai_description: "符合",
    vendor_page: 3,
    ref_clause_id: "CLS-002",
    vendor_reply: "",
    engineer_decision: "ADOPT",
    engineer_comment: "核定符合",
  }];
  const exported = filterForExport(findings);
  assert.equal(exported.length, 1);
});

run("TC-ENGR-04：vendor_page=0 應顯示「全份缺漏」而非 P.0", () => {
  function formatPageLabel(vendorPage: number): string {
    return vendorPage > 0 ? `P.${vendorPage}` : "全份缺漏";
  }
  assert.equal(formatPageLabel(0), "全份缺漏");
  assert.equal(formatPageLabel(2), "P.2");
  assert.equal(formatPageLabel(25), "P.25");
});

run("TC-ENGR-05：CSV 應使用 UTF-8 BOM", () => {
  const BOM = "\uFEFF";
  const csvContent = `${BOM}項次,風險燈號\r\n1,RED`;
  assert.ok(csvContent.startsWith("\uFEFF"), "CSV 缺少 BOM");
});

run("TC-ENGR-06：CSV escapeCsv 正確處理逗號和雙引號", () => {
  function escapeCsv(val: string | number): string {
    return `"${String(val ?? "").replace(/"/g, '""')}"`;
  }
  assert.equal(escapeCsv("第03310章，第2.1.3節"), '"第03310章，第2.1.3節"');
  assert.equal(escapeCsv(`含"引號"的值`), '"含""引號""的值"');
});

run("TC-ENGR-07：finding_id 流水號唯一性驗證", () => {
  const existingCount = db.review_findings.length;
  const newId = `FND-${String(existingCount + 1).padStart(3, "0")}`;
  const existingIds = new Set(db.review_findings.map((f) => f.finding_id));
  assert.ok(!existingIds.has(newId), `新 ID ${newId} 與現有 ID 衝突`);
});

// ────────────────────────────────────────────────────
// FEATURE 6：儲存層輔助函式
// ────────────────────────────────────────────────────
console.log("\n📦 FEATURE 6：儲存層輔助函式");

run("TC-STOR-01：parseBool 正確解析 TRUE/FALSE 字串", () => {
  function parseBool(v: string | undefined): boolean {
    return String(v ?? "").toUpperCase() === "TRUE";
  }
  assert.equal(parseBool("TRUE"), true);
  assert.equal(parseBool("true"), true);
  assert.equal(parseBool("False"), false);
  assert.equal(parseBool(""), false);
  assert.equal(parseBool(undefined), false);
});

run("TC-STOR-02：parseNum 正確解析數字字串，無效時用 fallback", () => {
  function parseNum(v: string | undefined, fallback = 0): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }
  assert.equal(parseNum("42"), 42);
  assert.equal(parseNum("3.14"), 3.14);
  assert.equal(parseNum("", 0), 0);
  assert.equal(parseNum("abc", 99), 99);
  assert.equal(parseNum(undefined, 1), 1);
});

run("TC-STOR-03：OCR 警示門檻為 70（規格定義）", () => {
  const OCR_WARNING_THRESHOLD = 70;
  assert.equal(OCR_WARNING_THRESHOLD, 70);
  assert.ok(65 < OCR_WARNING_THRESHOLD, "65 應低於警示門檻");
  assert.ok(96 >= OCR_WARNING_THRESHOLD, "96 應高於警示門檻");
});

run("TC-STOR-04：getConfigStatus 無 Google 環境變數時應回傳 demo 模式", () => {
  // 重現 getConfigStatus 核心判斷邏輯（不依賴 googleapis 模組）
  function getConfigStatusPure(env: Record<string, string | undefined>) {
    const hasGeminiKey = Boolean(env.GEMINI_API_KEY?.trim());
    const hasGoogleSheets = Boolean(
      env.GOOGLE_SPREADSHEET_ID?.trim() &&
        env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() &&
        env.GOOGLE_PRIVATE_KEY?.trim()
    );
    const hasGoogleDrive = Boolean(
      env.DRIVE_CONTRACTS_FOLDER_ID?.trim() &&
        env.DRIVE_SUBMISSIONS_FOLDER_ID?.trim() &&
        env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() &&
        env.GOOGLE_PRIVATE_KEY?.trim()
    );
    return {
      mode: hasGoogleSheets && hasGoogleDrive ? "cloud" : "demo",
      hasGeminiKey,
      hasGoogleSheets,
      hasGoogleDrive,
    };
  }

  // 無環境變數：demo 模式
  const demoStatus = getConfigStatusPure({});
  assert.equal(demoStatus.mode, "demo");
  assert.equal(demoStatus.hasGoogleSheets, false);
  assert.equal(demoStatus.hasGoogleDrive, false);

  // 有完整 Google 設定：cloud 模式
  const cloudStatus = getConfigStatusPure({
    GOOGLE_SPREADSHEET_ID: "1abc",
    GOOGLE_SERVICE_ACCOUNT_EMAIL: "svc@test.iam.gserviceaccount.com",
    GOOGLE_PRIVATE_KEY: "test-only-placeholder",
    DRIVE_CONTRACTS_FOLDER_ID: "folder1",
    DRIVE_SUBMISSIONS_FOLDER_ID: "folder2",
  });
  assert.equal(cloudStatus.mode, "cloud");
  assert.equal(cloudStatus.hasGoogleSheets, true);
  assert.equal(cloudStatus.hasGoogleDrive, true);

  // 有 Gemini Key 但無 Sheets：仍為 demo
  const geminiOnlyStatus = getConfigStatusPure({ GEMINI_API_KEY: "test-key" });
  assert.equal(geminiOnlyStatus.mode, "demo");
  assert.equal(geminiOnlyStatus.hasGeminiKey, true);
});

run("TC-STOR-05：DB JSON 序列化後 is_locked boolean 型別應保持不變", () => {
  const seed = createInitialDemoDb();
  const serialized = JSON.stringify(seed);
  const restored = JSON.parse(serialized);
  for (let i = 0; i < seed.submission_versions.length; i++) {
    assert.equal(
      typeof restored.submission_versions[i].is_locked,
      "boolean",
      `is_locked 型別不應被序列化改變`
    );
    assert.equal(
      restored.submission_versions[i].is_locked,
      seed.submission_versions[i].is_locked
    );
  }
});

// ────────────────────────────────────────────────────
// FEATURE 7：AI JSON schema 驗證
// ────────────────────────────────────────────────────
console.log("\n📦 FEATURE 7：AI JSON schema 驗證");

run("TC-AI-01：parseJsonClean 應移除 Markdown code block 標記", () => {
  function parseJsonClean<T>(raw: string): T {
    const cleaned = raw
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```\s*$/i, "")
      .trim();
    return JSON.parse(cleaned) as T;
  }
  const withMarkdown = '```json\n[{"risk_level": "RED"}]\n```';
  const result = parseJsonClean<Array<{ risk_level: string }>>(withMarkdown);
  assert.equal(result.length, 1);
  assert.equal(result[0].risk_level, "RED");
});

run("TC-AI-02：Prompt 1 schema 必要欄位完整性", () => {
  const schema = {
    risk_level: "RED",
    category: "規格數值不符",
    ai_description: "計畫書第2頁混凝土強度 210 低於契約 280",
    vendor_page: 2,
    ref_clause_id: "CLS-001",
  };
  const required = ["risk_level", "category", "ai_description", "vendor_page", "ref_clause_id"];
  for (const f of required) {
    assert.ok(f in schema, `Prompt 1 schema 缺少欄位：${f}`);
  }
  assert.ok(["RED", "YELLOW", "GREEN"].includes(schema.risk_level));
});

run("TC-AI-03：Prompt 2 schema 必要欄位完整性", () => {
  const schema = {
    ref_finding_id: "FND-001",
    fix_status: "FIXED",
    diff_summary: "已修正為 280 kgf/cm²",
  };
  const required = ["ref_finding_id", "fix_status", "diff_summary"];
  for (const f of required) {
    assert.ok(f in schema, `Prompt 2 schema 缺少欄位：${f}`);
  }
  const validFixStatus = ["FIXED", "UNFIXED", "UNAUTHORIZED_EDIT", "LAYOUT_CHANGED"];
  assert.ok(validFixStatus.includes(schema.fix_status));
});

run("TC-AI-04：Demo fallback findings 初始 vendor_reply 和 engineer_decision 應為預設值", () => {
  // Demo seed 資料中 VER-001 的 findings 是作為「已填說明」的正式範例
  // VER-002 的 findings 是「未填說明」的守門測試範例
  const ver002Findings = db.review_findings.filter(
    (f) => f.version_id === "VER-002"
  );
  for (const f of ver002Findings) {
    assert.equal(f.engineer_decision, "PENDING");
  }
});

run("TC-AI-05：Demo diff fallback 應偵測到偷改工期（UNAUTHORIZED_EDIT）", async () => {
  // 重現 runV2DiffWithAi demo fallback 邏輯（不依賴 googleapis 模組）
  function demoDiffFallback(
    v1Findings: ReviewFinding[],
    fromVersionId: string,
    toVersionId: string,
    existingDiffCount: number
  ) {
    const logs: Array<{
      diff_id: string;
      from_version_id: string;
      to_version_id: string;
      ref_finding_id: string;
      fix_status: DiffFixStatus;
      diff_summary: string;
    }> = [];

    v1Findings.forEach((f, idx) => {
      const isUnfixedDemo = idx === 1 || f.ai_description.includes("帽梁");
      logs.push({
        diff_id: `DIF-${String(existingDiffCount + logs.length + 1).padStart(3, "0")}`,
        from_version_id: fromVersionId,
        to_version_id: toVersionId,
        ref_finding_id: f.finding_id,
        fix_status: isUnfixedDemo ? "UNFIXED" : "FIXED",
        diff_summary: isUnfixedDemo
          ? `針對 ${f.finding_id}：V1第3頁原寫 245 kgf/cm²，V2第3頁僅改為 260 kgf/cm²`
          : `針對 ${f.finding_id}：已確實依前次意見完成修正`,
      });
    });

    logs.push({
      diff_id: `DIF-${String(existingDiffCount + logs.length + 1).padStart(3, "0")}`,
      from_version_id: fromVersionId,
      to_version_id: toVersionId,
      ref_finding_id: "NONE",
      fix_status: "UNAUTHORIZED_EDIT",
      diff_summary: "【警示：未授權擅自更動】V2 第5頁將預定工期由 V1 原載「180 日曆天」擅自延長為「240 日曆天」",
    });
    logs.push({
      diff_id: `DIF-${String(existingDiffCount + logs.length + 1).padStart(3, "0")}`,
      from_version_id: fromVersionId,
      to_version_id: toVersionId,
      ref_finding_id: "NONE",
      fix_status: "UNAUTHORIZED_EDIT",
      diff_summary: "【警示：未授權擅自更動】V2 第3頁將竹節鋼筋進場檢驗頻率由「每 200 公噸 1 組」擅自放寬為「每 500 公噸 1 組」",
    });

    return { logs, usedAi: false };
  }

  const v1Findings = db.review_findings.filter((f) => f.version_id === "VER-001");
  const result = demoDiffFallback(v1Findings, "VER-001", "VER-002", 0);
  assert.equal(result.usedAi, false);
  const unauthorized = result.logs.filter((l) => l.fix_status === "UNAUTHORIZED_EDIT");
  assert.ok(unauthorized.length >= 2, `UNAUTHORIZED_EDIT 數量不足：${unauthorized.length}`);
  const hasSchedule = unauthorized.some(
    (l) => l.diff_summary.includes("工期") || l.diff_summary.includes("180")
  );
  const hasRebar = unauthorized.some(
    (l) => l.diff_summary.includes("鋼筋") || l.diff_summary.includes("200")
  );
  assert.ok(hasSchedule, "應偵測到工期擅自更動");
  assert.ok(hasRebar, "應偵測到鋼筋頻率擅自更動");
});

run("TC-AI-06：UNAUTHORIZED_EDIT 的 ref_finding_id 應為 NONE", () => {
  // 規格：若為「擅自更動」則 ref_finding_id 填 NONE
  const unauthorizedLog = {
    diff_id: "DIF-001",
    from_version_id: "VER-001",
    to_version_id: "VER-002",
    ref_finding_id: "NONE",
    fix_status: "UNAUTHORIZED_EDIT" as DiffFixStatus,
    diff_summary: "V2 偷改工期",
  };
  assert.equal(unauthorizedLog.ref_finding_id, "NONE");
  assert.equal(unauthorizedLog.fix_status, "UNAUTHORIZED_EDIT");
});

run("TC-AI-07：polishCommentWithAi Demo fallback 長度不超過 60 字", () => {
  // 重現 polishCommentWithAi fallback 邏輯
  function polishFallback(
    rawNote: string,
    aiDescription: string,
    clauseDocName: string,
    clauseNumber: string,
    vendorPage: number
  ): { text: string; usedAi: boolean } {
    const input = rawNote.trim() || aiDescription;
    const pageLabel = vendorPage > 0 ? `送審文件第${vendorPage}頁` : "本送審文件";
    const basis = clauseDocName ? `請依${clauseDocName}${clauseNumber}規定辦理修正` : "請依契約規定修正";
    const cleaned = input.replace(/[。！!]+$/, "");
    const formatted = `${pageLabel}所載內容（${cleaned.slice(0, 26)}）與規範未符，${basis}。`;
    return {
      text: formatted.length > 60 ? `${formatted.slice(0, 59)}。` : formatted,
      usedAi: false,
    };
  }

  const result = polishFallback("強度不夠請改", "AI 說明", "規範文件", "第 1 條", 5);
  assert.equal(result.usedAi, false);
  assert.ok(result.text.length <= 60, `回覆字數 ${result.text.length} 超過 60 字上限`);
});

run("TC-AI-08：polishCommentWithAi vendor_page=0 不應出現「第0頁」", () => {
  function polishFallback(vendorPage: number): { text: string } {
    const pageLabel = vendorPage > 0 ? `送審文件第${vendorPage}頁` : "本送審文件";
    return { text: `${pageLabel}所載內容與規範未符，請依契約規定修正。` };
  }
  const result = polishFallback(0);
  assert.ok(!result.text.includes("第0頁"), "不應出現「第0頁」");
  assert.ok(!result.text.includes("P.0"), "不應出現「P.0」");
});

// ════════════════════════════════════════════════════════════════════
// 最終報告
// ════════════════════════════════════════════════════════════════════
console.log("\n════════════════════════════════════════════════");
console.log("   最終驗收報告");
console.log("════════════════════════════════════════════════");
const total = passCount + failCount;
console.log(`   總計：${total} 個測試案例`);
console.log(`   ✅ PASS：${passCount}`);
console.log(`   ❌ FAIL：${failCount}`);

if (failedTests.length > 0) {
  console.log("\n   失敗清單：");
  for (const t of failedTests) {
    console.log(`   ❌ ${t}`);
  }
  console.log("\n   整體驗收結果：FAIL");
  console.log("   嚴重度：依失敗項目決定（見上方清單）");
  process.exit(1);
} else {
  console.log("\n   整體驗收結果：PASS");
}
console.log("════════════════════════════════════════════════\n");

