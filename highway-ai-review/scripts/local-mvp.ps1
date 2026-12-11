param([ValidateSet('start','stop')][string]$Action='start',[switch]$StopModel)
$ErrorActionPreference='Stop'
$app=Split-Path -Parent $PSScriptRoot
$repo=Split-Path -Parent $app
$root=Split-Path -Parent $repo
$pidFile=Join-Path $root 'mvp-next.pid'
if ($Action -eq 'stop') {
  if (Test-Path -LiteralPath $pidFile) {
    $serverId=[int](Get-Content -LiteralPath $pidFile -Raw)
    $process=Get-CimInstance Win32_Process -Filter "ProcessId=$serverId"
    if ($process) {
      if ($process.Name -ne 'node.exe' -or $process.CommandLine -notmatch 'next[/\\]dist[/\\]bin[/\\]next.*--port 38312') {
        throw 'PID 與本機 MVP 啟動命令不相符'
      }
      $workers=@(Get-CimInstance Win32_Process -Filter "ParentProcessId=$serverId" | Where-Object Name -eq 'node.exe')
      Stop-Process -Id $serverId
      foreach($worker in $workers) {Stop-Process -Id $worker.ProcessId -ErrorAction SilentlyContinue}
    }
  }
  if ($StopModel) { & lms server stop; if ($LASTEXITCODE) {exit $LASTEXITCODE} }
  Write-Output '已結束本機 MVP，測試資料保留。'
  exit 0
}
$next=@(netstat.exe -ano -p TCP | Select-String ':38312\s.*LISTENING')
if ($next.Count) {throw '38312 已在使用。如為本機 MVP，直接開啟 http://127.0.0.1:38312。'}
$lm=@(netstat.exe -ano -p TCP | Select-String ':1234\s.*LISTENING')
if ($lm.Count -and ($lm | Where-Object Line -NotMatch '127\.0\.0\.1:1234\s')) {throw 'LM Studio 1234 並非只監聽本機'}
if (!$lm.Count) {& lms server start --bind 127.0.0.1 --port 1234; if ($LASTEXITCODE) {exit $LASTEXITCODE}}
$models=Invoke-RestMethod -Uri 'http://127.0.0.1:1234/v1/models' -TimeoutSec 10
if ('highway-local-mvp' -notin $models.data.id) {
  & lms load google/gemma-4-e4b --identifier highway-local-mvp --context-length 8192 --parallel 1 --yes
  if ($LASTEXITCODE) {exit $LASTEXITCODE}
}
$handoff=Join-Path $root 'local-access.dpapi'
if (-not (Test-Path -LiteralPath $handoff)) {throw '找不到本機 DPAPI 交接檔'}
$secret=ConvertTo-SecureString (Get-Content -LiteralPath $handoff -Raw)
$env:DEMO_ACCESS_PASSWORD=[Net.NetworkCredential]::new('', $secret).Password
$env:DEMO_ACCESS_USER='local-reviewer'
$env:DEMO_SESSION_SECRET=[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:HIGHWAY_MODE='demo'
$env:HIGHWAY_LOCAL_MVP='true'
$env:DEMO_STORAGE='local'
$env:DEMO_LOCAL_DIR=Join-Path $root 'test-data'
$env:DEMO_ALLOW_GEMINI='false'
$env:DEMO_ALLOW_RESET='false'
$env:NEXT_TELEMETRY_DISABLED='1'
foreach($name in 'GEMINI_API_KEY','GOOGLE_SPREADSHEET_ID','GOOGLE_PRIVATE_KEY','GOOGLE_SERVICE_ACCOUNT_EMAIL','DRIVE_CONTRACTS_FOLDER_ID','DRIVE_SUBMISSIONS_FOLDER_ID'){
  Remove-Item ('Env:'+ $name) -ErrorAction SilentlyContinue
}
$logs=Join-Path $root 'evidence'
try {
  $process=Start-Process -FilePath (Get-Command node).Source -ArgumentList 'node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1','--port','38312' -WorkingDirectory $app -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logs 'mvp-next.stdout.log') -RedirectStandardError (Join-Path $logs 'mvp-next.stderr.log')
  [IO.File]::WriteAllText($pidFile,[string]$process.Id)
  Write-Output '瀏覽器開啟 http://127.0.0.1:38312，帳號 local-reviewer。'
} finally {
  Remove-Item Env:DEMO_ACCESS_PASSWORD,Env:DEMO_SESSION_SECRET -ErrorAction SilentlyContinue
}
