import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

// Explicitly isolate from the developer's provider and database settings.
process.env.NODE_ENV = "test";
process.env.GEMINI_API_KEY = "";
process.env.ADMIN_EMAIL = "room-operator@example.test";
process.env.ADMIN_PASSWORD = "isolated-room-operator";
const { default: app } = await import("../src/app.js");
const { initAuth } = await import("../src/services/auth.js");
const { getMatch, persistBall, storageMode } = await import("../src/services/matchStore.js");
const { nextDelivery } = await import("../src/services/score.js");
const { createMessage, chatHistory } = await import("../src/services/chat.js");
const { default: ChatMessage } = await import("../src/models/ChatMessage.js");

async function advanceToInnings(number) {
  let attempts = 0;
  while (getMatch().innings < number) {
    assert.ok(++attempts < 250, "inning boundary wasn't reached");
    const {ball,next} = nextDelivery(getMatch(), { runs:0, extras:0, wicket:true });
    await persistBall(ball,next);
  }
}

test("fan chat resets for each logical match and admin history preserves completed rooms", { timeout: 30000 }, async () => {
  assert.equal(storageMode(), "memory");
  assert.equal(ChatMessage.schema.path("matchNumber").isRequired, true);
  assert.ok(ChatMessage.schema.indexes().some(([fields])=>fields.matchId===1 && fields.matchNumber===1 && fields.createdAt===-1));
  await initAuth();
  const emitted=[];
  app.locals.broadcast=event=>emitted.push(event);
  const server=createServer(app);
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base="http://127.0.0.1:"+server.address().port;
  async function req(path,{body,token}={}) {
    const response=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,data:await response.json(),cache:response.headers.get("cache-control")};
  }
  const chat="/api/matches/demo/chat";
  const archive="/api/matches/demo/chat-history";
  try {
    const fan=(await req("/api/auth/signup",{body:{name:"Room fan",email:"room-fan@example.test",password:"isolated-room-fan"}})).data.token;
    const admin=(await req("/api/auth/login",{body:{email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD}})).data.token;
    assert.ok(fan && admin);
    assert.equal(getMatch().matchNumber,1);
    assert.equal((await req(chat,{body:{text:"guest"}})).status,401);
    // Legacy callers with text-only requests still work; the server assigns the room.
    const first=await req(chat,{token:fan,body:{text:"Match one opener"}});
    assert.equal(first.status,201);
    assert.equal(first.data.message.matchNumber,1);
    assert.equal(first.data.message.authorId!==undefined,true);
    assert.equal(first.data.message.userId,undefined);
    assert.equal((await req(chat,{token:fan,body:{text:"More cheering",matchNumber:1}})).status,201);
    await advanceToInnings(2);
    assert.equal(getMatch().matchNumber,1);
    const secondInnings=await req(chat,{token:fan,body:{text:"Second innings",matchNumber:1}});
    assert.equal(secondInnings.status,201);
    const before=await req(chat);
    assert.equal(before.data.matchNumber,1);
    assert.equal(before.data.messages.length,3);
    assert.equal(before.cache,"no-store");
    assert.equal(emitted.every(event=>event.type==="chat"&&event.matchNumber===1&&event.message.matchNumber===1),true);
    let release;
    const delayed=createMessage({id:"delayed-user",name:"Delay tester"},{text:"Late moderation",matchNumber:1},()=>new Promise(resolve=>{release=resolve;}));
    assert.equal(typeof release,"function");
    await advanceToInnings(3);
    assert.equal(getMatch().matchNumber,2);
    release(true);
    assert.equal((await delayed).status,409);
    const after=await req(chat+"?matchNumber=1");
    assert.equal(after.data.matchNumber,2);
    assert.deepEqual(after.data.messages,[]);
    assert.equal((await chatHistory(1)).length,3); // No old records removed.
    assert.equal((await req(chat,{token:fan,body:{text:"Stale room",matchNumber:1}})).status,409);
    assert.equal((await req(chat,{token:fan,body:{text:"Invalid room",matchNumber:"2"}})).status,400);
    assert.equal((await req(chat,{token:fan,body:{text:"Match two fan",matchNumber:2}})).status,201);
    assert.equal((await req(chat,{token:fan,body:{text:"Match two again"}})).status,201);
    // Account rate limit does not reset at the room boundary.
    assert.equal((await req(chat,{token:fan,body:{text:"Too many",matchNumber:2}})).status,429);
    assert.equal((await req(chat,{token:admin,body:{text:"Admin cheers",matchNumber:2}})).status,201);
    const publicHistory=await req(chat);
    assert.equal(publicHistory.data.matchNumber,2);
    assert.deepEqual(publicHistory.data.messages.map(row=>row.text),["Match two fan","Match two again","Admin cheers"]);
    assert.equal(emitted.at(-1).matchNumber,2);
    assert.equal(emitted.at(-1).message.matchNumber,2);
    // Archives are read only and admin-authorized.
    assert.equal((await req(archive+"?matchNumber=1")).status,401);
    assert.equal((await req(archive+"?matchNumber=1",{token:fan})).status,403);
    const stored=await req(archive+"?matchNumber=1",{token:admin});
    assert.equal(stored.status,200);
    assert.equal(stored.cache,"no-store");
    assert.equal(stored.data.matchNumber,1);
    assert.equal(stored.data.page,1);
    assert.equal(stored.data.hasMore,false);
    assert.deepEqual(stored.data.messages.map(row=>row.text),["Second innings","More cheering","Match one opener"]);
    assert.equal((await req(archive+"?matchNumber=1&page=2",{token:admin})).data.messages.length,0);
    for (const query of ["matchNumber=2","matchNumber=3","matchNumber=0","matchNumber=1.5","matchNumber=1&page=0","matchNumber=1&page=1001"]) {
      assert.equal((await req(archive+"?"+query,{token:admin})).status,400);
    }
    assert.equal((await req("/api/matches/unknown/chat-history?matchNumber=1",{token:admin})).status,404);
    assert.equal((await req(archive+"?matchNumber=1",{body:{text:"no edit"},token:admin})).status,404);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
});
