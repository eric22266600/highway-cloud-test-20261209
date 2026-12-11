Feature: 可重現的 AI 文件審查品質評估

  @B01 @EVAL-01 @EVAL-02
  Scenario: 可確認合成 PDF 與標準答案的一致性
    Given 有合成契約、送審 PDF 及逐案標準答案
    When 核對檔案 SHA-256、實際頁數、條款及缺失識別碼
    Then 全部樣本通過一致性檢查
    And 報告保留標準答案的真人覆核狀態

  @B02 @EVAL-03 @EVAL-04
  Scenario: 缺失檢出與證據正確性分別計分
    Given 同一缺失的預測內容吻合但引用錯誤
    When 計分工具配對缺失
    Then 該項算一次檢出且引用錯誤
    And 實體頁碼錯誤不影響是否檢出

  @B03 @EVAL-03
  Scenario: 重複與無缺失文件的警示計為錯報
    Given 同一缺失被報兩次且乾淨文件產生警示
    When 逐案計分
    Then 兩筆額外警示各計為 FP

  @B04 @EVAL-03 @EVAL-05
  Scenario: 失敗與未執行不得美化檢出率
    Given 有缺失樣本失敗或沒有提交結果
    When 匯出整批報告
    Then 其預期缺失列為 FN
    And 未執行不列入耗時樣本

  @B05 @EVAL-04
  Scenario: 頁碼定位與整份缺漏分開計分
    Given PDF 實體第 2 頁印有第 1 頁且另一項是整份缺漏
    When 預測引用印刷第 1 頁及整份缺漏頁碼 0
    Then 前一項定位錯誤且後一項整份缺漏標記正確

  @B06 @EVAL-05
  Scenario: 耗時報告顯示樣本數及失敗耗時
    Given 有成功、失敗、未執行及未記錄耗時的資料
    When 生成時間統計
    Then 報告分開呈現成功及失敗的 P50、P95
    And 空分母或無樣本保留為空值

  @B07 @EVAL-02 @EVAL-06 @EVAL-07
  Scenario: 離線資料不冒充模型品質
    Given 輸入為離線測試向量且標準答案待真人覆核
    When 以本機計分指令生成報告
    Then 報告標示未呼叫模型且離線分數僅驗證計分工具

  @B08 @EVAL-06 @EVAL-07
  Scenario: 缺乏來源或格式無效的資料被拒絕
    Given 一份宣稱為模型擷取結果但缺乏必要來源的資料
    When 執行本機匯入
    Then 工具拒絕並以非零狀態結束

  @B09 @EVAL-08
  Scenario: 驗證需有足額免費專案並鎖定合成檔案
    Given 有七份已封存合成 PDF 及獨立、未連結帳單的免費 Gemini 專案
    When 操作者輸入專案當日剩餘配額且執行擷取
    Then 配額不足或 PDF 雜湊不符時不得發送請求
    And 通過前置檢查後每案分三輪獨立請求

  @B10 @EVAL-08 @EVAL-09
  Scenario: 保留原始模型回應及停止條件
    When Gemini 回傳原始 JSON 或 HTTP 錯誤
    Then 保留可核對的回應雜湊、模型版本、用量及耗時
    And HTTP 或網路錯誤停止後續請求且不得重試

  @B11 @EVAL-09
  Scenario: 人工映射及逐輪統計
    Given 三輪原始回應及一份逐筆人工映射
    When 查核來源並計分
    Then 正確合併各輪的分子分母與耗時樣本並列出缺失跨次檢出情形
    And 缺少映射須拒絕或原始回應變更須拒絕

  @B12 @EVAL-09
  Scenario: 保留錯誤條款頁碼並標明答案狀態
    Given Gemini 引用不存在的條款或送審 PDF 範圍外頁碼
    When 保留原始輸出並比對答案
    Then 條款和頁碼列入異常清單且不得代入其他值
    And 未由真人確認的答案及其結果標示為探索性

  @B13 @EVAL-10
  Scenario: 免費日配額不足時分批執行
    Given 21 筆請求及當日 2 次可用免費額度
    When 執行首批並以同一配額查核時間再次啟動
    Then 首批最多發送 2 次並保存回應，再次啟動時發送 0 次
    When 以同一專案及模型提供更新的免費配額
    Then 只續跑尚未嘗試的請求且保留既有回應

  @B14 @EVAL-11
  Scenario: 封存 Baseline V1 並保持原始紀錄
    Given 21 輪有效審查、歷次請求、凍結 Prompt、語料及暫定答案
    When 建立 Baseline V1 封存件
    Then 逐筆核對原始回應與封存成員的 SHA-256
    And 人工覆核與後續比較結果須新增版本及檔案

  @B15 @EVAL-12
  Scenario: 封面與羅馬數字頁標使用實體順序定位
    Given PDF 有無頁碼封面或羅馬數字前置頁
    When 用逐頁證據核對模型的錨點
    Then 回傳從第一張起算的實體頁碼

  @B16 @EVAL-12
  Scenario: 重新編號與全件無頁碼
    Given 不同段落重複印刷第 1 頁且另一文件全件無頁碼
    When 精確證據僅對應一張實體頁
    Then 兩份文件均以證據對應的實體索引返回

  @B17 @EVAL-13
  Scenario: 多頁相同引文及過期版次無法定位
    Given 兩個實體頁有相同引文或錨點來自其他文件版次
    When 其餘證據無法確認唯一來源
    Then 回報待人工定位並保留證據
    And 不填入全件缺漏的頁碼 0

  @B18 @EVAL-14
  Scenario: 配對比較頁碼索引修正
    Given 已封存的獨立測試集及兩組可重現設定
    When 分別量測兩組的相同文件與輪次
    Then 比較缺失和引用品質及成功失敗分開的 P50 與 P95
    And 分別保存原始模型頁碼、程式定位結果與對照證據

  @B19 @AI-02 @AI-03
  Scenario: 只外送封存合成資料並檢查原文
    Given 使用者上傳 PDF 且勾選同意
    When 已核准 PDF 的雜湊、頁數及人工確認條款相符
    Then 只送出索引文字及核准條文
    And 驗證引文後保存實體頁及原始引用
    When 上傳檔案或條文不符封存資料
    Then 保存原檔並標示待確認，無外部請求

  @B20 @AI-04
  Scenario: 免費額度、逾時與暫時失敗
    Given 已啟用免費專案金鑰
    When Gemini 回傳 503
    Then 另扣一次額度後至多重試一次
    When 額度耗盡、逾時或收到 429
    Then 停止外送並保留待確認的原檔及版次

  @B21 @AI-05 @DEP-02
  Scenario: 手機流程與部署界線
    Given 獨立本機資料和手機瀏覽器
    When 廠商上傳合成 PDF 並提送，機關核對實體頁後採納並匯出
    Then 原文、版次、來源與人工審查可查閱
    And 正式展示網址需另行確認後才可更新
