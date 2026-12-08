# 자동 시작을 끄고 설치 폴더를 지운다. 연결 해제는 화면 ‘PC 연결’에서 하면 서버 쪽 자격증명도 무효가 된다.
param([switch]$KeepConfig)
$taskName = 'O4O Retail PC 연결'
Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
$dest = Join-Path $env:LOCALAPPDATA 'O4ORetailAgent'
if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
if (-not $KeepConfig) {
  $cfg = Join-Path $env:APPDATA 'o4o-retail-agent'
  if (Test-Path $cfg) { Remove-Item $cfg -Recurse -Force }
}
Write-Host '제거했습니다. 화면 ‘PC 연결’에서 이 PC 를 해제하세요.'
