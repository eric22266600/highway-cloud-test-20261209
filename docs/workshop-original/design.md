# design.md

> 架構(固定):前端交給 AI 開發;後端一律 n8n;資料儲存只定義欄位,實作自選(Google Sheets / n8n Data Table / Airtable ⋯)。

## 整體流程

前端送出文件或查詢請求 → n8n 依類型路由至範圍篩選、AI審查或報表彙整流程 → 結果寫入或讀取資料層後回傳前端顯示

## 前端(交給 AI 開發)

### D-F1 文件上傳與分類檢視面板

> 滿足需求:E-1-S2-R1, E-1-S2-R2, E-1-S2-R3, E-1-S2-R4, E-1-S2-R5, E-1-S2-R6, E-1-S1-R5, E-1-S1-R6

```
畫面包含拖放上傳區、支援格式提示、上傳進度條，以及下方的文件清單（依類型、日期、版本排序）。每筆文件列顯示分類標籤、版本號、來源標記，分類存疑者以橘色「待確認」標記。若上傳格式不符或偵測到重複版本，彈出警示對話框要求使用者確認後才繼續。
```

### D-F2 AI 預審雙視窗審查介面

> 滿足需求:E-2-S1-R1, E-2-S1-R2, E-2-S1-R3, E-2-S1-R4, E-2-S1-R5, E-2-S1-R6, E-2-S2-R1, E-2-S2-R3, E-2-S2-R5, E-2-S2-R6

```
左右雙欄並排顯示廠商原始文件與規範原文，捲動左欄時右欄自動同步對應段落。AI 預審意見以卡片列表呈現，每筆意見含採納／駁回按鈕及燈號（紅黃綠），機關工程師可新增文字意見；所有意見處理完畢後才開放「產出審查意見表」按鈕，否則顯示「尚有未處理意見」警示。
```

### D-F3 版本比對與審查進度追蹤頁

> 滿足需求:E-2-S3-R1, E-2-S3-R2, E-2-S3-R3, E-2-S3-R4, E-2-S3-R5, E-3-S2-R1, E-3-S2-R3, E-3-S2-R4, E-3-S2-R5, E-3-S2-R6

```
頁面以顏色差異標記（綠色新增、紅色刪除、黃色修改）並排呈現歷次版本文件，審查委員可點選任一標示項目查看歷次意見紀錄與修正狀態；未解決缺失自動置頂並以紅色醒目標記。右側面板顯示每條審查意見的修正狀態（待修正／已修正／不採納），可依類別篩選，並提供匯出審查進度報告功能。
```

## 後端(n8n)

### D-B1 專案範圍篩選與知識庫路由

> 滿足需求:E-1-S1-R3, E-1-S1-R4

```
Webhook Trigger → 讀取專案範圍設定(HTTP Request/DB查詢) → Filter節點(排除非當前專案文件) → 版本狀態驗證節點 → 回傳篩選後文件集合
pseudo:
allDocs = query('documents', {projectId: input.projectId})
scopedDocs = allDocs.filter(d => d.versionStatus=='approved' && scope.docIds.includes(d.id))
return scopedDocs
```

### D-B2 效益指標報表產生器

> 滿足需求:E-3-S3-R2

```
Webhook Trigger(帶時間區間參數) → 查詢指標資料表(HTTP Request) → 異常資料過濾節點 → 彙整計算節點 → 格式化輸出節點 → 回傳表格結果
pseudo:
records = query('metrics', {start: input.from, end: input.to})
validRecords = records.filter(r => r.status != 'anomaly')
summary = {aiTime: avg(validRecords.aiDuration), humanTime: avg(validRecords.humanDuration), detectionRate: avg(validRecords.defectRate), falsePositiveRate: avg(validRecords.falseRate), traceRate: avg(validRecords.traceRate)}
return summary
```

### D-B3 指標歷史基準比較排程

> 滿足需求:E-3-S3-R4

