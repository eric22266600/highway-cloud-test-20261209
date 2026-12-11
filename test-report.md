# 實際驗收報告

日期為 2026 年 11 月 25 日。展示環境使用合成範本。以下結果對應 [暫定需求](requirements.md) 與 [原 Gherkin 驗收規格](Gemini_Strict_Gherkin_Acceptance.md)。[HTTPS 展示入口](https://highway-ai-review-demo.eric22660.workers.dev/) 以實際雲端部署驗收，正式機關審查流程及真實文件仍待辦理。

## 執行結果

| 結果 | 命令或驗證 | 實際證據 |
|---|---|---|
| PASS | `npm run test:types`、`npm run build` | Windows Next.js 15.5.29 建置與 TypeScript 檢查成功，四支指定路由列於建置清單。 |
| PASS | `npm test`，亦納入 Vitest 覆蓋率執行 | 7 個整合情境呼叫正式路由與本機儲存。Gemini 的網路界線以測試替身驗證成功、未知引用及失敗情境。 |
| PASS | `npm run test:coverage` | 修正 D1 並行寫入後，8 個測試檔、103 項通過。展示執行函式行與敘述 83.50%、分支 80.54%、函式 92.59%，通過原數值門檻。範圍包含正式 API 測試觸及的 `src/lib` 函式，排除型別、測試程式、種子資料與獨立的舊版 Google 介接。 |
| PASS | `npm run test:legacy` | 53 項舊版邏輯回歸通過。結果僅用於回歸參考。 |
| PASS | `node scripts/local-browser-test.mjs` | 以 Windows Edge 操作正式建置。完成契約人工確認匯入、PDF 雙窗渲染與跳頁、採納／駁回、下載 Word、退件、廠商 V2 上傳、紅燈守門、正式鎖定、歷次切換與重新載入。 |
| FAIL | 原生 Windows OpenNext 建置 | 先遇到帶 `#` 的暫存路徑造成 `ERR_UNSUPPORTED_DIR_IMPORT`，調整後原生 Windows 流程仍未產出 Worker。以 WSL 完成同一專案的建置。 |
| PASS | WSL `npm run build:worker`、`wrangler deploy --dry-run` | OpenNext 1.20.18、Wrangler 4.168.0。Next.js 含型別檢查及全部核心路由。修正版上傳成品 gzip 1,464.52 KiB，47 份靜態資產。 |
| PASS | WSL `node scripts/worker-acceptance.mjs` | 以原生 workerd、D1 local、實際 Worker 路由驗證。未認證首頁與存在的 JS 回傳 401，已認證資產回傳 200，跨標案 PDF 回傳 404，並行送件回傳 200 與 409。Word 檔頭、CSV 意見、PDF 與版本持久化均通過。重啟後 V1、V2 PDF 與原位元組相同。 |
| PASS | 遠端資源、方案及 Secrets 查核 | `whoami` 確認 Workers／D1 寫入權限。建立同名新 Worker 和獨立 D1。帳務 API 在發布前後均無付費訂閱，既有 Worker `falling-rain-9a66` 的修改時間相符。入口、密碼及工作階段密鑰共三項為 Cloudflare `secret_text`。 |
| FAIL → PASS | 雲端正式提送的並行寫入 | 初次 Edge 實測，自動儲存差異說明與正式提送同時改寫 D1，提送回傳 409。修正後提交函式遇到 D1 修訂號衝突會重新讀取並複驗守門與鎖定條件，重跑遠端端對端流程通過。 |
| PASS | 正式 HTTPS、授權及預覽隔離 | 未提供憑證或輸入錯誤憑證的頁面拒絕存取，未登入的 API 與正式靜態程式受保護，正確憑證可操作。廠商裁決與機關 Demo 重置回傳 403，廠商嘗試指定機關角色仍只取得一個授權標案，跨標案 PDF 回傳 404。預覽網址已停用，帶與不帶正確憑證均回傳 404。 |
| PASS | 雲端核心流程與持久化 | Edge 完成契約確認匯入、雙窗定位、人工採納與駁回、Word／CSV、退件、V2 上傳、紅燈守門、正式鎖定與重載。V1/V2 PDF 逐位元組一致。Cloudflare D1 查回已提交 V2 與 3 筆差異，驗收後備妥回復點並還原種子，修訂 26 再測存取通過。 |
| PASS | 上線驗收腳本本機回歸 | 用已驗收的 Next.js 成品與 Edge 實測。新增實際靜態資產未登入拒絕、錯誤憑證拒絕、Word 壓縮檔頭、CSV 意見與 V1/V2 PDF 逐位元組比對。 |
| BLOCKED | 真實 Gemini 請求 | 缺可供本次測試使用的核准 Gemini 憑證及外送授權。 |
| UNVERIFIED | 正式資料及營運 | 未查閱公務文件、既有 Google Sheets／Drive 資料或雲端存取設定。正式去識別化、OCR 指標、真實模型判斷與頁碼品質、全量資安驗證、正式多人權限及雲端免費方案的實測 CPU／流量待完成。 |

## 需求追溯矩陣

| 需求 | 對應 Gherkin 情境及實際檢查 | 結果 |
|---|---|---|
| AUTH-01 | 廠商只能存取其授權標案、權限與角色邊界。未登入、偽造工作階段、兩個廠商、兩個機關角色、資源存取及裁決測試；另驗證 Worker 靜態資產。 | Demo PASS |
| AUTH-02 | 敏感資訊及秘密檢查、安全及錯誤處理。跨站寫入拒絕、正式 Google 設定時禁止使用、重置預設停用。 | Demo PASS |
| PDF-01 | PDF上傳及解析安全、資料寫入與讀回驗證。偽裝檔、主動動作、無效頁碼、有效 PDF 上傳及逐位元組讀回。 | Demo PASS；正式進階 PDF 檢測與 OCR UNVERIFIED |
| AI-01 | Gemini AI 審查證據可靠性、RED YELLOW GREEN 分級一致性、AI JSON 輸出格式。Gemini 失敗無預設結果，錯誤型別、未知條款及越界頁碼交人工。 | 外部服務界線 PASS；線上模型 BLOCKED |
| FLOW-01 | RED 未處理項目阻擋正式提送、RED 說明填寫與守門條件、正式送件後鎖定。空白及短說明均為 422，鎖定後拒絕修改。 | Demo PASS |
| FLOW-02 | 工程司裁決紀錄、匯出正式審查意見。驗證人工採納、駁回、新增及讀回，匯出只包含人工確認意見，瀏覽器下載 Word。 | Demo PASS |
| FLOW-03 | 前次意見逐條追蹤、偵測退件範圍以外的未授權更動。固定合成 V2 面板及版次唯讀；真實程式用外部邊界替身檢查逐條結果。 | Demo PASS；實際 Gemini 差異品質 BLOCKED |
| DEP-01 | 部署與可重現驗收。OpenNext、workerd、遠端 D1 migration、Cloudflare 部署版本、HTTPS 核心流程、存取管制、預覽關閉及 D1 回復點。 | 本機與遠端 Demo PASS |
| FUT-01、FUT-02 | 正式應用的去識別化、多人權限、完整稽核、備份還原、規範版本與生效、排行榜、歷史知識庫及 RAG。 | UNVERIFIED，仍待實作及驗收 |

## 可查驗證據

- [正式 HTTPS 瀏覽器日誌](release-evidence/cloudflare-browser.txt)、[雲端雙視窗畫面](release-evidence/dual-review.png)、[雲端 V2 差異畫面](release-evidence/version-comparison.png)
- [遠端 D1 V2 及差異讀回](release-evidence/cloudflare-d1-verified.json)、[正式版本與預覽拒絕紀錄](release-evidence/cloudflare-final-receipt.json)、[還原種子後的入口驗收](release-evidence/cloudflare-access.txt)、[正式 API 權限](release-evidence/cloudflare-api-auth-final.json)

- [正式路由整合測試](highway-ai-review/src/lib/__tests__/acceptance.http.test.ts)、[瀏覽器驗收腳本](highway-ai-review/scripts/browser-acceptance.mjs)、[Worker 驗收腳本](highway-ai-review/scripts/worker-acceptance.mjs)

已部署版本的 [workerd 證據](release-evidence/workerd.txt) 與 [dry-run 摘要](release-evidence/worker-dry-run.txt) 隨封存保留。完整建置輸出與覆蓋率明細可在原工作區的本機驗收目錄查閱。

原始驗收規格中的實際公務 PDF、真實日期及契約條款核對須在取得資料授權後另行執行。AI 意見由人員核對，展示系統的裁決只記錄 Demo 操作。

## v0.2.0 真實 Gemini 預審基準

2026 年 11 月 25 日接續既有 `gemini-20261125-2302` 執行紀錄。Windows DPAPI 金鑰解密及 Google `models.get` 通過，確認 `gemini-3.5-flash-lite` 支援 `generateContent`。現行免費限制為 15 RPM、250,000 輸入 TPM、500 RPD。外送範圍為使用者已授權的封存合成資料。本輪使用既有擷取及評分腳本。逐筆結果、失敗原因及後續改善方向見 [Gemini 基準測試報告](docs/ai-review-validation/gemini-pilot-report.md)。

2026 年 11 月 26 日單筆探測成功，完整取得 21 輪回應並核對 34 份原始回應 SHA-256（含歷次失敗證據）。暫定檢出率及條款引用皆 24／24。實體頁碼 15／18 未達原提案門檻，Ground Truth 仍待真人審查。Demo 首頁唯讀驗證回傳 HTTP 401 與 Basic 驗證要求。該日未變更雲端部署或展示資料。 [Gemini 基準測試報告](docs/ai-review-validation/gemini-pilot-report.md)

### Baseline V1 與獨立實體頁碼語料

| 驗收 | 結果 | 證據 |
|---|---|---|
| EVAL-11、B14 封存 | PASS | 21 輪有效、35 筆歷次請求、34 份原始回應的 SHA-256 相符。ZIP 重新開啟核對所有 168 個成員與內部清單。 |
| EVAL-12、EVAL-13 獨立語料 | PASS | 5 份送審 PDF、1 份契約、18 頁。逐頁檢查印刷及 PDF 中繼資料頁標，7 筆原文查詢符合答案，含重複引文及找不到引文。 |
| EVAL-02 人工覆核 | UNVERIFIED | 覆核 ZIP 的 10 檔與來源雜湊相符。八項標準答案與計分規則待審查者裁定。 |
| B15～B18 新定位及模型對照 | UNVERIFIED | 正式索引尚未實作，獨立資料集尚未外送或執行模型前後比較。 |

[頁碼定位設計](docs/ai-review-validation/page-index-design.md) · [離線驗收紀錄](docs/ai-review-validation/local-test-report.md)

## 第三階段 Antigravity 修復驗收（2026-11-26）

| 驗收 | 結果 | 說明 |
|---|---|---|
| TS 型別檢查 | PASS | `submitted_at` possibly-undefined 守衛補正，`npx tsc --noEmit` 零錯誤。 |
| 工程司 UI 區分三態 | PASS | `whole-document`（全件缺漏）與 `unresolved`（無法定位）各有專屬文案，左欄顯示說明文字亦不同，解決 Gherkin #10、#11、#28 的核心 FAIL。 |
| 第三階段一般案件閉環 | PASS | `version-pair-v1` 語料完整執行：契約匯入（preview→confirm）、V1 預檢（Gemini 替身）、人工採納 RED/REJECT GREEN、CSV+Word 匯出、退件、V2 預檢、4 次模型呼叫上限內完成跨版差異（FIXED/UNFIXED/UNAUTHORIZED_EDIT/LAYOUT_CHANGED，重複純版面挪移正確去除）。 |
| 全套測試 | PASS | 125/125 通過，10 個測試檔案（acceptance.http、ai-fallback、gemini-evaluation、review-evaluation 及其他）。 |

[Gherkin 發布判定](docs/gherkin-release-readiness.md) · [第三階段一般案件測試](highway-ai-review/src/lib/__tests__/acceptance.http.test.ts)

2026 年 11 月 26 日，使用同一免費 `gemini-3.5-flash-lite` 專案，以五份獨立合成 PDF 各執行三輪原版輸入及新索引輸入，共 30 項真實請求。原版 Baseline V1 封存與原始 21 輪紀錄保留。以下採暫定答案，正式效能驗收待人工核定。

| 指標 | 原版 PDF 輸入 | 新索引輸入 |
|---|---:|---:|
| 缺失檢出率 | 12／15（80.0%） | 15／15（100%） |
| 精確率 | 12／14（85.7%） | 15／15（100%） |
| 條款正確率 | 12／12 | 15／15 |
| 已找到缺失的實體頁正確率 | 9／9 | 12／12 |
| 對全部應定位缺失的正確定位覆蓋 | 9／12（75.0%） | 12／12（100%） |
| 首輪整批實測的全件缺漏標記 | 3／3 | 1／3 |
| 回應 P50／P95 | 6.227／7.322 秒 | 5.349／7.020 秒 |

原版三輪皆漏掉乙區重新編號的排水構件抽驗缺失，另有兩次誤指甲區。索引輸入三輪均以原文定位乙區實體第 3 頁。索引組兩次以附件目錄頁佐證全件未附附件。修正後由程式檢查核准條款的附件名稱是否遍查未命中，保留目錄原引文並將全件缺漏交回人工。三筆已存真實回應離線重播均標示為全件缺漏，扭矩問題仍定位實體第 3 頁。上表為原實測口徑，重播不混入真實請求統計。比較證據位於 `.test-runs/page-index-compare-CJeMtK/`，含 `score.json`、逐案原始回應與 `validator-replay.json`。

| 驗收 | 結果 | 證據 |
|---|---|---|
| 行動瀏覽器與真實 Gemini | PASS（本機） | Pixel 7 模擬瀏覽器上傳核准合成 PDF，取得真實模型，立柱間距警示定位實體第 2 頁。保留已完成模型請求及同一案件，續跑送件、原檔比對、人工採納、CSV 與 Word 匯出。修正手機導覽、上傳後切換與驗收續跑處理。實體裝置尚未驗證。 |
| 型別、API 與預算邊界 | PASS | `npm run test:types` 和 `npm run test:unit` 通過，共 120 項。涵蓋合成檔拒絕、誤引待確認、額度、503、429、逾時、原檔保存及遷移前資料相容。 |
| OpenNext 與 Wrangler dry-run | PASS | WSL 隔離目錄 `/home/eric2/highway-phase2.QreXuesg`，OpenNext 1.20.18、Wrangler 4.168.0。gzip 1,454.24 KiB，47 個資產。生成索引的 `unpdf` 需 Node 24，僅在開發時使用；已生成索引的 WSL Node 22 打包成功。 |
| 本機 workerd 與 D1 | PASS | 現有 Worker 驗收涵蓋入口、靜態資源、跨標案、送件並行、Word／CSV 及 V1/V2。重啟後核對資料與兩版 PDF 位元組。本機 Worker 該項驗收保持 Gemini 關閉；真實模型在獨立比較工具及本機 Next.js 行動瀏覽器流程測得。 |
| 人工標準答案 | UNVERIFIED | Baseline V1 人工覆核包已包含八項暫定答案與評分規則。獨立集及兩組比較亦保留草案狀態。 |
| 正式雲端公開切換 | 待授權 | 新案未部署，從未在現有 Demo 注入 Gemini 金鑰。發佈、Secrets 與回復步驟見提案。 |

[第二階段雲端部署提案](docs/phase2-cloud-plan.md) · [人工覆核包](docs/ai-review-validation/artifacts/Baseline-V1-人工覆核包.zip)
[線上測試版獨立驗收紀錄](docs/線上測試版驗收.md)

[真實中文 PDF、8.6 MiB 傳輸及 Workers AI 修正證據](docs/線上測試版PDF修正驗收.md)

[正式線上瀏覽器驗收：公開完整章節、9.65 MiB 報告、人工覆核與 V2](docs/線上測試版工作坊驗收.md)

## 2026 年 12 月 10 日空白展示與多文件

候選 Workerd 與實際 Workers AI 全流程通過，133 項 Vitest 通過。Cloudflare 實測中，空白案通過建檔、兩份文件擷取、隔離及 D1 缺失定位，修正草稿仍待人工確認。既有合成案另通過 V1／V2、PDF 及 Word 回歸。

[驗收、操作及回復紀錄](docs/空白展示及多文件驗收.md)

## 2026 年 12 月 10 日待人工確認提送修正

154f4cc1 同一合成案件的原檔核對、待確認提送、Word、退回修正、V2 重送及發布後回讀均通過。新一輪真實預審維持黃燈，已由人工查核原文。

[154f4cc1 驗收、截圖與回復](docs/154f4cc1-待確認提送修正.md)

## 2026 年 12 月 10 日獨立測試站網頁登入

獨立測試站網頁登入候選及發布後 Edge 驗收通過，138 項本機回歸通過。

[測試證據及回復方式](docs/獨立測試站網頁登入.md)

## 2026 年 12 月 11 日公開工作坊展示

公開工作坊站的 Edge 端到端通過，包含真實 Workers AI、V1、Word、退回及 V2。141 項本機回歸通過。

[正式驗收與部署](docs/工作坊免登入展示.md)
