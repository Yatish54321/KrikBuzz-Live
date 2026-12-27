import { randomUUID } from 'node:crypto';

const eventTypes = new Set(['ball', 'commentary', 'chat', 'leaderboard', 'innings-summary']);
function validEvent(event) {
  return event && event.matchId === 'demo' && eventTypes.has(event.type) &&
    (event.type !== 'ball' || Number.isSafeInteger(event.sequence) && event.sequence > 0);
}

export function redisConfig(env = process.env) {
  const url = env.REDIS_URL?.trim();
  const role = env.SIMULATOR_ROLE?.trim() || (url ? '' : 'leader');
  if (!['leader','follower'].includes(role)) throw new Error('SIMULATOR_ROLE must be leader or follower');
  if (!url) {
    if (role === 'follower') throw new Error('Follower requires REDIS_URL');
    return {enabled:false,role};
  }
  if (!env.MONGO_URI?.trim()) throw new Error('Redis scaling requires shared MONGO_URI');
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error('Invalid REDIS_URL'); }
  if (!['redis:','rediss:'].includes(parsed.protocol)) throw new Error('REDIS_URL must use Redis protocol');
  const channel = env.REDIS_CHANNEL?.trim() || 'cricbuzz-live:demo:v1';
  if (!/^[A-Za-z0-9:_-]{1,100}$/.test(channel)) throw new Error('Invalid REDIS_CHANNEL');
  return {enabled:true,role,url,channel};
}

// Redis has two dedicated connections: subscriber cannot be reused for commands.
export async function createRedisTransport(url, onUnavailable = () => {}) {
  const { createClient } = await import('redis');
  const publisher = createClient({url,disableOfflineQueue:true,socket:{connectTimeout:5000,reconnectStrategy:attempt=>attempt>5?new Error("Redis reconnect budget exhausted"):Math.min(2000,100*(attempt+1))}});
  const subscriber = publisher.duplicate();
  const unavailable = () => onUnavailable();
  publisher.on('error',unavailable);
  subscriber.on('error',unavailable);
  publisher.on('reconnecting',unavailable);
  subscriber.on('reconnecting',unavailable);
  try {
    await Promise.all([publisher.connect(), subscriber.connect()]);
  } catch {
    if (subscriber.isOpen) subscriber.destroy();
    if (publisher.isOpen) publisher.destroy();
    throw new Error('Redis connection unavailable');
  }
  return {
    subscribe:(channel,handler)=>subscriber.subscribe(channel,handler),
    publish:(channel,message)=>publisher.publish(channel,message),
    ready:()=>publisher.isReady && subscriber.isReady,
    close:async()=>{if(subscriber.isOpen) subscriber.destroy();if(publisher.isOpen)publisher.destroy();}
  };
}

// Deliver locally immediately, publish asynchronously in order. Ignore own echo.
export async function createRedisRelay({transport,channel,local,remote,onUnavailable=()=>{},source=randomUUID()}) {
  let writes=Promise.resolve(), reads=Promise.resolve(), closed=false;
  await transport.subscribe(channel, message => {
    if(closed) return;
    let envelope;
    try { envelope=JSON.parse(message); } catch { return; }
    if(typeof envelope?.source!=='string'||envelope.source===source||!validEvent(envelope.event))return;
    reads=reads.then(()=>remote(envelope.event)).catch(()=>onUnavailable());
  });
  return {
    broadcast(event){
      if(closed||!validEvent(event)) return;
      local(event);
      const message=JSON.stringify({source,event});
      writes=writes.then(()=>transport.publish(channel,message)).catch(()=>onUnavailable());
    },
    ready:()=>!closed && transport.ready(),
    drained:async()=>{await writes;await reads;},
    close:async()=>{closed=true;await transport.close();}
  };
}

// Pub/Sub is best-effort; any gap is repaired from Mongo before the next live ball.
// A single writer defines sequence; remote side events never change the sequence.
export function createOrderedFollower({initialSequence=0,readBalls,refreshState,deliver}) {
  let last=initialSequence;
  return async function receive(event) {
    if(event.type!=='ball'){deliver(event);return;}
    if(event.sequence<=last)return;
    const missing=event.sequence===last+1 ? [event] : await readBalls('demo',last,event.sequence);
    let expected=last+1;
    for(const ball of missing){
      if(ball.type!=='ball'||ball.matchId!=='demo'||ball.sequence!==expected++)throw new Error('Durable replay gap');
    }
    if(expected!==event.sequence+1)throw new Error('Durable replay incomplete');
    await refreshState();
    for(const ball of missing){deliver(ball);last=ball.sequence;}
  };
}
