import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import app from "../src/app.js";
import { initAuth } from "../src/services/auth.js";
import { simulateOneBall } from "../src/simulator/ballSimulator.js";

test("admin manual delivery shares real simulator path and enforces role and scoring", {timeout:30000}, async () => {
  process.env.GEMINI_API_KEY = "";
  process.env.ADMIN_EMAIL = "operator@example.test";
  process.env.ADMIN_PASSWORD = "isolated-operator-test";
  await initAuth();
  const emitted=[];
  app.locals.simulate=(outcome)=>simulateOneBall(event=>emitted.push(event),outcome);
  const server=createServer(app);
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base="http://127.0.0.1:"+server.address().port;
  const req=async(path,body,token)=>{
    const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:r.status,data:await r.json()};
  };
  try {
    const fan=(await req("/api/auth/signup",{name:"Test fan",email:"operator-fan@example.test",password:"operator-fan-test"})).data.token;
    const admin=(await req("/api/auth/login",{email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD})).data.token;
    const path="/api/matches/demo/record-delivery";
    const pick={innings:1,over:1,bucket:"0-5"};
    assert.equal((await req("/api/matches/demo/predictions",pick,admin)).status,403);
    assert.equal((await req("/api/matches/demo/predictions",pick,fan)).status,201);
    assert.equal((await req(path,{outcome:"6"})).status,401);
    assert.equal((await req(path,{outcome:"6"},fan)).status,403);
    assert.equal((await req(path,{outcome:"6"},"fake")).status,401);
    for(const body of [{outcome:"99"},{outcome:"6",sequence:3},{outcome:6},{}]) assert.equal((await req(path,body,admin)).status,400);
    assert.equal((await req("/api/matches/unknown/record-delivery",{outcome:"6"},admin)).status,404);
    app.locals.simulatorRole="follower";
    assert.equal((await req("/api/matches/demo/RECORD-DELIVERY/",{outcome:"6"},admin)).status,503);
    app.locals.simulatorRole="leader";
    const automatic=await req("/api/matches/demo/simulate",undefined,admin);
    assert.equal(automatic.status,200); assert.equal(automatic.data.ball.source,"simulator");
    const wide=await req(path,{outcome:"wide"},admin);
    assert.equal(wide.status,201); assert.equal(wide.data.ball.legal,false); assert.equal(wide.data.ball.scoreboard.overs,"0.1"); assert.equal(wide.data.ball.scoreboard.runs,2);
    const noBall=(await req(path,{outcome:"no-ball"},admin)).data.ball;
    assert.equal(noBall.scoreboard.runs,3); assert.equal(noBall.scoreboard.overs,"0.1");
    const freeHit=(await req(path,{outcome:"wicket"},admin)).data.ball;
    assert.equal(freeHit.freeHit,true); assert.equal(freeHit.wicket,false); assert.equal(freeHit.scoreboard.overs,"0.2");
    const wicket=(await req(path,{outcome:"wicket"},admin)).data.ball;
    assert.equal(wicket.wicket,true); assert.equal(wicket.scoreboard.wickets,1);
    const six=(await req(path,{outcome:"6"},admin)).data.ball;
    assert.equal(six.runs,6); assert.equal(six.scoreboard.runs,9); assert.equal(six.source,"admin-recorded");
    const replay=(await req("/api/matches/demo/balls?since=0")).data.balls;
    assert.deepEqual(replay.map(b=>b.sequence),[1,2,3,4,5,6]);
    assert.deepEqual(emitted.filter(b=>b.type==="ball").map(b=>b.sequence),[1,2,3,4,5,6]);
  } finally { server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); }
});
