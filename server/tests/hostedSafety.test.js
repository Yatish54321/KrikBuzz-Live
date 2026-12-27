import { test } from "node:test";
import assert from "node:assert/strict";
import { createPacedBackgroundBudget } from "../src/services/backgroundQuota.js";
import { recoverCommittedDelivery } from "../src/simulator/ballSimulator.js";
import { answerFromFacts } from "../src/services/ask.js";

test("durable slots pace background calls across process restarts; next interval replenishes", async () => {
  let current = 0, calls=0;
  const used = new Set();
  const reserve = async id => { if(used.has(id)) return false; used.add(id); return true; };
  const getGenerator = () => async () => ++calls;
  const instances = () => createPacedBackgroundBudget({kind:"commentary",intervalMs:600_000,now:()=>current,reserve,getGenerator});
  const first=instances(), second=instances();
  assert.equal(await first.claim()(),1);
  assert.equal(first.available(),false);
  assert.equal(first.claim(),null);
  await assert.rejects(second.claim()());
  assert.equal(calls,1);
  current=600_000;
  assert.equal(await second.claim()(),2);
  assert.equal(calls,2);
});
test("duplicate persisted sequence catches up in order without deleting or generating another ball", async () => {
  const error=Object.assign(new Error("duplicate"),{code:11000});
  const events=[{sequence:21},{sequence:22}], sent=[];
  assert.equal(await recoverCommittedDelivery(error,20,b=>sent.push(b),async()=>({sequence:22}),async()=>events),null);
  assert.deepEqual(sent,events);
  await assert.rejects(recoverCommittedDelivery(error,20,()=>{},async()=>({sequence:20}),async()=>[]),/duplicate/);
  await assert.rejects(recoverCommittedDelivery(error,20,()=>{},async()=>({sequence:22}),async()=>[events[1]]),/duplicate/);
});
test("grounded offline fallback recognizes common top-scorer paraphrases", () => {
  const facts={topScorers:[["Virat Kohli (India)",26]],scoreboard:{}};
  for(const q of ["Which batter has scored the most runs?", "Which batsman had the most runs?", "Which player has the most runs in this match?"])
    assert.equal(answerFromFacts(q,facts),"Virat Kohli (India) with 26 runs.");
});
