package main

import (
 "bytes"
 _ "embed"
 "os"
 "os/exec"
 "path/filepath"
 "regexp"
 "syscall"
 "unsafe"
)

//go:embed dialog.ps1
var dialog string

func notice(text string) {
 title,_:=syscall.UTF16PtrFromString(service+" PC")
 body,_:=syscall.UTF16PtrFromString(text)
 syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0,uintptr(unsafe.Pointer(body)),uintptr(unsafe.Pointer(title)),0)
}

func ps(dir, script string) *exec.Cmd {
 exe:=filepath.Join(os.Getenv("SystemRoot"),"System32","WindowsPowerShell","v1.0","powershell.exe")
 cmd:=exec.Command(exe,"-NoProfile","-STA","-Command",script)
 cmd.Dir=dir
 cmd.SysProcAttr=&syscall.SysProcAttr{HideWindow:true}
 return cmd
}

func main(){
 if service!="o4o-retail" && service!="retailtok"{return}
 appdata:=os.Getenv("APPDATA")
 if appdata==""{notice("Windows 사용자 폴더를 찾지 못했습니다.");return}
 for _,file:=range []string{"credential","config.json"}{
  if _,err:=os.Stat(filepath.Join(appdata,"o4o-retail-agent",file));!os.IsNotExist(err){
   notice("이 Windows 계정에는 기존 PC 연결 정보가 있습니다. 설정을 보호하기 위해 설치를 중단했습니다. 기존 연결을 확인해 주세요.")
   return
  }
 }
 dir,err:=os.MkdirTemp("","o4o-setup-")
 if err!=nil{notice("임시 폴더를 만들 수 없습니다.");return}
 defer os.RemoveAll(dir)
 // 서비스명만 고정해 전달한다. 클립보드 내용은 명령·파일명·주소에 포함하지 않는다.
 ask:=ps(dir,"$brand='"+service+"'\n"+dialog)
 out,err:=ask.Output()
 if err!=nil{notice("설치 화면을 열지 못했습니다. Windows PowerShell 사용 설정을 확인하세요.");return}
 code:=bytes.TrimSpace(out)
 if !regexp.MustCompile(`^[A-HJ-NP-Z2-9]{8}$`).Match(code){return}
 root,err:=download(dir)
 if err!=nil{notice("PC 프로그램을 받거나 서명을 확인하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 실행하세요.");return}
 // 기존 서명 배포판의 설치 스크립트 사용. 매장·회원 인증은 해당 서비스의 1회 코드로만 한다.
 cmd:=ps(root,`$ErrorActionPreference='Stop'; $code=[Console]::ReadLine(); if ($code -cnotmatch '^[A-HJ-NP-Z2-9]{8}$'){exit 1}; Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned -Force; & '.\windows\install.ps1' -Server 'https://`+service+`.co.kr' -Code $code; if ($LASTEXITCODE) {exit 1}`)
 cmd.Stdin=bytes.NewReader(append(code,'\n'))
 if cmd.Run()!=nil{notice("설치를 완료하지 못했습니다. 홈페이지에서 연결 상태와 코드 만료 여부를 먼저 확인하세요.");return}
 notice("설치가 끝났습니다. 홈페이지에 ‘연결됨’이 표시되면 저장한 코드를 삭제하세요.")
}
