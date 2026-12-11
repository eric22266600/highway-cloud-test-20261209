# 12/11 工作坊｜獨立本機 MVP

入口為 http://127.0.0.1:38312，在原開發電腦的瀏覽器使用。應用程式及 LM Studio 綁定 127.0.0.1，其他電腦的相同網址會指向該電腦。現有線上 Demo、公開 Worker 與遠端 D1 按原狀運行。本機資料在 C:/本機資料/highway-local-mvp-20261209/test-data，使用獨立的 JSON 及 PDF，Gemini 停用。

## 啟動、登入及停止

在 PowerShell 從獨立副本執行下列指令。若服務已在執行，可直接開啟網址。

~~~powershell
Set-Location 'C:/本機資料/highway-local-mvp-20261209/repo/highway-ai-review'
pwsh -File scripts/local-mvp.ps1 -Action start
~~~

帳號為 local-reviewer。由原 Windows 使用者在本機取出獨立 MVP 密碼，填入瀏覽器的 HTTP Basic 視窗。命令會顯示於自己的本機終端，正式 Demo 的密碼另行保管。

~~~powershell
$localMvpCredential='C:/本機資料/highway-local-mvp-20261209/local-access.dpapi'
$localMvpSecure=ConvertTo-SecureString (Get-Content -LiteralPath $localMvpCredential -Raw)
[Net.NetworkCredential]::new('', $localMvpSecure).Password
~~~

~~~powershell
pwsh -File scripts/local-mvp.ps1 -Action stop
# LM Studio 也無其他本機工作使用時，可一併關閉服務。
pwsh -File scripts/local-mvp.ps1 -Action stop -StopModel
~~~

## 操作流程

1. 點選工程司，進入契約標準答案庫，展開「新增本機測試標案」，填標案名稱、廠商名稱及廠商識別帳號。
2. 選新標案與 PDF，確認有權於本機處理。從原文逐筆複製條文，填 PDF 實體頁並勾選供本機模型參考，再確認匯入。程式核對已填條文是否存在指定頁。
3. 切換到角色選擇頁，在「專用帳號簽入」使用該標案的廠商識別帳號。新增送審文件，選指定標案，上傳 V1，勾選已授權及本機預審。
4. 查看紅、綠及待人工確認項目，沿用紅燈差異說明的既有門檻後送件。工程司在雙視窗核對原文與條文、逐筆裁決、匯出 Word／CSV，然後退請修正。
5. 廠商上傳 V2 並重送。工程司在版次選單查閱兩版，點選差異中的頁碼可回原文。沒有可核驗的同條款證據時顯示待人工確認。
6. 可先選擇已完成的「合成 V1 V2 驗收」案件。要重演，使用 evaluation/corpus/version-pair-v1/pdfs 下的 synthetic-contract.pdf、review-01.pdf、review-02.pdf。人工條文及頁碼收錄在同語料的 manifest.json。

## 驗收與復原

- 12/09 初始批次模型驗收 1/6。改成逐條與約束候選引用後，單獨測模型為 7/9，兩筆缺資料仍誤選無關段落。因此應用程式先篩選與條款主題相符的原文，再以模型逐條比對。程式另外核驗實體頁、逐字引文與唯一性。找不到可信證據時交人工覆核。
- 同一筆既有合成案例通過本機真實推論、建檔、契約匯入、紅綠判讀與原文定位、六筆標準答案核對、人工裁決、Word／CSV、退件及 V1／V2 鎖版。可比對的差異為一筆已修正、一筆仍不符、一筆非前版已採納項目的疑似異動。
- 跨標案讀檔及廠商建檔遭拒，錯誤契約引文遭拒。模型離線時保存原件為待確認並阻擋送件。Edge 驗證工程司的本機模型標示、兩版引文及匯出入口。
- 改變同一份合成 PDF 的中繼資料及雜湊後，上傳仍取得真實 LM Studio 及可查引文。本機路徑可接收不同雜湊的 PDF。TypeScript 檢查及既有權限、AI 測試 21 項通過。
- 真實公務文件尚未使用或驗收。現有限制為純文字層 PDF、上傳 5 MB、索引最多 60 頁與 24 KB 索引、每次最多 8 筆可引用條文。掃描件 OCR、全檔任意語意差異及獨立審查委員角色未納入。
- 完成後可停止服務並保留 test-data。若需乾淨重演，停止本機服務後保留原測試資料，使用另一獨立資料目錄及本機設定。原始 Git 封存是 C:/本機資料/highway-local-mvp-20261209/source-before-mvp.bundle，可另行複製還原。原工作樹、線上 Demo 和 D1 均無需回復。
