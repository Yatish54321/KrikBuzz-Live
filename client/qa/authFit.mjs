import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const profile=await mkdtemp(join(tmpdir(),"krik-auth-fit-"));
const port=19273, chrome=process.env.CHROME_BIN||"C:/Program Files/Google/Chrome/Application/chrome.exe";
const proc=spawn(chrome,["--headless=new","--disable-gpu","--disable-extensions","--no-first-run","--remote-debugging-port="+port,"--user-data-dir="+profile,"about:blank"],{windowsHide:true,stdio:"ignore"});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let sock;
try{
 let tab;for(let i=0;i<60;i++){try{tab=(await fetch("http://127.0.0.1:"+port+"/json").then(r=>r.json())).find(t=>t.type==="page");if(tab)break}catch{}await sleep(250)}assert(tab,"Chrome unavailable");
 sock=new WebSocket(tab.webSocketDebuggerUrl);await new Promise((r,j)=>{sock.onopen=r;sock.onerror=j});let id=0;const pending=new Map();
 sock.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result)}}};
 const call=(method,params={})=>new Promise((resolve,reject)=>{const k=++id;pending.set(k,{resolve,reject});sock.send(JSON.stringify({id:k,method,params}))});
 const evalJS=async expression=>(await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true})).result.value;
 await call("Page.enable");await call("Runtime.enable");
 for(const [w,h] of [[1366,768],[1280,650],[1024,574],[390,844]]){
  await call("Emulation.setDeviceMetricsOverride",{width:w,height:h,deviceScaleFactor:1,mobile:w<500});
  for(const route of ["/signin","/signup"]){
   await call("Page.navigate",{url:"http://127.0.0.1:5174"+route});
   for(let i=0;i<80;i++){if(await evalJS("!!document.querySelector('.auth-panel input')&&!!document.querySelector('.mini-score')"))break;await sleep(200)}
   const result=await evalJS("(()=>{const a=document.querySelector('.auth-panel'),b=document.querySelector('.login-score');if(!a||!b)return null;const r=a.getBoundingClientRect(),s=b.getBoundingClientRect();return {viewport:innerHeight,formBottom:r.bottom,scoreBottom:s.bottom,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,width:innerWidth,inputs:[...a.querySelectorAll('input')].every(i=>i.labels?.length)}})()");
   assert(result&&result.inputs&&result.scrollWidth<=result.width,JSON.stringify(result));
   if(w>=760)assert(Math.max(result.formBottom,result.scoreBottom,result.scrollHeight)<=h+1,JSON.stringify({route,w,h,result}));
   await writeFile(join(profile,"auth-"+route.slice(1)+"-"+w+".png"),Buffer.from((await call("Page.captureScreenshot",{format:"png"})).data,"base64"));
   console.log("PASS "+w+"x"+h+" "+route+" "+JSON.stringify(result));
  }
 }
 console.log("QA screenshots: "+profile);
}finally{sock?.close();proc.kill()}
