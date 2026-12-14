# O4O Retail 매장 PC 연결 프로그램 설치 (관리자 권한 필요 없음, Node.js 따로 설치 필요 없음).
#  1) 이 배포판을 %LOCALAPPDATA%\O4ORetailAgent\versions\<판> 에 복사하고 실행기(launcher.ps1)를 둔다
#  2) 연결 코드로 연결(화면 ‘매장 PC 연결’에서 받은 8자리, 2분 유효). 이미 연결된 PC 면 건너뛴다
#  3) 로그인할 때 실행기를 띄우는 예약 작업 ‘O4O Retail PC 연결’ 등록. 이후 업데이트는 자동(업무가 조용할 때)
# 보통은 압축을 푼 폴더의 install.cmd 를 두 번 누른다. 다른 서버: install.ps1 -Server https://… -Code ABCD2345
param(
  [string]$Server = 'https://o4o-retail.co.kr',
  [string]$Code = '',
  [string]$Name = $env:COMPUTERNAME
)
$ErrorActionPreference = 'Stop'
if ($Server -notmatch '^https://') { Write-Host '서버 주소는 https:// 로 시작해야 합니다.'; exit 1 }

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

$credential = Join-Path $env:APPDATA 'o4o-retail-agent\credential'
if (-not $Code -and -not (Test-Path $credential)) { $Code = (Read-Host 'O4O 화면 ‘매장 PC 연결’에서 받은 연결 코드 8자리').Trim() }
if ($Code) {
  Push-Location $dir
  & $node agent.mjs pair --server $Server --code $Code --name $Name
  $ok = $LASTEXITCODE -eq 0
  Pop-Location
  if (-not $ok) { Write-Host '연결하지 못했습니다. 화면에서 새 연결 코드를 받아 install.cmd 를 다시 실행하세요.'; exit 1 }
}

$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$action = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$root\launcher.ps1`"" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description 'O4O Retail 매장 PC 연결 프로그램(바깥으로만 접속, 자동 업데이트)' -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Host ''
Write-Host "설치했습니다(v$version). O4O 화면 ‘매장 PC 연결’에 ‘연결됨’으로 보이면 끝입니다."
Write-Host 'PC 를 켜고 로그인하면 자동으로 시작하고, 새 판은 업무가 없을 때 자동으로 바뀝니다.'
Write-Host "엑셀 폴더 등록(필요할 때만): `"$root\o4o-agent.cmd`" folder add 거래처엑셀 `"C:\자료\거래처`""
