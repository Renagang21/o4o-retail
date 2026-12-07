# 앞에 있는 창 하나에 입력 1회: 왼쪽 클릭(창 안 0~1 위치) · 한 줄 글자 · ENTER/TAB/ESC.
# 실행 직전에 그 창이 앞에 있지 않으면 아무것도 하지 않는다.
. "$PSScriptRoot\common.ps1"
$h = Get-Hwnd
if ([O4OWin]::GetForegroundWindow() -ne $h) { Out-Json @{ error = 'PC_WINDOW_NOT_FOREGROUND' }; exit 0 }
switch ($env:O4O_ACTION) {
  'click' {
    $x = [double]::Parse($env:O4O_X, [Globalization.CultureInfo]::InvariantCulture)
    $y = [double]::Parse($env:O4O_Y, [Globalization.CultureInfo]::InvariantCulture)
    if ($x -lt 0 -or $x -gt 1 -or $y -lt 0 -or $y -gt 1) { Out-Json @{ error = 'PC_INPUT_OUT_OF_BOUNDS' }; exit 0 }
    $r = New-Object O4OWin+RECT
    [void][O4OWin]::GetClientRect($h, [ref]$r)
    $p = New-Object O4OWin+POINT
    $p.X = [int][Math]::Round(($r.Right - 1) * $x); $p.Y = [int][Math]::Round(($r.Bottom - 1) * $y)
    [void][O4OWin]::ClientToScreen($h, [ref]$p)
    $n = [O4OWin]::Click($p.X, $p.Y)
    Out-Json @{ done = 'click'; sent = $n }
  }
  'type' {
    $t = $env:O4O_TEXT
    if ([string]::IsNullOrEmpty($t) -or $t.Length -gt 500 -or $t -match '[\x00-\x1f\x7f]') { Out-Json @{ error = 'PC_INPUT_TEXT' }; exit 0 }
    $n = [O4OWin]::Type($t)
    Out-Json @{ done = 'type'; sent = $n; typedLength = $t.Length }
  }
  'key' {
    $vk = @{ ENTER = 0x0D; TAB = 0x09; ESC = 0x1B }[$env:O4O_KEY]
    if (-not $vk) { Out-Json @{ error = 'PC_INPUT_KEY' }; exit 0 }
    $n = [O4OWin]::Press([uint16]$vk)
    Out-Json @{ done = 'key'; sent = $n; key = $env:O4O_KEY }
  }
  default { Out-Json @{ error = 'PC_INPUT_ACTION' } }
}
