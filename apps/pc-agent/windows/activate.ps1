# 창 하나를 앞으로 가져온다 (최소화돼 있으면 되살린다). 창을 닫거나 프로세스를 끝내지 않는다.
. "$PSScriptRoot\common.ps1"
$h = Get-Hwnd
if (-not [O4OWin]::IsWindow($h)) { Out-Json @{ error = 'PC_WINDOW_NOT_FOUND' }; exit 0 }
if ([O4OWin]::IsIconic($h)) { [void][O4OWin]::ShowWindow($h, 9) }
[void][O4OWin]::SetForegroundWindow($h)
Start-Sleep -Milliseconds 300
Out-Json @{ foreground = ([O4OWin]::GetForegroundWindow() -eq $h) }
