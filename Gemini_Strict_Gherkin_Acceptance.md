# Gemini 嚴格驗收測試規格（Gherkin）
# 專案：交通部高速公路局「廠商送審文件 AI 預審系統」
# 原則：所有驗收結果須有可重現的證據；不得猜測、不得只回報「正常」。

## Demo 可執行驗收

下列補充情境對應暫定需求編號。直接呼叫正式路由的測試、瀏覽器驗收及 Worker 驗收證據收錄於 [test-report.md](test-report.md)。

@AUTH-01 @AUTH-02
Scenario: 受限展示登入與資源隔離
  Given 使用合成資料且設定 Demo 入口憑證
  When 訪客未經認證，或登入後操作他案資源
  Then 入口拒絕未認證請求，資料 API 拒絕他案操作
  And 僅開啟隔離重置時允許授權 Demo 角色重置

@PDF-01 @AI-01 @FLOW-01
Scenario: Gemini 失敗時保存原檔並阻擋提送
  Given 廠商上傳獲准的合成 PDF 而 Gemini 呼叫失敗
  When 廠商重新讀取草稿並嘗試正式提送
  Then 原始 PDF 可逐位元組讀回
  And 顯示預檢待確認，不產生預設意見或 OCR 百分比
  And 送件 API 拒絕此草稿

@FLOW-02 @FLOW-03 @DEP-01
Scenario: 固定合成範本完成退件重送且重啟後可查歷史
  Given 機關完成合成 V1 裁決並退件
  When 廠商明確選用固定 Demo V2 範本、填妥差異說明並提送
  Then 兩版鎖定，展示差異清楚標示為 Demo
  And 重啟本機 Worker 後仍可讀取兩版原檔與差異紀錄

Feature: 文件與專案資料全面審核
  Background:
    Given Gemini 已取得專案檔案、程式碼、設定檔、文件、PDF及圖片素材的讀取權
    And Gemini 必須先建立檔案清單及檢查紀錄
    And 所有判定須附檔名、頁碼或位置、證據摘錄及判定理由
    And 若無法讀取或驗證，結果必須標示 "UNVERIFIED"，不得標示 PASS

  Scenario: 四份基礎規格逐份讀取
    When Gemini 檢查專案
    Then 必須完整讀取 "1_wbs.md"
    And 必須完整讀取 "2_google_sheets.md"
    And 必須完整讀取 "3_ai_prompts.md"
    And 必須完整讀取 "4_frontend_ui_spec.md"
    And 對每份文件回報讀取狀態、主要規範、待驗證項目
    And 不得以摘要、檔名或部分內容宣稱已完整讀取

  Scenario: 契約特訂條款 PDF 可讀性與完整性
    When Gemini 審查契約基準
    Then 必須讀取 "4.特訂條款.pdf"
    And 回報 PDF 頁數、文件名稱、日期、可讀取頁數及 OCR 或抽取異常頁
    And 對涉及驗收的條文須提供原文、條款編號及 PDF 頁碼
    And 不得以一般知識、其他工程契約或猜測補足條文
    And 無法取得證據的條款判定為 UNVERIFIED

  Scenario: 規格衝突與缺漏盤點
    When Gemini 交叉比對 WBS、Sheets、AI Prompts、UI Spec、契約及程式實作
    Then 列出所有互相矛盾、欄位不一致、狀態名稱不一致、功能未實作及規格未定義事項
    And 每一項衝突須指出雙方來源位置
    And 提出修正建議並標示是否可能影響資料、契約或送審流程

Feature: 圖片與素材檢查
  Scenario: 圖片重複檢查
    Given Gemini 已列出所有專案圖片素材
    When Gemini 執行圖片重複檢查
    Then 必須對圖片檔案計算 SHA-256 或同等強度的內容雜湊
    And 檢查完全相同的檔案及不同檔名的重複檔
    And 另以感知雜湊或影像比對檢查裁切、縮放、壓縮、改尺寸或略有差異的重複圖片
    And 回報每組疑似重複圖片的檔名、路徑、雜湊或相似度及判定
    And 不得只靠檔名判斷重複
    And 不得把不同內容圖片僅因尺寸相同判定為重複

  Scenario: 圖片引用與遺失檢查
    When Gemini 比對程式、HTML、Markdown、UI與素材檔
    Then 回報未被引用的孤兒圖片
    And 回報程式引用但不存在的圖片
    And 回報無法載入、破損、格式不支援或尺寸異常的圖片
    And 回報圖片是否可能包含機敏資訊、個資、帳號、金鑰或不適合公開展示的內容

