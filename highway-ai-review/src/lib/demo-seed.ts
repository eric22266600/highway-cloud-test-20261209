import { AppDatabase } from "./types";

export function createInitialDemoDb(): AppDatabase {
  return {
    projects: [
      {
        project_id: "PRJ-115-001",
        project_name: "國道1號五股至楊梅段拓寬工程",
        vendor_email: "vendor@abc-const.com.tw",
        vendor_name: "大安營造股份有限公司",
        engineer_email: "eng.wang@freeway.gov.tw",
        engineer_name: "王大明 工程司",
      },
      {
        project_id: "PRJ-115-002",
        project_name: "國道3號中和交流道改善工程",
        vendor_email: "vendor2@xyz-const.com.tw",
        vendor_name: "信義工程股份有限公司",
        engineer_email: "eng.lin@freeway.gov.tw",
        engineer_name: "林小美 工程司",
      },
    ],
    contract_clauses: [
      {
        clause_id: "CLS-001",
        project_id: "PRJ-115-001",
        doc_name: "高公局施工技術規範第03310章",
        drive_file_id: "demo-contract-03310",
        clause_number: "第 2.1.3 節",
        content_text:
          "橋梁下部結構（含橋墩、墩柱及帽梁）結構用混凝土28天設計抗壓強度不得低於 280 kgf/cm²，拌合配比應於施工前送審核定。",
        page_number: 2,
      },
      {
        clause_id: "CLS-002",
        project_id: "PRJ-115-001",
        doc_name: "高公局施工技術規範第03210章",
        drive_file_id: "demo-contract-03310",
        clause_number: "第 3.4.1 節",
        content_text:
          "竹節鋼筋進場抗拉及抗彎試驗頻率，每批或每 200 公噸應至少取樣 1 組送 TAF 認證實驗室檢驗。",
        page_number: 3,
      },
      {
        clause_id: "CLS-003",
        project_id: "PRJ-115-001",
        doc_name: "高公局工程計畫書審查作業要點",
        drive_file_id: "demo-contract-03310",
        clause_number: "第 5.2 條",
        content_text:
          "施工計畫書內載之標案名稱須與契約完全相符，且須附具執業土木或結構技師親筆簽名及執業圖記，並填列正確預定工期（180日曆天）。",
        page_number: 4,
      },
      {
        clause_id: "CLS-004",
        project_id: "PRJ-115-001",
        doc_name: "高公局施工技術規範第03310章",
        drive_file_id: "demo-contract-03310",
        clause_number: "第 3.2.4 節",
        content_text:
          "混凝土澆置後應於 12 小時內開始進行濕治養護，連續養護期間至少 7 天，避免塑性收縮裂縫。",
        page_number: 5,
      },
      {
        clause_id: "CLS-005",
        project_id: "PRJ-115-002",
        doc_name: "國道3號匝道鋪面施工規範第02742章",
        drive_file_id: "demo-contract-02742",
        clause_number: "第 2.3.1 節",
        content_text:
          "改質瀝青混凝土壓實度試驗應達設計馬歇爾密度之 96% 以上，每日施工至少鑽心取樣 2 點。",
        page_number: 1,
      },
    ],
    submissions: [
      {
        submission_id: "SUB-2026-001",
        project_id: "PRJ-115-001",
        doc_title: "橋梁下部結構施工計畫書",
        current_version: "V1",
        status: "Submitted",
        submitted_at: "2026-11-22 09:30:00",
      },
      {
        submission_id: "SUB-2026-002",
        project_id: "PRJ-115-002",
        doc_title: "中和交流道AC鋪面改善施工計畫書",
        current_version: "Draft",
        status: "Draft",
        submitted_at: "",
      },
    ],
    submission_versions: [
      {
        version_id: "VER-001",
        submission_id: "SUB-2026-001",
        version_label: "V1",
        drive_file_id: "demo-vendor-v1",
        is_locked: true,
        ocr_confidence: null,
        analysis_status: "demo",
        uploaded_by: "vendor@abc-const.com.tw",
        uploaded_at: "2026-11-22 09:20:00",
      },
      {
        version_id: "VER-002",
        submission_id: "SUB-2026-002",
        version_label: "Draft_1",
        drive_file_id: "demo-vendor-prj2",
        is_locked: false,
        ocr_confidence: null,
        analysis_status: "demo",
        uploaded_by: "vendor2@xyz-const.com.tw",
        uploaded_at: "2026-11-24 14:10:00",
      },
    ],
    review_findings: [
      {
        finding_id: "FND-001",
        version_id: "VER-001",
        risk_level: "RED",
        category: "規格數值不符",
        ai_description:
          "計畫書第2頁載明橋墩柱混凝土28天設計抗壓強度為 210 kgf/cm²，低於契約第2.1.3節規定之 280 kgf/cm²。",
        vendor_page: 2,
        ref_clause_id: "CLS-001",
        vendor_reply: "將配合於下次修正版將墩柱混凝土配比調整為 280 kgf/cm²。",
        engineer_decision: "PENDING",
        engineer_comment:
          "送審文件第2頁所載橋墩柱混凝土抗壓強度（210 kgf/cm²）低於契約規定，請依施工技術規範第03310章修正為 280 kgf/cm²。",
      },
      {
        finding_id: "FND-002",
        version_id: "VER-001",
        risk_level: "RED",
        category: "規格數值不符",
        ai_description:
          "計畫書第3頁帽梁混凝土強度標示為 245 kgf/cm²，仍低於契約第2.1.3節規定之下部結構最低標準 280 kgf/cm²。",
        vendor_page: 3,
        ref_clause_id: "CLS-001",
        vendor_reply: "誤植前期設計草稿數據，現場實作將採用 280 kgf/cm²。",
        engineer_decision: "PENDING",
        engineer_comment:
          "計畫書第3頁帽梁混凝土強度（245 kgf/cm²）不符契約規定，請一併修正為 280 kgf/cm²。",
      },
      {
        finding_id: "FND-003",
        version_id: "VER-001",
        risk_level: "RED",
        category: "誤植他案",
        ai_description:
          "計畫書第4頁品質查核表表頭出現「國道3號龍潭段工程」，疑似複製貼上誤植其他工程標案名稱。",
        vendor_page: 4,
        ref_clause_id: "CLS-003",
        vendor_reply: "已確認為文書誤植，修正版將全面更正為本標案名稱。",
        engineer_decision: "PENDING",
        engineer_comment:
          "第4頁表頭誤植他案名稱「國道3號龍潭段工程」，請全面檢視並修正為「國道1號五股至楊梅段拓寬工程」。",
      },
      {
        finding_id: "FND-004",
        version_id: "VER-001",
        risk_level: "RED",
        category: "簽章缺失",
        ai_description:
          "全份文件缺漏「執業結構/土木技師簽證頁及執業圖記」，不符合高公局審查作業要點第5.2條規定。",
        vendor_page: 0,
        ref_clause_id: "CLS-003",
        vendor_reply: "技師用印流程辦理中，將於修正版補附完整簽證掃描頁。",
        engineer_decision: "PENDING",
        engineer_comment:
          "全份計畫書缺漏執業技師親筆簽名及執業圖記，請依審查作業要點第5.2條補附完整簽證頁。",
      },
      {
        finding_id: "FND-005",
        version_id: "VER-001",
        risk_level: "YELLOW",
        category: "敘述籠統",
        ai_description:
          "計畫書第5頁僅簡述混凝土養護「依現場氣候灑水」，未明確承諾連續養護天數（契約規定至少 7 天）。",
        vendor_page: 5,
        ref_clause_id: "CLS-004",
        vendor_reply: "補充說明：本公司將確實執行連續 7 天以上濕治養護。",
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
      {
        finding_id: "FND-006",
        version_id: "VER-001",
        risk_level: "GREEN",
        category: "符合規範",
        ai_description:
          "計畫書第3頁載明竹節鋼筋進場每 200 公噸取樣 1 組送 TAF 認證實驗室檢驗，與契約第3.4.1節完全相符。",
        vendor_page: 3,
        ref_clause_id: "CLS-002",
        vendor_reply: "",
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
      {
        finding_id: "FND-007",
        version_id: "VER-001",
        risk_level: "GREEN",
        category: "符合規範",
        ai_description:
          "計畫書第5頁預定橋梁下部結構施工工期為 180 日曆天，符合契約核定里程碑。",
        vendor_page: 5,
        ref_clause_id: "CLS-003",
        vendor_reply: "",
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
      {
        finding_id: "FND-008",
        version_id: "VER-002",
        risk_level: "RED",
        category: "規格數值不符",
        ai_description:
          "計畫書第2頁改質瀝青壓實度目標寫為 93%，低於規範第2.3.1節規定之 96%。",
        vendor_page: 2,
        ref_clause_id: "CLS-005",
        vendor_reply: "",
        engineer_decision: "PENDING",
        engineer_comment: "",
      },
    ],
    version_diff_logs: [],
  };
}

