# 앞에 있는 창 안의 조작 요소 하나를 이름 또는 자동화 ID 로 찾아 누르거나(invoke) 입력칸에 값을 넣는다(set).
# 정확히 하나일 때만, 비밀번호 칸은 다루지 않는다. 실행 직전에 창이 앞에 있지 않으면 멈춘다.
. "$PSScriptRoot\common.ps1"
. "$PSScriptRoot\uia.ps1"
$h = Get-Hwnd
if ([O4OWin]::GetForegroundWindow() -ne $h) { Out-Json @{ error = 'PC_WINDOW_NOT_FOREGROUND' }; exit 0 }
$all = Get-O4OElements $h
$m = @($all | Where-Object { ($env:O4O_AUTOMATION_ID -and $_.automationId -eq $env:O4O_AUTOMATION_ID) -or (-not $env:O4O_AUTOMATION_ID -and $env:O4O_ELEMENT_NAME -and $_.name -eq $env:O4O_ELEMENT_NAME) })
if ($env:O4O_ELEMENT_TYPE) { $m = @($m | Where-Object { $_.type -eq $env:O4O_ELEMENT_TYPE }) }
if ($m.Count -eq 0) { Out-Json @{ error = 'PC_ELEMENT_NOT_FOUND' }; exit 0 }
if ($m.Count -gt 1) { Out-Json @{ error = 'PC_ELEMENT_AMBIGUOUS'; count = $m.Count }; exit 0 }
$x = $m[0]
if ($x.password) { Out-Json @{ error = 'PC_ELEMENT_SENSITIVE' }; exit 0 }
if (-not $x.enabled) { Out-Json @{ error = 'PC_ELEMENT_DISABLED' }; exit 0 }
$P = [System.Windows.Automation.InvokePattern]; $V = [System.Windows.Automation.ValuePattern]
$Tg = [System.Windows.Automation.TogglePattern]; $S = [System.Windows.Automation.SelectionItemPattern]
$Ex = [System.Windows.Automation.ExpandCollapsePattern]
$pat = $null
if ($env:O4O_ELEMENT_ACTION -eq 'set') {
  $t = $env:O4O_TEXT
  if ([string]::IsNullOrEmpty($t) -or $t.Length -gt 500 -or $t -match '[\x00-\x1f\x7f]') { Out-Json @{ error = 'PC_INPUT_TEXT' }; exit 0 }
  if ($x.el.TryGetCurrentPattern($V::Pattern, [ref]$pat) -and -not $pat.Current.IsReadOnly) { $pat.SetValue($t); Out-Json @{ done = 'set'; type = $x.type; typedLength = $t.Length }; exit 0 }
  Out-Json @{ error = 'PC_ELEMENT_NOT_EDITABLE' }; exit 0
}
if ($x.el.TryGetCurrentPattern($P::Pattern, [ref]$pat)) { $pat.Invoke(); Out-Json @{ done = 'invoke'; type = $x.type }; exit 0 }
if ($x.el.TryGetCurrentPattern($Tg::Pattern, [ref]$pat)) { $pat.Toggle(); Out-Json @{ done = 'toggle'; type = $x.type }; exit 0 }
if ($x.el.TryGetCurrentPattern($S::Pattern, [ref]$pat)) { $pat.Select(); Out-Json @{ done = 'select'; type = $x.type }; exit 0 }
if ($x.el.TryGetCurrentPattern($Ex::Pattern, [ref]$pat)) { $pat.Expand(); Out-Json @{ done = 'expand'; type = $x.type }; exit 0 }
Out-Json @{ error = 'PC_ELEMENT_NOT_INVOKABLE' }
