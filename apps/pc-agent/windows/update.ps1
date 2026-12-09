# 내려받아 서명·sha256 을 확인한 배포판(zip)을 설치 폴더에 푼다. 설정·자격증명(사용자 APPDATA)은 건드리지 않는다.
# 실패 복구: 바꾸기 전에 지금 설치본을 백업 폴더에 복사해 두고, 복사 중 실패하면 백업으로 되돌린다.
$ErrorActionPreference = 'Stop'
function Out-Json($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)) }
$zip = $env:O4O_ZIP; $dir = $env:O4O_INSTALL_DIR
$tmp = $null; $bak = $null
try {
  if (-not (Test-Path $zip) -or -not (Test-Path (Join-Path $dir 'agent.mjs'))) { Out-Json @{ error = 'PATH' }; exit 0 }
  $tmp = Join-Path $env:TEMP ("o4o-agent-" + [guid]::NewGuid())
  Expand-Archive -Path $zip -DestinationPath $tmp -Force
  $src = if (Test-Path (Join-Path $tmp 'agent.mjs')) { $tmp } else { (Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName }
  if (-not (Test-Path (Join-Path $src 'agent.mjs'))) { Out-Json @{ error = 'ZIP_LAYOUT' }; exit 0 }

  $bak = Join-Path $env:TEMP ("o4o-agent-backup-" + [guid]::NewGuid())
  New-Item -ItemType Directory -Path $bak | Out-Null
  Copy-Item -Path (Join-Path $dir '*') -Destination $bak -Recurse -Force
  try {
    Copy-Item -Path (Join-Path $src '*') -Destination $dir -Recurse -Force
    if (-not (Test-Path (Join-Path $dir 'agent.mjs'))) { throw 'agent.mjs 가 없습니다.' }
  } catch {
    $msg = "$_"
    try {
      Copy-Item -Path (Join-Path $bak '*') -Destination $dir -Recurse -Force
      Out-Json @{ error = $msg; rolledBack = $true }
    } catch {
      Out-Json @{ error = $msg; rolledBack = $false; backup = $bak }
      $bak = $null
    }
    exit 0
  }
  Remove-Item $zip -Force -ErrorAction SilentlyContinue
  Out-Json @{ updated = $true }
} catch {
  Out-Json @{ error = $_.Exception.Message }
} finally {
  if ($tmp -and (Test-Path $tmp)) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
  if ($bak -and (Test-Path $bak)) { Remove-Item $bak -Recurse -Force -ErrorAction SilentlyContinue }
}
