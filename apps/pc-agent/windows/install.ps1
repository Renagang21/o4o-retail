# O4O Retail 매장 PC 연결 프로그램 설치 (관리자 권한 필요 없음, Node.js 따로 설치 필요 없음).
#  1) 이 배포판을 %LOCALAPPDATA%\O4ORetailAgent\versions\<판> 에 복사하고 실행기(launcher.ps1)를 둔다
#  2) 로그인할 때 실행기를 띄우는 예약 작업 ‘O4O Retail PC 연결’ 등록·시작. 이후 업데이트는 자동(업무가 조용할 때)
#  3) 연결: 웹 화면 ‘매장 PC 연결’로 돌아가면 화면이 설치를 알아채고 자동으로 연결한다.
#     자동 연결이 안 되면 화면의 연결 코드(8자리)를 이 창에 넣는다(O4O Retail·retailtok 중 맞는 곳에 연결).
# 보통은 설치 파일(…-setup.cmd)을 한 번 실행한다. 압축본은 install.cmd. 시험 서버: install.ps1 -Server https://… -Code ABCD2345
# O4O Retail 과 retailtok 을 한 PC 에 함께 연결할 수 있다(서비스마다 연결을 따로 두므로 다시 설치해도 다른 연결은 그대로).
param(
  [string]$Server = '',
  [string]$Code = '',
  [string]$Name = $env:COMPUTERNAME
)
$ErrorActionPreference = 'Stop'
if ($Server -and $Server -notmatch '^https://') { Write-Host '서버 주소는 https:// 로 시작해야 합니다.'; exit 1 }

$src = Split-Path -Parent $PSScriptRoot
$version = (Get-Content (Join-Path $src 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$root = Join-Path $env:LOCALAPPDATA 'O4ORetailAgent'
$taskName = 'O4O Retail PC 연결'

# 실행 중인 연결 프로그램을 멈춘다(다시 설치·옛 0.4 설치 정리)
Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($root) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

New-Item -ItemType Directory -Force -Path $root | Out-Null
# 0.4 까지는 설치 폴더에 바로 풀었다: versions·state.json 말고는 지운다(설정·자격증명은 APPDATA 에 있어 그대로)
Get-ChildItem $root -Force | Where-Object { $_.Name -notin @('versions', 'state.json') } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

$dir = Join-Path $root "versions\$version"
if ((Resolve-Path $src).Path -ne $dir) {
  if (Test-Path $dir) { Remove-Item $dir -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  Copy-Item -Path (Join-Path $src '*') -Destination $dir -Recurse -Force
}
Copy-Item (Join-Path $dir 'windows\launcher.ps1') (Join-Path $root 'launcher.ps1') -Force
Copy-Item (Join-Path $dir 'windows\o4o-agent.cmd') (Join-Path $root 'o4o-agent.cmd') -Force

$node = Join-Path $dir 'node\node.exe'
if (-not (Test-Path $node)) {
  $g = Get-Command node -ErrorAction SilentlyContinue
  if (-not $g) { Write-Host '이 배포판에 Node.js 가 들어 있지 않습니다. O4O 화면에서 설치 파일을 다시 받으세요.'; exit 1 }
  $node = $g.Source
}

# 판 상태: 새로 설치한 판을 확정 판으로(이전 판은 되돌림용으로 남긴다)
$statePath = Join-Path $root 'state.json'
$prev = $null
if (Test-Path $statePath) { try { $prev = (Get-Content $statePath -Raw -Encoding UTF8 | ConvertFrom-Json).current } catch {} }
if ($prev -eq $version) { $prev = $null }
$state = [ordered]@{ current = $version; previous = $prev; pending = $null; attempts = 0; failed = $null }
[IO.File]::WriteAllText($statePath, ($state | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))

$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$action = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$root\launcher.ps1`"" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description 'O4O Retail 매장 PC 연결 프로그램(바깥으로만 접속, 자동 업데이트)' -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Host ''
Write-Host "설치했습니다(v$version). PC 를 켜고 로그인하면 자동으로 시작하고, 새 판은 업무가 없을 때 자동으로 바뀝니다."

function Pair-Code([string]$c) {
  Push-Location $dir
  if ($Server) { & $node agent.mjs pair --server $Server --code $c --name $Name } else { & $node agent.mjs pair --code $c --name $Name }
  $ok = $LASTEXITCODE -eq 0
  Pop-Location
  return $ok
}
if ($Code) {
  if (-not (Pair-Code $Code)) { Write-Host '연결하지 못했습니다. 화면에서 새 연결 코드를 받아 다시 실행하세요.'; exit 1 }
} else {
  Write-Host ''
  Write-Host '이제 웹 화면 ‘매장 PC 연결’로 돌아가세요. 화면이 이 프로그램을 알아채고 자동으로 연결합니다(이 창은 닫아도 됩니다).'
  Write-Host '자동 연결이 되지 않으면 화면에 보이는 연결 코드 8자리를 아래에 넣고 Enter 를 누르세요.'
  while ($true) {
    $c = (Read-Host '연결 코드(그냥 Enter 를 누르면 닫기)').Trim()
    if (-not $c) { break }
    if (Pair-Code $c) { Write-Host '연결했습니다. 웹 화면에 ‘연결됨’으로 보이면 끝입니다.'; break }
    Write-Host '코드가 맞지 않거나 시간이 지났습니다. 화면에서 ‘새 코드 받기’를 누르고 다시 넣으세요.'
  }
}
Write-Host "엑셀 폴더 등록(필요할 때만): `"$root\o4o-agent.cmd`" folder add 거래처엑셀 `"C:\자료\거래처`""
