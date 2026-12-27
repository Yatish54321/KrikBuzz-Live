import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import { createHub } from '../src/realtime/websocketHub.js';
import { redisConfig,createRedisRelay,createOrderedFollower } from '../src/realtime/redisRelay.js';
import app from '../src/app.js';

function fakeBroker() {
  const subscriptions=new Map();
  const transports=[];
  let dropFollowerSequence=null;
  return {
    drop(sequence){dropFollowerSequence=sequence;},
    transport(){
      const id=transports.length, handlers=new Map();
      const t={
        async subscribe(channel,fn){handlers.set(channel,fn);if(!subscriptions.has(channel))subscriptions.set(channel,[]);subscriptions.get(channel).push({id,fn});},
        async publish(channel,message){const event=JSON.parse(message).event;for(const {id:receiver,fn} of subscriptions.get(channel)||[]) {if(receiver===1&&event.type==='ball'&&event.sequence===dropFollowerSequence)continue;fn(message);}},
        ready:()=>true,async close(){for(const [channel] of handlers)subscriptions.set(channel,(subscriptions.get(channel)||[]).filter(x=>x.id!==id));}
      };
      transports.push(t);return t;
    }
  };
}
const waitUntil=async(fn,ms=3000)=>{const start=Date.now();while(!fn()){if(Date.now()-start>ms)throw new Error('Timeout waiting for socket event');await new Promise(r=>setTimeout(r,10));}};
const socket=(port,since)=>{
  const messages=[]; const ws=new WebSocket('ws://127.0.0.1:'+port+'/ws?matchId=demo&since='+since);
  ws.on('message',bytes=>messages.push(JSON.parse(bytes.toString())));
  return new Promise((resolve,reject)=>{ws.once('open',()=>resolve({ws,messages}));ws.once('error',reject);});
};
const seq=client=>client.messages.filter(x=>x.type==='ball').map(x=>x.sequence);

test('Redis mode requires explicit role and shared database; single mode stays default',()=>{
  assert.deepEqual(redisConfig({}),{enabled:false,role:'leader'});
  assert.throws(()=>redisConfig({SIMULATOR_ROLE:'follower'}));
  assert.throws(()=>redisConfig({REDIS_URL:'redis://localhost',MONGO_URI:'fixture'}));
  assert.throws(()=>redisConfig({REDIS_URL:'redis://localhost',SIMULATOR_ROLE:'leader'}));
  assert.throws(()=>redisConfig({REDIS_URL:'https://localhost',MONGO_URI:'fixture',SIMULATOR_ROLE:'leader'}));
  assert.equal(redisConfig({REDIS_URL:'redis://localhost',MONGO_URI:'fixture',SIMULATOR_ROLE:'follower'}).role,'follower');
});

test('two WebSocket hubs, injected Pub/Sub: 50 fans, no duplicate echo, gap recovery and ordered reconnect', {timeout:10000}, async()=>{
  const broker=fakeBroker(), rows=[], readBalls=async(_id,since,through=Infinity)=>rows.filter(b=>b.sequence>since&&b.sequence<=through);
  const a=createServer(),b=createServer(),clients=[];
  const ha=createHub(a,readBalls),hb=createHub(b,readBalls);
  let followerState=0, maxMs=0, relayA,relayB;
  const channel='qa:leo2:relay';
  try {
    relayA=await createRedisRelay({transport:broker.transport(),channel,local:ha.broadcast,remote:async e=>ha.broadcast(e),source:'leader'});
    relayB=await createRedisRelay({transport:broker.transport(),channel,local:hb.broadcast,remote:createOrderedFollower({readBalls,refreshState:async()=>{followerState=rows.at(-1).sequence;},deliver:hb.broadcast}),source:'follower'});
    await Promise.all([new Promise(r=>a.listen(0,'127.0.0.1',r)),new Promise(r=>b.listen(0,'127.0.0.1',r))]);
    const ports=[a.address().port,b.address().port];
    const connected=await Promise.all(Array.from({length:50},(_,i)=>socket(ports[i%2],0)));clients.push(...connected);
    const send=async(n)=>{const ball={type:'ball',matchId:'demo',sequence:n,timestamp:new Date().toISOString()};rows.push(ball);relayA.broadcast(ball);await relayA.drained();await relayB.drained();};
    for(let n=1;n<=4;n++){
      const start=Date.now();await send(n);await waitUntil(()=>connected.every(c=>seq(c).includes(n)));
      maxMs=Math.max(maxMs,Date.now()-start);
    }
    assert(maxMs<1000,'mock fan-out under a second');
    broker.drop(5);
    await send(5);await send(6);
    await waitUntil(()=>connected.every(c=>seq(c).at(-1)===6));
    assert.equal(followerState,6);
    for(const c of connected)assert.deepEqual(seq(c),[1,2,3,4,5,6]);
    relayA.broadcast({type:'commentary',matchId:'demo',sequence:6,commentary:'QA'});
    relayA.broadcast({type:'innings-summary',matchId:'demo',sequence:6,inningsSummary:{highlights:['a','b','c']}});
    relayA.broadcast({type:'chat',matchId:'demo',message:{text:'QA'}});
    await relayA.drained();await relayB.drained();
    await waitUntil(()=>connected.every(c=>c.messages.filter(x=>x.type==='chat').length===1));
    for(const c of connected)for(const type of ['commentary','innings-summary','chat'])assert.equal(c.messages.filter(x=>x.type===type).length,1);
    const reconnect=await socket(ports[1],3);clients.push(reconnect);await waitUntil(()=>seq(reconnect).length===3);
    await send(7);await waitUntil(()=>seq(reconnect).length===4);
    assert.deepEqual(seq(reconnect),[4,5,6,7]);
    console.log('G1 mock broker, actual 2 WebSocket hubs and 50 clients, max initial fanout '+maxMs+' ms; one deliberately dropped Pub/Sub ball recovered from durable fixture');
  } finally {
    for(const c of clients)c.ws.terminate();
    for(const hub of [ha,hb])hub.wss.close();
    await relayA?.close();await relayB?.close();
    a.closeAllConnections();b.closeAllConnections();
    await Promise.all([new Promise(r=>a.close(r)),new Promise(r=>b.close(r))]);
  }
});

test('follower rejects writer-only HTTP routes including trailing slash/case variants',async()=>{
  app.locals.simulatorRole='follower';
  const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try {
    const base='http://127.0.0.1:'+server.address().port;
    for(const [method,path] of [['POST','/api/auth/signup'],['POST','/API/AUTH/SIGNUP/'],['POST','/api/matches/demo/predictions/'],['POST','/api/matches/demo/chat'],['GET','/api/matches/demo/simulate'],['POST','/api/push/subscriptions'],['POST','/API/PUSH/SUBSCRIPTIONS/'],['DELETE','/api/push/subscriptions/']]){
      assert.equal((await fetch(base+path,{method})).status,503,path);
    }
    assert.equal((await fetch(base+'/api/health')).status,200);
    assert.equal((await fetch(base+'/api/matches')).status,200);
  }finally{delete app.locals.simulatorRole;server.closeAllConnections();await new Promise(r=>server.close(r));}
});
