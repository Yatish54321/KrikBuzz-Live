import { test } from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as webpush from "web-push";
import { publicPushConfig, vapidConfig, validPushEndpoint, validateSubscription, registerPushSubscription, removePushSubscription, listUserPushEndpoints, createWicketPushQueue, wicketNotification } from "../src/services/wicketPush.js";
import { storageMode } from "../src/services/matchStore.js";
import app from "../src/app.js";

function fixture(id){const ecdh=createECDH("prime256v1");ecdh.generateKeys();return {endpoint:`https://fcm.googleapis.com/fcm/send/qa-${id}`,keys:{p256dh:ecdh.getPublicKey().toString("base64url"),auth:randomBytes(16).toString("base64url")},expirationTime:null};}
const pair=webpush.generateVAPIDKeys();
const env={VAPID_PUBLIC_KEY:pair.publicKey,VAPID_PRIVATE_KEY:pair.privateKey,VAPID_SUBJECT:"mailto:notifications@example.com"};
const ball={type:"ball",matchId:"demo",sequence:9,wicket:true,batter:"Rohit Sharma",battingTeam:"India",scoreboard:{runs:18,wickets:1,overs:"1.3"}};

test("optional VAPID config validates matched keys and exposes no private key; library prepares encrypted request without network",async()=>{
  assert.deepEqual(publicPushConfig({}),{enabled:false});assert.equal(vapidConfig({...env,VAPID_PUBLIC_KEY:webpush.generateVAPIDKeys().publicKey}),null);
  assert.deepEqual(publicPushConfig(env),{enabled:true,publicKey:pair.publicKey});
  const sub=fixture("encrypt"),payload=JSON.stringify(wicketNotification(ball));
  const request=await webpush.generateRequestDetails(sub,payload,{vapidDetails:vapidConfig(env),TTL:45,urgency:"high"});
  assert.equal(request.endpoint,sub.endpoint);assert.equal(request.headers.TTL,45);assert.ok(request.headers.Authorization);assert.notEqual(request.body.toString(),payload);
});

test("only browser HTTPS push provider endpoints and valid subscription keys allowed; SSRF, private hosts, expiry rejected",()=>{
  const valid=fixture("valid");assert.ok(validateSubscription(valid));
  for(const endpoint of ["http://fcm.googleapis.com/fcm/send/a","https://127.0.0.1/path","https://169.254.169.254/latest/meta-data","https://fcm.googleapis.com.evil.invalid/a","https://user@fcm.googleapis.com/a","https://fcm.googleapis.com:444/a","https://evil.invalid/a"]){assert.equal(validPushEndpoint(endpoint),null);assert.equal(validateSubscription({...valid,endpoint}),null)}
  assert.equal(validateSubscription({...valid,keys:{...valid.keys,auth:"bad"}}),null);
  assert.equal(validateSubscription({...valid,expirationTime:Date.now()-1}),null);
});

test("memory-mode opt-in storage distinguishes owners, enforces limit, and unsubscribe is ownership-safe",async()=>{
  assert.equal(storageMode(),"memory");const rows=[1,2,3,4].map(id=>fixture("owner-"+id));
  for(const sub of rows.slice(0,3))assert.equal((await registerPushSubscription("owner-a",sub)).status,201);
  assert.equal((await registerPushSubscription("owner-a",rows[0])).status,200);
  assert.equal((await registerPushSubscription("owner-a",rows[3])).status,429);
  assert.equal((await registerPushSubscription("owner-b",rows[0])).status,409);
  await removePushSubscription("owner-b",rows[0]);assert.equal((await listUserPushEndpoints("owner-a")).length,3);
  await removePushSubscription("owner-a",rows[0]);assert.equal((await listUserPushEndpoints("owner-a")).length,2);
  for(const sub of rows.slice(1,3))await removePushSubscription("owner-a",sub);
});