Feature: 日期與版本時效檢查
  Scenario: 日期一致性檢查
    Given Gemini 可取得系統日期、檔案時間、文件日期、資料內日期及版本資訊
    When Gemini 檢查所有文件與資料
    Then 檢查日期格式、時區、日期順序及合理性
    And 檢查契約日期、修訂日期、上傳日期、審查日期、送件日期及截止日期是否互相矛盾
    And 檢查是否有過期日期、過去的未完成工作、未更新年份或錯誤的日期顯示
    And 回報來源日期及判定依據
    And 不得將檔案修改時間直接當成文件內容更新日期

  Scenario: 日期與版次更新追蹤
    When Gemini 比對各版文件與版本紀錄
    Then 確認最新版是否被正確識別
    And 確認舊版是否仍被錯誤引用或展示
    And 確認版本標籤、上傳時間、提交時間及實際內容相符
    And 若無版本證據，標示 UNVERIFIED

Feature: 契約特訂條款合規性
  Scenario: 施工計畫文件逐條契約比對
    Given 已載入本標案契約特訂條款及相關規範
    And 已載入待審施工計畫或其他送審文件
    When Gemini 執行契約條文比對
    Then 必須逐項找出契約要求、文件對應內容及符合性
    And 必須引用契約條款編號、契約PDF頁碼、文件頁碼及可核驗原文
    And 契約要求但文件缺漏者判為缺漏，不得視為符合
    And 數值、單位、容許值、頻率、期限、材料規格及工法必須逐一比對
    And 文字相似不得視為合規證據
    And 不得將契約未明訂的要求冒稱為契約要求
    And 適用性不明時須標示需工程司確認

  Scenario: 契約條文數值與單位精確比對
    When Gemini 比對所有數字、日期、數量、單位、頻率及比例
    Then 必須檢查數值是否一致及單位是否相同或可合法換算
    And 換算須列出換算方法
    And 不得忽略小數、上下限、條件句、例外或分區適用條件
    And 對工期、保固、混凝土強度、鋼筋、檢驗頻率、交通維持、職安及施工限制等內容提高檢查優先級
    And 所有錯誤或疑義均須附來源證據

  Scenario: 契約要求與計畫書章節映射
    When Gemini 建立契約要求清單
    Then 每項契約要求均應有對應計畫書章節或缺漏標記
    And 對整章缺漏應標記文件頁碼為 0 或採系統規定的缺漏格式
    And 對頁碼無法確定、OCR模糊或段落定位不準者標記人工確認
    And 不得編造章節、頁碼或條文編號

Feature: AI 預審結果品質
  Scenario: Gemini AI 審查證據可靠性
    When AI 產生預審結果
    Then 每一 finding 必須有風險等級、類別、說明、文件頁碼及契約依據
    And 所有引用須能在原始文件找到
    And 對找不到原文的引用判為無證據或幻覺疑慮
    And 不得將推測寫成確定事實
    And 不得省略重大不符、章節缺漏、簽章缺失、他案誤植或關鍵數值錯誤

  Scenario: RED YELLOW GREEN 分級一致性
    When Gemini 判定風險燈號
    Then RED、YELLOW、GREEN 必須遵循 Prompt 定義
    And RED 的重大違規、必要附件或簽章缺失等不可降級以避開送件阻擋
    And YELLOW 的不確定或替代工法疑義應要求人工確認
    And GREEN 必須有實質證據支持而非僅因未發現問題
    And 分級結果與描述內容不得矛盾

  Scenario: AI JSON 輸出格式
    When Gemini 回傳預審或版本比對結果
    Then 輸出必須符合指定 JSON schema
    And 必須檢查必要欄位、型別、枚舉值、空值及特殊字元
    And JSON 不得包含額外 Markdown、前後解說或非法格式
    And schema 驗證失敗不得寫入正式資料

