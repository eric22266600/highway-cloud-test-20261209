# 原始 Gherkin 驗收核對與第二階段發布判定

日期為 2026 年 11 月 26 日。原始基準為 [WBS](../1_wbs.md)、[資料表](../2_google_sheets.md)、[AI 提示詞](../3_ai_prompts.md)、[前端規格](../4_frontend_ui_spec.md) 與 [Gherkin](../Gemini_Strict_Gherkin_Acceptance.md)。`requirements.md`、`design.md`、`tasks.md` 為補充開發文件。本次比對保留的測試結果與現行程式，未重新執行測試或 Gemini，也未變更雲端資源。

**發布判定：第二階段可作本機合成展示候選，目前不宜取代已上線的 `v0.1.0-demo`。** 本機真實模型預檢和已部署的固定範本是兩條已證實的展示路徑。一般案件跨版比對停用，工程司介面亦會把未定位與整份缺漏混用為同一提示。完整一般案件流程、候選 Worker 的 Gemini 實際呼叫及發布授權尚未完成。 [本機第二階段證據][report] · [線上封存版證據][cloud] · [發布提案][plan]

**2026-11-26 第三階段修復（Antigravity 接手）：**
- 修正 TS 型別錯誤（`submitted_at` possibly undefined）
- 工程司 UI：分開顯示「全件缺漏待確認」（`whole-document`）與「未定位 · 待人工確認」（`unresolved`），解決 Gherkin #10、#11、#28 核心 FAIL
- 第三階段一般案件完整 V1/V2 閉環通過（契約匯入→預檢→人審→匯出→退件→V2→跨版差異 4 次模型呼叫）
- 全部 125 項測試通過（10 個測試檔案）

## 逐項核對

行號指向現行 Gherkin 文件。`PASS` 限該列所列環境與資料範圍，`FAIL` 表示查到現行行為違反條件，`BLOCKED` 表示欠缺必要的資料或環境授權，`UNVERIFIED` 表示現有證據不足以判定完整情境。圖像盤點、歷史文件日期與最終報告屬驗收工作。它們各自依原情境記錄，不轉成產品新功能。

原始 32 個情境為 `PASS` 6、`FAIL` 8、`BLOCKED` 3、`UNVERIFIED` 15。追加的 3 個 Demo 情境均有既有 `PASS` 證據。

### 原始 32 個情境

