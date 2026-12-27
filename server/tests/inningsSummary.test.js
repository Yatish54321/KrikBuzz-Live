import { test } from "node:test";
import assert from "node:assert/strict";
import { initialMatch, nextDelivery } from "../src/services/score.js";
import { prepareInningsSummary, inningsHighlightOptions, generateInningsSummary, createInningsSummaryQueue } from "../src/services/inningsSummary.js";
import { persistBall, saveInningsSummary, getBallsSince, getRecentInningsSummaries, storageMode } from "../src/services/matchStore.js";
import { mergeInningsSummaries } from "../../client/src/services/inningsSummaries.js";
import app from "../src/app.js";

function finishFirst() {
  let state = initialMatch(), result;
  for (let i=0;i<120;i++) { result=nextDelivery(state,{runs:1,extras:0}); state=result.next; }
  return result;
}
const first = finishFirst();
function selected(options, index=1) { return Object.fromEntries(Object.entries(options).map(([key,lines])=>[key,lines[index]])); }

test("exactly three factual highlights, legal overs, tied top scorers and target", () => {
  assert.equal(first.ball.inningsComplete,true);
  const summary=prepareInningsSummary(first.ball,first.next,false);
  assert.equal(summary.highlights.length,3);
  assert.equal(summary.mode,"stored-data-preview");
  assert.match(summary.highlights[0],/120\/0 in 20\.0 overs/);
  const top=Math.max(...Object.values(first.next.batterScores));
  for(const [name,runs] of Object.entries(first.next.batterScores)) if(runs===top) assert.ok(summary.highlights[1].includes(name));
  assert.match(summary.highlights[1],new RegExp(String(top)+" runs"));
  assert.match(summary.highlights[2],/target of 121/);
  const incomplete=nextDelivery(initialMatch(),{runs:4,extras:0});
  assert.equal(prepareInningsSummary(incomplete.ball,incomplete.next,false),null);
});

test("chase result and zero batting runs use stored facts, with no fabricated scorer",()=>{
  const second=nextDelivery({...initialMatch(),innings:2,target:4,battingTeam:"Australia"},{runs:4,extras:0});
  const summary=prepareInningsSummary(second.ball,second.next,true);
  assert.equal(summary.highlights.length,3);assert.match(summary.highlights[2],/Australia won by 10 wickets/);
  const blank={...first.next,batterScores:{"Rohit Sharma":0,"Shubman Gill":0}};
  assert.match(inningsHighlightOptions(first.ball,blank).batter[0],/No runs/);
});

test("Gemini must return one permitted highlight per category; malformed, invented and partial outputs fall back",async()=>{
  const options=inningsHighlightOptions(first.ball,first.next);
  const valid=await generateInningsSummary(first.ball,first.next,async(_prompt,data,schema)=>{
    assert.deepEqual(data.permittedHighlights,options);assert.deepEqual(schema.required,["score","batter","finish"]);return selected(options);
  });
  assert.equal(valid.mode,"gemini");assert.deepEqual(valid.highlights,Object.values(selected(options)));
  for(const bad of [{score:"999 runs",batter:options.batter[0],finish:options.finish[0]}, {score:options.score[0]}, {...selected(options),other:"invented"}]){
    const result=await generateInningsSummary(first.ball,first.next,async()=>bad);
    assert.equal(result.mode,"stored-data-fallback");assert.equal(result.highlights.length,3);assert.ok(result.highlights.every(line=>!line.includes("999")));
  }
  assert.equal((await generateInningsSummary(first.ball,first.next,async()=>{throw Error("provider offline")})).mode,"stored-data-fallback");
});

