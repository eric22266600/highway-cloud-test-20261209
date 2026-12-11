# 獨立實體頁碼測試集 synthetic-page-index-v1

五份合成送審 PDF、合成契約、五項暫定缺失及一份無缺失對照。內容、條款和雜湊均獨立於 `synthetic-review-v1`。本階段已建立原始 PDF、答案與離線檢核，尚未用於模型比較。Ground Truth 狀態為 `draft`，需真人覆核。

| 文件 | 涵蓋情境 | 實體頁定位重點 |
|---|---|---|
| [review-01.pdf](pdfs/review-01.pdf) | 無頁碼封面、正文從 1 開始 | 正文印刷 1 對應實體 2。 |
| [review-02.pdf](pdfs/review-02.pdf) | 羅馬數字前置頁與阿拉伯數字正文 | 印刷和 PDF 中繼資料 `ii` 對應實體 2。 |
| [review-03.pdf](pdfs/review-03.pdf) | 分區重編頁碼、PDF 中繼資料使用前綴 | 印刷 1 出現兩次。乙區獨有的證據在實體 3，重複引文在實體 2、4 應待人工定位。 |
| [review-04.pdf](pdfs/review-04.pdf) | 全件無印刷頁標，PDF 也沒有 `/PageLabels` | 鎖固扭矩證據在實體 3，另有一項整份缺漏，依規則記 0。 |
| [review-05.pdf](pdfs/review-05.pdf) | 從印刷／中繼資料頁碼 10 起算，無缺失對照 | 印刷 11 對應實體 2。教材數字無須提列為缺失。 |

`manifest.json` 保存 PDF 頁數及 SHA-256。`source.json` 定義可重建的 PDF 內容。`page-expectations.json` 保存每一張的可見頁標、中繼資料頁標及指定原文的實體命中頁。重複引文與不存在的引文保留為未定位情境。`ground-truth.json` 保存缺失與實體頁答案，和預審計分器使用同一格式。任何測試文件外送僅含合成契約及送審 PDF，標準答案與定位查詢留在本機。

[合成契約 PDF](pdfs/synthetic-contract.pdf) · [暫定缺失答案](ground-truth.json) · [定位查詢答案](page-expectations.json)

從 `highway-ai-review` 執行下列命令。第二條驗證 PDF 本身的文字層及頁標，需要本機 Python 套件 `pypdf`。兩條均不呼叫模型。

```powershell
node --import tsx evaluation/cli.ts verify evaluation/corpus/page-index-v1
python evaluation/verify-page-fixtures.py
```

使用現有字型重建至另外的輸出目錄，再比較 manifest 的檔案 SHA-256。封存的 Baseline V1 語料及結果均保留原樣。

```powershell
node --import tsx evaluation/generate-corpus.ts --corpus page-index-v1 --out .test-runs/page-index-v1-rebuild
```
