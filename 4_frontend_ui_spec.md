# 前端網頁設計需求書（UI/UX Design Specification for Stitch）

**專案名稱：** 交通部高速公路局「廠商送審文件 AI 預審系統」（比賽原型版）  
**目標受眾：** 高公局主辦審查工程司、公共工程承攬廠商、比賽評審委員  
**裝置優先級：** Desktop First（1440×900 為主，工程司雙視窗對照須於寬螢幕流暢呈現；廠商與儀表板支援平板與窄螢幕折疊）

---

## 一、全站視覺風格與設計系統（Design System）

### 1. 品牌調性與色彩規範
- **整體風格：** 現代台灣交通公部門專業感（Clean GovTech / Engineering SaaS），資訊層次分明、高對比、無多餘裝飾。
- **主色（Primary / Navy）：** `#172554`（頂部導覽列）、`#1D4ED8`（主要行動按鈕）
- **背景與卡片（Surface）：** 頁面底色 `#F1F5F9`、卡片底色 `#FFFFFF`、邊框 `#E2E8F0`
- **風險燈號語意色（Traffic Light Semantics）：**
  - **紅燈（`RED` 嚴重不符／阻擋送件）：** 文字 `#991B1B`、標籤底 `#DC2626`、淡底 `#FEF2F2`、左側 4px 強調線
  - **黃燈（`YELLOW` 疑似差異／提醒）：** 文字 `#92400E`、標籤底 `#F59E0B`、淡底 `#FFFBEB`、左側 4px 強調線
  - **綠燈（`GREEN` 符合規範）：** 文字 `#065F46`、標籤底 `#10B981`、淡底 `#ECFDF5`、左側 4px 強調線
  - **擅自更動警示（`UNAUTHORIZED_EDIT`）：** 紫底警示 `#FAF5FF`、標籤 `#6B21A8`、邊框 `#C084FC`
- **字體建議：** `Noto Sans TC` / `Microsoft JhengHei`（微軟正黑體），流水號與版次標籤（如 `PRJ-115-001`、`V1`、`FND-001`）使用等寬字體 `JetBrains Mono` / `monospace`。

### 2. 全站共用頂部導覽列（Top Header Bar）
- **左側：** 系統徽章圖示 + 標題「交通部高速公路局『廠商送審文件 AI 預審系統』」+ 副標顯示目前登入者姓名/帳號與系統模式膠囊（`本機 Demo 模式` 或 `Google 雲端連線模式`）。
- **中央（僅工程司端顯示）：** 分頁切換膠囊 `雙視窗覆核儀表板` / `契約標準答案庫`。
- **右側：** `重置 Demo 資料` 按鈕（琥珀色框線按鈕，比賽評審操作用） + `切換角色 / 登出` 按鈕。

---

## 二、五大核心頁面設計規格（Screens）

### Screen 1：系統登入與評審一鍵切換頁（Login & Demo Role Switcher）
- **版面配置：** 深藍漸層背景（`#0F172A` → `#172554`）置中卡片（最大寬度 `768px`）。
- **頂部 Banner：** 機關英文縮寫、中文主標題、右上角系統連線模式 Badge。
- **主要區塊（評審 Demo 一鍵切換）：** 3 張並排互動卡片（Grid 3 欄）：
  1. **機關工程司端：** 「王大明 工程司」— 可上傳契約基準、雙視窗覆核退件、V2 差異追蹤。
  2. **承攬廠商端：** 「大安營造（國1五楊）」— 僅可存取 `PRJ-115-001`（展示資料隔離）。
  3. **隔離測試廠商：** 「信義工程（國3中和）」— 僅可存取 `PRJ-115-002`。
- **底部區塊：** Email 帳號輸入欄 + 「帳號登入」按鈕，支援手動輸入帳密測試。

---

### Screen 2：工程司端 — 契約標準答案庫頁（Contract Knowledge Base）
- **用途：** 工程司上傳標案契約/施工規範 PDF，讓 AI 自動拆解條文並建立標準答案庫。
- **區塊 1：契約 PDF 上傳表單卡片**
  - 欄位（4 欄橫排）：所屬標案下拉選單（`PRJ-115-001`）、規範文件名稱輸入框、PDF 檔案選擇器、`匯入並拆解條文` 主按鈕（上傳中顯示 Spinner 與「AI 解析條文中...」）。
