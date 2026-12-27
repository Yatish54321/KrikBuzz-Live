import {spawn} from "node:child_process";
import {mkdtemp, readFile, writeFile} from "node:fs/promises";
import {createServer} from "node:http";
import {tmpdir} from "node:os";
import {join} from "node:path";
import assert from "node:assert/strict";
const chrome=process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const base=process.env.QA_URL || "http://127.0.0.1:5174";
const port=Number(process.env.QA_CDP_PORT || 19271);
const profile=await mkdtemp(join(tmpdir(),"leo2-qa-"));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const proc=spawn(chrome,["--headless=new","--disable-gpu","--disable-extensions","--no-first-run","--no-default-browser-check","--remote-debugging-port="+port,"--user-data-dir="+profile,"about:blank"],{stdio:"ignore",windowsHide:true});
let socket, fixtureServer;
try {
 let tab;
 for(let i=0;i<60;i++){try {const tabs=await fetch("http://127.0.0.1:"+port+"/json").then(r=>r.json()); tab=tabs.find(x=>x.type==="page");if(tab)break;}catch{} await sleep(500);}
 assert(tab,"Chrome CDP unavailable");
 socket=new WebSocket(tab.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
 let id=0;const pending=new Map();const errors=[];
 socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}}else if(m.method==="Runtime.exceptionThrown")errors.push(m.params.exceptionDetails.text);};
 function call(method,params={}){return new Promise((resolve,reject)=>{const k=++id;pending.set(k,{resolve,reject});socket.send(JSON.stringify({id:k,method,params}));});}
 async function js(expression){const r=await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;}
 async function until(expression){for(let i=0;i<50;i++){try{if(await js(expression))return;}catch{}await sleep(350);}throw Error("Timed out: "+expression);}
 await call("Page.enable");await call("Runtime.enable");
 for(const {width,height} of [{width:320,height:640},{width:390,height:844},{width:768,height:1024},{width:1440,height:900}]){
  await call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:width<500});
  await call("Page.navigate",{url:base});
  await until("!!document.querySelector('.score') && document.querySelector('.api-status')?.textContent==='Live'");
  assert.equal(await js("document.documentElement.scrollWidth <= innerWidth"),true,"horizontal overflow");
  await until("!!document.querySelector('.current-over[data-sequence]')");
  assert.equal(await js("document.querySelectorAll('.team-flag').length"),2,"both national flags");
  assert.equal(await js("(()=>[...document.querySelectorAll('.latest-commentary')].filter(e=>getComputedStyle(e).display!=='none').length)()"),1,"one visible live commentary card");
  assert.equal(await js("(()=>{const cards=[...document.querySelectorAll('.tabs button')];return cards.length===5&&cards.every(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;})})()"),true,"all tabs visible without horizontal scroll");
  assert.equal(await js("(async()=>{const e=document.querySelector('.current-over'),seq=Number(e.dataset.sequence),over=Number(e.dataset.over),runs=e.querySelector('strong')?.textContent;const data=await fetch('/api/matches/demo/balls?since='+(seq-1)).then(r=>r.json());const exact=data.balls.find(b=>b.sequence===seq);return exact?.over===over&&parseInt(runs,10)===exact.overRuns;})()"),true,"current-over total matches exact persisted delivery");
  await js("document.querySelector('.tabs button').focus()");
  assert.equal(await js("document.activeElement.textContent"),"Ball-by-ball");
  await js("window.scrollTo(0,0)");
  const shot=await call("Page.captureScreenshot",{format:"png"});
  await writeFile(join(profile,"home-"+width+".png"),Buffer.from(shot.data,"base64"));
  for(const [index,selector] of [[1,".panel button"],[2,".prediction-history, .panel .empty"],[3,".chat-note"],[4,"#ask-question"]]){
   await js("document.querySelectorAll('.tabs button')["+index+"].click()");
   await until("!!document.querySelector("+JSON.stringify(selector)+")");
   assert.equal(await js("document.documentElement.scrollWidth <= innerWidth"),true,"tab overflow "+index);
   assert.equal(await js("(()=>{const b=document.querySelectorAll('.tabs button')["+index+"];return b.getAttribute('aria-pressed')==='true'&&getComputedStyle(b).backgroundColor==='rgb(37, 95, 198)';})()"),true,"selected tab stays blue without hover "+index);
   await js("document.querySelector('.panel').scrollIntoView({block:'start'})");
   await sleep(130);
   const panelShot=await call("Page.captureScreenshot",{format:"png"});
   await writeFile(join(profile,"panel-"+index+"-"+width+".png"),Buffer.from(panelShot.data,"base64"));
  }
  if(!process.env.QA_SKIP_ASK){
  await js("document.querySelector('.ask-examples button:nth-child(2)').click()");
  await until("!!document.querySelector('.ask-answer')");
  assert.match(await js("document.querySelector('.ask-answer').textContent"),/recorded.data preview|recorded facts|Recorded-data preview/i);
  }
  await js("document.querySelector('.account-actions button:nth-last-child(1)').click()");
  await until("!!document.querySelector('.auth-panel input')");
  assert.equal(await js("document.documentElement.scrollWidth <= innerWidth"),true,"auth overflow");
  assert.equal(await js("[...document.querySelectorAll('.auth-panel input')].every(e=>e.labels?.length>0)"),true,"auth field labels");
  const authShot=await call("Page.captureScreenshot",{format:"png"});
  await writeFile(join(profile,"auth-"+width+".png"),Buffer.from(authShot.data,"base64"));
  console.log("PASS "+width+"x"+height+" live score, all panels, Ask, signup labels, keyboard focus and no page overflow");
 }
  // Test actual built React app under deliberate API states on a separate HTTP fixture.
 const dist=new URL("../dist/",import.meta.url);
 let fixture="loading", releases=[];
 const snapshot=await fetch(base+"/api/matches").then(r=>r.json());
 fixtureServer=createServer(async(req,res)=>{
   const path=new URL(req.url,"http://127.0.0.1").pathname;
   const json=(status,data)=>{res.writeHead(status,{"content-type":"application/json"});res.end(JSON.stringify(data));};
   if(path==="/api/matches"){
     if(fixture==="loading"){releases.push(()=>json(200,{matches:[]}));return;}
     if(fixture==="error")return json(503,{error:"QA offline"});
     return json(200,fixture==="empty"?{matches:[]}:snapshot);
   }
   if(path==="/api/matches/demo/balls")return json(200,{balls:[]});
   const file=path==="/"?new URL("index.html",dist):new URL(path.slice(1),dist);
   if(!file.href.startsWith(dist.href))return res.writeHead(404).end();
   try{
    const body=await readFile(file);
    res.writeHead(200,{"content-type":path.endsWith(".js")?"text/javascript":path.endsWith(".css")?"text/css":"text/html"});
    res.end(body);
   }catch{return res.writeHead(404).end();}
 });
 await new Promise(r=>fixtureServer.listen(0,"127.0.0.1",r));
 const fixtureUrl="http://127.0.0.1:"+fixtureServer.address().port;
 await call("Page.navigate",{url:fixtureUrl});
 await until("document.body?.innerText.includes('Loading match...')");
 for(let i=0;i<50&&!releases.length;i++)await sleep(100);
 assert(releases.length,"Fixture received match API request");
 fixture="empty";releases.forEach(fn=>fn());
 await until("document.body?.innerText.includes('No matches available.')");
 fixture="error";
 await call("Page.navigate",{url:fixtureUrl});
 await until("document.body?.innerText.includes('Could not load the match')");
 assert.equal(await js("!!document.querySelector('[role=alert] button')"),true);
 fixture="ready";
 await js("document.querySelector('[role=alert] button').click()");
 await until("!!document.querySelector('.score')");
 console.log("PASS built-app loading, empty, error and retry recovery on isolated API fixture");
 assert.equal(errors.length,0,JSON.stringify(errors));
 console.log("QA screenshots: "+profile);
} finally {socket?.close();proc.kill();fixtureServer?.closeAllConnections();fixtureServer?.close(); /* Retain screenshots in isolated temp profile for manual QA. */}




