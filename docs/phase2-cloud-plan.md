# 第二階段 Cloudflare 部署提案

目標為在原 Next.js、OpenNext 與 D1 架構運行已驗收的 Gemini 合成文件預審。現有正式 Demo、D1、展示入口與雲端 Secrets 尚未變更。只在本機驗收完成及負責人確認後執行雲端變更。

## 版本與隔離

- 原 `v0.1.0-demo` 標籤指向 `cb8628e3bef4fa984051327a6d7346d90bc02265`。同一標籤已另外打包程式與 D1 migration，ZIP SHA-256 為 `38f0a33cc2323183ead9edba1fe9638601b430d9979b1f92ed7842a86e667eea`。本機 Baseline V1 原始模型回應及評分亦各自保留。 [部署封存紀錄](../deployment.md) · [Baseline V1 報告](ai-review-validation/gemini-pilot-report.md)
- 第二階段持續使用 `demo_state` 與 `demo_files`。新增欄位附加於原本 D1 快照，舊版案件可照常讀取。部署前在同一 D1 建回復點，確認 Worker、帳號、D1 UUID、免費方案、現行部署版本與已批准的回復人員。
- 切換前先核實既有入口的存取控制，以及預覽網址仍關閉。展示登入憑證先前已出現在聊天紀錄。啟用真實模型前須以核准管道輪替展示密碼，或完成等效的受管認證。這須併入另外的雲端變更授權。

## 待批准的發布順序

1. 完成本機型別、API、獨立合成資料真實比較、行動瀏覽器端對端、OpenNext 打包與本機 workerd／D1 讀回。Free tier 仍需確認候選的部署大小、實際 CPU 與請求限制，超限即保留原版。 [Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)
2. 核對 Gemini 專用專案維持 Free tier 且未連結 Cloud Billing。Worker 上只由 Cloudflare Secrets 注入 `GEMINI_API_KEY`。公開版本計畫中只放 `DEMO_ALLOW_GEMINI`、模型代號，不加入明文金鑰。核對預覽仍關閉、其他 Secrets 與既有 D1 綁定保留。可用版本型上傳及版本 Secrets 操作，審閱新版本後另行啟用，避免使用會立即生效的 Secret 變更命令。 [Cloudflare Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) · [Cloudflare 版本與部署](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/)
3. 取得正式切換確認後，使用已核對的 Worker 版本。先驗證 401、角色授權及跨標案拒絕，再於指定合成標案匯入封存合成契約、逐條確認原文頁及勾選允許引用。由授權組員以合成文件進行低量手機驗收，核對引用跳頁、原件雜湊、人工採納、Word／CSV 及 AI 異常時的草稿留存。
4. 若觀察到 Cold Start、容量、逾時或錯誤率不符，切回發布前已記錄的 Worker 版本。程式回復保留 D1 資料。需要資料回復時，依另行核准的 D1 回復點及資料影響範圍執行。

## 後續優先級

| 項目 | 進入條件 |
|---|---|
| 去識別化及 OCR | 以合成個資、掃描件及圖表驗證遮蔽、覆核與拒絕外送流程。真實公務資料的許可及處理政策須獨立確認。 |
| RAG | 多份或長篇契約出現輸入容量或選條問題時，先比較檢索召回率與審查完整性。維持同標案、同規範版本及可追蹤來源。 |
| 模型備援 | 先做獨立合成盲測、核對候選免費額度及資料政策。保留各模型品質和來源，服務異常時可以交回人工。 |
| 管理者後台 | 先引入獨立管理者身分，提供免費額度、服務停用開關與事件清單。原文及金鑰維持各自的授權邊界。 |
