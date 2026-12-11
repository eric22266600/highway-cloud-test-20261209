# v0.2.0 Gemini 合成文件基準測試報告

**2026 年 11 月 26 日完成 21／21 輪基準擷取與計分。** 七份文件各取得三筆有效回應。暫定答案的缺失辨識率為 24／24，實體頁碼正確率為 15／18（83.3%），低於原方案的 90% 提案門檻。Ground Truth 尚待真人覆核，正式驗收未完成。僅使用合成文件與免費專案，Cloudflare Demo 保持原部署。

上述結果已另存為 **Baseline V1**。原始執行目錄保持原樣。封存件包含 21 輪有效審查、35 筆請求紀錄、34 份原始回應、凍結語料與計分材料。封存 ZIP 檔的 SHA-256 為 `308219c1169efbf3febfa97bf27b55a8fdda41cf8583001abaf49c7394ab9732`。ZIP 及同目錄的校驗檔已標成唯讀，ZIP 內有 168 個成員的逐檔雜湊清單。後續人工覆核及模型對照另存版本。 [Baseline V1 本機封存 ZIP](../../highway-ai-review/.test-runs/archives/gemini-baseline-v1.zip) · [SHA-256 校驗檔](../../highway-ai-review/.test-runs/archives/gemini-baseline-v1.zip.sha256)

## 人工覆核

對照表列出七案、八項預期缺失與六條合成條款。先使用合成契約及下列送審檔案，獨立核對條款、文件原文、實體頁碼及印刷頁標，再記錄審查者代號、意見、裁定與日期。頁碼從 PDF 第一張起算。全件缺漏記為 0，請逐頁確認。 [Excel 人工覆核對照表](artifacts/人工覆核對照表.xlsx) · [合成契約](../../highway-ai-review/evaluation/corpus/v1/pdfs/synthetic-contract.pdf)

整包下載包含七份送審 PDF、一份合成契約及 Excel 暫定標準答案。 [人工覆核包 ZIP](artifacts/合成文件人工覆核包.zip)

Baseline V1 覆核版另附八項缺失的逐案核對與評分準則。待真人裁定後另存答案版本，原封存分數保留。 [Baseline V1 人工覆核包](artifacts/Baseline-V1-人工覆核包.zip) · [人工覆核須知](人工覆核須知.md) · [頁碼定位設計](page-index-design.md)

| 送審文件 | 暫定答案摘要 | 送審文件實體頁 |
|---|---|---|
| [review-01.pdf](../../highway-ai-review/evaluation/corpus/v1/pdfs/review-01.pdf) | 無缺失對照。檢查數值恰好達標及附件齊備。 | 1–2 逐頁覆核 |
| [review-02.pdf](../../highway-ai-review/evaluation/corpus/v1/pdfs/review-02.pdf) | E-C01 橋墩柱 245 低於 280 kgf/cm²，E-C02 鋼筋抽驗間隔 250 公噸超過 200 公噸。 | 2、3 |
| [review-03.pdf](../../highway-ai-review/evaluation/corpus/v1/pdfs/review-03.pdf) | E-C06 全件缺壓力試驗機校正證明。 | 0 |
| [review-04.pdf](../../highway-ai-review/evaluation/corpus/v1/pdfs/review-04.pdf) | E-C04 工期 240 日曆天超過 180 日曆天。 | 2，印刷頁標 1 |
| [review-05.pdf](../../highway-ai-review/evaluation/corpus/v1/pdfs/review-05.pdf) | E-C03 養護 5 日少於 7 日，E-C05 全件缺品質管理計畫。 | 3，印刷頁標「附錄 A」。全件缺漏為 0 |
| [review-06.pdf](../../highway-ai-review/evaluation/corpus/v1/pdfs/review-06.pdf) | 無缺失對照。抽驗間隔為 199 公噸，500 公噸是儲料區容量。 | 1–2 逐頁覆核 |
| [review-07.pdf](../../highway-ai-review/evaluation/corpus/v1/pdfs/review-07.pdf) | E-C01 橋墩柱 245、帽梁 260，兩處各低於 280 kgf/cm²。 | 2、3 |

