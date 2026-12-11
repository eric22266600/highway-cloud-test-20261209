# v0.2.0 本機評估驗收報告

基準為 `v0.1.0-demo`，分支為 `feature/ai-review-validation`。驗收日期為 2026 年 11 月 25 日（臺北）。覆蓋範圍見 [EARS／RTM](requirements.md) 與 [Gherkin](acceptance.feature)。

| 檢查 | 結果 | 實際證據 |
|---|---|---|
| TypeScript | PASS | `npm run test:types` 通過。 |
| 既有與新增本機測試 | PASS | `npm run test:unit` 共 9 個測試檔、110 項通過，包含 7 個新增評估測試。 |
| TDD 失敗再通過 | PASS | 首輪在計分模組缺少時失敗，加入計分器後通過；語料驗證循環先因模組缺少失敗，加入後再驗證 PDF 雜湊、標註雜湊及實體頁碼。 |
| 合成 PDF 與標準答案 | PASS | `verify` 查核 1 份契約、7 份送審文件、8 項缺失及兩個乾淨案例。Poppler 渲染 21 頁，抽查印刷頁碼位移及契約附件條款兩頁。送審檔名與顯示／PDF 中繼標題使用中性編號。 |
| 重建一致 | PASS | 使用相同字型重跑生成器，manifest 檔案 SHA-256 保持 `d9f2b9d68561a0cdddcd25adbae3719bf0c950726c98513bff8a3bbd71434ea1`，並逐檔讀取 PDF 核對 SHA-256 與實際頁數。 |
| 來源標示 | PASS | 拒絕無來源宣告或缺原始結果雜湊的模型擷取資料。離線向量輸出 `scorer-verification-only` 與 `no-model-called`；測試確認計分不呼叫 `fetch`。 |
| 真實模型品質 | 待驗證 | 真人審查者尚未簽核標準答案。此階段未發起模型請求，沒有模型品質、延遲、成本或配額實測。 |

## 離線計分測試向量

以下為執行 `node --import tsx evaluation/cli.ts score evaluation/offline-fixture.json` 的計分驗收。輸入刻意含重複、錯報、未檢出、時間失敗及錯誤引用，**數值只用於檢查評分公式**。

| 指標 | 測試結果 |
|---|---|
| 缺失檢出率 | 5／8，62.5% |
| 精確率 | 5／8，62.5% |
| 條款引用正確率 | 3／5，60.0% |
| 實體頁碼定位正確率 | 2／4，50.0% |
| 整份缺漏辨識正確率 | 1／1，100% |
| 耗時 | 人工設定的數值。6 筆成功的 P50 為 280 ms、P95 為 420 ms；1 筆失敗設定為 700 ms。 |

整批 TP 5、FP 3、FN 3。清單規範化雜湊為 `37509bbb89b26540bf2ce770dc72fc063b1cf0dbb64c47fd727a144afb76aa18`，標準答案規範化雜湊為 `6c3fa552204a35dceadb4084d9796fbbfdc7239c850d249c7822ed4f5c71a2ce`。

[本機 CLI 與重現方法](../../highway-ai-review/evaluation/README.md) · [合成語料](../../highway-ai-review/evaluation/corpus/v1/README.md) · [真實模型驗證方案](model-validation-plan.md)

## 三輪 Gemini 擷取工具補充測試

2026 年 11 月 25 日臺北時間，於既有 Windows 工作目錄執行。模型測試以本機 HTTP 替身注入回應，均未呼叫 Gemini。

| 對應需求及情境 | 結果 | 實際證據 |
|---|---|---|
| EVAL-08、B09 | PASS | `node --import tsx evaluation/gemini-cli.ts plan` 核對七份封存 PDF 並產生 21 筆請求雜湊。測試確認不帶答案或案例標籤，免費狀態及配額不足時零呼叫。 |
| EVAL-08、EVAL-09、B10 | PASS | 測試替身回傳原始回應、模型版本、用量與 HTTP 429，確認保存回應原文與雜湊，後續未重試。 |
| EVAL-09、B11、B12 | PASS | 測試替身完成三輪，校驗逐輪分子分母、耗時樣本、未知條款、超出實體頁數、跨次檢出、缺映射與原始回應遭修改。 |
| 測試及型別回歸 | PASS | `npm run test:unit` 10 個檔案、114 項通過，含 4 個新增 Gemini 測試。`npm run test:types` 修正計時替身的型別簽章後通過。 |
| 人工覆核材料與工作坊圖表 | PASS | 重新開啟 XLSX 確認 7 個案例、8 筆暫定缺失、6 條契約、兩組空白人工覆核欄及可篩選表格。PNG 為 1600 × 900，內容經渲染檢視。 |
| 真實 Gemini 請求、模型品質及耗時 | BLOCKED | 本機未取得專用金鑰且無法核對對應專案免費層與剩餘額度。真實請求 0／21。 [評估報告與帳號操作步驟](gemini-pilot-report.md) |
| Ground Truth 正式驗收 | UNVERIFIED | 暫定答案待兩位審查者覆核。 |

## 分批續跑與金鑰交接

