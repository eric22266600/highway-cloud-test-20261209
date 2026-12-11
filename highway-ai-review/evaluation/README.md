# AI 文件審查評估工具

從 `highway-ai-review` 目錄執行。使用專案既有的 `tsx`、Vitest、pdf-lib 和 fontkit。CLI 只讀取本機 JSON 與 PDF。

```powershell
node --import tsx evaluation/cli.ts verify
node --import tsx evaluation/cli.ts score evaluation/offline-fixture.json
npm exec -- vitest run src/lib/__tests__/review-evaluation.test.ts
```

兩個 CLI 指令可在最後附上自訂資料集目錄。其結構與 [合成語料](corpus/v1/README.md) 相同。例行驗收用已提交的 PDF。若需要重建，使用 `node --import tsx evaluation/generate-corpus.ts`。Windows 預設讀取 `C:\Windows\Fonts\kaiu.ttf`，可附上明確字型路徑。來源或字型更換後須重新檢查 PDF、標註及清單雜湊，生成器不會修改標準答案或輸入向量。

## 匯入與讀表

| 欄位 | 用途 |
|---|---|
| `corpusId`、`corpusSha256`、`schemaVersion` | 以 `verify` 輸出的識別碼及雜湊綁定資料集，格式版本為 1。報告另輸出實際標準答案的 SHA-256。 |
| `source` | `offline-fixture` 表示離線測試向量；`model-capture` 表示匯入聲明來自模型的外部結果。 |
| `attempts` | 每案最多一筆。狀態為 `completed`、`failed`、`not-run`。失敗須有 `errorCode`；未執行用 `durationMs: null`。完全未列入的案視為未執行。 |
| `findings` | 僅已完成案件填寫。保留警示原順序、`findingId`、`description`、`riskLevel`、`clauseId`、`vendorPage`。人工映射的 `issueKey` 無對應時填 `null`。整份缺漏頁碼為 0；未知頁碼用 `null`。 |
| 模型來源 | 模型擷取需提供 `provenance` 的 `provider`、`model`、`runId`、UTC `capturedAt` 與 `promptSha256`。每筆已執行案例須有原始回應或錯誤紀錄的 `evidenceSha256`。保留相對應原始證據供人工稽核。 |

[離線測試向量](offline-fixture.json) 展示 JSON 結構與測試邊界。它刻意讓部分警示重複、漏檢或引用錯誤。報告中的 `scorer-verification-only` 表示只驗收計算機制。匯入外部模型資料時仍須有人核實來源與原始回應，工具不驗證供應商來源。

`counts` 列出缺失、TP、FP、FN，`metrics` 列出各比例的分子、分母與小數值（0 至 1）。缺分母時值是 `null`。`cases` 列出每案命中、錯報、漏項、條款與頁碼判定。耗時以毫秒計，分別統計成功與失敗；離線耗時為測試用數字。

- [EARS 規格與需求追溯](../../docs/ai-review-validation/requirements.md)
- [Gherkin 驗收情境](../../docs/ai-review-validation/acceptance.feature)
- [本機驗收結果](../../docs/ai-review-validation/local-test-report.md)
- [真實模型驗證方案](../../docs/ai-review-validation/model-validation-plan.md)

## 三輪真實模型驗證

`node --import tsx evaluation/gemini-cli.ts plan` 離線核對封存 PDF、Prompt 與 21 筆請求雜湊。取得同一 Gemini 專案的金鑰、免費資格及剩餘額度後，依[真實模型評估報告](../../docs/ai-review-validation/gemini-pilot-report.md)執行 `capture`、`review`、`score`。本機擷取檔案放在已排除 Git 的 `.test-runs/`。
