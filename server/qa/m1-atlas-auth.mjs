import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

const phase = process.argv[2];
const dbName = 'cricbuzz_live';
const { MONGO_URI, ADMIN_EMAIL, ADMIN_PASSWORD, JWT_SECRET } = process.env;
if (!MONGO_URI || ADMIN_EMAIL !== 'admin@cricbuzz.test' || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 16 || !JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error('Dedicated demo admin and strong JWT must be configured privately first');
}
const marker = process.env.LEO_M1_QA_MARKER || 'leo2-m1-qa-' + randomUUID();
const email = marker + '@example.test';
const password = process.env.LEO_M1_QA_PASSWORD || randomBytes(24).toString('base64url');
const env = {...process.env, NODE_ENV:'test', AI_PROVIDER:'preview', GEMINI_API_KEY:'', LEO_M1_QA_MARKER:marker, LEO_M1_QA_PASSWORD:password};

async function connect() {
  await mongoose.connect(MONGO_URI,{dbName,serverSelectionTimeoutMS:12000});
  assert.equal(mongoose.connection.db.databaseName,dbName);
  return mongoose.connection.db;
}

if (!phase) {
  let testing = false;
  try {
    const db=await connect();
    for(const c of ['balls','predictions','chatmessages']) assert.equal(await db.collection(c).countDocuments(),0,'Refusing nonempty '+c);
    assert.equal(await db.collection('users').countDocuments({email:{$ne:ADMIN_EMAIL}}),0,'Refusing database containing other accounts');
    await mongoose.disconnect();
    testing=true;
    for (const step of ['bootstrap','restart']) {
      const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),step],{env,encoding:'utf8',timeout:90000});
      for(const line of (child.stdout||'').split(/\r?\n/)) if(line.startsWith('QA PASS')) console.log(line);
      if(child.status!==0) throw new Error('M1 QA failed in '+step+' ('+(child.signal||child.status)+')');
    }
  } finally {
    if(mongoose.connection.readyState) await mongoose.disconnect();
    if(testing) {
      const db=await connect();
      await db.collection('users').deleteOne({email,name:marker,role:'fan'});
      await db.collection('balls').deleteMany({matchId:'demo','event.qaFixture':marker});
      assert.equal(await db.collection('users').countDocuments({email:ADMIN_EMAIL,role:'admin'}),1);
      assert.equal(await db.collection('users').countDocuments({email:{$ne:ADMIN_EMAIL}}),0);
      for(const c of ['balls','predictions','chatmessages']) assert.equal(await db.collection(c).countDocuments(),0);
      await mongoose.disconnect();
      console.log('QA PASS exact synthetic cleanup; only configured persistent demo admin retained');
    }
  }
} else {
  Object.assign(process.env,env);
  const {default:app}=await import('../src/app.js');
  const {connectMatchStore,getMatch,persistBall}=await import('../src/services/matchStore.js');
  const {initAuth}=await import('../src/services/auth.js');
  const {nextDelivery}=await import('../src/services/score.js');
  const {default:User}=await import('../src/models/User.js');
  let server;
  try {
    await connectMatchStore(MONGO_URI);
    await initAuth();
    assert.equal(getMatch().storage,'mongodb');
    // Use the production API route and a deterministic tagged delivery instead
    // of a continuous timer, so the dedicated QA record can be removed exactly.
    app.locals.simulate=async()=>{
      const {ball,next}=nextDelivery(getMatch(),{runs:1,extras:0});
      ball.qaFixture=marker;
      await persistBall(ball,next);
      return ball;
    };
    server=createServer(app);
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const base='http://127.0.0.1:'+server.address().port;
    async function req(path,status,body,token) {
      const r=await fetch(base+path,{method:body?'POST':'GET',headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
      assert.equal(r.status,status,path);
      return r.json();
    }
    const login=await req('/api/auth/login',200,{email:ADMIN_EMAIL,password:ADMIN_PASSWORD});
    assert.equal(login.user.role,'admin');
    assert.equal(login.user.email,ADMIN_EMAIL);
    assert.equal((await req('/api/auth/me',200,undefined,login.token)).user.role,'admin');
    const admin=await User.findOne({email:ADMIN_EMAIL});
    assert(admin.passwordHash.startsWith('$2')&&admin.passwordHash!==ADMIN_PASSWORD);
    await req('/api/auth/login',401,{email:ADMIN_EMAIL,password:'incorrect-pass-for-qa'});
    if(phase==='bootstrap') {
      const fan=await req('/api/auth/signup',201,{name:marker,email,password,role:'admin'});
      assert.equal(fan.user.role,'fan');
      await req('/api/auth/signup',409,{name:marker,email:email.toUpperCase(),password});
      await req('/api/auth/signup',409,{name:marker,email:ADMIN_EMAIL,password});
      assert.equal((await req('/api/auth/me',200,undefined,fan.token)).user.role,'fan');
      await req('/api/matches/demo/simulate',401);
      await req('/api/matches/demo/simulate',401,undefined,'invalid-token');
      await req('/api/matches/demo/simulate',403,undefined,fan.token);
      assert.equal(getMatch().sequence,0);
      const response=await req('/api/matches/demo/simulate',200,undefined,login.token);
      assert.equal(response.ball.sequence,1);
      assert.equal(response.ball.qaFixture,marker);
      assert.equal(getMatch().sequence,1);
      console.log('QA PASS configured real Mongo admin bootstrap/login bcrypt, fan signup role spoof rejected, duplicate email rejected, no/invalid JWT 401, fan simulate 403, actual admin route 200 plus one tagged durable ball');
    } else if(phase==='restart') {
      const fan=await req('/api/auth/login',200,{email,password});
      assert.equal(fan.user.role,'fan');
      assert.equal(getMatch().sequence,1);
      await req('/api/matches/demo/simulate',403,undefined,fan.token);
      assert.equal((await req('/api/auth/me',200,undefined,login.token)).user.role,'admin');
      assert.equal(await User.countDocuments({email:ADMIN_EMAIL}),1);
      console.log('QA PASS fresh process real admin/fan login, admin role retained, no duplicate admin bootstrap and fan authorization remains forbidden');
    } else throw new Error('Unknown QA phase');
  } catch(error) {
    console.log('QA failure:',error.name,error.code||'');
    process.exitCode=1;
  } finally {
    if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}
    await mongoose.disconnect();
  }
}
