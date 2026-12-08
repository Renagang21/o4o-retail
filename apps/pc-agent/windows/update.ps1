# 내려받아 sha256 을 확인한 배포판(zip)을 설치 폴더에 푼다. 설정·자격증명(사용자 APPDATA)은 건드리지 않는다.
$ErrorActionPreference = 'Stop'
function Out-Json($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)) }
try {
  $zip = $env:O4O_ZIP; $dir = $env:O4O_INSTALL_DIR
  if (-not (Test-Path $zip) -or -not (Test-Path (Join-Path $dir 'agent.mjs'))) { Out-Json @{ error = 'PATH' }; exit 0 }
  $tmp = Join-Path $env:TEMP ("o4o-agent-" + [guid]::NewGuid())
  Expand-Archive -Path $zip -DestinationPath $tmp -Force
  $src = if (Test-Path (Join-Path $tmp 'agent.mjs')) { $tmp } else { (Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName }
  if (-not (Test-Path (Join-Path $src 'agent.mjs'))) { Out-Json @{ error = 'ZIP_LAYOUT' }; exit 0 }
  Copy-Item -Path (Join-Path $src '*') -Destination $dir -Recurse -Force
  Remove-Item $tmp -Recurse -Force
  Remove-Item $zip -Force
  Out-Json @{ updated = $true }
} catch { Out-Json @{ error = $_.Exception.Message } }
