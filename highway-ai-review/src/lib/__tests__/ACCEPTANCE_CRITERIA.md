# 自動化驗收測試規格暨門檻定義
# 專案：交通部高速公路局「廠商送審文件 AI 預審系統」
# 文件版次：v1.0  最後更新：2026-11-25

> 本文件保留接手前的測試門檻與執行紀錄。現行系統驗收及需求追溯見 [test-report.md](../../../../test-report.md)。原門檻中以固定資料推算 OCR 百分比或用預設項目代替真實分析的作法已停用。
# 依據：1_wbs.md、2_google_sheets.md、3_ai_prompts.md、4_frontend_ui_spec.md

---

## 一、整體驗收門檻（Overall Acceptance Threshold）

依計劃書 WBS 各階段交付標準，整體驗收採以下判定規則：

| 判定結果 | 條件 |
|---------|------|
| **PASS** | 無 Critical FAIL，High FAIL ≤ 0 項，測試通過率 100% |
| **CONDITIONAL PASS** | 無 Critical FAIL，High FAIL ≤ 2 項，Medium FAIL ≤ 5 項，所有 FAIL 均有修復計畫 |
| **FAIL** | 任一 Critical FAIL，或 High FAIL > 2 項，或測試通過率 < 95% |
| **BLOCKED** | 外部依賴（Google Sheets API、Gemini API、Vercel）無法連線，核心功能無法驗證 |

> Critical 項目（任一觸發即整體 FAIL）：
> - 契約不符合（工程數值錯誤被 AI 忽略）
> - 跨標案資料外洩（廠商 A 看到廠商 B 資料）
> - 正式版本被覆寫（is_locked=true 仍被修改）
> - 無證據的 AI 判斷（幻覺但標為確定事實）
> - 送件守門失效（有未填說明的 RED 仍成功送件）

---

## 二、各 Feature 驗收門檻

### Feature 1：資料型別與 enum 合規性
- **門檻**：0 失敗（PASS or FAIL，無條件）
- **自動化測試**：TC-TYPE-01 ~ TC-TYPE-06（6 個測試案例）
- **計劃書依據**：2_google_sheets.md 各工作表欄位規格

| 驗收項目 | 門檻 | 嚴重度 |
|---------|------|-------|
| RiskLevel 只允許 RED/YELLOW/GREEN | 100% | Critical |
| SubmissionStatus 五種合法值 | 100% | High |
| DiffFixStatus 四種合法值 | 100% | High |
| AppDatabase 六個工作表均存在 | 100% | Critical |
| vendor_page=0 代表整章缺漏 | 100% | Medium |

---

### Feature 2：Demo 種子資料完整性
- **門檻**：12 個測試案例 100% PASS
- **自動化測試**：TC-SEED-01 ~ TC-SEED-12
- **計劃書依據**：1_wbs.md T4.2（比賽測試資料規格）

| 驗收項目 | 門檻 | 嚴重度 |
|---------|------|-------|
| 2 個隔離標案（PRJ-115-001, PRJ-115-002） | 必要 | High |
| CLS-001 含 280 kgf/cm² 關鍵數值 | 必要 | Critical |
| VER-001 為鎖定狀態（已正式提送） | 必要 | Critical |
| OCR 信心度 0-100 範圍 | 必要 | Medium |
| Submitted 狀態必有 submitted_at | 必要 | High |
| VER-001 有 4 筆 RED findings | 必要 | High |
| 所有外鍵完整性（project_id, version_id, clause_id） | 100% | Critical |
| ai_description 不得為空 | 100% | High |

---

### Feature 3：送件守門員機制（Gatekeeper）
- **門檻**：8 個測試案例 100% PASS（Critical Feature，0 容忍）
- **自動化測試**：TC-GATE-01 ~ TC-GATE-08
- **計劃書依據**：1_wbs.md T2.4（守門員機制）

| 驗收項目 | 門檻 | 嚴重度 |
|---------|------|-------|
| vendor_reply 空字串應阻擋送件 | 必要 | Critical |
| vendor_reply 只有空白應阻擋送件 | 必要 | Critical |
| vendor_reply < 10 字元應阻擋送件 | 必要 | High |
| 所有 RED findings 均填說明才允許送件 | 必要 | Critical |
| YELLOW/GREEN 無需填說明 | 必要 | Medium |
| is_locked=true 廠商無法修改說明 | 必要 | Critical |
| VER-001（已鎖定）可通過守門 | 必要 | High |
| VER-002（草稿未填）應被阻擋 | 必要 | Critical |