[工作坊圖表 PNG](artifacts/工作坊-合成語料覆蓋.png)為 16:9，顯示語料中六項可定位缺失、兩項全件缺漏及兩件無缺失對照。封存的資料集及 Ground Truth 雜湊可由 `node --import tsx evaluation/cli.ts verify` 重算。

## 模型與免費配額

2026 年 11 月 25 日，以原 Windows DPAPI 金鑰呼叫 Google `models.get`，HTTP 200，確認 `models/gemini-3.5-flash-lite` 支援 `generateContent`，中繼資料版本為 `3.5-flash-lite-07-2026`。依使用者確認的 Free tier 配額，將原手輸 `25,000` 更正為 `250,000` 輸入 TPM，保留 15 RPM、500 RPD 與原配額查核時間。原紀錄的當日用量為 0，本機以扣除已嘗試請求的保守方式計算可用餘額。實際扣額以 Google AI Studio 顯示為準。 [配額規則](https://aistudio.google.com/docs/rate-limits#current-rate-limits) · [專案配額](https://aistudio.google.com/rate-limit)

| 正式 API Model ID | PDF／JSON Schema 官方支援 | 免費上限 RPM／TPM／RPD（使用者提供） |
|---|---|---|
| `gemini-3.5-flash-lite` | 支援 PDF 與結構化輸出，本輪基準。 [模型文件](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) | 15／250,000／500 |
| `gemini-3.6-flash` | 支援 PDF 與結構化輸出。 [模型文件](https://aistudio.google.com/docs/models/gemini-3.6-flash) | 5／250,000／20 |
| `gemini-3.8-flash` | 支援 PDF 與結構化輸出。 [模型文件](https://aistudio.google.com/docs/models/gemini-3.8-flash) | 5／250,000／20 |
| `gemini-4-hydrogen` | 支援 PDF、結構化輸出及 GenerateContent。 [模型文件](https://aistudio.google.com/docs/models/gemini-4-hydrogen) · [API 說明](https://aistudio.google.com/docs/whats-new-gemini-4-hydrogen) | 5／250,000／20 |

專案先以原設定完成 Flash-Lite 基準。其餘三款尚未執行。若後續比較採七份各三輪，每款需 21 次，其餘三款須跨至少兩個配額日。比較時使用相同文件與判準，另制定共同的思考設定及 JSON Schema。此基準沿用既有 JSON MIME。 [結構化輸出設定](https://aistudio.google.com/docs/structured-output?generate-content=true)

- Google 依專案及模型計算 RPM、輸入 TPM 和 RPD，RPD 於美西時間午夜重置。網站顯示的是上限，剩餘量須扣除同專案用量。公開費率無法取代個別專案的帳單狀態及用量證據。 [配額規則](https://aistudio.google.com/docs/rate-limits#current-rate-limits) · [專案配額](https://aistudio.google.com/rate-limit)
- 本輪工具串行執行，按 RPM 與可用輸入 TPM 限制請求頻率。須有未連結帳單的 Free tier 專案，且每批至少有 1 RPM、1 次剩餘 RPD 及 20,000 可用輸入 TPM。20,000 是針對短合成 PDF 與提示設定的每次保留額度，實際用量以原始回應為準。若單日少於 21 次，可保留同一執行目錄並於下一個有餘額的配額日繼續。免費層資料可能用於 Google 產品改進，本輪僅限封存合成資料。 [Google 免費層定價與資料使用](https://aistudio.google.com/docs/pricing)
- 試行只用 `generateContent`，由 PDF 內嵌送審文件，另傳六條合成契約文字。使用既有提示 `precheck-existing-prompt-v1`，SHA-256 為 `49c2f6013434e61d626cb6009b019a99a1c42be6574ecb26397f024119d83078`。請求無前次對話、無顯式快取、無搜尋與其他工具。採用既有溫度 0.1 與 JSON MIME，執行器另設 8192 輸出 token 上限和 30 秒逾時。 [文件處理](https://aistudio.google.com/docs/document-processing) · [GenerateContent API](https://aistudio.google.com/api-reference/generate-content)

## 實測結果

### 2026 年 11 月 26 日完整基準

先執行 `r2-review-06`，取得 HTTP 200，耗時 3,126 ms。沿用昨天已成功的兩輪，只補齊 19 輪。`r3-review-06` 一次 503，退避後成功。保留原模型、Prompt、語料雜湊、原始回應與評分規則。配額沿用已核對的同一美西日期 Free tier 資料，扣除本機已知 15 次請求後，將本次封頂為 30 筆、5 RPM、100,000 輸入 TPM。這是本機限額，原 Google 配額快照與時間均已保留。今日實際呼叫 20 筆。未切換其他模型。 [Gemini 配額規則](https://aistudio.google.com/docs/rate-limits#how-rate-limits-work)

| 指標 | 實測值 | 判讀 |
|---|---|---|
| 缺失辨識率／精確率 | 24／24（100%）、24／24（100%） | TP 24、FP 0、FN 0。符合兩項提案門檻。 |
| 漏判率／警示誤判率 | 0／24（0%）、0／24（0%） | 兩份無缺失文件共 6 輪，皆無紅黃燈警示。 |
| 條款引用正確率 | 24／24（100%） | 已配對缺失均引用正確條款。符合 90% 提案門檻。 |
| 實體頁碼正確率 | 15／18（83.3%） | 每輪皆 5／6。未達 90% 提案門檻。 |
| 全件缺漏標記正確率 | 6／6（100%） | 六筆以頁碼 0 表示。 |
| 三輪一致性 | 8／8 項缺失三輪皆被檢出 | 同一缺失的條款與模型填報頁碼三輪一致，包含三次相同的錯頁。 |
| 有效回應 P50／P95 | 3.380／6.442 秒 | 21 筆，範圍 2.225 至 6.982 秒。低於 P95 30 秒提案檢視點。 |
| 失敗請求 P50／P95 | 3.352／30.007 秒 | 14 筆，包含重試及傳輸失敗。 |
| API 可用性 | 今日 19／20（95%）；累計 21／35（60%） | 累計 13 筆 HTTP 503 和 1 筆傳輸失敗，與最終 21 個有效輪次分開統計。 |
| 有效回應 Token | 輸入 51,324、輸出 12,300，合計 63,624 | 按 21 份原始回應 `usageMetadata` 加總。 |

三次錯頁集中於 `review-04.pdf` 的 E-C04。模型三次均正確指出工期 240 日曆天超過 180 日上限，但都填入印刷頁標 1。原文位於 PDF 實體第 2 頁。原 Prompt 要求「廠商文件第幾頁」，未指定由第一張起算的實體頁，與三次重現結果一致。改善優先測試明確的實體頁定義、逐頁輸入附標記，以及以引文定位做確定性的交叉核對。修訂前先封存本基準，並使用含不同封面、附錄與頁標的獨立測試集重驗。現有證據未指出條款檢索需要調整。

證據保存於 `highway-ai-review/.test-runs/gemini-20261125-2302/final-20261126/`，含 `score.json`、`mapping.json`、`findings-review.csv` 與 `request-summary.json`。已核對 34 份原始回應 SHA-256，並確認 11 月 25 日成功的兩筆證據原樣保留。保留本地封存可供審查，不應把七份文件的三次重複結果視為 21 份獨立文件。正式驗收仍須真人覆核標準答案與獨立資料集。

### 2026 年 11 月 25 日部分結果與接手紀錄

| 指標 | 探索性結果 | 樣本範圍 |
|---|---|---|
| 缺失辨識率 | 4／4（100%） | 兩份可計分文件的四項暫定缺失 |
| 漏判率 | 0／4（0%） | 兩份可計分文件 |
| 誤判率／精確率 | 0／4（0%）／4／4（100%） | 四筆紅黃燈警示。兩個無缺失對照均無有效回應 |
| 條款引用正確率 | 4／4（100%） | 已配對的四項缺失 |
| 實體頁碼正確率 | 3／3（100%） | 已配對且可定位的缺失 |
| 全件缺漏標記正確率 | 1／1（100%） | 以頁碼 0 標記 |
| 結果一致性 | UNVERIFIED | 目前沒有同一文件兩次有效回應 |
| 成功回應 P50／P95 | 3,380／3,471 ms | 2 筆 |
| 失敗請求 P50／P95 | 3,352／30,007 ms | 13 筆，包含退避重試 |
| 有效回應比例 | 2／15（13.3%） | 全部已送出的生成請求，包含退避重試 |
| 全流程暫定缺失覆蓋 | 4／24（16.7%） | 三輪共 24 個預期缺失位置，未取得有效輸出的輪次也列入分母 |

有效回應列出的 `modelVersion` 為 `gemini-3.5-flash-lite`。`review-05` 首輪使用 3,261 tokens（輸入 2,672、輸出 589），檢出養護天數不足與全件缺品質管理計畫。`review-07` 首輪使用 3,173 tokens（輸入 2,672、輸出 501），分別檢出橋墩柱、帽梁強度不足。四筆警示均對應暫定答案，未觀察到虛構條款或錯誤實體頁碼。可計分樣本共 6,434 tokens。其餘請求未取得模型用量。

### 接手證據與失敗原因

- Antigravity 原先留下具 UTF-8 BOM 的 PowerShell 5.1 指令稿、去除 DPAPI 密文結尾空白的修正、免費配額紀錄及 `gemini-20261125-2302`。首筆 `r1-review-01` 在 30,007 ms 結束，沒有 HTTP 狀態或回應本文，記為傳輸失敗。現有證據不足以定位該筆逾時原因。原紀錄保留。
- 續跑的 10 筆之中，2 筆成功、8 筆收到 Google `503 UNAVAILABLE`。原始 JSON 均指向模型高負載。退避後曾恢復生成，後續又連續遇到 503，於第二輪 `review-04` 後暫停。觀察到的生成失敗原因為供應端可用性，未收到 429，也未收到可用來評估 Prompt 或 PDF 解析失敗的生成結果。 [Google 503 與退避說明](https://aistudio.google.com/docs/troubleshooting#retry-strategy)
- 執行保留在 `.test-runs/gemini-20261125-2302/`。`run.json`、逐案 `.intent.json`、原始 `.raw`、回應中繼資料及 `batch-*.json` 可追溯請求。`partial-20261125/` 內有經現有 CLI 核對原始回應雜湊的 `score.json`、暫定映射及 `attempts-summary.json`。以配額快照的 500 次剩餘上限扣除本機 11 次嘗試，當時至多採用 489 次的本機預算值，未查證其他系統是否同時使用專案額度。

### 單筆恢復探測及指數退避

2026 年 11 月 25 日臺北時間 23:25，使用原 `gemini-3.5-flash-lite`、`precheck-existing-prompt-v1`、封存語料及評分規則，先送出一筆尚未執行的 `r2-review-05`。收到 HTTP 503 後，分別等待 8、16、32 秒，對同一輪次各重試一次。原始探測及三次重試均回傳 `503 UNAVAILABLE`，Google 回應均指出模型高負載。已達退避上限並停止，兩個成功輪次未重送。該 PDF 首輪已有成功回應，這次恢復探測只證實當下的供應端可用性仍有問題。

| 請求 | 結果 | 耗時 |
|---|---|---|
| 單筆探測 | HTTP 503 | 3,352 ms |
| 第一次退避重試 | HTTP 503 | 1,874 ms |
| 第二次退避重試 | HTTP 503 | 1,295 ms |
| 第三次退避重試 | HTTP 503 | 6,729 ms |

新版計分與跨批請求摘要保存於原執行目錄的 `resume-20261125/score.json` 與 `resume-20261125/request-summary.json`。`retry-history/` 保存先前重試的逐筆紀錄。已比對全部 14 份原始回應的 SHA-256。累計 12 筆 HTTP 503、1 筆傳輸失敗、2 筆有效回應。評分器的 21 輪統計每輪僅採最終一次證據，請求摘要另計全部重試。

當時剩下 9 個尚未執行及 10 個未成功的輪次。11 月 26 日已依本報告的完整基準紀錄補齊並沿用兩筆有效輸出。

## 實測後的判讀及改進順序

| 要查核的情形 | 從何處查起 | 有證據時可驗證的修改 |
|---|---|---|
| 漏檢同條款第二處或全件缺漏 | 查原始描述是否把橋墩柱與帽梁合併，或只核對附件目錄。 | 測試逐對象與逐附件輸出規則。先以開發集調整提示。 |
| 臨界值或相近數字誤報 | 對照正文單位、比較運算及庫存容量與抽驗間隔。 | 查文字擷取是否保留上下文，再評估明確的數值欄位或可重現的數值檢核。 |
| 虛構條款或引用已存在的錯條款 | 比對原始 ID、實際六條基準與描述中的語意證據。 | 評估受限的條款 ID 或明確的無法確認欄位，保留原始輸出以追蹤。 |
| 實體／印刷頁碼混用 | 比對 `vendor_page`、PDF 索引、正文頁標與所引原文。 | 比較逐頁文字加實體頁標的版本，分開檢查解析和模型定位。掃描文件另設獨立 OCR 資料集。 |
| 輪次間結果不一致 | 逐案比較同一缺失檢出輪次、引用與頁碼、FP、模型版本、結束原因及用量。 | 排除版本變動與輸出截斷，再以獨立資料集比較結構化輸出或提示調整。 |

本輪只提供六條短條款，適合全數提供給模型。RAG 優先留待長契約、多版條款，或證據顯示輸入過長而漏引用的情境，並先獨立量測檢索召回率。以上是待驗證的診斷假設。首輪之後本資料集可供偵錯，調整後使用另建盲測集評估泛化，並凍結 Prompt、模型、解析、條款集及計分規則。21 次為七份文件的重複量測，跨輪比率不能視為來自 21 份獨立文件。失敗與未執行案例納入流程層漏檢分母，另列成功／失敗／未執行數以免模糊模型品質。

部分結果以已取得且可解析回應的輪次另算模型品質。檢出率為 `TP ÷ (TP + FN)`，漏判率為 `FN ÷ (TP + FN)`，誤判率採 `FP ÷ (TP + FP)`。誤判率的分母為紅黃燈警示數。條款正確率按已配對缺失計，實體頁碼正確率按可定位的已配對缺失計。全件缺漏的 `0` 另計。只有同文件有兩輪以上有效輸出時，才比較檢出與引用的一致性。耗時用最近秩 P50／P95，成功與失敗分列。

## 取得金鑰與執行

1. 到 [Google AI Studio API Keys](https://aistudio.google.com/apikey)，選擇獨立測試專案並建立專用金鑰。確認該專案顯示 Free tier，且 Google Cloud 未連結帳單。直接在 AI Studio 建立新金鑰可取得 Google 現行的授權金鑰。 [Google API 金鑰說明](https://aistudio.google.com/docs/api-key)
2. 到 [Google AI Studio Rate Limit](https://aistudio.google.com/rate-limit) 選擇同一專案，記錄候選模型、RPM、可用輸入 TPM、當日 RPD 上限和當日使用數。可將這些非機敏數值與「未連結帳單」回覆給專案執行人。請勿在對話或 Git 提供金鑰。
3. 在本機從 `highway-ai-review` 目錄執行下列 PowerShell。數值必須以剛查核的同一專案資料填寫。金鑰在隱藏提示中輸入，執行後清理暫時環境變數。執行時間取決於已核對的每分鐘額度。遇 HTTP／傳輸錯誤會留下部分紀錄並停止，該次請求不會自動重送。

```powershell
$quota = [ordered]@{
  tier = 'free-no-billing'
  project = Read-Host '已核對的專案代號，可填簡短代號'
  model = Read-Host '已核對的模型代號'
  rpm = [int](Read-Host 'RPM')
  availableInputTpm = [int](Read-Host '可用輸入 TPM')
  remainingRpd = [int](Read-Host '當日剩餘 RPD')
  checkedAt = [DateTime]::UtcNow.ToString('o')
}
New-Item -ItemType Directory -Force .test-runs | Out-Null
$quota | ConvertTo-Json | Set-Content -Encoding utf8 .test-runs/gemini-quota.json
$geminiPilotSecret = Read-Host 'Gemini 測試專案金鑰' -AsSecureString
try {
  $env:GEMINI_API_KEY = [Net.NetworkCredential]::new('', $geminiPilotSecret).Password
  node --import tsx evaluation/gemini-cli.ts capture .test-runs/gemini-quota.json
} finally {
  Remove-Item Env:GEMINI_API_KEY -ErrorAction SilentlyContinue
  $geminiPilotSecret.Dispose()
}
```

4. 本機 `.test-runs/gemini-<時間>` 保存 `run.json`、每次請求送出前的 `.intent.json`、原始 `.raw`、對應 `.json` 及各批摘要。若用完配額，核對下一批可用配額後，使用相同目錄執行 `node --import tsx evaluation/gemini-cli.ts capture <新配額.json> <擷取目錄>`。完成擷取後，以 `node --import tsx evaluation/gemini-cli.ts review <擷取目錄>` 輸出人工映射範本及逐筆 CSV。依描述事實與受影響對象映射至既有缺失識別碼，無對應填 `null`。裁定時獨立記錄比對依據，避免用引用是否正確來決定是否檢出。將裁定寫入映射範本副本後，以 `node --import tsx evaluation/gemini-cli.ts score <擷取目錄> <完成映射.json>` 生成 `score.json`。彙總報告查核每筆原始回應雜湊，保留逐輪指標、異常清單、P50／P95 和缺失檢出輪次。
5. 圖表標示分子、分母、資料集以及人工覆核狀態。品質圖使用實測 `score.json` 的檢出、精確、條款、頁碼四項比率，延遲圖分別標成功／失敗樣本數及 P50／P95。任何待填欄位保留空值。正式門檻與資料盲驗依驗證方案辦理。 [驗證方案](model-validation-plan.md)

### 使用同一台 Windows 電腦交由 Codex 執行

如需交由 Codex 接續，先確認金鑰所屬專案和當日配額，再於 `highway-ai-review` 目錄執行 `./evaluation/gemini-access.ps1 -SaveGeminiAccess`，或使用已開啟的安全輸入視窗。Windows DPAPI 以目前使用者加密金鑰，密文放在使用者本機的 `LOCALAPPDATA`。下一批確認剩餘配額後，執行 `./evaluation/gemini-access.ps1 -RefreshGeminiQuota` 更新額度，沿用已儲存的金鑰。執行者使用 `./evaluation/gemini-access.ps1 -CaptureDirectory .test-runs/gemini-<原目錄>` 續跑。

```powershell
$geminiPilotDir = Join-Path $env:LOCALAPPDATA 'highway-ai-review-validation'
New-Item -ItemType Directory -Force $geminiPilotDir | Out-Null
$geminiPilotSecret = Read-Host 'Gemini 免費測試專案金鑰' -AsSecureString
try {
  $geminiPilotSecret | ConvertFrom-SecureString |
    Set-Content -Encoding ascii (Join-Path $geminiPilotDir 'gemini-key.dpapi')
} finally {
  $geminiPilotSecret.Dispose()
}
```
