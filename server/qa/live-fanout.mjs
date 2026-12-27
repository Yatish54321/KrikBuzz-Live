import assert from "node:assert/strict";
import { WebSocket } from "ws";
import { once } from "node:events";
const origin=new URL(process.argv[2] || "http://127.0.0.1:5174");
assert(["http:","https:"].includes(origin.protocol),"Provide a local or authorized deployed origin");
const base=origin.origin;
const wsBase=base.replace(/^http/,"ws");
const clients=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(check,ms=20000){const end=Date.now()+ms;while(Date.now()<end){if(check())return;await sleep(20);}assert(check(),"Timed out");}
async function connect(since){
 const ws=new WebSocket(wsBase+"/ws?matchId=demo&since="+since);
 const entry={ws,seen:new Map(),order:[]}; clients.push(entry);
 ws.on("message",data=>{const ev=JSON.parse(data);if(ev.type!=="ball")return;entry.order.push(ev.sequence);entry.seen.set(ev.sequence,{arrived:Date.now(),timestamp:Date.parse(ev.timestamp)});});
 await once(ws,"open");return entry;
}
const seq=async()=>(await fetch(base+"/api/matches").then(r=>r.json())).matches[0].sequence;
try{
 const start=await seq();
 const initial=await Promise.all(Array.from({length:50},()=>connect(start)));
 const baseline=await seq();
 await until(()=>initial.every(c=>c.seen.has(baseline+4)));
 const gone=initial.slice(0,10), kept=initial.slice(10); gone.forEach(c=>c.ws.close());
 const resume=await seq();
 await until(()=>kept.every(c=>c.seen.has(resume+3)));
 const replay=await Promise.all(gone.map(c=>connect(c.order.at(-1)??start)));
 const after=await seq();
 await until(()=>[...kept,...replay].every(c=>c.seen.has(after+4)));
 for(const c of clients)assert(c.order.every((value,i)=>i===0||value===c.order[i-1]+1),"Sequence gap or duplicate");
 const winning=[];
 for(const c of initial)for(let i=baseline+1;i<=baseline+4;i++)winning.push(c.seen.get(i).arrived-c.seen.get(i).timestamp);
 for(const c of [...kept,...replay])for(let i=after+1;i<=after+4;i++)winning.push(c.seen.get(i).arrived-c.seen.get(i).timestamp);
 winning.sort((a,b)=>a-b);
 assert(winning[0]>=-100,"Check client and server clock sync");
 assert(winning.at(-1)<1000,"Live latency exceeds 1 second");
 console.log(JSON.stringify({clients:50,reconnected:10,liveDeliveries:winning.length,p95:winning[Math.ceil(winning.length*.95)-1],max:winning.at(-1),continuous:true}));
}finally{clients.forEach(c=>c.ws.terminate());}