- **區塊 2：契約標準條文清單與原文預覽（可展開 7:5 雙欄）**
  - **左側條文清單：** 列出 `clause_id`（藍底等寬標籤）、`doc_name` + `clause_number`、頁碼、`content_text` 原文，右側附 `原文 P.X` 按鈕。
  - **右側預覽窗格（點擊「原文 P.X」展開）：** 深色標題列 + 嵌入式 PDF 檢視器，自動跳轉至該條文所在頁碼。

---

### Screen 3：廠商端 — 文件預檢與送件守門員頁（Vendor Pre-check & Gatekeeper）
- **用途：** 廠商上傳計畫書草稿 PDF，查看 AI 紅黃綠燈診斷報告，填寫紅燈理由後才能正式提送。
- **區塊 1：廠商隔離標案頂部列**
  - 顯示橘色提示「承攬廠商專屬隔離工作區（僅可存取標案：PRJ-115-001）」。
  - 右側提供本標案既有案件切換按鈕（顯示名稱、版次與狀態標籤）+ `+ 新增送審文件` 按鈕。
- **區塊 2：退件重送提示條（僅 `Rejected` 狀態顯示）**
  - 琥珀色警示橫幅：「本案件已被高公局工程司退請修正！請上傳 V2 修正版 PDF 重新預檢並提送」，右側附 `下載 Demo 用 V2 修正版範本 PDF` 按鈕。
- **區塊 3：PDF 上傳與 AI 自助預檢卡片**
  - 若為新建案件顯示「標案代碼、送審文件名稱、PDF 檔案、上傳並執行 AI 預檢按鈕」；若為草稿重測/V2 修正則直接顯示檔案選擇與上傳按鈕。
- **區塊 4：AI 預檢診斷報告與守門員提送區**
  - **標題列：** 文件名稱、版次標籤（`Draft_1` / `V1` / `V2`）、`已正式提送並鎖定唯讀` 鎖頭標籤、OCR 清晰度百分比 Badge（`< 70%` 顯示紅色警示）、右上角綠色主按鈕 `正式提送（鎖定版次送交高公局）`。
  - **紅燈阻擋警告盒（送件失敗時顯示）：** 紅色警報框列出尚未填寫說明的紅燈 `finding_id` 與錯誤內容，明確告知無法送件。
  - **4 張統計篩選卡（Grid 4 欄）：** `全部預檢項目`、`紅燈（嚴重不符／阻擋）`、`黃燈（疑似差異提醒）`、`綠燈（符合契約規範）`，點擊可篩選下方清單。
  - **診斷明細卡片清單：** 每張卡片含左側 4px 燈號色條、燈號 Badge、錯誤類型、計畫書頁碼標籤（或「全份文件缺漏」）、對應契約條文依據標籤、AI 抓錯說明，以及「廠商差異補充說明」輸入框（正式鎖定後轉為唯讀灰底）。

---

### Screen 4：工程司端 — 待審案件儀表板（Engineer Pending Dashboard）
- **用途：** 讓工程司總覽所有案件審查天數與風險數量，點擊切換下方三欄工作台。
- **頂部：** 標題「高公局待審案件儀表板（共 N 件）」+ 右側即時存檔狀態膠囊（`輸入中…（停止 2 秒自動存檔）` / `儲存中…` / `已自動存檔`）。
- **案件卡片格線（Grid 3 欄）：** 每張案件卡顯示：
  - 左上：`project_id · 版次`（如 `PRJ-115-001 · V1`）；右上：狀態標籤（`待審查` / `覆核中` / `退請修正` / `核定通過`）
  - 中段：送審文件標題、承攬廠商名稱
  - 底部：左側 `已審查：X 天`（時鐘圖示）；右側紅/黃/綠數字小徽章（`紅 4` `黃 1` `綠 2`）

---

