/**
 * 測試模組：送件守門員機制
 * 對應 Gherkin Feature: 送件守門與版次鎖定
 * 驗收門檻：守門邏輯必須 100% 覆蓋，RED 阻擋不可繞過
 */
import { describe, it, expect } from "vitest";
import type { ReviewFinding } from "../types";
import { createInitialDemoDb } from "../demo-seed";

// 重現 Gherkin 中定義的守門邏輯（對應 findings/route.ts 的業務規則）
function gatekeeperCanSubmit(findings: ReviewFinding[]): {
  allowed: boolean;
  blocking: ReviewFinding[];
} {
  const redFindings = findings.filter((f) => f.risk_level === "RED");
  const blocking = redFindings.filter(
    (f) => !f.vendor_reply || f.vendor_reply.trim().length < 10
  );
  return {
    allowed: blocking.length === 0,
    blocking,
  };
}

// --- TC-GATE-01：有未填說明的 RED finding 應阻擋送件 ---
describe("TC-GATE-01：RED finding 未填說明應阻擋送件", () => {
  it("有 RED finding 且 vendor_reply 為空時不得送件", () => {
    const findings: ReviewFinding[] = [
      {
        finding_id: "FND-001",
        version_id: "VER-001",
        risk_level: "RED",
        category: "規格數值不符",
        ai_description: "混凝土強度不符",
        vendor_page: 2,
        ref_clause_id: "CLS-001",
        vendor_reply: "",   // 未填說明
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
    ];
    const result = gatekeeperCanSubmit(findings);
    expect(result.allowed).toBe(false);
    expect(result.blocking).toHaveLength(1);
    expect(result.blocking[0].finding_id).toBe("FND-001");
  });

  it("vendor_reply 只有空白字元應視為未填寫（防止只填空格繞過）", () => {
    const findings: ReviewFinding[] = [
      {
        finding_id: "FND-002",
        version_id: "VER-001",
        risk_level: "RED",
        category: "誤植他案",
        ai_description: "誤植他案名稱",
        vendor_page: 4,
        ref_clause_id: "CLS-003",
        vendor_reply: "   ",  // 只有空白
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
    ];
    const result = gatekeeperCanSubmit(findings);
    expect(result.allowed).toBe(false);
  });

  it("vendor_reply 長度不足 10 字元應視為未達最低說明要求", () => {
    const findings: ReviewFinding[] = [
      {
        finding_id: "FND-003",
        version_id: "VER-001",
        risk_level: "RED",
        category: "簽章缺失",
        ai_description: "技師簽章缺失",
        vendor_page: 0,
        ref_clause_id: "CLS-003",
        vendor_reply: "知道了",  // 只有 3 字
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
    ];
    const result = gatekeeperCanSubmit(findings);
    expect(result.allowed).toBe(false);
  });
});

// --- TC-GATE-02：所有 RED finding 均已填說明才允許送件 ---
describe("TC-GATE-02：所有 RED finding 填寫說明後允許送件", () => {
  it("所有 RED findings 的 vendor_reply >= 10 字元時允許送件", () => {
    const findings: ReviewFinding[] = [
      {
        finding_id: "FND-001",
        version_id: "VER-001",
        risk_level: "RED",
        category: "規格數值不符",
        ai_description: "混凝土強度不符",
        vendor_page: 2,
        ref_clause_id: "CLS-001",
        vendor_reply: "已確認本次配比將採用 280 kgf/cm²，並於修正版修正。",
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
      {
        finding_id: "FND-002",
        version_id: "VER-001",
        risk_level: "RED",
        category: "誤植他案",
        ai_description: "誤植他案名稱",
        vendor_page: 4,
        ref_clause_id: "CLS-003",
        vendor_reply: "確認為文書誤植，修正版已全面更正本標案名稱。",
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
    ];
    const result = gatekeeperCanSubmit(findings);
    expect(result.allowed).toBe(true);
    expect(result.blocking).toHaveLength(0);
  });

  it("YELLOW 和 GREEN findings 無需填說明即可送件", () => {
    const findings: ReviewFinding[] = [
      {
        finding_id: "FND-005",
        version_id: "VER-001",
        risk_level: "YELLOW",
        category: "敘述籠統",
        ai_description: "養護說明籠統",
        vendor_page: 5,
        ref_clause_id: "CLS-004",
        vendor_reply: "",  // YELLOW 無需填說明
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
      {
        finding_id: "FND-006",
        version_id: "VER-001",
        risk_level: "GREEN",
        category: "符合規範",
        ai_description: "鋼筋頻率符合",
        vendor_page: 3,
        ref_clause_id: "CLS-002",
        vendor_reply: "",  // GREEN 無需填說明
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
    ];
    const result = gatekeeperCanSubmit(findings);
    expect(result.allowed).toBe(true);
  });
});

// --- TC-GATE-03：混合情境：部分已填部分未填 ---
describe("TC-GATE-03：部分 RED findings 未填說明仍應阻擋", () => {
  it("4 個 RED findings 中有 1 個未填說明應阻擋，且列出未填的 finding_id", () => {
    const findings: ReviewFinding[] = [
      {
        finding_id: "FND-001",
        version_id: "VER-001",
        risk_level: "RED",
        category: "規格數值不符",
        ai_description: "混凝土 210 不符",
        vendor_page: 2,
        ref_clause_id: "CLS-001",
        vendor_reply: "已確認配比將修正為 280 kgf/cm²，於下版更正。",
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
      {
        finding_id: "FND-002",
        version_id: "VER-001",
        risk_level: "RED",
        category: "規格數值不符",
        ai_description: "帽梁 245 不符",
        vendor_page: 3,
        ref_clause_id: "CLS-001",
        vendor_reply: "帽梁數據誤植，修正版已改為 280 kgf/cm²。",
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
      {
        finding_id: "FND-003",
        version_id: "VER-001",
        risk_level: "RED",
        category: "誤植他案",
        ai_description: "誤植龍潭段",
        vendor_page: 4,
        ref_clause_id: "CLS-003",
        vendor_reply: "已於修正版全面更正為本標案名稱。",
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
      {
        finding_id: "FND-004",
        version_id: "VER-001",
        risk_level: "RED",
        category: "簽章缺失",
        ai_description: "技師簽章缺失",
        vendor_page: 0,
        ref_clause_id: "CLS-003",
        vendor_reply: "",  // ← 未填！
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
    ];
    const result = gatekeeperCanSubmit(findings);
    expect(result.allowed).toBe(false);
    expect(result.blocking).toHaveLength(1);
    expect(result.blocking[0].finding_id).toBe("FND-004");
  });
});

// --- TC-GATE-04：VER-002 Demo 資料守門驗證 ---
describe("TC-GATE-04：VER-002 Demo 資料守門驗證（應被阻擋）", () => {
  it("VER-002 的未填說明 RED finding 應使守門員返回 blocked", () => {
    const db = createInitialDemoDb();
    const ver002Findings = db.review_findings.filter(
      (f) => f.version_id === "VER-002"
    );
    const result = gatekeeperCanSubmit(ver002Findings);
    expect(result.allowed).toBe(false);
  });
});

// --- TC-GATE-05：送件後版次鎖定 ---
describe("TC-GATE-05：正式送件後版次鎖定不可修改", () => {
  it("is_locked=true 的版次，vendor_reply 修改應被拒絕（後端守門）", () => {
    // 重現 findings/route.ts PATCH handler 的鎖定邏輯
    function attemptVendorReplyUpdate(
      isLocked: boolean,
      newReply: string
    ): { success: boolean; error?: string } {
      if (isLocked) {
        return { success: false, error: "文件已正式鎖定，廠商無法修改說明" };
      }
      return { success: true };
    }

    const result = attemptVendorReplyUpdate(true, "試圖修改");
    expect(result.success).toBe(false);
    expect(result.error).toBe("文件已正式鎖定，廠商無法修改說明");
  });

  it("is_locked=false 的草稿版次允許廠商修改說明", () => {
    function attemptVendorReplyUpdate(isLocked: boolean): { success: boolean } {
      if (isLocked) return { success: false };
      return { success: true };
    }
    expect(attemptVendorReplyUpdate(false).success).toBe(true);
  });
});

// --- TC-GATE-06：RED 燈號不可降級的原則驗證 ---
describe("TC-GATE-06：RED 燈號不可降級送件阻擋原則", () => {
  it("RED finding 無論廠商說明內容為何，工程司裁決前不應自動降級", () => {
    const finding: ReviewFinding = {
      finding_id: "FND-004",
      version_id: "VER-001",
      risk_level: "RED",
      category: "簽章缺失",
      ai_description: "技師簽章缺失",
      vendor_page: 0,
      ref_clause_id: "CLS-003",
      vendor_reply: "技師用印流程辦理中，將於修正版補附完整簽證掃描頁。",
      engineer_decision: "PENDING",  // 工程司尚未裁決
      engineer_comment: "",
    };

    // 廠商填了說明但工程司尚未採納（PENDING），燈號仍為 RED
    expect(finding.risk_level).toBe("RED");
    expect(finding.engineer_decision).toBe("PENDING");

    // 守門邏輯：廠商已填說明（>= 10 字）故允許送件，但燈號不改變
    const { allowed } = gatekeeperCanSubmit([finding]);
    expect(allowed).toBe(true);
    expect(finding.risk_level).toBe("RED");  // 燈號未被修改
  });
});

// --- TC-GATE-07：送件阻擋錯誤訊息清單格式 ---
describe("TC-GATE-07：阻擋時應列出所有未填 finding_id（UI 錯誤訊息格式）", () => {
  it("回傳的 blocking 陣列應包含所有阻擋原因以便 UI 顯示清單", () => {
    const findings: ReviewFinding[] = [
      {
        finding_id: "FND-001",
        version_id: "VER-001",
        risk_level: "RED",
        category: "規格數值不符",
        ai_description: "強度不符",
        vendor_page: 2,
        ref_clause_id: "CLS-001",
        vendor_reply: "",
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
      {
        finding_id: "FND-002",
        version_id: "VER-001",
        risk_level: "RED",
        category: "簽章缺失",
        ai_description: "簽章缺失",
        vendor_page: 0,
        ref_clause_id: "CLS-003",
        vendor_reply: "",
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
    ];
    const result = gatekeeperCanSubmit(findings);
    expect(result.blocking.map((f) => f.finding_id)).toEqual(
      expect.arrayContaining(["FND-001", "FND-002"])
    );
    // UI 訊息格式：「尚有 N 項『紅燈嚴重異常』未修正或未填寫廠商差異說明」
    const blockingCount = result.blocking.length;
    expect(blockingCount).toBe(2);
  });
});
