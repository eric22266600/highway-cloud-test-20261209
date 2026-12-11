# 展示系統部署與維護

展示入口為 [highway-ai-review-demo](https://highway-ai-review-demo.eric22660.workers.dev/)。根目錄的 Wrangler 設定供本機驗收，使用 D1 佔位 ID。雲端發布設定位於 `.test-runs/cloudflare-release-conflict-fix/wrangler.jsonc`。

## 部署紀錄

| 日期（臺北） | 狀態 | 已查驗證據 |
|---|---|---|
| 2026-11-25 | 登入與免費方案核對 | `wrangler whoami` 確認目前登入的單一帳號具 Workers 和 D1 寫入權限。Cloudflare 帳務 API 在發布前後都回報 0 筆訂閱。操作限 Workers Free 與 D1 免費額度。原有 Worker `falling-rain-9a66` 的修改時間維持 `2026-04-14T07:44:03.419888Z`。 |
| 2026-11-25 | 新建 Worker 與 D1 | Worker 與 D1 同名為 `highway-ai-review-demo`。Worker 識別碼為 `39aa8c44880c4eaeb7569f03a35646fe`。D1 UUID 為 `b3c79072-e504-4288-983d-0e9661f267b1`。migration `0001_demo_storage.sql` 套用成功。 |
| 2026-11-25 | HTTPS 已發布，版本驗證完成 | 部署 `92d7a13f-9aaf-4c08-a4e0-53241494c9e3` 的 100% 流量使用版本 `2cd56c8b-75d8-4f4d-9f9b-1ed9847ebd45`。正式入口啟用，預覽網址停用。 |
| 2026-11-25 | 合成資料驗收後已還原 | D1 修訂 25 確認 V2 提送與 3 筆差異。保存該次 Time Travel 書籤後還原展示種子，修訂 26 的上傳檔案數為 0。還原後重新驗證入口與種子 PDF。 |

已驗收的 OpenNext 成品位於 WSL 隔離目錄 `/home/eric2/highway-worker.ynufE1eK`。工作區發布副本在 `.test-runs/cloudflare-release-conflict-fix/`，封存備份另有相同的可部署成品 ZIP，已核對 Worker 入口、存取管制程式、migration 與 WSL 產出的 `.open-next/worker.js`。入口檔 SHA-256 為 `c406d26d42dfcd5bca77d368c8f353e7a21764c08de32bbc3c861350a77bada0`。服務端 handler SHA-256 為 `b1a4ce764d7eaaaeac5461b293412d27d59ca6885ab8e0da5ee3bdc720913582`。Windows Wrangler 在成功印出部署資訊後回傳異常結束碼，實際發布狀態已用 Cloudflare Deployments API 獨立查回。 [遠端驗證紀錄](release-evidence/cloudflare-final-receipt.json)

## 架構選擇

沿用 Next.js 15.5.29 App Router 與既有元件。Cloudflare 對新專案推薦 vinext，這次選用支援現行版本的 OpenNext 1.20.18，保留 Next.js 的開發、建置與正式路由，並已在 Wrangler 4.168.0 與 workerd 本機測試。尚未執行 vinext 相容性測試。[Cloudflare Next.js 指南](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/) · [Cloudflare OpenNext 指南](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/)

展示版沿用原六組資料結構，並以獨立 D1 保存案件、PDF 分段與差異。以批次交易寫入及修訂號避免互相覆蓋。舊版 Google Sheets／Drive 程式與建置腳本保留，未載入 Demo Worker 路徑，尚未測得 googleapis 在此 Worker 的相容性。D1 讓測試版使用獨立持久儲存，暫時不用設定 R2 或 Google 帳號；若長期存放大量 PDF，再檢查 R2 與帳號費用。Demo PDF 限 5 MB、200 頁。D1 中單一資料快照上限設為 1,750,000 UTF-8 位元組，超出時操作失敗並保留既有資料。[D1 限制](https://developers.cloudflare.com/d1/platform/limits/)

## 本機驗收及重建

在 `highway-ai-review` 執行。Windows 版本可跑 Next.js、Vitest 及 Edge；OpenNext 驗證使用 WSL Ubuntu 24.04。

```powershell
npm ci
npm run test:types
npm test
npm run test:coverage
npm run build
node scripts/local-browser-test.mjs
```

瀏覽器驗收只連 127.0.0.1，啟動新的測試資料目錄，使用本機 Edge。可加 `--dev` 以 Next.js 開發伺服器執行。一般本機操作可依 `.env.example` 設定獨立絕對路徑，並使用 `npm run dev -- --hostname 127.0.0.1`。保持測試憑證與實際部署憑證獨立。OpenNext 建置時請用未放入 `.env.local`、`.env.production`、`.dev.vars` 或公務資料的隔離副本。

在 WSL 進入掛載的 `highway-ai-review` 目錄後，執行下列命令。建置輸出直接顯示。

```bash
project_stage=$(mktemp -d /tmp/highway-worker.XXXXXXXX)
cp -R src scripts migrations fixtures legacy "$project_stage/"
if [ -d public ]; then cp -R public "$project_stage/"; fi
cp package.json package-lock.json tsconfig.json next-env.d.ts next.config.ts postcss.config.mjs open-next.config.ts wrangler.jsonc worker.mjs vitest.config.ts "$project_stage/"
cd "$project_stage"
npx --yes npm@11.6.2 ci --no-audit --no-fund
npm run build:worker
WRANGLER_SEND_METRICS=false npx wrangler deploy --dry-run --outdir .test-runs/worker-bundle
node scripts/worker-acceptance.mjs
```

若要手動操作 Wrangler 本機預覽，依 `.dev.vars.example` 設定本機測試值，再執行：

```bash
npx wrangler d1 migrations apply DEMO_DB --local
npx wrangler dev --local --ip 127.0.0.1
```

## 展示登入與維護

組員開啟展示入口，在瀏覽器出現的 HTTP Basic 登入框輸入帳號 `demo-reviewer` 與展示密碼，再選擇工程司或廠商的合成角色。密碼由管理者透過核准管道提供。Worker 對頁面、靜態資產及 API 驗證憑證；合成角色的標案權限另由應用程式驗證。正式使用者的個人身分仍需獨立認證。

初始展示密碼可由本機管理者在自己的 Windows PowerShell 取用。交接檔使用同一 Windows 帳戶的 DPAPI 加密，雲端執行環境中的三項憑證均為 Cloudflare Secrets。

```powershell
$demoCredentialPath = Join-Path $env:LOCALAPPDATA 'HighwayAiReviewDemo\demo-access.dpapi'
[Net.NetworkCredential]::new('', (ConvertTo-SecureString (Get-Content -LiteralPath $demoCredentialPath -Raw))).Password
```

若維護時 `whoami` 顯示未登入，在 Windows PowerShell 從 `highway-ai-review` 執行以下指令，然後在瀏覽器登入並允許 Wrangler 存取。

```powershell
node .\node_modules\wrangler\bin\wrangler.js login
node .\node_modules\wrangler\bin\wrangler.js whoami
```

再次發布前確認帳號、Worker 與 D1 UUID，查驗免費方案及用量。維護時沿用上述 D1；需要新增 migration 時，先對該 D1 建立回復點。這次首次發佈時使用新增 Worker API 保留名稱，保持正式及預覽網址關閉，設定 Secrets 並查回後才啟用正式網址。[Workers 限制](https://developers.cloudflare.com/workers/platform/limits/) · [D1 定價](https://developers.cloudflare.com/d1/platform/pricing/) · [Cloudflare 建立 Worker API](https://developers.cloudflare.com/api/resources/workers/subresources/beta/subresources/workers/methods/create/)

輪替入口密碼時，在 Windows 專案目錄使用下列命令，並透過提示輸入高熵新密碼。輪替會建立新的 Workers 版本，舊交接檔將保存失效的初始密碼。

```powershell
$releaseConfig = '.test-runs/cloudflare-release-conflict-fix/wrangler.jsonc'
node .\node_modules\wrangler\bin\wrangler.js secret put DEMO_ACCESS_PASSWORD --config $releaseConfig
```

維持 `workers_dev: true` 與 `preview_urls: false`。需要重驗入口時使用 `node scripts/browser-acceptance.mjs --cloud-demo --access-only`。從乾淨的合成種子環境執行完整驗收時，使用 `node scripts/browser-acceptance.mjs --cloud-demo`，該流程會寫入展示紀錄。程序環境變數為 `HIGHWAY_TEST_URL`、`DEMO_ACCESS_USER` 與 `DEMO_ACCESS_PASSWORD`。交付版的重置功能停用。[Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) · [workers.dev 設定](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)

如需真實 Gemini，先取得合成測試資料與使用該 API 的授權，再使用 `npx wrangler secret put GEMINI_API_KEY`，設定 `DEMO_ALLOW_GEMINI: "true"`，必要時設定 `GEMINI_MODEL`。實際可用模型依測試金鑰授權與配額而定。固定範本可在 Gemini 關閉期間完成展示流程。[Gemini API 模型停用資訊](https://ai.google.dev/gemini-api/docs/deprecations)

## 重新部署

以同一測試 D1 及既有 Secrets 重建，先在 WSL 跑型別、API、瀏覽器及 workerd 驗收。將新產出的 `.open-next/` 複製到保有已核對雲端設定的發布副本，再從專案目錄執行下列部署指令。若新增 migration，先做 D1 備份及演練，再用 `d1 migrations apply DEMO_DB --remote --config $releaseConfig`。部署後確認 Worker 版本與 HTTPS 驗收。需要停止展示時，關閉 `workers_dev` 並重新部署。

```powershell
$releaseConfig = '.test-runs/cloudflare-release-conflict-fix/wrangler.jsonc'
node .\node_modules\wrangler\bin\wrangler.js deploy --dry-run --config $releaseConfig
node .\node_modules\wrangler\bin\wrangler.js deploy --config $releaseConfig
node .\node_modules\wrangler\bin\wrangler.js deployments list --name highway-ai-review-demo --config $releaseConfig
node .\node_modules\wrangler\bin\wrangler.js versions list --name highway-ai-review-demo --config $releaseConfig
node .\node_modules\wrangler\bin\wrangler.js rollback 2cd56c8b-75d8-4f4d-9f9b-1ed9847ebd45 --name highway-ai-review-demo --config $releaseConfig
```

上述回復版本是本次最後驗收通過的版本，可在後續升版故障時使用。回復前確認 D1 綁定、Secrets 及網址設定；回復後驗證正式入口、預覽關閉、未登入的 401 與資料讀取。Worker 版本回復與 D1 資料回復是兩項操作。D1 的資料還原需另核對回復點及影響資料，這次合成驗收的回復點留在原工作區 `highway-ai-review/.test-runs/cloudflare-d1-bookmarks.jsonl`。[Workers 回復版本](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) · [D1 還原](https://developers.cloudflare.com/d1/reference/time-travel/)
[線上測試版交付與回復方式](docs/線上測試版交付.md)

[測試站 PDF 及 AI 預審修正候選版](docs/線上測試版PDF修正驗收.md)

[a4ae4fe9 已發布版本及回復指令](docs/線上測試版工作坊驗收.md)

## 2026 年 12 月 10 日空白展示與多文件

2026 年 12 月 10 日獨立測試站發布 f130cfdf-62e6-4bbf-9fa5-e1a66467d7f8，來源提交 573b6b1。獨立測試站的回復命令及限制見下方紀錄。

[驗收、操作及回復紀錄](docs/空白展示及多文件驗收.md)

## 2026 年 12 月 10 日待人工確認提送修正

獨立測試站已切換至 4d204269-ecb1-423f-88d1-51acd8df9332，回復版本為 f130cfdf-62e6-4bbf-9fa5-e1a66467d7f8。

[154f4cc1 驗收、截圖與回復](docs/154f4cc1-待確認提送修正.md)

## 2026 年 12 月 10 日獨立測試站網頁登入

獨立測試站改用網頁登入，部署及回復方式見下列紀錄。

[測試證據及回復方式](docs/獨立測試站網頁登入.md)

## 2026 年 12 月 11 日公開工作坊展示

公開工作坊另有專用 Worker 與 D1。目前版本、免登入驗證和回復指令見下列紀錄。

[正式驗收與部署](docs/工作坊免登入展示.md)
