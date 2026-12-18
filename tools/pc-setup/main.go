// Windows 첫 설치 전용. 두 서비스는 같은 서명 배포판을 사용하되 연결 서버는 빌드 시 고정한다.
package main

import (
 "archive/zip"
 "bytes"
 "crypto/ed25519"
 "crypto/sha256"
 "crypto/x509"
 "encoding/base64"
 "encoding/hex"
 "encoding/json"
 "errors"
 "fmt"
 "io"
 "net/http"
 "os"
 "path/filepath"
 "regexp"
 "time"
)

const releases = "https://o4o-retail.co.kr/api/public/pc-agent/"
const publicKey = "MCowBQYDK2VwAyEAbf3wsgpV9IU+a9kc2hGzUzwPAgQCtTuqRbZMO0RIWT0="
var service = "o4o-retail"

type manifest struct { Version, Sha256, Signature string }

func verify(m manifest, key string) bool {
 if !regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+$`).MatchString(m.Version) || len(m.Sha256)!=64 { return false }
 der, err := base64.StdEncoding.DecodeString(key)
 if err != nil { return false }
 parsed, err := x509.ParsePKIXPublicKey(der)
 pub, ok := parsed.(ed25519.PublicKey)
 sig, bad := base64.StdEncoding.DecodeString(m.Signature)
 return err == nil && ok && bad == nil && ed25519.Verify(pub, []byte("o4o-pc-agent:"+m.Version+":"+m.Sha256), sig)
}

func get(file string, limit int64) ([]byte,error) {
 client := http.Client{Timeout: 3*time.Minute, CheckRedirect: func(*http.Request,[]*http.Request) error{return http.ErrUseLastResponse}}
 r,err:=client.Get(releases+file)
 if err!=nil{return nil,err}
 defer r.Body.Close()
 if r.StatusCode!=200{return nil,fmt.Errorf("HTTP %d", r.StatusCode)}
 return io.ReadAll(io.LimitReader(r.Body,limit))
}

func unpack(dir string, data []byte, m manifest) (string,error) {
 sum:=sha256.Sum256(data)
 if hex.EncodeToString(sum[:])!=m.Sha256{return "",errors.New("hash")}
 z,err:=zip.NewReader(bytes.NewReader(data),int64(len(data)))
 if err!=nil{return "",err}
 for _,f:=range z.File{
  if !filepath.IsLocal(f.Name)||f.Mode()&os.ModeSymlink!=0{return "",errors.New("path")}
  if f.FileInfo().IsDir(){continue}
  path:=filepath.Join(dir,f.Name)
  if err=os.MkdirAll(filepath.Dir(path),0700);err!=nil{return "",err}
  src,err:=f.Open()
  if err!=nil{return "",err}
  out,err:=os.OpenFile(path,os.O_WRONLY|os.O_CREATE|os.O_EXCL,0600)
  if err!=nil{src.Close();return "",err}
  _,err=io.Copy(out,src)
  src.Close()
  closed:=out.Close()
  if err!=nil{return "",err}
  if closed!=nil{return "",closed}
 }
 root:=filepath.Join(dir,"o4o-pc-agent-"+m.Version)
 for _,file:=range []string{"windows/install.ps1","node/node.exe","agent.mjs"}{
  info,err:=os.Stat(filepath.Join(root,file))
  if err!=nil||!info.Mode().IsRegular(){return "",errors.New("missing")}
 }
 return root,nil
}

func download(dir string)(string,error){
 meta,err:=get("latest.json",4096)
 var m manifest
 if err!=nil||json.Unmarshal(meta,&m)!=nil||!verify(m,publicKey){return "",errors.New("manifest")}
 data,err:=get("o4o-pc-agent-"+m.Version+".zip",128<<20)
 if err!=nil{return "",err}
 return unpack(dir,data,m)
}
