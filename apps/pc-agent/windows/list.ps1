# 보이는 최상위 창 목록. 창 제목은 이 PC 안에서만 쓰이고(로그인 창 판단) 서버로 보내지 않는다.
. "$PSScriptRoot\common.ps1"
$fg = [O4OWin]::GetForegroundWindow().ToInt64()
$names = @{}
$out = foreach ($w in [O4OWin]::List()) {
  $procId = [int]$w[1]
  if (-not $names.ContainsKey($procId)) {
    $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
    $names[$procId] = if ($p) { $p.ProcessName } else { '' }
  }
  [pscustomobject]@{ hwnd = [string]$w[0]; pid = $procId; process = $names[$procId]; title = $w[2]; minimized = [bool]$w[3]; owned = [bool]$w[4]; foreground = ($w[0] -eq $fg) }
}
Out-Json @($out)