| 對應項目 | 結果 | 實際證據 |
|---|---|---|
| EVAL-10、B13 | PASS | 本機 HTTP 替身先以 2 次剩餘額度執行、沿用額度快照送出 0 次、拒絕改專案，最後以足夠額度續跑其餘 19 次。首批原始回應保持相同。 |
| 型別與回歸 | PASS | `npm run test:types` 通過。`npm run test:unit` 共 10 個檔案、115 項通過。 |
| Windows 安全交接 | PASS | PowerShell 指令稿語法通過。使用非金鑰文字驗證 DPAPI 離線加解密，正式金鑰與配額由本機安全提示接收。 |
| 真實 API 呼叫 | BLOCKED | 已開啟 Google AI Studio 與安全輸入視窗，待取得專案免費資格、剩餘額度與金鑰交接。 |

## Antigravity 接續的實際 Gemini 驗收

| 對應需求 | 結果 | 實際證據 |
|---|---|---|
| EVAL-08、B09 金鑰與免費層 | PASS | 確認接手指令稿具有 UTF-8 BOM，既有 Windows DPAPI 密文可解密。Google `models.get` 為 200 並列出 `generateContent`。現行輸入配額已修正為 250,000 TPM。全程保留既有 Free tier。 |
| EVAL-08、EVAL-10 三輪擷取 | BLOCKED | 接續 `gemini-20261125-2302`，計畫 21 次，已嘗試 11 次。2 次成功、8 次 HTTP 503、1 次原接手紀錄的傳輸失敗、10 次未執行。已完成輪次沒有重送。 |
| EVAL-09、B11、B12 暫定計分 | PASS | `review` 及 `score` 使用原始擷取回應與暫定映射，核對回應雜湊。兩份文件的四項缺失均被檢出。模型品質門檻與跨輪一致性仍為 UNVERIFIED。 |

基準數值、失敗耗時與原因見 [Gemini 基準測試報告](gemini-pilot-report.md)。

### 恢復探測補充紀錄

| 對應需求 | 結果 | 實際證據 |
|---|---|---|
| EVAL-08、EVAL-10 恢復探測 | BLOCKED | 先送一筆未執行的 `r2-review-05`。收到 503 後按 8、16、32 秒退避三次，全部回傳 503。依原證據目錄停止；成功輪次未重送。 |
| EVAL-09 暫定計分及原始證據 | PASS | 既有計分工具保留 2 輪有效、10 輪失敗及 9 輪未執行。另核對 14 份原始回應 SHA-256，累計 15 筆請求。最新報告位於原執行目錄的 `resume-20261125/`。 |

### 2026 年 11 月 26 日基準完成

| 對應項目 | 結果 | 實際證據 |
|---|---|---|
| EVAL-08、EVAL-10 擷取與續跑 | PASS | `r2-review-06` 單筆 HTTP 200。補齊 19 輪，總計 21／21 有效。今日一次 503 退避後成功，原兩筆成功回應的雜湊未變。 |
| EVAL-09 計分、覆蓋與一致性 | PASS | 使用既有 `review` 與 `score`。24／24 檢出、24／24 條款正確，8 項缺失在三輪皆檢出。保存 `final-20261126/score.json` 與 35 筆請求摘要，34 份原始回應雜湊相符。 |
| EVAL-04 實體頁碼提案門檻 | FAIL | 15／18（83.3%），低於 90%。`review-04` 的 E-C04 三輪皆使用印刷頁標 1，實體第 2 頁。 |
| EVAL-02 真人 Ground Truth 覆核 | UNVERIFIED | 人工覆核 ZIP 內八份 PDF 的 SHA-256 與封存清單相符，含七份送審文件及一份合成契約。工作簿標示暫定答案。 |
| DEP-01 Demo 入口唯讀檢查 | PASS | 無憑證 HTTPS GET 得 HTTP 401 及 Basic challenge。手機實機操作 UNVERIFIED，已補充組員手冊。 |

### Baseline V1 封存與獨立語料準備

| 驗收 | 結果 | 實際證據 |
|---|---|---|
| EVAL-11、B14 | PASS | ZIP 建立前核對 34 份原始回應。封存後逐檔讀回驗證 168 個成員，ZIP SHA-256 見基準報告。 |
| EVAL-02 | PASS｜包裝 | Baseline V1 人工覆核 ZIP 的 10 個成員與來源 SHA-256 相同。真人裁定仍為 UNVERIFIED。 |
| EVAL-12、EVAL-13 資料準備 | PASS | 既有 `verify` 指令讀回新資料集。離線 `verify-page-fixtures.py` 檢查 18 頁、頁標存在及缺省情形、7 筆證據查詢及缺失引文。Poppler 渲染全部 18 個新頁面及原案例前兩頁，抽查四種版型。 |
| PDF 重建回歸 | PASS | 在另外的輸出資料夾重建基準及獨立語料，兩套 manifest 的檔案 SHA-256 均分別與原件相同。 |
| 型別及回歸 | PASS | `npm run test:types` 通過。`npm run test:unit` 共 115 項通過。 |
| B15～B18 正式定位與模型對照 | UNVERIFIED | 現階段完成設計、測試資料及離線證據驗證。尚未實作正式定位，未呼叫模型。 |
