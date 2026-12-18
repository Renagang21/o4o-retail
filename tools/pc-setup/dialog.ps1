$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object Windows.Forms.Form
$form.Text = "$brand · 매장 PC 연결"
$form.StartPosition = 'CenterScreen'
$form.ClientSize = New-Object Drawing.Size(430,230)
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.Font = New-Object Drawing.Font('Malgun Gothic',10)
$info = New-Object Windows.Forms.Label
$info.SetBounds(18,14,398,66)
$info.Text = "연결 주소  https://$brand.co.kr`nPC 이름  $env:COMPUTERNAME`n홈페이지에 표시된 연결 코드와 일치하는지 확인하세요."
$box = New-Object Windows.Forms.TextBox
$box.SetBounds(18,86,230,34)
$box.MaxLength = 8
$box.CharacterCasing = 'Upper'
$box.Font = New-Object Drawing.Font('Consolas',16)
$hint = New-Object Windows.Forms.Label
$hint.SetBounds(18,125,398,50)
$hint.Text = "자동 입력이 안 되면 홈페이지의 8자리를 입력하세요.`n버튼을 누른 뒤 설치 결과가 나올 때까지 기다려 주세요."
$ok = New-Object Windows.Forms.Button
$ok.SetBounds(254,178,154,36)
$ok.Text = '설치 및 연결'
$ok.Enabled = $false
$box.add_TextChanged({ $ok.Enabled = $box.Text -cmatch '^[A-HJ-NP-Z2-9]{8}$' })
try {
  $value = [Windows.Forms.Clipboard]::GetText()
  if ($value -cmatch "^O4O-PC:${brand}:([A-HJ-NP-Z2-9]{8})$") { $box.Text = $Matches[1] }
} catch { }
$ok.add_Click({ $form.DialogResult = 'OK' })
$form.Controls.AddRange(@($info,$box,$hint,$ok))
$form.AcceptButton = $ok
if ($form.ShowDialog() -eq 'OK') {
  [Console]::WriteLine($box.Text)
}
$form.Dispose()
