import { createServer } from 'node:http';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createHub } from '../src/realtime/websocketHub.js';
import { createRedisTransport,createRedisRelay,createOrderedFollower } from '../src/realtime/redisRelay.js';

const url=process.env.REDIS_QA_URL||'redis://127.0.0.1:6379';
const parsed=new URL(url);
if(!['redis:','rediss:'].includes(parsed.protocol)||!['127.0.0.1','localhost','[::1]'].includes(parsed.hostname))throw new Error('QA only allows a local isolated Redis');
const child=process.argv[2];
const channel=process.env.LEO_REDIS_QA_CHANNEL||'qa:leo2:'+randomUUID();
const poll=async(fn,timeout=5000)=>{const start=Date.now();while(!fn()){if(Date.now()-start>timeout)throw new Error('Timed out');await new Promise(r=>setTimeout(r,5));}};
function rows(path){return JSON.parse(readFileSync(path,'utf8'));}
if(child) {
  const path=process.env.LEO_REDIS_QA_FIXTURE;
  const readBalls=async(_id,since,through=Infinity)=>rows(path).filter(b=>b.sequence>since&&b.sequence<=through);
  const server=createServer();
  const hub=createHub(server,readBalls);
  const transport=await createRedisTransport(url);
  const remote=child==='follower'?createOrderedFollower({readBalls,refreshState:async()=>{},deliver:hub.broadcast}):async e=>hub.broadcast(e);
  const relay=await createRedisRelay({transport,channel,local:hub.broadcast,remote,onUnavailable:()=>{for(const socket of hub.wss.clients)socket.close(1012);}});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  process.send({type:'ready',port:server.address().port});
  process.on('message',async msg=>{
    if(msg.type==='event'){
      if(msg.localOnly)hub.broadcast(msg.event);else relay.broadcast(msg.event);
      await relay.drained();process.send({type:'ack',id:msg.id});
    }else if(msg.type==='stop'){
      for(const socket of hub.wss.clients)socket.terminate();
      hub.wss.close();await relay.close();server.closeAllConnections();await new Promise(r=>server.close(r));process.disconnect();
    }
  });
}else{
  const dir=mkdtempSync(join(tmpdir(),'leo2-redis-qa-'));
  const path=join(dir,'balls.json');writeFileSync(path,'[]');
  const processes=[],clients=[],acks=new Set();
  const start=role=>new Promise((resolve,reject)=>{
    const p=fork(fileURLToPath(import.meta.url),[role],{env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,REDIS_QA_URL:url,LEO_REDIS_QA_CHANNEL:channel,LEO_REDIS_QA_FIXTURE:path},stdio:['ignore','ignore','ignore','ipc']});
    processes.push(p);const timer=setTimeout(()=>reject(new Error(role+' startup timeout')),20000);
    p.on('message',msg=>{if(msg.type==='ready'){clearTimeout(timer);resolve({p,port:msg.port});}if(msg.type==='ack')acks.add(msg.id);});
    p.once('exit',code=>{clearTimeout(timer);reject(new Error(role+' exited '+code));});
  });
  const connect=(port,since)=>new Promise((resolve,reject)=>{
    const messages=[],ws=new WebSocket('ws://127.0.0.1:'+port+'/ws?matchId=demo&since='+since);
    ws.on('message',data=>messages.push(JSON.parse(data.toString())));
    ws.once('error',reject);ws.once('open',()=>{const c={ws,messages};clients.push(c);resolve(c);});
  });
  const seq=c=>c.messages.filter(e=>e.type==='ball').map(e=>e.sequence);
  try{
    const leader=await start('leader'),follower=await start('follower');
    await Promise.all(Array.from({length:50},(_,i)=>connect(i%2?follower.port:leader.port,0)));
    let max=0;
    const send=async(event,localOnly=false)=>{
      if(event.type==='ball')writeFileSync(path,JSON.stringify([...rows(path),event]));
      const id=randomUUID();leader.p.send({type:'event',id,event,localOnly});
      await poll(()=>acks.has(id));
    };
    for(let n=1;n<=4;n++){
      const stamp=Date.now();await send({type:'ball',matchId:'demo',sequence:n,timestamp:new Date().toISOString()});
      await poll(()=>clients.every(c=>seq(c).includes(n)));max=Math.max(max,Date.now()-stamp);
    }
    assert(max<1000,'Real local Redis must fan out under 1 second');
    await send({type:'ball',matchId:'demo',sequence:5},true);
    await send({type:'ball',matchId:'demo',sequence:6});
    await poll(()=>clients.every(c=>seq(c).at(-1)===6));
    for(const c of clients)assert.deepEqual(seq(c),[1,2,3,4,5,6]);
    await send({type:'chat',matchId:'demo',message:{text:'QA only'}});
    await send({type:'commentary',matchId:'demo',sequence:6,commentary:'QA only'});
    await poll(()=>clients.every(c=>c.messages.some(e=>e.type==='commentary')));
    for(const c of clients)for(const type of ['chat','commentary'])assert.equal(c.messages.filter(e=>e.type===type).length,1);
    const recovered=await connect(follower.port,3);await poll(()=>seq(recovered).length===3);
    await send({type:'ball',matchId:'demo',sequence:7});await poll(()=>seq(recovered).length===4);
    assert.deepEqual(seq(recovered),[4,5,6,7]);
    console.log('PASS real Redis, 2 independent Node hub processes, 50 WebSockets, max initial fanout '+max+' ms, no duplicate echo, missing publication repaired using isolated durable file fixture, reconnect replay exact');
  }finally{
    clients.forEach(c=>c.ws.terminate());
    await Promise.all(processes.map(p=>new Promise(r=>{
      if(p.exitCode!==null){r();return;}const timer=setTimeout(()=>{p.kill();r();},3000);p.once('exit',()=>{clearTimeout(timer);r();});if(p.connected)p.send({type:'stop'});else p.kill();
    })));
    rmSync(path,{force:true}); rmdirSync(dir);
  }
}
