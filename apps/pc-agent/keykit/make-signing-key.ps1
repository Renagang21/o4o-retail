# O4O PC 연결 프로그램 배포판 서명 키 도우미 (대표자 PC 에서 한 번).
#  - 비밀키는 이 PC 의 사용자 폴더(O4O-signing-key)에만 만든다. 어디에도 자동으로 보내지 않는다.
#  - 공개키 한 줄만 클립보드에 복사해 개발 세션에 채팅으로 보낸다.
#  - GitHub 비밀값 등록은 대표자가 GitHub 설정 화면에서 직접 붙여 넣는다(붙여 넣은 뒤 클립보드를 지운다).
#  - PC 에 Node.js 가 없으면 nodejs.org 에서 고정된 판을 임시 폴더에 받아(sha256 확인) 쓰고 끝나면 지운다.
$ErrorActionPreference = 'Stop'
$repo = 'https://github.com/Renagang21/o4o-retail'
$here = $PSScriptRoot
$agentDir = Split-Path -Parent $here
$keyDir = Join-Path $env:USERPROFILE 'O4O-signing-key'
$keyPath = Join-Path $keyDir 'o4o-pc-agent-signing.pem'
$pubPath = Join-Path $keyDir 'public-key.txt'
$tmp = $null

function Pause-Step($msg) { Write-Host ''; Read-Host "$msg (Enter)" | Out-Null }

try {
  Write-Host '=== O4O PC 연결 프로그램 서명 키 도우미 ==='
  Write-Host '비밀키는 이 PC 에만 만들어지고 자동으로 어디에도 보내지 않습니다.'
  Write-Host ''

  # 0) 저장소 전체를 푼 폴더의 apps\pc-agent\keykit 에서 실행해야 한다(keygen.mjs·node-runtime.json 필요)
  $keygen = Join-Path $agentDir 'scripts\keygen.mjs'
  if (-not (Test-Path $keygen) -or -not (Test-Path (Join-Path $agentDir 'node-runtime.json'))) {
    throw "저장소 전체 zip 을 푼 폴더의 apps\pc-agent\keykit 안에서 실행해 주세요(지금 위치: $here)."
  }

  # 1) Node.js 준비(22 이상이면 이 PC 의 것을 쓴다). 버전은 'v22.x.y' 글자에서 읽는다(PowerShell 5.1 인자 따옴표 문제 피함)
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if ($node) { try { if ([int](((& $node --version) -replace '^v', '').Split('.')[0]) -lt 22) { $node = $null } } catch { $node = $null } }
  if (-not $node) {
    $rt = Get-Content (Join-Path $agentDir 'node-runtime.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $tmp = Join-Path $env:TEMP ('o4o-keykit-' + [guid]::NewGuid())
    New-Item -ItemType Directory -Path $tmp | Out-Null
    $zip = Join-Path $tmp $rt.file
    Write-Host "필요한 프로그램(Node.js $($rt.version))을 잠시 내려받습니다(끝나면 지웁니다)..."
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/v$($rt.version)/$($rt.file)" -OutFile $zip
    if ((Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() -ne $rt.sha256) { throw '내려받은 파일의 확인값(sha256)이 맞지 않아 멈췄습니다.' }
    Expand-Archive -Path $zip -DestinationPath $tmp -Force
    $node = Join-Path $tmp (($rt.file -replace '\.zip$', '') + '\node.exe')
  }

  # 2) 키 만들기(이미 있으면 그대로 두고 공개키만 다시 보여 준다)
  if (Test-Path $keyPath) {
    Write-Host "이미 만든 키가 있습니다: $keyPath (새로 만들지 않습니다)"
    $out = & $node $keygen --show $keyPath
  } else {
    New-Item -ItemType Directory -Force -Path $keyDir | Out-Null
    $out = & $node $keygen $keyPath
  }
  if ($LASTEXITCODE -ne 0) { throw '키를 만들지 못했습니다.' }
  $pub = ([regex]::Match(($out -join "`n"), 'MCow[A-Za-z0-9+/=]{40,}')).Value
  if (-not $pub) { throw '공개키를 읽지 못했습니다.' }
  [IO.File]::WriteAllText($pubPath, $pub + "`r`n")

  # 3) 공개키 보내기
  Set-Clipboard -Value $pub
  Write-Host ''
  Write-Host '[1/3] 공개키(공개되어도 되는 값)를 클립보드에 복사했습니다:'
  Write-Host "      $pub"
  Write-Host '      개발 세션 채팅에 붙여 넣어 보내 주세요(Ctrl+V). 같은 값이 public-key.txt 에도 있습니다.'
  Pause-Step '보냈으면'

  # 4) 백업
  Write-Host ''
  Write-Host '[2/3] 비밀키 백업: 지금 열리는 폴더(O4O-signing-key)를 USB 두 개에 각각 복사해 두세요.'
  Write-Host '      USB 하나는 다른 곳에 보관합니다. 클라우드 드라이브·메일·채팅에는 올리지 않습니다.'
  Start-Process explorer.exe $keyDir
  Pause-Step '복사했으면'

  # 5) GitHub 비밀값 등록(대표자가 직접)
  Write-Host ''
  Write-Host '[3/3] GitHub 비밀값 등록'
  Write-Host '      Enter 를 누르면 비밀키 내용을 클립보드에 복사하고 GitHub 환경 설정 화면을 엽니다.'
  Write-Host "      pc-agent-release → Environment secrets → Add secret → 이름 PC_AGENT_SIGNING_KEY → 값 칸에 Ctrl+V → Add secret"
  Write-Host '      (환경이 아직 없으면 안내서 6-2 순서로 먼저 만듭니다)'
  Pause-Step '준비되면'
  Set-Clipboard -Value (Get-Content $keyPath -Raw)
  Start-Process "$repo/settings/environments"
  Pause-Step '붙여 넣고 저장했으면 클립보드를 지웁니다'
  Set-Clipboard -Value ' '
  Write-Host ''
  Write-Host '끝났습니다. 클립보드를 지웠습니다. 개발 세션이 공개키를 넣은 뒤 Actions 의 pc-agent-release 를 check 로 실행하면 설정을 확인할 수 있습니다.'
} catch {
  Write-Host ''
  Write-Host "멈췄습니다: $($_.Exception.Message)"
  Write-Host '이 화면을 사진으로 찍어 개발 세션에 보내 주세요(비밀키 내용은 화면에 나오지 않습니다).'
} finally {
  if ($tmp -and (Test-Path $tmp)) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}