Feature: 廠商與機關資料隔離
  Scenario: 廠商只能存取其授權標案
    Given 兩個以上不同 project_id 及廠商帳號
    When 廠商登入、查詢、上傳、修改、下載、刪除或呼叫 API
    Then 廠商只能讀取及操作被授權 project_id 的案件
    And 必須在後端驗證權限而非只依靠前端隱藏
    And 嘗試猜測 URL、ID、API payload 或直接呼叫端點不得跨標案存取
    And 跨標案操作必須拒絕並留下安全稽核紀錄

  Scenario: 權限與角色邊界
    When 廠商嘗試存取工程司功能
    Then 不得上傳或修改契約標準答案
    And 不得裁決 AI finding、核定案件或退件
    And 不得查看其他廠商文件、帳號或審查意見
    When 工程司操作案件
    Then 工程司只能存取其權限範圍內案件
    And 所有權限判定須由可信任後端執行

Feature: 送件守門與版次鎖定
  Scenario: RED 未處理項目阻擋正式提送
    Given 案件存在 RED finding
    And 該 finding 未修正且廠商未填必要差異說明
    When 廠商按下正式提送
    Then 系統必須阻擋送件
    And 清楚列出阻擋 finding ID、內容及需要的處理
    And 不得僅以 UI 顯示警告但仍成功送件

  Scenario: RED 說明填寫與守門條件
    Given 案件存在 RED finding
    When 廠商填寫差異說明並嘗試送件
    Then 系統須驗證說明是否非空、非僅空白及合理長度
    And 系統不得把填寫說明等同於問題已修正或工程司已接受
    And 依既定守門規則判斷是否允許送件
    And 必須保留廠商說明及時間戳記

  Scenario: 正式送件後鎖定
    When 廠商正式提送 V1 或修正版
    Then 系統須建立正式版次、提交時間及稽核紀錄
    And 正式提交版本及其 finding、廠商說明不得由廠商修改或刪除
    And 修改必須透過新草稿／新版本流程
    And 不得覆寫既有正式版檔案

Feature: V1 V2 跨版差異與防止未授權更動
  Scenario: 前次意見逐條追蹤
    Given V1 有工程司採納的退件意見
    And 廠商已提交 V2
    When Gemini 比對 V1、V2 及退件意見
    Then 每一項前版意見均須有追蹤結果
    And 結果只能使用 FIXED、UNFIXED、UNAUTHORIZED_EDIT、LAYOUT_CHANGED 等指定狀態
    And FIXED 必須有新版證據
    And UNFIXED 必須指出尚未完成的內容
    And LAYOUT_CHANGED 必須說明無法定位的原因並交由人工確認

  Scenario: 偵測退件範圍以外的未授權修改
    Given V1 與 V2 文件可供全文比對
    When Gemini 比對兩版本內容
    Then 必須檢查退件意見以外的實質修改
    And 特別檢查工期、施工方法、材料規格、檢驗頻率、品質、安全、交通維持、工程數量及契約承諾
    And 每項疑似未授權修改須提供 V1/V2 頁碼、差異內容及風險
    And 不得把純排版變更直接判定為未授權修改
    And 不得因頁碼改變漏掉內容比對

Feature: 審查紀錄、匯出與稽核
  Scenario: 工程司裁決紀錄
    When 工程司採納、駁回或新增人工意見
    Then 必須保存裁決者、時間、finding、裁決及評語
    And 自動存檔失敗時須明確告警且不得假裝已保存
    And 儲存完成後重新載入仍須存在

  Scenario: 匯出正式審查意見
    When 工程司匯出 Word 或 CSV
    Then 文件須包含正確標案名稱、文件名稱、版次、廠商、意見、契約依據及頁碼
    And 匯出格式、欄位、編碼及文字內容須可正常開啟
    And 匯出內容須與系統正式裁決紀錄一致
    And 不得將未裁決 AI 意見冒充正式工程司意見
    And 不得漏列或重複列印意見

