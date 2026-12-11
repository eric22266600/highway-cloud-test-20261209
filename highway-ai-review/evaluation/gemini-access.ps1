param(
  [switch]$SaveGeminiAccess,
  [switch]$RefreshGeminiQuota,
  [switch]$VerifyGeminiAccess,
  [string]$CaptureDirectory
)

$ErrorActionPreference = 'Stop'

$pilotLocalDir = Join-Path $env:LOCALAPPDATA 'highway-ai-review-validation'
$pilotKeyPath = Join-Path $pilotLocalDir 'gemini-key.dpapi'
$pilotRepo = Split-Path -Parent $PSScriptRoot
$pilotRunDir = Join-Path $pilotRepo '.test-runs'
$pilotQuotaPath = Join-Path $pilotRunDir 'gemini-quota.json'

if (-not ($SaveGeminiAccess -or $RefreshGeminiQuota)) {
  if (-not ($VerifyGeminiAccess -or $CaptureDirectory)) { throw '請選擇金鑰設定、驗證或指定擷取目錄' }
  $pilotSecret = (Get-Content -Raw -LiteralPath $pilotKeyPath).Trim() | ConvertTo-SecureString
  try {
    if ($pilotSecret.Length -eq 0) { throw '本機金鑰未設定' }
    if (-not (Test-Path -LiteralPath $pilotQuotaPath -PathType Leaf)) { throw '找不到已核對的專案配額' }
    if ($VerifyGeminiAccess) {
      Write-Output 'Windows 使用者可解密本機 Gemini 專用金鑰，未印出金鑰。'
      exit 0
    }
    $env:GEMINI_API_KEY = [Net.NetworkCredential]::new('', $pilotSecret).Password
    Push-Location -LiteralPath $pilotRepo
    try {
      node --import tsx evaluation/gemini-cli.ts capture $pilotQuotaPath $CaptureDirectory
      exit $LASTEXITCODE
    } finally {
      Pop-Location
    }
  } finally {
    Remove-Item Env:GEMINI_API_KEY -ErrorAction SilentlyContinue
    $pilotSecret.Dispose()
  }
}

$pilotPreviousQuota = $null
if ($RefreshGeminiQuota) {
  if (-not (Test-Path -LiteralPath $pilotKeyPath -PathType Leaf)) { throw '找不到先前儲存的本機金鑰' }
  $pilotPreviousQuota = Get-Content -Raw -Encoding utf8 -LiteralPath $pilotQuotaPath | ConvertFrom-Json
  Write-Host ('請選取原測試專案 {0}，並查 {1} 的配額。' -f $pilotPreviousQuota.project, $pilotPreviousQuota.model)
} else {
  Write-Host '請先在瀏覽器登入 Google AI Studio，建立測試專案金鑰並查詢該專案配額。'
}
Write-Host '請確認畫面顯示 Free tier，且測試專案未連結 Cloud Billing。'
$pilotFree = Read-Host '以上均已確認才輸入 FREE'
if ($pilotFree -cne 'FREE') {
  Write-Host '未儲存任何資料。'
  exit 1
}

$pilotProject = if ($pilotPreviousQuota) { $pilotPreviousQuota.project } else { (Read-Host '測試專案代號').Trim() }
if ($pilotProject -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$') { throw '專案代號包含不支援的字元' }
$pilotModel = if ($pilotPreviousQuota) { $pilotPreviousQuota.model } else { (Read-Host '有免費配額的模型代號，Enter 採用 gemini-3.5-flash-lite').Trim() }
if (!$pilotModel) { $pilotModel = 'gemini-3.5-flash-lite' }
if ($pilotModel -notin 'gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemini-3.8-flash') { throw '模型不屬於本輪候選集' }
$pilotRpm = [int](Read-Host '該模型的 RPM 上限')
$pilotTpm = [int](Read-Host '該模型目前可用的輸入 TPM')
$pilotRpd = [int](Read-Host '該模型的 RPD 上限')
$pilotUsed = [int](Read-Host '該模型今已使用的請求數（美西配額日）')
if ($pilotRpm -lt 0 -or $pilotTpm -lt 0 -or $pilotRpd -lt 0 -or $pilotUsed -lt 0 -or $pilotUsed -gt $pilotRpd) {
  throw '配額或用量數值不符'
}

if (-not $RefreshGeminiQuota) {
  $pilotSecret = Read-Host '在此貼上同一專案的 Gemini API Key，畫面只會顯示遮蔽符號' -AsSecureString
  try {
    if ($pilotSecret.Length -eq 0) { throw 'API Key 未輸入' }
    New-Item -ItemType Directory -Force -Path $pilotLocalDir, $pilotRunDir | Out-Null
    $pilotSecret | ConvertFrom-SecureString | Set-Content -Encoding ascii -LiteralPath $pilotKeyPath
  } finally {
    $pilotSecret.Dispose()
  }
}

[ordered]@{
  tier = 'free-no-billing'
  project = $pilotProject
  model = $pilotModel
  rpm = $pilotRpm
  availableInputTpm = $pilotTpm
  dailyRpd = $pilotRpd
  usedRpd = $pilotUsed
  remainingRpd = $pilotRpd - $pilotUsed
  checkedAt = [DateTime]::UtcNow.ToString('o')
} | ConvertTo-Json | Set-Content -Encoding utf8 -LiteralPath $pilotQuotaPath

Write-Host '已在本機使用 Windows DPAPI 加密金鑰，並保存個別專案配額。可返回 Codex。'