**驗收門檻定義（來自計劃書 T2.4）：**
- 最低說明字數：10 字元（trim 後）
- 阻擋條件：任一 RED finding 的 vendor_reply.trim().length < 10
- 鎖定條件：is_locked === true 時後端拒絕修改（HTTP 400）

---

### Feature 4：廠商與機關資料隔離
- **門檻**：7 個測試案例 100% PASS（Critical Feature，0 容忍）
- **自動化測試**：TC-PERM-01 ~ TC-PERM-07
- **計劃書依據**：1_wbs.md T2.1（標案資料隔離邏輯）

| 驗收項目 | 門檻 | 嚴重度 |
|---------|------|-------|
| 廠商只能看到授權標案的 projects | 100% | Critical |
| 廠商不得讀取他案 submissions | 100% | Critical |
| 廠商不得讀取他案 findings | 100% | Critical |
| 不存在帳號回傳空資料集（非錯誤） | 100% | High |
| 廠商無法執行工程司功能 | 100% | Critical |
| contract_clauses 只含授權標案條文 | 100% | Critical |

---

### Feature 5：工程司裁決與匯出邏輯
- **門檻**：7 個測試案例 100% PASS
- **自動化測試**：TC-ENGR-01 ~ TC-ENGR-07
- **計劃書依據**：1_wbs.md T3.3、T3.4（裁決批註、匯出功能）

| 驗收項目 | 門檻 | 嚴重度 |
|---------|------|-------|
| REJECT findings 不列入匯出 | 必要 | High |
| GREEN + PENDING 不列入匯出 | 必要 | Medium |
| GREEN + ADOPT 列入匯出 | 必要 | High |
| vendor_page=0 顯示「全份缺漏」 | 必要 | Medium |
| CSV 使用 UTF-8 BOM | 必要 | Medium |
| CSV 正確跳脫逗號和雙引號 | 必要 | Medium |
| finding_id 流水號唯一性 | 必要 | High |

**匯出欄位完整性驗收（符合 4_frontend_ui_spec.md）：**

| 欄位 | 內容來源 | 必要性 |
|-----|---------|-------|
| 標案名稱 | projects.project_name | 必要 |
| 送審文件 + 版次 | submissions.doc_title + version_label | 必要 |
| 承攬廠商 | projects.vendor_name | 必要 |
| 審查工程司 | projects.engineer_name | 必要 |
| 文件頁碼 | vendor_page（0 → 全份缺漏） | 必要 |
| 契約規範依據 | doc_name + clause_number | 必要 |
| 審查意見 | engineer_comment 或 ai_description | 必要 |
| 廠商說明 | vendor_reply | 建議 |
| 裁決狀態 | DECISION_LABEL[engineer_decision] | 必要 |

---

### Feature 6：儲存層輔助函式
- **門檻**：5 個測試案例 100% PASS
- **自動化測試**：TC-STOR-01 ~ TC-STOR-05

| 驗收項目 | 門檻 | 嚴重度 |
|---------|------|-------|
| parseBool 正確解析 TRUE/FALSE 字串 | 必要 | Medium |
| parseNum 無效值使用 fallback | 必要 | Medium |
| OCR 警示門檻為 70%（規格定義） | 必要 | High |
| Demo 模式判定邏輯正確 | 必要 | High |
| JSON 序列化後 boolean 型別不變 | 必要 | High |

**OCR 信心度驗收門檻（來自 2_google_sheets.md）：**
- 低於 70%：顯示紅色警示，提示重傳
- 70% ~ 84%：顯示橘色警示，建議確認
- 85% 以上：正常（Demo 資料預設 92-96%）

---

### Feature 7：AI JSON Schema 驗證
- **門檻**：8 個測試案例 100% PASS
- **自動化測試**：TC-AI-01 ~ TC-AI-08
- **計劃書依據**：3_ai_prompts.md Prompt 1 & Prompt 2 schema 規格

