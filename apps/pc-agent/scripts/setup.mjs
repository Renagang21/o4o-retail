// 한 번 실행하는 설치 파일(…-setup.cmd): 배포판 zip 을 파일 뒤에 붙인 명령 파일이다(약국 O4O 설치판 방식).
// 두 번 누르면 PowerShell 이 자기 파일 끝의 zip 을 임시 폴더에 꺼내 sha256 을 확인하고, 압축을 풀어 install.ps1 을 실행한다.
//  - 사용자가 압축을 풀 필요가 없다. 머리 부분은 영문·ASCII 만 쓴다(명령 창 코드 페이지와 상관없게).
//  - 머리 끝의 exit 뒤로는 명령 창이 읽지 않는다. 맨 끝 16바이트: 'O4OZIP1!' + zip 시작 위치(int64, little-endian)
//  - 자동 업데이트는 그대로 서명된 zip 을 쓴다. 이 파일은 첫 설치용이다.
import { createHash } from 'node:crypto';

const MAGIC = 'O4OZIP1!';

export function buildSetup(zip) {
  const sha = createHash('sha256').update(zip).digest('hex');
  const ps = [
    "$ErrorActionPreference='Stop'",
    "$f=[IO.File]::OpenRead($env:O4O_SETUP)",
    "$d=Join-Path $env:TEMP ('o4o-retail-setup-'+[guid]::NewGuid())",
    'New-Item -ItemType Directory $d | Out-Null',
    "$z=Join-Path $d 'agent.zip'",
    'try { $r=New-Object IO.BinaryReader($f); $f.Position=$f.Length-16; ' +
      `if([Text.Encoding]::ASCII.GetString($r.ReadBytes(8)) -ne '${MAGIC}'){throw 'Broken setup file. Download it again.'}; ` +
      '$o=$r.ReadInt64(); $n=$f.Length-16-$o; $w=[IO.File]::Create($z); $f.Position=$o; $b=New-Object byte[] 1048576; ' +
      'while($n -gt 0){ $k=$f.Read($b,0,[int][Math]::Min([long]$b.Length,$n)); if($k -le 0){throw \'Broken setup file.\'}; $w.Write($b,0,$k); $n-=$k }; $w.Close() } finally { $f.Close() }',
    `if((Get-FileHash $z -Algorithm SHA256).Hash.ToLower() -ne '${sha}'){throw 'Broken setup file. Download it again.'}`,
    'Expand-Archive -Path $z -DestinationPath $d -Force',
    "$i=Get-ChildItem $d -Recurse -Filter install.ps1 | Select-Object -First 1",
    '& $i.FullName; $c=$LASTEXITCODE',
    'Remove-Item $d -Recurse -Force -ErrorAction SilentlyContinue',
    'exit $c',
  ].join('; ');
  if (/[%"\r\n]/.test(ps)) throw new Error('설치 머리 명령에 % · 큰따옴표 · 줄바꿈을 쓸 수 없습니다(명령 창이 바꿔 읽음).');
  const header = Buffer.from(
    [
      '@echo off',
      'rem O4O Retail PC connection setup: double-click to install. The program package is attached at the end of this file.',
      'chcp 65001 >nul',
      'set "O4O_SETUP=%~f0"',
      `"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -Command "${ps}"`,
      'set "O4O_EXIT=%ERRORLEVEL%"',
      'echo.',
      'pause',
      'exit /b %O4O_EXIT%',
      '',
    ].join('\r\n'),
    'ascii',
  );
  const footer = Buffer.alloc(16);
  footer.write(MAGIC, 0, 'ascii');
  footer.writeBigInt64LE(BigInt(header.length), 8);
  return Buffer.concat([header, zip, footer]);
}

/** 설치 파일에서 zip 을 다시 꺼낸다(시험용, PowerShell 머리와 같은 규칙) */
export function extractSetup(file) {
  const tail = file.subarray(file.length - 16);
  if (tail.subarray(0, 8).toString('ascii') !== MAGIC) throw new Error('BROKEN');
  const offset = Number(tail.readBigInt64LE(8));
  return file.subarray(offset, file.length - 16);
}
