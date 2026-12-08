# 앞에 있지 않아도 되는 읽기: 창 안 조작 요소의 종류·이름·자동화 ID 만 낸다(최대 150개, 이름 60자).
. "$PSScriptRoot\common.ps1"
. "$PSScriptRoot\uia.ps1"
$h = Get-Hwnd
if (-not [O4OWin]::IsWindow($h)) { Out-Json @{ error = 'PC_WINDOW_NOT_FOUND' }; exit 0 }
$out = foreach ($x in (Get-O4OElements $h | Select-Object -First 150)) {
  $name = if ($x.password) { '' } else { [string]$x.name }
  if ($name.Length -gt 60) { $name = $name.Substring(0, 60) }
  [pscustomobject]@{ type = $x.type; name = $name; automationId = [string]$x.automationId; enabled = [bool]$x.enabled; password = [bool]$x.password }
}
Out-Json @{ elements = @($out) }