Feature: 資料表完整性與一致性
  Scenario: Google Sheets 欄位及資料結構
    When Gemini 檢查資料表與程式讀寫
    Then 六個工作表及欄位應符合 "2_google_sheets.md"
    And 主鍵及外鍵關聯應有效
    And project_id、submission_id、version_id、finding_id、clause_id 不得錯配
    And enum 值須符合規格
    And 必須檢查重複 ID、孤兒紀錄、空值、型別錯誤及欄位錯位

  Scenario: 資料寫入與讀回驗證
    When 系統新增、更新或匯入資料
    Then 應驗證寫入結果並重新讀取確認
    And 發生部分失敗須提供錯誤資訊及回復策略
    And 不得回報成功但資料實際未寫入
    And 不得無故破壞或覆寫既有資料

Feature: 檔案、OCR與安全性
  Scenario: PDF上傳及解析安全
    When 使用者上傳 PDF
    Then 系統須驗證檔案型別、大小、內容及安全性
    And 拒絕偽裝副檔名、破損檔、非預期格式或危險檔案
    And OCR信心度低於規格門檻時須警示並要求人工檢查
    And OCR失誤不得被當作文件不存在的確定證據

  Scenario: 敏感資訊及秘密檢查
    When Gemini 掃描程式碼、設定檔、文件及部署設定
    Then 檢查 API key、密碼、token、私鑰、個資及不必要的敏感資訊
    And 不得在報告中完整暴露秘密值
    And 提供檔案位置、風險類型及修復建議
    And 檢查公開分享設定及 Google Drive/Sheets 權限是否過度開放

  Scenario: 安全及錯誤處理
    When 系統遭遇未授權請求、API失敗、逾時、資料錯誤或模型輸出錯誤
    Then 系統不得洩露秘密、內部堆疊、其他標案資料或敏感資訊
    And 錯誤應可追蹤並安全復原
    And 關鍵操作須有稽核紀錄

Feature: UI與使用體驗驗收
  Scenario: UI符合前端規格
    When Gemini 比對前端畫面與 "4_frontend_ui_spec.md"
    Then 檢查五大核心頁面、導覽、標籤、狀態、按鈕、欄位及燈號
    And 檢查三欄 PDF 對照、頁碼同步、缺漏段落提示及 V2 差異面板
    And 檢查桌面尺寸及窄螢幕折疊或響應式行為
    And 不得以靜態畫面存在宣稱互動已實作

  Scenario: UI互動與狀態同步
    When Gemini 測試所有按鈕、表單、篩選、頁碼控制、角色切換及上傳
    Then 每個操作須有正確結果及錯誤處理
    And UI狀態須與資料庫/API狀態一致
    And 載入中、空狀態、錯誤、成功、唯讀及權限拒絕狀態須合理呈現

Feature: 部署與可重現驗收
  Scenario: 部署設定與建置
    When Gemini 檢查部署設定及執行可行的建置測試
    Then 檢查依賴、環境變數、建置、路由及API設定
    And 不得把本機成功宣稱為正式部署成功
    And 若無法連線或執行部署，須明確標示未驗證

  Scenario: Demo重置功能
    When 操作者執行重置 Demo 資料
    Then 重置範圍須明確列示並限定 Demo 資料
    And 不得清除正式契約、正式送審紀錄或其他專案資料
    And 重置前須有確認機制及必要的復原／備份措施

Feature: 最終報告
  Scenario: 嚴格驗收報告
    When Gemini 完成檢查
    Then 產出 PASS、FAIL、BLOCKED、UNVERIFIED 四種狀態
    And 每項結果須附證據、檔案位置、頁碼或程式位置
    And FAIL項目須有嚴重度 Critical、High、Medium、Low
    And 提供修復建議、可能影響及建議重測案例
    And 將契約不符合、跨標案資料外洩、正式版本被覆寫、無證據的 AI 判斷及送件守門失效列為 Critical
    And 不得以平均分數、總體良好或未發現問題掩蓋任何 Critical 或 High
    And 檢查範圍之外及無法驗證項目須明確列出