test("nonblocking mocked transport sends only unique wickets and expires 404/410; no actual push",async()=>{
  let release;const gate=new Promise(resolve=>{release=resolve});const delivered=[],expired=[];let finish;const done=new Promise(resolve=>{finish=resolve});const rows=["ok","gone","missing","retry"].map(id=>fixture(id));
  const queue=createWicketPushQueue({list:async()=>rows,expire:async ep=>expired.push(ep),getTransport:()=>async(sub,payload)=>{await gate;delivered.push({endpoint:sub.endpoint,payload});if(delivered.length===4)finish();if(sub.endpoint.endsWith("gone"))throw {statusCode:410};if(sub.endpoint.endsWith("missing"))throw {statusCode:404};if(sub.endpoint.endsWith("retry"))throw {statusCode:503};}});
  assert.equal(queue({...ball,wicket:false}),undefined);queue(ball);queue(ball);assert.equal(delivered.length,0);release();await done;await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(delivered.length,4);assert.equal(expired.length,2);assert.ok(expired.every(ep=>/gone|missing/.test(ep)));assert.ok(delivered.every(x=>x.payload.type==="wicket"&&x.payload.sequence===9));assert.match(delivered[0].payload.body,/Rohit Sharma is out\. India 18\/1/);
});

test("HTTP endpoints require sign-in, opt-in is explicit and follower writes rejected; isolated memory only",async()=>{
  assert.equal(storageMode(),"memory");for(const [key,value] of Object.entries(env))process.env[key]=value;
  const server=app.listen(0,"127.0.0.1");await new Promise(resolve=>server.once("listening",resolve));
  const root=`http://127.0.0.1:${server.address().port}/api`;
  const req=(path,method="GET",body,token)=>fetch(root+path,{method,headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  try{
    assert.equal((await req("/push/config")).status,200);assert.equal((await req("/push/subscriptions","POST",fixture("anon"))).status,401);
    const signup=await req("/auth/signup","POST",{email:"push-qa@example.invalid",name:"Push QA",password:"isolated-test-123"});assert.equal(signup.status,201);const {token}=await signup.json();
    const config=await (await req("/push/config")).json();assert.deepEqual(config,{enabled:true,publicKey:pair.publicKey});
    const sub=fixture("http");assert.equal((await req("/push/subscriptions","POST",sub,token)).status,201);
    assert.deepEqual(await(await req("/push/subscriptions","GET",undefined,token)).json(),{endpoints:[sub.endpoint]});
    app.locals.simulatorRole="follower";assert.equal((await req("/push/subscriptions","DELETE",{endpoint:sub.endpoint},token)).status,503);app.locals.simulatorRole="leader";
    assert.equal((await req("/push/subscriptions","DELETE",{endpoint:sub.endpoint},token)).status,200);
    assert.deepEqual(await(await req("/push/subscriptions","GET",undefined,token)).json(),{endpoints:[]});
  }finally{app.locals.simulatorRole="leader";await new Promise(resolve=>server.close(resolve));}
});

test("service worker handles a wicket notification and same-origin click only, mocked browser API",async()=>{
  const handlers=new Map(),shown=[],opened=[];const self={location:{origin:"https://local.example"},addEventListener:(name,fn)=>handlers.set(name,fn),registration:{showNotification:async(...args)=>shown.push(args)},clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)}};
  const source=readFileSync(new URL("../../client/src/service-worker.js",import.meta.url),"utf8").replace("__SHELL_PATHS__","[]");vm.runInNewContext(source,{self,URL,Set,Number,Promise,JSON});
  let wait;handlers.get("push")({data:{json:()=>wicketNotification(ball)},waitUntil:p=>wait=p});await wait;
  assert.equal(shown.length,1);assert.equal(shown[0][1].tag,"wicket-demo-9");
  handlers.get("push")({data:{json:()=>({type:"other"})},waitUntil:()=>{throw Error("unexpected")}});assert.equal(shown.length,1);
  handlers.get("notificationclick")({notification:{close:()=>{}},waitUntil:p=>wait=p});await wait;assert.deepEqual(opened,["/"]);
});
