# 廠商文件 AI 智慧預審系統 Demo

本儲存庫封存 2026 年 11 月 25 日完成雲端驗收的展示版本 `v0.1.0-demo`。Demo 可操作契約基準匯入、上傳、預檢、紅燈守門、機關雙視窗覆核、Word／CSV 匯出、退件及 V1／V2 比對。請使用合成範本與展示角色。

- [展示網站](https://highway-ai-review-demo.eric22660.workers.dev/)
- [組員使用手冊](docs/組員使用手冊.md) · [Demo 操作腳本](docs/Demo操作腳本.md) · [使用者驗收清單](docs/使用者驗收清單.md)
- [部署與回復紀錄](deployment.md) · [驗收報告](test-report.md) · [未完成與資安限制](docs/未完成與資安限制.md)

## 專案架構

| 位置 | 內容 |
|---|---|
| `highway-ai-review/src/app/`、`src/components/` | Next.js 15 App Router、工程司與廠商介面、案件及檔案 API。 |
| `highway-ai-review/src/lib/` | 身分及標案權限、D1 資料寫入、PDF 檢查、Gemini 介接與固定 Demo 範本邏輯。 |
| `highway-ai-review/fixtures/demo-pdfs/` | 由程式產生的五份合成 PDF。 |
| `highway-ai-review/migrations/0001_demo_storage.sql` | 可重建 D1 結構的 migration。包含案件快照及 PDF 分段兩張資料表。 |
| `highway-ai-review/scripts/` | 本機瀏覽器、workerd 驗收與 OpenNext 建置指令。 |
| `highway-ai-review/legacy/` | 舊版 Google Sheets／Drive 介接。展示版使用獨立 D1。 |
| `release-evidence/` | 已部署版本的驗收紀錄與兩張合成案例畫面。 |

## 本機啟動與驗證

從儲存庫根目錄執行。環境以 Node.js 22 或 24、npm 11 驗證。瀏覽器驗收使用已安裝的 Edge，腳本會建立獨立本機測試資料。

```powershell
Set-Location highway-ai-review
npm ci
npm run build
npm run test:types
npm test
npm run test:coverage
node scripts/local-browser-test.mjs
```

如要手動操作，依 `.env.example` 建立 `.env.local`，指定專用的絕對資料目錄及本機測試憑證，再執行 `npm run dev -- --hostname 127.0.0.1`。入口密碼須至少 20 個字元，工作階段密鑰須至少 32 個字元。本機測試憑證與正式展示入口憑證各自管理。

## 發布與維護

用 WSL Ubuntu 建置 OpenNext。在隔離副本執行 `npm run build:worker`、Wrangler dry-run 和 `node scripts/worker-acceptance.mjs`，取得待發布成品。負責部署的人員需先確認帳號、Worker、D1 綁定、Cloudflare Secrets 與預覽網址設定。實際操作及命令見 [部署與回復紀錄](deployment.md)。

目前上線版本是 `2cd56c8b-75d8-4f4d-9f9b-1ed9847ebd45`。復原程式和復原 D1 資料需各自確認。工作區的封存目錄提供此標籤的 Git bundle、原始碼 ZIP 與可部署成品 ZIP。還原步驟見封存目錄的 `備份說明.md`。

後續迭代由 `v0.1.0-demo` 開始，先依 [使用者驗收清單](docs/使用者驗收清單.md) 收集回報，再排定修復或擴充。

## v0.2.0 開發分支

`feature/ai-review-validation` 包含獨立的 [本機評估工具與資料](highway-ai-review/evaluation/README.md)、[EARS 需求與驗收追溯](docs/ai-review-validation/requirements.md) 及 [真實模型驗證方案](docs/ai-review-validation/model-validation-plan.md)。展示站使用 `v0.1.0-demo` 的封存版本。
