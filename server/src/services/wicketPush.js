import "dotenv/config";
import { createECDH } from "node:crypto";
import * as webpush from "web-push";
import PushSubscription from "../models/PushSubscription.js";
import { storageMode } from "./matchStore.js";

const memory = new Map();
const MAX_PER_USER = 3, MAX_TOTAL = 1000;
const base64url = /^[A-Za-z0-9_-]+$/;
const decode = (value, length) => typeof value === "string" && base64url.test(value) && Buffer.from(value,"base64url").length === length ? Buffer.from(value,"base64url") : null;

export function vapidConfig(env = process.env) {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim(), privateKey = env.VAPID_PRIVATE_KEY?.trim(), subject = env.VAPID_SUBJECT?.trim();
  try {
    const pub = decode(publicKey,65), priv = decode(privateKey,32), contact = new URL(subject);
    if (!pub || pub[0] !== 4 || !priv || (contact.protocol !== "mailto:" && contact.protocol !== "https:")) return null;
    if (contact.protocol === "mailto:" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.pathname)) return null;
    if (contact.protocol === "https:" && (!contact.hostname.includes(".") || contact.username || contact.password)) return null;
    const ecdh = createECDH("prime256v1"); ecdh.setPrivateKey(priv);
    if (!ecdh.getPublicKey().equals(pub)) return null;
    return { publicKey, privateKey, subject };
  } catch { return null; }
}
export function publicPushConfig(env = process.env) {
  const config = vapidConfig(env);
  return config ? { enabled:true, publicKey:config.publicKey } : { enabled:false };
}

