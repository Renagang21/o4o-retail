# UI Automation 공통: 등록 프로그램 창 하나 안의 조작 요소(버튼·메뉴·탭·입력칸 등)만 다룬다.
# 표·목록의 내용, 입력칸에 들어 있는 값, 비밀번호 칸 이름은 읽지 않는다.
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$AE = [System.Windows.Automation.AutomationElement]
$CT = [System.Windows.Automation.ControlType]
$O4OAllowedTypes = @{
  'Button' = $CT::Button; 'MenuItem' = $CT::MenuItem; 'TabItem' = $CT::TabItem; 'Hyperlink' = $CT::Hyperlink
  'CheckBox' = $CT::CheckBox; 'RadioButton' = $CT::RadioButton; 'Edit' = $CT::Edit; 'ComboBox' = $CT::ComboBox
}
function Get-O4OElements([IntPtr]$h) {
  $root = $AE::FromHandle($h)
  $conds = foreach ($t in $O4OAllowedTypes.Values) { New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, $t) }
  $or = New-Object System.Windows.Automation.OrCondition($conds)
  $found = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $or)
  $list = @()
  foreach ($e in $found) {
    $c = $e.Current
    if ($c.IsOffscreen) { continue }
    $type = $c.ControlType.ProgrammaticName -replace '^ControlType\.', ''
    $list += [pscustomobject]@{ el = $e; name = $c.Name; type = $type; automationId = $c.AutomationId; enabled = $c.IsEnabled; password = $c.IsPassword }
    if ($list.Count -ge 300) { break }
  }
  return $list
}
