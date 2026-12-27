import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocket } from "ws";
import app from "../src/app.js";
import { createHub } from "../src/realtime/websocketHub.js";
import { simulateOneBall } from "../src/simulator/ballSimulator.js";

const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function until(check, timeout=3000) {
  const end=Date.now()+timeout;
  while(Date.now()<end) { if(check())return; await delay(5); }
  assert.ok(check(),"Timed out waiting for all expected client deliveries");
}
test("50 clients receive every real simulated ball in under 1s; reconnect recovers exact ordered replay", {timeout:25000},async()=>{
  process.env.GEMINI_API_KEY=""; // Test never calls the real external service.
  const server=createServer(app);
  const { wss,broadcast }=createHub(server);
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base="ws://127.0.0.1:"+server.address().port;
  const clients=[];
  async function connect(since) {
    const ws=new WebSocket(base+"/ws?matchId=demo&since="+since);
    const entry={ws,seq:[],latencies:[]};
    clients.push(entry);
    ws.on("message",data=>{
      const signal=JSON.parse(data);
      if(signal.type==="ball") {
        entry.seq.push(signal.sequence);
        entry.latencies.push(Date.now()-Date.parse(signal.timestamp));
      }
    });
    await once(ws,"open");
    return entry;
  }
  try {
    const first=await Promise.all(Array.from({length:50},()=>connect(0)));
    assert.equal(wss.clients.size,50);
    for(let seq=1;seq<=8;seq++) {
      const ball=await simulateOneBall(broadcast); assert.equal(ball.sequence,seq);
      await until(()=>first.every(client=>client.seq.at(-1)===seq),1000);
    }
    const disconnected=first.slice(0,10);
    const connected=first.slice(10);
    for(const client of disconnected)client.ws.close();
    await until(()=>wss.clients.size===40);
    for(let seq=9;seq<=11;seq++) {
      const ball=await simulateOneBall(broadcast); assert.equal(ball.sequence,seq);
      await until(()=>connected.every(client=>client.seq.at(-1)===seq),1000);
    }
    const rejoined=await Promise.all(Array.from({length:10},()=>connect(8)));
    await until(()=>rejoined.every(client=>client.seq.length===3));
    assert.ok(rejoined.every(client=>JSON.stringify(client.seq)==="[9,10,11]"));
    assert.equal(wss.clients.size,50);
    const restored=[...connected,...rejoined];
    for(let seq=12;seq<=16;seq++) {
      const ball=await simulateOneBall(broadcast); assert.equal(ball.sequence,seq);
      await until(()=>restored.every(client=>client.seq.at(-1)===seq),1000);
    }
    first.forEach((client,index)=>assert.deepEqual(client.seq,Array.from({length:index<10?8:16},(_,i)=>i+1)));
    rejoined.forEach(client=>assert.deepEqual(client.seq,Array.from({length:8},(_,i)=>i+9)));
    const samples=[...first.flatMap(c=>c.latencies),...rejoined.flatMap(c=>c.latencies.slice(3))].sort((a,b)=>a-b); // Exclude intentionally delayed replay from live latency.
    assert.ok(samples.at(-1)<1000,"Maximum live delivery latency "+samples.at(-1)+"ms");
    const response=await fetch("http://127.0.0.1:"+server.address().port+"/api/matches/demo/balls?since=11");
    const {balls}=await response.json();
    assert.deepEqual(balls.map(x=>x.sequence),[12,13,14,15,16]);
    console.log("50-client local fanout: "+samples.length+" live client-deliveries, p95 "+samples[Math.ceil(samples.length*.95)-1]+"ms, max "+samples.at(-1)+"ms. 10 reconnects recovered 9–11 then 12–16.");
  } finally {
    for(const client of clients)client.ws.terminate();
    await new Promise(resolve=>wss.close(resolve));
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
});

