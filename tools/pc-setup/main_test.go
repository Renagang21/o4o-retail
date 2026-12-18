package main

import (
 "archive/zip"
 "bytes"
 "crypto/ed25519"
 "crypto/rand"
 "crypto/sha256"
 "crypto/x509"
 "encoding/base64"
 "encoding/hex"
 "testing"
)

func TestRelease(t *testing.T){
 pub,priv,_:=ed25519.GenerateKey(rand.Reader)
 der,_:=x509.MarshalPKIXPublicKey(pub)
 key:=base64.StdEncoding.EncodeToString(der)
 var buf bytes.Buffer
 z:=zip.NewWriter(&buf)
 for _,file:=range []string{"agent.mjs","node/node.exe","windows/install.ps1"}{
  w,_:=z.Create("o4o-pc-agent-0.5.0/"+file)
  w.Write([]byte("test"))
 }
 z.Close()
 sum:=sha256.Sum256(buf.Bytes())
 hash:=hex.EncodeToString(sum[:])
 sig:=ed25519.Sign(priv,[]byte("o4o-pc-agent:0.5.0:"+hash))
 m:=manifest{"0.5.0",hash,base64.StdEncoding.EncodeToString(sig)}
 if !verify(m,key)||verify(m,publicKey){t.Fatal("signature")}
 if _,err:=unpack(t.TempDir(),buf.Bytes(),m);err!=nil{t.Fatal(err)}
 if _,err:=unpack(t.TempDir(),[]byte("broken"),m);err==nil{t.Fatal("digest")}
 m.Version="0.5.1"
 if verify(m,key){t.Fatal("version substitution")}
}
