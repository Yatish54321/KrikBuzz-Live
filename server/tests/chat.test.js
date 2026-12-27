import { test } from "node:test";
import assert from "node:assert/strict";
import { checkChatLimit, createMessage, chatHistory } from "../src/services/chat.js";
test("chat rate limit five in ten seconds, abuse blocked in preview, public history", async () => {
  for(let i=0;i<5;i++) assert.equal(checkChatLimit("limiter",1000+i),true);
  assert.equal(checkChatLimit("limiter",1005),false);
  assert.equal(checkChatLimit("limiter",11000),true);
  const user={id:"local-fan",name:"Local fan"};
  assert.equal((await createMessage(user,{text:"go die"})).status,422);
  const posted=await createMessage(user,{text:"Great shot!"});
  assert.equal(posted.status,201);
  assert.equal((await chatHistory()).at(-1).text,"Great shot!");
  assert.equal(posted.message.userId,undefined);
  assert.equal(posted.message.authorId,user.id);
});

import { createServer } from "node:http";
import app from "../src/app.js";
test("same account, two login sessions share an identical 5-message limit", async () => {
  const server=createServer(app);
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base="http://127.0.0.1:"+server.address().port;
  async function post(path,body,token) {
    const res=await fetch(base+path,{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(body)});
    return {status:res.status,data:await res.json()};
  }
  try {
    const credentials={name:"Rate limit QA",email:"rate-limit@example.test",password:"temporary-testing-password"};
    const first=await post("/api/auth/signup",credentials);
    await new Promise(resolve=>setTimeout(resolve,1100));
    const second=await post("/api/auth/login",credentials);
    assert.equal(first.data.user.id,second.data.user.id);
    assert.notEqual(first.data.token,second.data.token);
    const started=Date.now();
    const results=[];
    for(let i=0;i<3;i++) results.push(await post("/api/matches/demo/chat",{text:"Session A message "+i},first.data.token));
    for(let i=0;i<3;i++) results.push(await post("/api/matches/demo/chat",{text:"Session B message "+i},second.data.token));
    const elapsed=Date.now()-started;
    assert.ok(elapsed<10000,"test took too long");
    assert.deepEqual(results.map(x=>x.status),[201,201,201,201,201,429]);
    console.log("Two distinct tokens, same user; "+elapsed+"ms; "+results.map(x=>x.status).join(", "));
    assert.equal((await chatHistory()).filter(m=>m.name==="Rate limit QA").length,5);
  } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