| 驗收項目 | 門檻 | 嚴重度 |
|---------|------|-------|
| parseJsonClean 移除 Markdown 標記 | 必要 | High |
| Prompt 1 schema 五個必要欄位完整 | 必要 | Critical |
| Prompt 2 schema 三個必要欄位完整 | 必要 | Critical |
| AI fallback 初始值正確（PENDING、空字串） | 必要 | High |
| Demo diff 偵測到偷改工期 | 必要 | High |
| UNAUTHORIZED_EDIT ref_finding_id = NONE | 必要 | High |
| polishCommentWithAi 長度 ≤ 60 字 | 必要 | Medium |
| vendor_page=0 不出現「第0頁」 | 必要 | Medium |

---

## 三、風險燈號驗收門檻（來自 3_ai_prompts.md）

| 燈號 | 觸發條件 | 守門行為 | 降級條件 |
|-----|---------|---------|---------|
| **RED** | 關鍵工程參數低於契約標準、缺少必備附件/簽章、誤植他案 | 阻擋送件（vendor_reply >= 10 字才放行） | 僅工程司 REJECT 裁決可排除，不可自動降級 |
| **YELLOW** | 敘述籠統、施工方法略有差異、替代性工法疑義 | 不阻擋，但要求人工確認 | 不適用 |
| **GREEN** | 核心規格與契約完全相符（需有實質頁碼與條文依據） | 不阻擋 | 無 |

**重要：GREEN 必須有至少 3-5 項實質符合項目（非僅因未發現問題而判 GREEN）**

---

## 四、版次與鎖定驗收門檻（來自 1_wbs.md T2.4）

| 版次狀態 | is_locked | 廠商可修改 | 工程司可裁決 |
|---------|-----------|----------|-----------|
| Draft_N | false | ✅ | ❌（尚未提送） |
| V1 (正式提送後) | true | ❌ | ✅ |
| V2 (修正提送後) | true | ❌ | ✅ |

---

## 五、自動化測試執行指引

```bash
# 執行完整測試套件（需從 Junction 路徑執行以避開中文路徑問題）
# 在 Windows 環境下：
cd C:\Users\%USERNAME%\hway
node_modules\.bin\tsx src\lib\__tests__\run-tests.ts

# 預期輸出：
# 總計：63 個測試案例
# PASS：63
# FAIL：0
# 整體驗收結果：PASS
```

---

## 六、UNVERIFIED 項目（無法自動化驗證）

以下項目依 Gherkin 規格標示為 UNVERIFIED，需人工驗證：

| 項目 | 原因 | 建議驗證方式 |
|-----|------|------------|
| 4.特訂條款.pdf 契約條文合規性 | PDF 解析依賴 OCR，需人工確認條文對照 | 工程司人工逐條核對 |
| Gemini API 實際 JSON 輸出格式 | 需真實 API Key 環境才能驗證 | 設定 GEMINI_API_KEY 後測試 |
| Google Sheets 雲端讀寫 | 需 Google Service Account 憑證 | 設定完整 Google 環境變數後測試 |
| PDF 嵌入與頁碼同步 | 需瀏覽器環境 | 手動測試三欄工作台點擊連動 |
| Word (.docx) 匯出格式 | 需開啟 Word 確認排版 | 人工開啟匯出檔案核對 |
| Vercel 部署 | 需 Vercel CLI 和帳號 | 1_wbs.md T4.2 完成後驗證 |

---

## 七、測試檔案清單

| 檔案 | 測試數量 | 對應 Feature |
|-----|---------|------------|
| `run-tests.ts` | 63 | 完整套件（單一入口） |
| `types.test.ts` | 9 | 資料型別（Vitest 格式） |
| `demo-seed.test.ts` | 12 | 種子資料（Vitest 格式） |
| `storage.test.ts` | 10 | 儲存層（Vitest 格式） |
| `gatekeeper.test.ts` | 8 | 守門員機制（Vitest 格式） |
| `ai-fallback.test.ts` | 14 | AI Fallback（Vitest 格式） |
| `engineer-review.test.ts` | 10 | 工程司裁決（Vitest 格式） |
| `permission-isolation.test.ts` | 10 | 資料隔離（Vitest 格式） |

> 備註：Vitest 格式的 .test.ts 目前在此機器（Windows 中文路徑）無法透過 vitest CLI 執行，
> 但可在 Linux/Mac 或無中文路徑的 Windows 環境正常執行。
> `run-tests.ts` 為主要執行入口，使用 tsx + Node assert，不受路徑限制。
