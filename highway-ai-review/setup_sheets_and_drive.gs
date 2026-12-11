/**
 * 高公局「廠商送審文件 AI 預審系統」— 階段一自動化建置腳本（Google Apps Script）
 *
 * 使用方式：
 * 1. 前往 https://script.google.com/ 點選「新專案」
 * 2. 將本檔案內容全部貼上，取代原本的 Code.gs
 * 3. 點選上方「執行 (setupStage1)」並依畫面指示授權 Google Drive 與 Google Sheets 權限
 * 4. 執行完成後，查看下方「執行記錄」，把產出的各項 ID 複製存起來！
 */
function setupStage1() {
  // === T1.1 建立 Google Drive 專案資料夾 ===
  var rootName = '高公局AI審件系統_比賽Demo';
  var rootFolder = DriveApp.createFolder(rootName);

  var contractFolder = rootFolder.createFolder('01_標案契約與規範庫');

  var submissionFolder = rootFolder.createFolder('02_廠商送審文件庫');

  // === T1.2 建立 Google Sheets 資料庫 ===
  var ss = SpreadsheetApp.create('高公局AI審件系統_資料庫');
  var ssFile = DriveApp.getFileById(ss.getId());
  rootFolder.addFile(ssFile);
  DriveApp.getRootFolder().removeFile(ssFile);

  var schemas = [
    {
      name: 'Projects',
      headers: ['project_id', 'project_name', 'vendor_email', 'vendor_name', 'engineer_email', 'engineer_name'],
      notes: ['標案代碼（主鍵）', '標案名稱', '承攬廠商帳號', '承攬廠商名稱', '主辦工程司帳號', '主辦工程司姓名'],
      rows: [
        ['PRJ-115-001', '國道1號五股至楊梅段拓寬工程', 'vendor@abc-const.com.tw', '大安營造股份有限公司', 'eng.wang@freeway.gov.tw', '王大明 工程司'],
        ['PRJ-115-002', '國道3號中和交流道改善工程', 'vendor2@xyz-const.com.tw', '信義工程股份有限公司', 'eng.lin@freeway.gov.tw', '林小美 工程司']
      ]
    },
    {
      name: 'Contract_Clauses',
      headers: ['clause_id', 'project_id', 'doc_name', 'drive_file_id', 'clause_number', 'content_text', 'page_number'],
      notes: ['條文流水號', '所屬標案代碼', '規範文件名稱', 'Google Drive 檔案ID', '章節條號', '條文原文內容', '所在 PDF 頁碼'],
      rows: []
    },
    {
      name: 'Submissions',
      headers: ['submission_id', 'project_id', 'doc_title', 'current_version', 'status', 'submitted_at'],
      notes: ['送審案件編號', '所屬標案代碼', '送審文件名稱', '目前最新正式版次', '目前案件狀態', '正式提送時間'],
      rows: []
    },
    {
      name: 'Submission_Versions',
      headers: ['version_id', 'submission_id', 'version_label', 'drive_file_id', 'is_locked', 'ocr_confidence', 'uploaded_by', 'uploaded_at'],
      notes: ['版次流水號', '所屬送審案件編號', '版次標籤', 'Google Drive 檔案ID', '是否唯讀上鎖', '掃描辨識清晰度', '上傳者帳號', '上傳時間戳記'],
      rows: []
    },
    {
      name: 'Review_Findings',
      headers: ['finding_id', 'version_id', 'risk_level', 'category', 'ai_description', 'vendor_page', 'ref_clause_id', 'vendor_reply', 'engineer_decision', 'engineer_comment'],
      notes: ['意見項目流水號', '所屬文件版次', '風險燈號', '錯誤類型', 'AI 抓錯說明', '廠商文件頁碼', '對應契約條文ID', '廠商差異補充說明', '工程司裁決結果', '工程司最終審查意見'],
      rows: []
    },
    {
      name: 'Version_Diff_Logs',
      headers: ['diff_id', 'from_version_id', 'to_version_id', 'ref_finding_id', 'fix_status', 'diff_summary'],
      notes: ['差異比對流水號', '前一版次 ID（如 V1）', '新送版次 ID（如 V2）', '對應前版意見 ID', '修正追蹤狀態', '修改前後對照說明'],
      rows: []
    }
  ];

  var defaultSheet = ss.getSheets()[0];

  schemas.forEach(function (schema, index) {
    var sheet = index === 0 ? defaultSheet.setName(schema.name) : ss.insertSheet(schema.name);
    sheet.getRange(1, 1, 1, schema.headers.length).setValues([schema.headers]).setFontWeight('bold').setBackground('#1e3a8a').setFontColor('#ffffff');
    sheet.getRange(2, 1, 1, schema.notes.length).setValues([schema.notes]).setBackground('#e2e8f0').setFontColor('#334155');
    if (schema.rows.length > 0) {
      sheet.getRange(3, 1, schema.rows.length, schema.headers.length).setValues(schema.rows);
    }
    sheet.setFrozenRows(2);
    sheet.autoResizeColumns(1, schema.headers.length);
  });

  Logger.log('=== 階段一建置完成！請將以下資訊填入 .env.local ===');
  Logger.log('DRIVE_ROOT_FOLDER_ID=' + rootFolder.getId());
  Logger.log('DRIVE_CONTRACTS_FOLDER_ID=' + contractFolder.getId());
  Logger.log('DRIVE_SUBMISSIONS_FOLDER_ID=' + submissionFolder.getId());
  Logger.log('GOOGLE_SPREADSHEET_ID=' + ss.getId());
  Logger.log('試算表網址：' + ss.getUrl());
  Logger.log('提醒：別忘了在 T1.3 把 Service Account 機器人信箱加入「高公局AI審件系統_比賽Demo」資料夾與試算表的「編輯者」！');
}
