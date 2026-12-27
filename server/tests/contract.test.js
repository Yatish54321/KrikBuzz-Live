import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import app from "../src/app.js";
import { simulateOneBall } from "../src/simulator/ballSimulator.js";
import { REFUSAL } from "../src/services/ask.js";

test("mandatory REST contract on the isolated real application", {timeout:30000}, async()=>{
  process.env.GEMINI_API_KEY="";
  const server=createServer(app);
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base="http://127.0.0.1:"+server.address().port;
  async function req(path,{body,token}={}) {
    const res=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:res.status,data:await res.json()};
  }
  try {
    assert.deepEqual((await req("/api/health")).data,{status:"ok"});
    const matches=await req("/api/matches");
    assert.equal(matches.status,200);
    assert.equal(matches.data.matches[0].id,"demo");
    assert.equal((await req("/api/matches/unknown/balls")).status,404);
    assert.equal((await req("/api/matches/demo/balls?since=-1")).status,400);
    assert.equal((await req("/api/matches/demo/balls?since=1.5")).status,400);
    assert.deepEqual((await req("/api/matches/demo/balls?since=0")).data,{balls:[]});
    const signup=await req("/api/auth/signup",{body:{name:"Contract Fan",email:"contract@example.test",password:"local-test-password"}});
    assert.equal(signup.status,201);
    assert.equal(signup.data.user.role,"fan");
    const token=signup.data.token;
    const pick={innings:1,over:1,bucket:"0-5"};
    assert.equal((await req("/api/matches/demo/predictions",{body:pick})).status,401);
    assert.equal((await req("/api/matches/demo/predictions",{token,body:{...pick,bucket:"wrong"}})).status,400);
    assert.equal((await req("/api/matches/demo/predictions",{token,body:pick})).status,201);
    assert.equal((await req("/api/matches/demo/predictions",{token,body:pick})).status,409);
    const first=await simulateOneBall(()=>{});
    const next=await simulateOneBall(()=>{});
    assert.equal(first.sequence,1); assert.equal(next.sequence,2);
    assert.equal(next.scoreboard.runs,2); assert.equal(next.scoreboard.overs,"0.1");
    const replay=await req("/api/matches/demo/balls?since=1");
    assert.deepEqual(replay.data.balls.map(ball=>ball.sequence),[2]);
    assert.equal(replay.data.balls[0].type,"ball");
    assert.equal(replay.data.balls[0].commentaryMode,"stored-data-preview");
    const leaderboard=await req("/api/matches/demo/leaderboard");
    assert.ok(Array.isArray(leaderboard.data.leaderboard));
    assert.equal((await req("/api/matches/demo/chat",{body:{text:"hello"}})).status,401);
    assert.equal((await req("/api/matches/demo/chat",{token,body:{text:"go die"}})).status,422);
    assert.equal((await req("/api/matches/demo/chat",{token,body:{text:"Great cricket!"}})).status,201);
    const chat=await req("/api/matches/demo/chat");
    assert.equal(chat.data.moderation,"preview");
    assert.deepEqual(chat.data.messages.map(row=>row.text),["Great cricket!"]);
    const ask=await req("/api/matches/demo/ask",{body:{question:"What is the current score?"}});
    assert.equal(ask.status,200); assert.equal(ask.data.mode,"stored-data-preview"); assert.match(ask.data.answer,/2\/0 after 0.1 overs/);
    assert.equal((await req("/api/matches/demo/ask",{body:{question:"What will the weather be tomorrow?"}})).data.answer,REFUSAL);
    assert.equal((await req("/api/matches/demo/ask",{body:{question:""}})).status,400);
    assert.equal((await req("/api/matches/unknown/ask",{body:{question:"Score?"}})).status,404);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
});