### Screen 5：工程司端 — 三欄雙視窗原文對照工作台 ＋ V2 差異追蹤（Dual-Pane Workbench）
- **用途：** 核心亮點畫面！將廠商文件、契約原文、AI 抓錯清單放在同一個畫面連動對照，並支援 V2 跨版次追蹤。
- **上方（僅存在 V2 比對紀錄時顯示）：V1 vs V2 跨版次差異追蹤面板**
  - 紫色強調邊框卡片，Grid 2 欄呈現每筆追蹤紀錄：
    - `FIXED`（綠標：已依意見修正）
    - `UNFIXED`（紅標：未完全修正）
    - `UNAUTHORIZED_EDIT`（紫底紅字高警示：`警示：擅自更動`，例如偷改工期或鋼筋檢驗頻率）
    - `LAYOUT_CHANGED`（黃標：版面重組需人工確認）
- **工作台工具列（深藍/深灰橫條）：**
  - 左側：標案名稱與送審文件標題/版次
  - 右側 4 顆行動按鈕：`匯出 Word 意見表 (.docx)`、`匯出 Excel CSV (.csv)`、`退請修正`（紅色按鈕）、`核定通過`（綠色按鈕）
- **三欄均分工作區（Grid 12 欄，4 : 4 : 4 等寬並排，高度約 `640px`）：**
  1. **左欄（4 欄）— 廠商計畫書 PDF 檢視器**
     - 頂部頁碼控制列：`左欄：廠商計畫書 PDF（第 X 頁）` + `上頁` / `下頁` 按鈕。
     - 內嵌 PDF 原文區。
     - **特殊狀態（`vendor_page === 0` 整章缺漏時）：** 顯示紅色警示覆蓋畫面「本文件無此段落（整章或簽證頁缺漏）」+ 說明文字 + `仍要檢視計畫書 PDF` 切換鈕。
  2. **中欄（4 欄）— 契約規範原文 PDF 檢視器**
     - 頂部頁碼控制列：`中欄：契約規範原文 PDF（第 Y 頁）` + `上頁` / `下頁` 按鈕。
     - **條文原文快顯條（藍底）：** 直接列出點擊項目對應的規範章節與全文，讓工程司不用放大 PDF 也能秒讀契約標準。
     - 內嵌契約規範 PDF 原文區。
  3. **右欄（4 欄）— AI 審查異常清單與裁決批註區**
     - 頂部標題列：`右欄：AI 審查異常清單（點擊連動雙視窗）` + `+ 新增人工意見` 展開鈕（點擊可展開內嵌表單輸入風險燈號、頁碼、契約依據與評語）。
     - 可捲動清單（點擊任一項目即觸發左欄與中欄 PDF 同步跳頁）：
       - 顯示風險燈號、錯誤類型、跳轉頁碼對照（`P.2 ↔ 第 2.1.3 節 P.2`）、裁決狀態標籤（`PENDING` / `ADOPT` / `REJECT` / `MANUAL`）
       - AI 抓錯說明與廠商回覆灰/黃框
       - 操作按鈕列：`採納 AI 意見`、`駁回（誤判）`、`公文語氣潤飾`（Sparkles 圖示）
       - 工程司正式審查評語輸入框（提示：`停止輸入 2 秒自動存檔`）

---

## 三、可直接貼給 Google Stitch 的設計指令（Prompts）

建議在 Stitch 中**分 3 個核心畫面**生成，效果最精準、不會擠在一起：