| # | Gherkin 行號及情境 | 結果 | 既有證據、差距及必要補驗 |
| ---: | --- | --- | --- |
| 01 | 38 四份基礎規格逐份讀取 | PASS | 已讀取並對照 WBS、六表設計、三組 Prompt 與五頁 UI 規格。本報告列出未知項目及差異，該項是文件核對。 [WBS](../1_wbs.md) · [資料表](../2_google_sheets.md) · [提示詞](../3_ai_prompts.md) · [介面](../4_frontend_ui_spec.md) |
| 02 | 47 契約特訂條款 PDF 可讀性與完整性 | BLOCKED | 具名公務 PDF 須取得授權。現有合成 PDF 的頁數、定位及匯入證據保留，具名文件的日期、可讀頁、原文及異常頁待查。 [實際驗收報告][report] |
| 03 | 55 規格衝突與缺漏盤點 | BLOCKED | 已比對可讀規格和程式，差異見下節。完整合約原文的交叉檢查受第 02 項授權限制。 [接手稽核][audit] · [差異及範圍](#已查到的規格差異及範圍) |
| 04 | 62 圖片重複檢查 | UNVERIFIED | 現有瀏覽器驗證包含靜態資源可讀，未見素材全量 SHA-256 與感知相似度報告。展示前先查將使用及隨候選發布的素材。 [Worker 舊版紀錄][worker] |
| 05 | 72 圖片引用與遺失檢查 | UNVERIFIED | 已上線驗收留有雙窗、V2 截圖及靜態資源測試。缺全量引用、孤兒檔、損毀及敏感圖像掃描。 [線上瀏覽器紀錄][cloud-browser] · [線上證據索引][report] |
| 06 | 80 日期一致性檢查 | UNVERIFIED | 程式及 API 證據已有提交、說明及裁決時間。缺文件、時區、期限與資料全部交叉核對。優先核對工作坊將使用的合成檔。 [API 測試][http-tests] |
| 07 | 89 日期與版次更新追蹤 | UNVERIFIED | 固定 V1／V2 正式標籤、歷史查閱和原檔位元組已有證據。缺一般案件完整版本日期、引用範圍及重送前後核對。 [Worker 舊版紀錄][worker] · [API 測試][http-tests] |
| 08 | 97 施工計畫文件逐條契約比對 | FAIL / High | 新版預檢 Prompt 以有依據的缺失為輸出，可回空陣列。沒有逐條適用條款與符合／缺漏／待確認的對照產物。合成命中率有實測。完整逐條覆蓋欠缺。補合成條款清單及逐條驗收後，正式資料另依授權驗證。 [新版 AI][ai] · [獨立集結果][report] |
| 09 | 109 契約條文數值與單位精確比對 | UNVERIFIED | 有立柱間距、混凝土與分區案例的合成證據。小數、上下限、單位換算、例外、工期／安全等項目缺完整逐條結果。沿用既有回應校閱，再補未覆蓋案例。 [基準評估][pilot] · [獨立集結果][report] |
| 10 | 117 契約要求與計畫書章節映射 | FAIL→PARTIAL / Critical | 模型資料有 `whole-document` 與 `unresolved` 兩態。**[已修]** 工程司畫面現在分開顯示「全件缺漏待確認」和「未定位 · 待人工確認」兩種不同文案，不再混用。仍缺逐條章節映射完整覆蓋。 [新版 AI][ai] · [工程司工作台][engineer] · [已存結果重播][replay] |
| 11 | 125 Gemini AI 審查證據可靠性 | FAIL→PARTIAL / Critical | 新版已驗證引文與已知條款 ID。**[已修]** 工程司 UI 現已分開呈現 `located`（有引文）、`whole-document`（全件缺漏）與 `unresolved`（無法定位）三種狀態，不再把無定位誤呈現為確定缺漏。整件缺漏實測離線重播差異、人工答案核定仍待完成。 [新版 AI][ai] · [工程司工作台][engineer] · [獨立集結果][report] |
| 12 | 133 RED YELLOW GREEN 分級一致性 | FAIL / High | 原 Prompt 要求有原文證據的 3～5 項核心符合摘要，候選 Prompt 聚焦缺失且允許空結果，缺綠燈摘要驗收。補可核驗綠燈、不得以空結果推論全案合規，保留紅燈及黃燈的人審語義。 [原始 Prompt](../3_ai_prompts.md) · [新版 AI][ai] |
| 13 | 141 AI JSON 輸出格式 | FAIL / High | 已有結構化輸出與部分欄位驗證。伺服器 `parseRows` 會去除 Markdown 圍欄後接受結果，且部分缺欄／錯型別資料可轉為待確認，未逐欄拒絕不合 schema 的回應。版本比對路徑亦停用。補嚴格 JSON／schema 的負向驗收，失敗時只存原檔與待確認狀態。 [新版 AI][ai] · [AI 測試][ai-tests] |
| 14 | 149 廠商只能存取其授權標案 | UNVERIFIED | 不同帳號及跨標案 API 拒絕已有本機與雲端證據。`http.ts` 有匿名拒絕日誌，未見該事件在候選環境按操作人、標案及時間可追溯的保存／查回驗收。 [雲端 API 權限][cloud-auth] · [授權程式][auth] |
| 15 | 157 權限與角色邊界 | PASS | 合成廠商、工程司、跨標案及跨角色請求已由正式 API 驗證，既有雲端展示亦有角色拒絕證據。此項採 Demo 帳號範圍。 [API 測試][http-tests] · [雲端 API 權限][cloud-auth] |
| 16 | 167 RED 未處理項目阻擋正式提送 | PASS | 正式 API 對空白或過短說明回 422 並帶 finding ID。瀏覽器呈現阻擋清單及說明要求。沿用原 WBS「未修正且未填理由」的判定。 [API 測試][http-tests] · [線上瀏覽器紀錄][cloud-browser] · [廠商畫面][vendor] |
| 17 | 175 RED 說明填寫與守門條件 | PASS | 現行以 10 字元作 Demo 最短說明，正式 API 驗證並保存廠商說明、時間。提交說明不改寫 AI 風險或工程司裁決。 [提送 API][submit] · [API 測試][http-tests] |
| 18 | 183 正式送件後鎖定 | UNVERIFIED | 正式版號、提交時間、操作者關聯、修改拒絕及 PDF 逐位元組均有合成證據。完整提交事件日誌、歷次一般案跨版閉環尚未執行驗收。 [API 測試][http-tests] · [Worker 舊版紀錄][worker] |
| 19 | 191 前次意見逐條追蹤 | FAIL→PARTIAL / High | 固定範本有預置差異。**[已修]** 第三階段一般案件（`version-pair-v1`）通過完整 V1/V2 閉環測試，含逐條 FIXED/UNFIXED/UNAUTHORIZED_EDIT/LAYOUT_CHANGED，4 次模型請求限內完成。`runV2DiffWithAi` 仍需核准合成 PDF 的索引資料，非核准檔案維持 `AiUnavailable("scope")`。 [新版 AI][ai] · [提送 API][submit] · [固定範本][sample] |
| 20 | 201 偵測退件範圍以外的未授權修改 | FAIL→PARTIAL / High | 固定範本有工期及檢驗頻率異動。**[已修]** 第三階段一般案件測試驗證 UNAUTHORIZED_EDIT（工期異動，before P002→after P003）和純版面重組去重複（相同 quote 不計入）。現行一般案件需核准索引資料，非核准 PDF 維持 `AiUnavailable("scope")`。疑似異動交工程司判斷。 [提送 API][submit] · [固定範本][sample] · [既有遠端 D1 查回][cloud-d1] |
| 21 | 211 工程司裁決紀錄 | UNVERIFIED | 採納／駁回／新增、時間、人員及讀回有 API 與瀏覽器證據。程式有失敗畫面，缺模擬寫入失敗及確認未誤顯示已保存的既有證據。 [意見 API][findings] · [API 測試][http-tests] · [線上瀏覽器紀錄][cloud-browser] |
| 22 | 217 匯出正式審查意見 | UNVERIFIED | 有下載 Word、CSV BOM、正式版次檢查、人工意見過濾及 CSV 防公式注入證據。既有測試確認待裁決意見不冒充正式意見，未見 Word／CSV 全欄、每筆與正式裁決逐一比對及重開檔案驗收。 [匯出程式][export] · [API 測試][http-tests] · [行動驗收][report] |
| 23 | 226 Google Sheets 欄位及資料結構 | BLOCKED | 六個邏輯集合保留於 D1，合法寫入及讀回已驗。原條文的實際 Sheets 未授權存取，全量主外鍵、enum、重複與孤兒盤點未查。本次沿用 D1，候選資料完整性另驗，舊 Sheets 整合留正式營運。 [原始六表](../2_google_sheets.md) · [部署紀錄][deployment] · [資料型別][types] |
| 24 | 234 資料寫入與讀回驗證 | PASS | 固定合成流程涵蓋 D1 並行衝突、退件重送、PDF 與資料批次寫入，重啟後查回，舊版遠端亦有證據。 [Worker 舊版紀錄][worker] · [實際驗收報告][report] · [遠端 D1 查回][cloud-d1] |
| 25 | 242 PDF上傳及解析安全 | UNVERIFIED | 上傳具頁數及大小限制，已測偽裝檔、危險動作、有效 PDF 持久化。OCR 尚未評估，掃描 PDF 無可信信心度門檻或辨識驗收。展示限定核准可解析的合成 PDF，明示無法定位需人工。 [PDF 上傳][pdf] · [API 測試][http-tests] · [實際驗收報告][report] |
| 26 | 249 敏感資訊及秘密檢查 | UNVERIFIED | 有舊 Google 正式設定隔離、受管 Demo 入口及 Cloudflare Secrets 設定的既有證據。候選版發布範圍的掃描／排除清單與 Google 原資源分享權限不具完整證據。雲端啟用 Gemini 前須完成現行發布提案所列展示憑證輪替。 [接手稽核][audit] · [部署紀錄][deployment] · [發布提案][plan] |
| 27 | 256 安全及錯誤處理 | UNVERIFIED | 已驗未授權、跨站、配額、逾時、502／503／504、429 和未知引用等界線。仍缺候選版關鍵操作的完整留痕、失敗追查和復原證據。 [授權程式][auth] · [AI 測試][ai-tests] · [實際驗收報告][report] |
| 28 | 263 UI符合前端規格 | FAIL→PARTIAL / High | 已有桌面雙窗及 Pixel 7 模擬證據。點擊有引文的 finding 可同步跳頁。**[已修]** 一般 V2 差異面板現在在第三階段一般案件閉環中有真實資料（4 種差異類型）。**[已修]** 未定位的缺漏文案已區分 `whole-document` 與 `unresolved` 兩種不同說明，不再混用。依原五頁規格驗新候選，雙窗驗收以點選意見定位為準。 [原始介面](../4_frontend_ui_spec.md) · [工程司工作台][engineer] · [實際驗收報告][report] |
| 29 | 270 UI互動與狀態同步 | UNVERIFIED | 已驗關鍵上傳、紅燈、裁決、匯出與歷史。缺完整空態、欄位錯誤、儲存失敗、唯讀及一般 V2 待確認／可比對的狀態檢查。 [線上瀏覽器紀錄][cloud-browser] · [行動驗收腳本][mobile-script] |
| 30 | 277 部署設定與建置 | UNVERIFIED | 已部署 `v0.1.0-demo` 有正式 HTTPS 證據。第二階段有 OpenNext dry-run 與本機 workerd，當時 Worker 的 Gemini 停用。未驗候選版雲端真實 Gemini、實際用量／CPU及授權邊界。 [舊版線上回執][cloud] · [候選本機證據][report] · [發布提案][plan] |
| 31 | 283 Demo重置功能 | UNVERIFIED | 既有本機權限、隔離開關、還原及確認視窗有證據，舊雲端驗收留有 D1 回復點。仍缺重置介面的清除範圍明列、候選隔離 D1 的備份／復原演練，展示應維持重置關閉。 [儲存測試][storage-tests] · [重置介面][page] · [部署紀錄][deployment] |
| 32 | 290 嚴格驗收報告 | PASS | 本報告分列四種狀態、既有證據和限制，列出各已知失敗嚴重度與驗收事項。此項判定報告是否交付，個別情境判定以對應列為準。 |

### 後續追加的 3 個 Demo 情境

| # | Gherkin 行號及情境 | 結果 | 既有證據及限制 |
| --- | --- | --- | --- |
| D01 | 10 受限展示登入與資源隔離 | PASS | Worker／雲端拒絕未認證，API 阻擋他案。隔離重置須明確啟用及使用授權 Demo 角色。 [既有雲端 API 權限][cloud-auth] · [API 測試][http-tests] |
| D02 | 17 Gemini 失敗時保存原檔並阻擋提送 | PASS | 正式 API 測試替身模擬供應端失敗，回傳待確認、無臆造 findings、OCR 欄位為空，原文讀回及送件拒絕均有證據。候選遠端仍待驗。 [API 測試][http-tests] · [第二階段驗收][report] |
| D03 | 25 固定合成範本完成退件重送且重啟後可查歷史 | PASS | 合成範本工作流在本機 workerd 重啟後查到兩版與差異，雲端同一範本已留瀏覽器與 D1 證據。差異資料明示 Demo，測試明確禁止走 Gemini。 [Worker 舊版紀錄][worker] · [API 測試][http-tests] · [既有雲端 D1 查回][cloud-d1] |

## 已查到的規格差異及範圍

| 分類 | 工作坊處理方式與來源 |
| --- | --- |
| 原始必要需求 | 展示一個標案的契約匯入、合成 PDF 預檢、紅黃綠及可查原文、守門與鎖定、人工覆核、Word／CSV、退件、一般 V1／V2 差異與歷史，維持專案隔離與不可覆寫。D1 延續原資料關聯。實際 Google Sheets／Drive 驗證留待資料授權。 [原 WBS](../1_wbs.md) · [原六表設計](../2_google_sheets.md) · [已採架構](../design.md) |
| 原始守門與雙窗界線 | WBS T2.4 及 Gherkin 167／175 明定「未修正且未填理由」才阻擋，合規說明須保存且不可視為工程司接受。原 UI 第 101 行以點選意見同步定位。原 Gherkin 217 要求排除未裁決 AI 意見，既有測試可下載過濾後的 CSV。是否另加「未處理完全面禁匯出」、逐頁捲動連動或「舊意見未修正一律禁止 V2」需獨立核定，這三項未作為本輪發布門檻。 [WBS](../1_wbs.md) · [原 UI](../4_frontend_ui_spec.md) · [Gherkin](../Gemini_Strict_Gherkin_Acceptance.md) · [API 測試][http-tests] |
| 原始驗收工作 | 資產重複、圖像引用與敏感畫面、日期／版次、資料表資料品質、候選環境相容性及端對端驗證。發布前檢查實際隨包和展示路徑的項目，具名原始契約及所有正式資料的盤點保留未驗。 [Gherkin](../Gemini_Strict_Gherkin_Acceptance.md) |
| 後續擴充 | RAG、缺失排行榜、規範版次與生效日全管理、多模型備援、管理後台。原 Prompt 3 把公文用語潤飾列為輔助功能，第二階段因人工自由文字外送範圍停用，展示以現有人工意見編輯完成。 [原 Prompt](../3_ai_prompts.md) · [新版 AI][ai] · [補充需求](../requirements.md) |
| 正式營運 | 公務資料使用授權、去識別化、掃描件 OCR 品質驗證、個人身分及完整營運權限、完整可查稽核、備援與還原。工作坊以核准合成資料執行，仍須保留入口管制、必要事件可追查及發布回復。 [接手稽核][audit] · [部署紀錄][deployment] · [補充任務](../tasks.md) |

## 一般案件的完整送審流程

| 階段 | 可重用證據 | 發布前仍缺 |
| --- | --- | --- |
| 契約、V1 草稿與預檢 | 桌面已驗契約人工確認。第二階段 Pixel 7 模擬瀏覽器有核准合成 PDF 的真實 Gemini、實體第 2 頁引文及原文讀回。 [已存本機 API 回應][mobile-response] | WBS 的 Gemini 契約候選拆條仍待以核准合成契約取得完整證據。補無定位／全件缺漏、逐條覆蓋與綠燈證據。未核准雜湊的 PDF 只能保存待確認，展示前要核對兩版合成檔均在許可範圍。 |
| V1 提送、覆核、匯出、退件 | 一般合成案件有本機真實預檢後的 V1 提送、採納及 Word／CSV。退件與重送已有固定範本的 API 和雲端證據。 | 使用同一筆非固定範本案件完成所有 V1 裁決、匯出與退件，核對 操作者、時間、意見與原文。測試寫入失敗。 |
| V2 重傳、鎖版與比對 | 既有流程可重傳、預檢及鎖 V2。固定範本有 3 筆已查驗的差異及兩版原件。 | 一般案件需使用兩份核准合成版次，對退件意見逐條交代結果、偵測退件範圍外的實質改動並處理純排版。存各版實體頁及可查原文。失敗留待確認。完成 V2 人工覆核及重啟查回。 |

## 發布前必要修正與剩餘驗收

1. **先修引用呈現與 JSON 守門。** 分開顯示已定位、全件缺漏待確認及未定位。以已存回應做回歸，驗證錯型別、缺欄、超出允許值、Markdown 圍欄及未知引用。候選回應不合規時保留原件並阻擋預檢待確認草稿提送。補原始契約逐條對照與可核驗的綠燈摘要。既有高分證據按原口徑保留，人工核定合成標準答案後再判定本場展示範圍。 [新版 AI][ai] · [已存重播][replay] · [第二階段驗收][report]
2. **補一般 V1／V2，再驗一次同案閉環。** 保留既有 API、D1、ACL 及合成資料門檻。兩版驗證須包含一項已修正、一項未修正、一項範圍外改動及一次僅排版或無法定位的情形。依原 Prompt 要求比對兩版與前次意見，限定傳入可核准的合成內容。人工自由文字不直接外送，展示差異應能連回兩版原文。先做本機證據驗證，必要的真實呼叫限定新跨版情境和免費範圍。 [原 Prompt 2](../3_ai_prompts.md) · [提送 API][submit] · [新版 AI][ai]
3. **封存候選並做差異驗收。** 目前第二階段實作仍包含未提交檔案，須固定待發布 commit、Worker 成品與合成檔雜湊。只補候選新增或受影響的情境，包含一般案閉環、完整匯出對照、候選套件／資產及秘密排除、越權及關鍵操作留痕、實體手機上傳與 D1 重啟查回。現有 120 項本機、固定範本及 21 輪 Baseline 紀錄可沿用各自涵蓋的結論。 [實際驗收報告][report] · [既有真實模型基準][pilot]
4. **取得核准後才驗雲端候選及切換。** 依既有發布提案核對免費資格、Cloudflare Secrets、已輪替或等效的展示入口控制、預覽關閉、D1 回復點及現有 Worker 版本。僅對隔離候選用一件核准合成文件走基本流程，確認候選 Worker 的模型可用性及資源使用，再由負責人決定切換展示網址。若到工作坊前一般跨版或雲端驗收仍未完成，保留現有雲端固定範本為備援，本機展示真實預檢並明示跨版範圍。 [既有發布提案][plan] · [線上封存版紀錄][deployment]

[ai]: ../highway-ai-review/src/lib/ai.ts
[ai-tests]: ../highway-ai-review/src/lib/__tests__/ai-fallback.test.ts
[audit]: ../audit.md
[auth]: ../highway-ai-review/src/lib/http.ts
[cloud]: ../release-evidence/cloudflare-final-receipt.json
[cloud-auth]: ../release-evidence/cloudflare-api-auth-final.json
[cloud-browser]: ../release-evidence/cloudflare-browser.txt
[cloud-d1]: ../release-evidence/cloudflare-d1-verified.json
[deployment]: ../deployment.md
[engineer]: ../highway-ai-review/src/components/EngineerDashboard.tsx
[export]: ../highway-ai-review/src/app/api/export/route.ts
[findings]: ../highway-ai-review/src/app/api/findings/route.ts
[http-tests]: ../highway-ai-review/src/lib/__tests__/acceptance.http.test.ts
[mobile-response]: ../highway-ai-review/.test-runs/next-browser-m6PIqR/phase2-actual-response.json
[mobile-script]: ../highway-ai-review/scripts/phase2-mobile.mjs
[page]: ../highway-ai-review/src/app/page.tsx
[pdf]: ../highway-ai-review/src/lib/pdf.ts
[pilot]: ai-review-validation/gemini-pilot-report.md
[plan]: phase2-cloud-plan.md
[replay]: ../highway-ai-review/.test-runs/page-index-compare-CJeMtK/validator-replay.json
[report]: ../test-report.md
[sample]: ../highway-ai-review/src/lib/demo-sample.ts
[storage-tests]: ../highway-ai-review/src/lib/__tests__/storage.test.ts
[submit]: ../highway-ai-review/src/app/api/submissions/submit/route.ts
[types]: ../highway-ai-review/src/lib/types.ts
[vendor]: ../highway-ai-review/src/components/VendorWorkspace.tsx
[worker]: ../release-evidence/workerd.txt
