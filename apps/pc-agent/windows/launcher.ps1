# O4O Retail PC 연결 프로그램 실행기. 로그인 때 예약 작업이 띄우고, 연결 프로그램이 끝나면 다시 띄운다.
#  - 띄울 판은 확정된 판(current)의 agent.mjs launch-plan 이 고른다(새 판 시험·3번 실패 시 이전 판으로 되돌림).
#  - 끝난 코드: 3 = 새 판을 받아 둠(바로 다시 띄움), 2 = 연결이 끊김(5분 뒤), 그 밖 = 30초 뒤.
#  - 함께 배포한 node\node.exe 를 쓰고, 없으면 PC 에 설치된 node 를 쓴다.
$root = $PSScriptRoot
$log = Join-Path $root 'agent.log'
function NodeFor($v) {
  $n = Join-Path $root "versions\$v\node\node.exe"
  if (Test-Path $n) { return $n }
  $g = Get-Command node -ErrorAction SilentlyContinue
  if ($g) { return $g.Source }
  return $null
}
function CurrentVersion {
  try { return (Get-Content (Join-Path $root 'state.json') -Raw -Encoding UTF8 | ConvertFrom-Json).current } catch { return $null }
}
while ($true) {
  if ((Test-Path $log) -and (Get-Item $log).Length -gt 1MB) { Move-Item $log "$log.1" -Force }
  $cur = CurrentVersion
  $node = if ($cur) { NodeFor $cur } else { $null }
  if (-not $node) { Add-Content $log "[$(Get-Date)] 설치가 손상되었습니다. 설치 파일을 다시 실행하세요."; Start-Sleep 300; continue }
  $v = $cur
  try {
    $plan = (& $node (Join-Path $root "versions\$cur\agent.mjs") launch-plan | Select-Object -Last 1) | ConvertFrom-Json
    if ($plan.version) { $v = $plan.version }
  } catch { $v = $cur }
  $dir = Join-Path $root "versions\$v"
  $node = NodeFor $v
  Push-Location $dir
  & $node (Join-Path $dir 'agent.mjs') run *>> $log
  $code = $LASTEXITCODE
  Pop-Location
  if ($code -eq 3) { continue }
  if ($code -eq 2) { Start-Sleep 300 } else { Start-Sleep 30 }
}