```
Schedule Trigger(定期執行) → 查詢當期指標 → 查詢歷史基準值 → 差異計算節點 → 更新比較結果至資料表 → 低於門檻則觸發警示寫入
pseudo:
current = query('metrics', {period: 'current'})
baseline = query('metrics_baseline')
diff = {aiTimeDelta: current.aiTime - baseline.aiTime, traceRateDelta: current.traceRate - baseline.traceRate}
if current.traceRate < baseline.threshold: writeAlert('traceRate_below_threshold', diff)
upsert('metrics_comparison', diff)
```

## 資料儲存(實作自選)

### D-D1 文件主檔

> 滿足需求:E-1-S1-R1, E-1-S1-R2, E-1-S1-R6, E-1-S2-R1, E-1-S2-R3, E-1-S2-R4, E-1-S2-R5, E-1-S2-R6, E-1-S3-R2, E-1-S3-R4, E-2-S2-R6

```
文件ID:字串 — 文件唯一識別碼
專案ID:字串 — 所屬專案
文件類型:字串 — 合約規格/施工標準/變更設計/審查清單等
檔案格式:字串 — PDF/Word/Excel/掃描
上傳者角色:字串 — 廠商/機關工程師
上傳時間:時間戳記 — 匯入時間
版本編號:字串 — 當前版本號
分類狀態:字串 — 已確認/待人工確認
草稿狀態:布林 — 是否為草稿
送審通過時間:時間戳記 — 所有項目綠燈時記錄
編輯鎖定:布林 — 原始文件是否鎖定
```

### D-D2 審查意見與指標紀錄

> 滿足需求:E-2-S1-R1, E-2-S1-R2, E-2-S1-R3, E-2-S1-R4, E-2-S2-R1, E-2-S2-R2, E-2-S2-R3, E-2-S2-R4, E-2-S2-R5, E-2-S2-R6, E-2-S3-R1, E-2-S3-R4, E-2-S3-R5, E-2-S3-R6, E-3-S2-R2, E-3-S2-R3, E-3-S3-R1, E-3-S3-R3, E-3-S3-R5, E-3-S3-R6

```
紀錄ID:字串 — 唯一識別碼
文件ID:字串 — 關聯文件
版本編號:字串 — 對應文件版本
意見來源:字串 — AI/人工
意見類別:字串 — 完整性/數值一致性/規範符合性
燈號:字串 — 紅/黃/綠
意見內容:文字 — 錯誤原因與修正建議
處理狀態:字串 — 未處理/採納/駁回/待修正/已修正/不採納
處理時間:時間戳記 — 操作時間
操作人員:字串 — 執行採納或駁回之人員
AI審查耗時:數值 — 秒
人工審查耗時:數值 — 秒
缺失檢出率:數值 — 百分比
誤報率:數值 — 百分比
審查依據可追溯率:數值 — 百分比
資料異常標記:布林 — 指標缺漏或計算異常
```

### D-D3 稽核與權限日誌

> 滿足需求:E-1-S1-R5, E-1-S3-R1, E-1-S3-R3, E-1-S3-R5, E-1-S3-R6, E-3-S1-R1, E-3-S1-R2, E-3-S1-R3, E-3-S1-R4, E-3-S1-R5, E-3-S1-R6, E-3-S2-R5

```
日誌ID:字串 — 唯一識別碼
事件類型:字串 — 越權存取/寫入拒絕/備份失敗/版本覆蓋確認/權限變更
操作人員:字串 — 執行操作之使用者
角色:字串 — 廠商/機關工程師/審查委員/系統管理員
目標資源:字串 — 被操作之文件或功能
標案ID:字串 — 資料隔離依據
操作時間:時間戳記 — 事件發生時間
操作結果:字串 — 成功/拒絕/異常
失敗原因:文字 — 備份或還原失敗說明
遮蔽類型:字串 — 個人資訊/敏感資訊
遮蔽數量:數值 — 本次遮蔽筆數
遮蔽位置:文字 — 頁碼與段落描述
```

