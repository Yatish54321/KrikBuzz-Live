import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const profile=await mkdtemp(join(tmpdir(),"krik-score-final-")),port=19277;
const chrome=process.env.CHROME_BIN||"C:/Program Files/Google/Chrome/Application/chrome.exe";
const proc=spawn(chrome,["--headless=new","--disable-gpu","--disable-extensions","--no-first-run","--remote-debugging-port="+port,"--user-data-dir="+profile,"about:blank"],{windowsHide:true,stdio:"ignore"});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let sock;
try{
 let tab;for(let i=0;i<45;i++){try{tab=(await fetch("http://127.0.0.1:"+port+"/json").then(r=>r.json())).find(t=>t.type==="page");if(tab)break}catch{}await sleep(250)}assert(tab);
 sock=new WebSocket(tab.webSocketDebuggerUrl);await new Promise((r,j)=>{sock.onopen=r;sock.onerror=j});let id=0;const pending=new Map();
 sock.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result)}}};
 const call=(method,params={})=>new Promise((resolve,reject)=>{const k=++id;pending.set(k,{resolve,reject});sock.send(JSON.stringify({id:k,method,params}))});
 const js=async expression=>(await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true})).result.value;
 await call("Page.enable");await call("Runtime.enable");
 // Isolated browser only: use a long synthetic name and stub only the read-only auth check.
 await call("Page.addScriptToEvaluateOnNewDocument",{source:`if(location.origin==="http://127.0.0.1:5174"){sessionStorage.setItem("cb-session",JSON.stringify({token:"qa-fixture-only",user:{id:"qa",name:location.search.includes("short")?"Test":"Yatish Responsive Test Account",role:location.search.includes("admin")?"admin":"fan"}}));const original=window.fetch;window.fetch=(input,options)=>String(input).endsWith("/api/auth/me")?Promise.resolve(new Response(JSON.stringify({user:{id:"qa",name:location.search.includes("short")?"Test":"Yatish Responsive Test Account",role:location.search.includes("admin")?"admin":"fan"}}),{status:200,headers:{"Content-Type":"application/json"}})):String(input).endsWith("/api/matches/demo/predictions") && (!options?.method || options.method==="GET") ? Promise.resolve(new Response(JSON.stringify({window:{innings:59,over:14},predictions:Array.from({length:13},(_,i)=>({innings:57,over:13-i,bucket:"6-10",status:"scored",actualRuns:8,points:10}))}),{status:200,headers:{"Content-Type":"application/json"}})):original(input,options)}`});
 for(const [w,h] of [[320,640],[390,844],[768,1024],[1440,900]]){
  await call("Emulation.setDeviceMetricsOverride",{width:w,height:h,deviceScaleFactor:1,mobile:w<500});
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
  await call("Page.navigate",{url:"http://127.0.0.1:5174/"});
  for(let i=0;i<60;i++){if(await js("!!document.querySelector('.score-team.batting .batting-dot')&&!!document.querySelector('.waiting.is-live')"))break;await sleep(250)}
  const m=await js("(()=>{const d=document.querySelector('.score-team.batting .batting-dot'),a=[...document.querySelectorAll('.team-emblem')];return {ring:getComputedStyle(d,'::after').animationName,live:getComputedStyle(document.querySelector('.waiting.is-live i')).animationName,flagBoxes:a.map(e=>({w:e.clientWidth,h:e.clientHeight,corner:getComputedStyle(e).borderRadius})),image:getComputedStyle(document.querySelector('.broadcast-card')).backgroundImage.includes('score-stadium-night.jpg'),motif:!!document.querySelector('.pitch-lines'),overflow:document.documentElement.scrollWidth>innerWidth}})()");
  assert(m.ring==="none"&&m.live==="statusLampPulse"&&m.image&&!m.motif&&!m.overflow,JSON.stringify(m));assert.deepEqual(m.flagBoxes[0],m.flagBoxes[1]); assert.equal(await js("getComputedStyle(document.querySelector('.waiting.is-live')).animationName"),"none","label remains stable");
  assert.equal(await js("getComputedStyle(document.querySelector('.batting-dot')).animationName"),"broadcastDotBlink");
  assert.equal(await js("getComputedStyle(document.querySelector('.score-team.batting')).animationName"),"none");
  const core1=await js("getComputedStyle(document.querySelector('.batting-dot')).opacity");await sleep(380);assert.notEqual(core1,await js("getComputedStyle(document.querySelector('.batting-dot')).opacity"),"dot opacity must change");
  const layout=await js("(()=>{const a=document.querySelector('.signed-account-control .account-profile strong'),r=document.querySelector('.match-rail'),c=document.querySelector('.match-content'),n=document.querySelector('.innings-highlights li>span');return {name:a?.textContent,fullName:a&&a.scrollWidth<=a.clientWidth+1,visibleName:a&&a.getBoundingClientRect().width>0,nearSummary:r.getBoundingClientRect().top<c.getBoundingClientRect().top,numberColor:n?getComputedStyle(n).color:null,overflow:document.documentElement.scrollWidth>innerWidth}})()");
  assert(layout.name==="Yatish Responsive Test Account"&&layout.fullName&&layout.visibleName&&!layout.overflow,JSON.stringify(layout)); if(w<980)assert(layout.nearSummary,"summary must precede long history on small screens"); if(layout.numberColor)assert.equal(layout.numberColor,"rgb(255, 255, 255)","summary numbering has white contrast");
  const count1=await js("document.querySelectorAll('.ball-feed li').length");assert.equal(count1,20,"initial feed should show 20 deliveries");
  const showMore=await js("!!document.querySelector('.feed-more button')");assert(showMore,"Show more is available");
  await js("document.querySelector('.feed-more button').click()");await sleep(100);assert.equal(await js("document.querySelectorAll('.ball-feed li').length"),40,"Show more should reveal 20 more");
  await js("window.scrollTo(0,0)");
  await writeFile(join(profile,"score-"+w+".png"),Buffer.from((await call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  if(w<980){await js("document.querySelector('.match-rail').scrollIntoView({block:'start'})");await sleep(250);await writeFile(join(profile,"insights-"+w+".png"),Buffer.from((await call("Page.captureScreenshot",{format:"png"})).data,"base64"))}
  await js("document.querySelector('.match-content .tabs').scrollIntoView({block:'start'})");await sleep(200);await writeFile(join(profile,"tabs-"+w+".png"),Buffer.from((await call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  const buttonBoxes=await js("Array.from(document.querySelectorAll('.tabs button'),e=>({w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height,overflow:e.scrollWidth>e.clientWidth+1}))"); assert(buttonBoxes.length===5&&buttonBoxes.every(b=>b.w>=44&&b.h>=44&&!b.overflow),JSON.stringify(buttonBoxes));
  for(const [index,label] of [[1,"Predictions"],[2,"Leaderboard"],[3,"Fan chat"],[4,"Ask the Match"]]){
    await js("document.querySelectorAll('.tabs button')["+index+"].click()"); await sleep(500);
    assert.equal(await js("document.querySelector('.panel h2').textContent"),label);
    assert.equal(await js("document.querySelectorAll('.tabs button')["+index+"].getAttribute('aria-pressed')"),"true");
    assert.equal(await js("document.documentElement.scrollWidth>innerWidth"),false,label+" overflow "+w);
    if(index===1){assert.equal(await js("document.querySelectorAll('.prediction-history li').length"),12); await js("document.querySelector('.feed-more button').click()");await sleep(100);assert.equal(await js("document.querySelectorAll('.prediction-history li').length"),13);}
    if(w!==320){await js("document.querySelector('.match-content .tabs').scrollIntoView({block:'start'})");await writeFile(join(profile,"panel-"+index+"-"+w+".png"),Buffer.from((await call("Page.captureScreenshot",{format:"png"})).data,"base64"));}
  }
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  assert.equal(await js("getComputedStyle(document.querySelector('.batting-dot'),'::after').animationName"),"none"); assert.equal(await js("getComputedStyle(document.querySelector('.batting-dot')).animationName"),"broadcastDotCalm"); assert.equal(await js("getComputedStyle(document.querySelector('.waiting.is-live i')).animationName"),"statusLampCalm");
  await call("Page.navigate",{url:"http://127.0.0.1:5174/?qa=short-admin"});
  for(let n=0;n<30;n++){if(await js("document.querySelector('.signed-account-control small')?.textContent==='Admin'"))break;await sleep(150)}
  const role=await js("(()=>{const e=document.querySelector('.signed-account-control'),n=e?.querySelector('strong');return {role:e?.querySelector('small')?.textContent,name:n?.textContent,overflow:document.documentElement.scrollWidth>innerWidth,joined:!!e?.querySelector('.signout-button')}})()");
  assert.deepEqual(role,{role:"Admin",name:"Test",overflow:false,joined:true});
  if(w===390||w===1440)await writeFile(join(profile,"admin-"+w+".png"),Buffer.from((await call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  console.log("PASS "+w+"x"+h+" all five tabs; responsive fan/admin controls; contrast; stable live labels and batting dot");
 }
 console.log("QA screenshots: "+profile);
}finally{sock?.close();proc.kill()}
