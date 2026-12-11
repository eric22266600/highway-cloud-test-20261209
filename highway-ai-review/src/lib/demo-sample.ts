import type { ReviewFinding, VersionDiffLog } from "./types";

const summary = [
  ["RED", "帽梁混凝土", "第 3 頁第 3.1 節標示 260 kgf/cm²，低於範本契約的 280 kgf/cm²。", 3, "CLS-001"],
  ["RED", "鋼筋檢驗頻率", "第 3 頁第 3.2 節將檢驗頻率調整為每 500 公噸一組。", 3, "CLS-002"],
  ["YELLOW", "工期變更", "第 5 頁第 5.2 節將工期調整為 240 日曆天，請確認是否經授權。", 5, "CLS-003"],
  ["GREEN", "橋墩混凝土", "第 2 頁第 2.1 節已更正為 280 kgf/cm²。", 2, "CLS-001"],
] as const;

export function samplePrecheck(versionId: string): ReviewFinding[] {
  return summary.map(([risk, category, detail, page, clause]) => ({
    finding_id: "FND-" + crypto.randomUUID(), version_id: versionId,
    risk_level: risk, category, ai_description: "【Demo 範本】" + detail, vendor_page: page, ref_clause_id: clause,
    vendor_reply: "", engineer_decision: "PENDING", engineer_comment: "",
  }));
}

const comparisons = {
  "FND-001": ["FIXED", "前後版第 2 頁第 2.1 節，橋墩柱抗壓強度由 210 改為 280 kgf/cm²。"],
  "FND-002": ["UNFIXED", "前後版第 3 頁第 3.1 節，帽梁強度由 245 改為 260 kgf/cm²，仍低於 280 kgf/cm²。"],
  "FND-003": ["FIXED", "前後版第 4 頁第 4.1 節，範本的品質表表頭已更正標案名稱。"],
  "FND-004": ["FIXED", "新版範本第 4 頁第 4.2 節補入虛構簽證欄，僅展示流程。"],
  "FND-005": ["FIXED", "新版第 5 頁第 5.1 節補列連續濕治養護至少 7 天。"],
} as const;

export function sampleDiff(findings: ReviewFinding[], from: string, to: string) {
  const logs: VersionDiffLog[] = [];
  function add(id: string, status: VersionDiffLog["fix_status"], detail: string) {
    logs.push({ diff_id: "DIF-" + crypto.randomUUID(), from_version_id: from, to_version_id: to,
      ref_finding_id: id, fix_status: status, diff_summary: "【Demo 範本】" + detail });
  }
  let pending = false;
  for (const finding of findings) {
    if (!Object.hasOwn(comparisons, finding.finding_id)) { pending = true; continue; }
    const [status, detail] = comparisons[finding.finding_id as keyof typeof comparisons];
    add(finding.finding_id, status, detail);
  }
  if (!findings.some((f) => f.finding_id === "FND-006")) {
    add("NONE", "UNAUTHORIZED_EDIT", "前後版第 3 頁第 3.2 節，鋼筋檢驗頻率由每 200 改為每 500 公噸一組。");
  } else {
    add("FND-006", "UNFIXED", "新版第 3 頁第 3.2 節，鋼筋檢驗頻率已由 200 改為 500 公噸，需人工確認。");
  }
  if (!findings.some((f) => f.finding_id === "FND-007")) {
    add("NONE", "UNAUTHORIZED_EDIT", "前後版第 5 頁第 5.2 節，工期由 180 日曆天改為 240 日曆天。");
  } else {
    add("FND-007", "UNFIXED", "新版第 5 頁第 5.2 節將工期由 180 調整為 240 日曆天，需人工確認。");
  }
  return { logs, pending };
}