### Prompt A：登入頁 ＋ 工程司三欄雙視窗覆核工作台（最核心展示畫面）
> Design a desktop-first web application UI in Traditional Chinese (繁體中文) for a government infrastructure agency: **交通部高速公路局「廠商送審文件 AI 預審系統」** (Taiwan Freeway Bureau AI Document Pre-Review System).  
> Style: Clean GovTech SaaS, authoritative deep navy (`#172554`) header, crisp white cards on `#F1F5F9` slate background, high information density, clear red/amber/emerald traffic-light risk badges.  
>  
> Create the **Engineer Dual-Pane Review Workbench** screen:  
> 1. **Top Navigation Bar (`#172554`)**: App title on the left with user badge "王大明 工程司 (eng.wang@freeway.gov.tw)" and mode pill "本機 Demo 模式"; center segmented tab "雙視窗覆核儀表板 | 契約標準答案庫"; right buttons "重置 Demo 資料" and "切換角色 / 登出".  
> 2. **Pending Cases Dashboard Strip**: 3 horizontal case cards showing project code (`PRJ-115-001 · V1`), status badge (`待審查`), document title ("橋梁下部結構施工計畫書"), vendor ("大安營造股份有限公司"), elapsed days ("已審查：3 天"), and traffic-light summary pills (`紅 4`, `黃 1`, `綠 2`). Include an auto-save status pill "已自動存檔" at top right.  
> 3. **V1 vs V2 Cross-Version Diff Alert Panel** (purple-bordered card): Showing 4 diff cards with badges `已依意見修正` (green), `未完全修正` (red), and a prominent `警示：擅自更動` (purple) warning about unauthorized changes to schedule (180→240 days) and rebar testing frequency.  
> 4. **3-Column Synchronized Review Workbench (4:4:4 equal columns, dark toolbar above)**:  
>    - Toolbar with document title and 4 buttons: "匯出 Word 意見表", "匯出 Excel CSV", "退請修正" (red), "核定通過" (green).  
>    - **Left Column**: "左欄：廠商計畫書 PDF（第 2 頁）" with Prev/Next page controls and an embedded PDF document preview showing highlighted defect text.  
>    - **Middle Column**: "中欄：契約規範原文 PDF（第 2 頁）" with a blue clause highlight banner above the embedded contract PDF preview.  
>    - **Right Column**: "右欄：AI 審查異常清單（點擊連動雙視窗）" with "+ 新增人工意見" link and scrollable finding cards. Each card has RED/YELLOW/GREEN badge, page mapping (`P.2 ↔ 第 2.1.3 節 P.2`), AI finding description, vendor reply box, 3 action pills ("採納 AI 意見", "駁回（誤判）", "公文語氣潤飾"), and an engineer comment textarea ("停止輸入 2 秒自動存檔").

### Prompt B：廠商端 AI 紅綠燈預檢與守門員畫面
> Design a desktop-first Traditional Chinese GovTech web page for the **Vendor Self-Precheck & Submission Gatekeeper** screen of **交通部高速公路局「廠商送審文件 AI 預審系統」**.  
> 1. **Top Navbar (`#172554`)**: Title, vendor identity "大安營造股份有限公司", and "重置 Demo 資料" / "切換角色 / 登出".  
> 2. **Isolated Project Header Card**: Amber label "承攬廠商專屬隔離工作區（僅可存取標案：PRJ-115-001）", project name "國道1號五股至楊梅段拓寬工程", submission selector tabs, and "+ 新增送審文件" button.  
> 3. **PDF Upload & AI Pre-check Card**: File dropzone for PDF upload and primary blue CTA button "上傳並執行 AI 預檢".  
> 4. **Gatekeeper Blocking Alert Banner**: A prominent red alert box stating "尚有 2 項「紅燈嚴重異常」未修正或未填寫廠商差異說明，無法正式提送！" with bullet list of blocking findings.  
> 5. **AI Pre-check Diagnostic Report Card**: Header showing version badge `Draft_1`, OCR clarity badge `清晰度 96%`, and green primary button "正式提送（鎖定版次送交高公局）". Below it, 4 clickable KPI filter cards (`全部預檢項目 6`, `紅燈 4`, `黃燈 1`, `綠燈 1`), followed by stacked finding cards with 4px colored left border, page badge (`計畫書第 2 頁` or `全份文件缺漏`), contract clause reference chip, AI description, and a required textarea "廠商差異補充說明".

### Prompt C：登入頁與契約標準答案庫畫面
> Design two clean Traditional Chinese GovTech screens for **交通部高速公路局「廠商送審文件 AI 預審系統」**:  
> 1. **Login & Demo Role Switcher Screen**: Centered white card over dark navy gradient (`#0F172A` to `#172554`). Deep blue header with title and "本機 Demo 模式" badge. Body features 3 clickable role cards side-by-side: "機關工程司端 (王大明 工程司)", "承攬廠商端 (大安營造 PRJ-115-001)", and "隔離測試廠商 (信義工程 PRJ-115-002)", plus an email login input and "帳號登入" button below.  
> 2. **Engineer Contract Knowledge Base Screen**: Top upload card with 4 fields (Project dropdown, Document Name input, PDF picker, "匯入並拆解條文" button), and below it a split view: left list of parsed contract clauses (`CLS-001`, chapter number, page number, full clause text, "原文 P.2" button) and right embedded Contract PDF preview pane.