// Do not turn user-provided URLs into an SSRF transport; accept only browser push providers.
export function validPushEndpoint(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const u = new URL(value), host = u.hostname;
    const allowed = host === "fcm.googleapis.com" || host.endsWith(".push.services.mozilla.com") || host === "web.push.apple.com" || host.endsWith(".notify.windows.com");
    if (!allowed || u.protocol !== "https:" || u.port || u.username || u.password || u.hash || u.pathname === "/") return null;
    return u.href;
  } catch { return null; }
}
export function validateSubscription(input, now = Date.now()) {
  const endpoint = validPushEndpoint(input?.endpoint), p256dh = decode(input?.keys?.p256dh,65), auth = decode(input?.keys?.auth,16);
  if (!endpoint || !p256dh || p256dh[0] !== 4 || !auth) return null;
  try { createECDH("prime256v1").setPublicKey(p256dh); } catch { return null; }
  const expirationTime = input.expirationTime;
  if (expirationTime != null && (!Number.isSafeInteger(expirationTime) || expirationTime <= now || expirationTime > 8640000000000000)) return null;
  return { endpoint, keys:{p256dh:input.keys.p256dh,auth:input.keys.auth}, expiresAt:expirationTime == null ? null : new Date(expirationTime), matchId:"demo" };
}
const active = now => ({ $or:[{ expiresAt:null },{expiresAt:{$gt:new Date(now)}}] });
let registerTail = Promise.resolve();
function registrationLock(work) {
  const next = registerTail.then(work,work);
  registerTail = next.catch(()=>{});
  return next;
}
export async function registerPushSubscription(userId, input) {
  const sub = validateSubscription(input);
  if (!sub) return { status:400, error:"Invalid browser push subscription" };
  return registrationLock(async()=>{
    const mongo = storageMode() === "mongodb", now = Date.now();
    if (mongo) await PushSubscription.init();
    else for(const [endpoint,row] of memory) if(row.expiresAt && row.expiresAt.getTime() <= now) memory.delete(endpoint);
    const prior = mongo ? await PushSubscription.findOne({endpoint:sub.endpoint}).lean() : memory.get(sub.endpoint);
    if (prior && prior.userId !== userId) return {status:409,error:"This browser already belongs to another alert subscription"};
    if (!prior) {
      const count = mongo ? await PushSubscription.countDocuments({userId,...active(now)}) : [...memory.values()].filter(row=>row.userId===userId).length;
      const total = mongo ? await PushSubscription.countDocuments(active(now)) : memory.size;
      if(count >= MAX_PER_USER || total >= MAX_TOTAL) return {status:429,error:"Wicket alert subscription limit reached"};
    }
    try {
      if(mongo) await PushSubscription.updateOne({endpoint:sub.endpoint,userId},{$set:{...sub,userId}},{upsert:true});
      else memory.set(sub.endpoint,{...sub,userId});
    } catch(err){if(err?.code===11000)return {status:409,error:"This browser already belongs to another alert subscription"};throw Error("Could not store push subscription");}
    return {status:prior?200:201,subscribed:true};
  });
}
export async function removePushSubscription(userId, input) {
  const endpoint=validPushEndpoint(input?.endpoint);
  if(!endpoint)return {status:400,error:"Invalid browser push endpoint"};
  if(storageMode()==="mongodb") await PushSubscription.deleteOne({endpoint,userId});
  else if(memory.get(endpoint)?.userId===userId) memory.delete(endpoint);
  return {status:200,subscribed:false};
}
export async function listUserPushEndpoints(userId) {
  const now=Date.now();
  const rows=storageMode()==="mongodb"?await PushSubscription.find({userId,...active(now)}).select("endpoint -_id").lean():[...memory.values()].filter(row=>row.userId===userId&&(!row.expiresAt||row.expiresAt.getTime()>now));
  return rows.map(row=>row.endpoint);
}
async function listActiveSubscriptions() {
  const now=Date.now();
  return storageMode()==="mongodb"?PushSubscription.find({matchId:"demo",...active(now)}).select("endpoint keys -_id").limit(MAX_TOTAL).lean():[...memory.values()].filter(row=>!row.expiresAt||row.expiresAt.getTime()>now).map(({endpoint,keys})=>({endpoint,keys}));
}
async function expireSubscription(endpoint) {
  if(storageMode()==="mongodb") await PushSubscription.deleteOne({endpoint});
  else memory.delete(endpoint);
}
function configuredPushTransport() {
  const vapidDetails=vapidConfig(); if(!vapidDetails)return null;
  return (subscription,payload)=>webpush.sendNotification(subscription,JSON.stringify(payload),{vapidDetails,TTL:45,urgency:"high",topic:`wicket-${payload.sequence}`,timeout:5000});
}
export function wicketNotification(ball) {
  if(ball?.type!=="ball" || ball.matchId!=="demo" || ball.wicket!==true || !Number.isSafeInteger(ball.sequence) || ball.sequence<1)return null;
  const {runs,wickets,overs}=ball.scoreboard;
  return {type:"wicket",matchId:"demo",sequence:ball.sequence,title:`Wicket! ${ball.battingTeam}`,body:`${ball.batter} is out. ${ball.battingTeam} ${runs}/${wickets} (${overs} overs).`,url:"/"};
}
// Only the simulator leader calls this after committing and broadcasting the ball.
// Bounded concurrency and queue are independent of scores and WebSocket delivery.
export function createWicketPushQueue({ getTransport=configuredPushTransport, list=listActiveSubscriptions, expire=expireSubscription, maxPending=8, concurrency=8 }={}) {
  let activeJob=false,lastSequence=0;
  const pending=[];
  async function pump(){
    if(activeJob)return;activeJob=true;
    try {
      while(pending.length){
        const {payload,send}=pending.shift();
        try {
          const subscriptions=await list();
          for(let i=0;i<subscriptions.length;i+=concurrency){
            await Promise.all(subscriptions.slice(i,i+concurrency).map(async sub=>{
              if(!validPushEndpoint(sub.endpoint))return;
              try{await send(sub,payload)}catch(err){if([404,410].includes(err?.statusCode)){try{await expire(sub.endpoint)}catch{/* best effort */}}}
            }));
          }
        } catch{/* A failed push never affects the live match. */}
      }
    } finally {activeJob=false;}
  }
  return function enqueue(ball){
    const payload=wicketNotification(ball);
    if(!payload||payload.sequence<=lastSequence)return;
    lastSequence=payload.sequence;
    if(pending.length>=maxPending)return;
    try { const send=getTransport();if(!send)return;pending.push({payload,send});queueMicrotask(pump); } catch{/* unavailable configuration */}
  };
}
export const enqueueWicketPush=createWicketPushQueue();
