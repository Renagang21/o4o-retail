# 보이는 최상위 창 목록(작업표시줄에 보이는 창 표시 포함). 창 제목은 이 PC 안에서 판단(로그인 창·같은 프로그램의 여러 창 구분)에 쓰고,
# 서버에는 같은 프로그램 창이 여러 개일 때 고르기용으로 짧게 줄인 것만 보낸다(연결 프로그램이 정한다).
. "$PSScriptRoot\common.ps1"
$fg = [O4OWin]::GetForegroundWindow().ToInt64()
$procs = @{}
$out = foreach ($w in [O4OWin]::List()) {
  $procId = [int]$w[1]
  if (-not $procs.ContainsKey($procId)) {
    $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
    $label = ''
    # 프로그램 설명(예: Microsoft Excel). 관리자 권한으로 실행된 프로그램 등은 읽지 못해 프로세스 이름만 쓴다
    if ($p) { try { $label = [string]$p.MainModule.FileVersionInfo.FileDescription } catch { $label = '' } }
    $procs[$procId] = @{ process = $(if ($p) { $p.ProcessName } else { '' }); label = $label }
  }
  [pscustomobject]@{ hwnd = [string]$w[0]; pid = $procId; process = $procs[$procId].process; label = $procs[$procId].label; title = $w[2]; minimized = [bool]$w[3]; owned = [bool]$w[4]; taskbar = [bool]$w[5]; foreground = ($w[0] -eq $fg) }
}
Out-Json @($out)