test("summary queue is nonblocking, bounded, persists before a separate live event",async()=>{
  let release;const gate=new Promise(resolve=>{release=resolve});let calls=0;
  const updates=[],events=[];let resolved;const done=new Promise(resolve=>{resolved=resolve});
  const queue=createInningsSummaryQueue({maxPending:1,claim:()=>async()=>{calls++;await gate;return selected(inningsHighlightOptions(first.ball,first.next));},persist:async(...args)=>updates.push(args)});
  const ball={...first.ball,inningsSummary:prepareInningsSummary(first.ball,first.next,true)};
  const publish=event=>{assert.equal(updates.length,events.length+1);events.push(event);if(events.length===2)resolved()};
  assert.equal(queue(ball,first.next,publish),undefined);
  assert.equal(updates.length,0);await Promise.resolve();
  queue({...ball,sequence:121},first.next,publish);queue({...ball,sequence:122},first.next,publish);
  assert.equal(calls,1);release();await done;
  assert.equal(calls,2);assert.deepEqual(events.map(event=>event.sequence),[120,121]);
  assert.ok(events.every(event=>event.type==="innings-summary"&&event.inningsSummary.highlights.length===3));
});

test("stored final-ball summary is replayable and recent endpoint works independent of 80-ball client history",async()=>{
  assert.equal(storageMode(),"memory","test must not connect to real MongoDB");
  const base=prepareInningsSummary(first.ball,first.next,false);
  await persistBall({...first.ball,inningsSummary:base},first.next);
  const enhanced=await generateInningsSummary(first.ball,first.next,async()=>selected(inningsHighlightOptions(first.ball,first.next)));
  await saveInningsSummary("demo",first.ball.sequence,enhanced);
  const replay=await getBallsSince("demo",119);assert.deepEqual(replay[0].inningsSummary,enhanced);assert.deepEqual(replay[0].scoreboard,first.ball.scoreboard);
  assert.deepEqual(await getRecentInningsSummaries("demo"),[enhanced]);
  const server=app.listen(0,"127.0.0.1");await new Promise(resolve=>server.once("listening",resolve));
  try{const url=`http://127.0.0.1:${server.address().port}/api/matches/`;const response=await fetch(url+"demo/innings-summaries");assert.equal(response.status,200);assert.deepEqual(await response.json(),{summaries:[enhanced]});assert.equal((await fetch(url+"unknown/innings-summaries")).status,404);}finally{await new Promise(resolve=>server.close(resolve));}
});

test("client merge does not downgrade live Gemini summary after a stale reconnect fetch",()=>{
  const base=prepareInningsSummary(first.ball,first.next,true),enhanced={...base,mode:"gemini"};
  const next={...base,sequence:240},third={...base,sequence:360};
  assert.deepEqual(mergeInningsSummaries([enhanced],[base]),[enhanced]);
  assert.deepEqual(mergeInningsSummaries([base],[enhanced,next,third,{sequence:400,highlights:["invalid"]}]),[next,third]);
});

// Child process forces provider off and never connects MongoDB; verifies real simulator boundary.
test("simulator broadcasts the final ball with its persisted three highlights even without AI",async()=>{
  const { execFile }=await import("node:child_process"),{promisify}=await import("node:util");
  const code="import assert from 'node:assert/strict'; import {initialMatch} from './src/services/score.js'; import {persistBall,getRecentInningsSummaries,storageMode} from './src/services/matchStore.js'; import {simulateOneBall} from './src/simulator/ballSimulator.js'; const m={...initialMatch(),sequence:119,scoreboard:{runs:119,wickets:0,legalBalls:119,overs:'19.5',runRate:6},batterScores:{'Rohit Sharma':60,'Shubman Gill':59}}; assert.equal(storageMode(),'memory'); await persistBall({type:'ball',matchId:'demo',sequence:119},m); const events=[]; const ball=await simulateOneBall(e=>events.push(e)); assert.equal(ball.sequence,120); assert.equal(ball.inningsComplete,true); assert.equal(events[0].type,'ball'); assert.equal(events[0].inningsSummary.highlights.length,3); assert.equal(events[0].inningsSummary.mode,'stored-data-preview'); assert.deepEqual(await getRecentInningsSummaries('demo'),[events[0].inningsSummary]);";
  await promisify(execFile)(process.execPath,["--input-type=module","-e",code],{cwd:new URL("../",import.meta.url),env:{...process.env,AI_PROVIDER:"none",AI_AUTO_COMMENTARY_LIMIT:"0",MONGO_URI:""},timeout:12000});
});
