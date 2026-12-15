# 서명·sha256 을 확인한 새 판(zip)을 versions\<새 판> 에 따로 푼다. 실행 중인 판·설정·자격증명은 건드리지 않는다.
# 바꾸기(새 판 시작)와 실패 때 되돌리기는 실행기(launcher.ps1)와 agent.mjs 의 launch-plan 이 맡는다.
$ErrorActionPreference = 'Stop'
function Out-Json($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)) }
$zip = $env:O4O_ZIP; $target = $env:O4O_TARGET
$tmp = $null
try {
  if (-not (Test-Path $zip) -or -not $target) { Out-Json @{ error = 'PATH' }; exit 0 }
  $tmp = "$target.tmp"
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  Expand-Archive -Path $zip -DestinationPath $tmp -Force
  $src = if (Test-Path (Join-Path $tmp 'agent.mjs')) { $tmp } else { (Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName }
  if (-not (Test-Path (Join-Path $src 'agent.mjs'))) { Out-Json @{ error = 'ZIP_LAYOUT' }; exit 0 }
  if (Test-Path $target) { Remove-Item $target -Recurse -Force }
  Move-Item -Path $src -Destination $target
  Out-Json @{ staged = $true }
} catch {
  Out-Json @{ error = $_.Exception.Message }
} finally {
  if ($tmp -and (Test-Path $tmp)) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}
