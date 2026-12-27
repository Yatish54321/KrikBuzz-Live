import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createAskGuard } from "../src/middleware/askGuard.js";
import app from "../src/app.js";

test("Ask per-IP and global rates are independent, finite, and reset after the minute",()=>{
  let now=1000;
  const guard=createAskGuard({perIpLimit:2,globalLimit:3,maxConcurrent:4,now:()=>now});
  guard.acquire("198.51.100.1").release();
  guard.acquire("198.51.100.1").release();
  assert.equal(guard.acquire("198.51.100.1").retryAfter,60);
  guard.acquire("198.51.100.2").release();
  assert.equal(guard.acquire("198.51.100.3").retryAfter,60);
  now+=59999;
  assert.equal(guard.acquire("198.51.100.3").retryAfter,1);
  now++;
  guard.acquire("198.51.100.3").release();
});
test("Ask allows bounded concurrency and releases exactly once after work",()=>{
  const guard=createAskGuard({maxConcurrent:2});
  const a=guard.acquire("198.51.100.1");
  const b=guard.acquire("198.51.100.2");
  assert.equal(guard.acquire("198.51.100.3").retryAfter,2);
  a.release();
  a.release();
  const c=guard.acquire("198.51.100.3");
  assert.equal(guard.acquire("198.51.100.4").retryAfter,2);
  b.release();c.release();
  guard.acquire("198.51.100.4").release();
});
test("guest Ask preserves public response contract, rejects flood and ignores forged forwarding IP",async()=>{
  process.env.GEMINI_API_KEY="";
  const server=createServer(app);
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const url="http://127.0.0.1:"+server.address().port+"/api/matches/demo/ask";
  const req=(i,question="What is the current score?")=>fetch(url,{method:"POST",headers:{"Content-Type":"application/json","X-Forwarded-For":"198.51.100."+i},body:JSON.stringify({question})});
  try{
    assert.equal((await req(1,"")).status,400);
    for(let i=1;i<=12;i++){
      const res=await req(i);
      assert.equal(res.status,200);
      const payload=await res.json();
      assert.equal(typeof payload.answer,"string");
      assert.equal(payload.mode,"stored-data-preview");
    }
    const blocked=await req(13);
    assert.equal(blocked.status,429);
    assert.ok(Number(blocked.headers.get("Retry-After"))>=1);
    assert.match((await blocked.json()).error,/try again/i);
  }finally{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
});
