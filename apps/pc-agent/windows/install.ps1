# O4O Retail 매장 PC 연결 프로그램 설치 (관리자 권한 필요 없음).
#  1) 이 폴더(압축을 푼 배포판)를 %LOCALAPPDATA%\O4ORetailAgent 로 복사
#  2) Node.js 22 이상 확인(없으면 설치 안내 후 멈춤)
#  3) 연결 코드로 연결(화면 ‘PC 연결’에서 받은 8자리, 2분 유효)
#  4) 로그인할 때 자동으로 시작하는 예약 작업 ‘O4O Retail PC 연결’ 등록(끊기면 1분 뒤 다시 시작)
# 사용: powershell -ExecutionPolicy Bypass -File install.ps1 -Server https://o4o-retail.co.kr -Code ABCD2345 -Name "카운터 PC"
param(
  [Parameter(Mandatory = $true)][string]$Server,
  [string]$Code = '',
  [string]$Name = $env:COMPUTERNAME
)
$ErrorActionPreference = 'Stop'
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Write-Host 'Node.js 가 없습니다. https://nodejs.org 에서 LTS(22 이상)를 설치한 뒤 다시 실행하세요.'; exit 1 }
$ver = (& node -p 'process.versions.node.split(".")[0]')
if ([int]$ver -lt 22) { Write-Host "Node.js $ver 입니다. 22 이상으로 업데이트하세요."; exit 1 }
if ($Server -notmatch '^https://') { Write-Host '서버 주소는 https:// 로 시작해야 합니다.'; exit 1 }

$src = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $env:LOCALAPPDATA 'O4ORetailAgent'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Copy-Item -Path (Join-Path $src '*') -Destination $dest -Recurse -Force
Push-Location $dest
if (-not (Test-Path (Join-Path $dest 'node_modules'))) { & npm install --omit=dev --no-audit --no-fund | Out-Null }
if ($Code) { & node agent.mjs pair --server $Server --code $Code --name $Name; if ($LASTEXITCODE -ne 0) { Pop-Location; exit 1 } }
Pop-Location

$taskName = 'O4O Retail PC 연결'
$action = New-ScheduledTaskAction -Execute (Get-Command node).Source -Argument "`"$dest\agent.mjs`" run" -WorkingDirectory $dest
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description 'O4O Retail 매장 PC 연결 프로그램(바깥으로만 접속)' -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Host "설치했습니다: $dest"
Write-Host "로그인할 때 자동으로 시작합니다(예약 작업 '$taskName'). 폴더·프로그램 등록: node `"$dest\agent.mjs`" folder add <별칭> <경로>"
