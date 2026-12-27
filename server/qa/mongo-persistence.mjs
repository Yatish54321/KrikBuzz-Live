import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import mongoose from 'mongoose';

// Dedicated empty Atlas database only. Never run against a populated match.
// Synthetic fixtures are tagged and deleted precisely by fixture ID.
const mode = process.argv[2];
const uri = process.env.MONGO_URI;
if (!uri) throw new Error('MONGO_URI required');
const dbName = 'cricbuzz_live';
const marker = process.env.LEO_MONGO_QA_MARKER || 'leo2-qa-' + randomUUID();
const email = marker + '@example.test';
const password = process.env.LEO_MONGO_QA_PASSWORD || randomBytes(20).toString('hex');
const env = { ...process.env, NODE_ENV: 'test', AI_PROVIDER: 'preview', GEMINI_API_KEY: '', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', JWT_SECRET: process.env.JWT_SECRET || randomBytes(32).toString('hex'), LEO_MONGO_QA_MARKER: marker, LEO_MONGO_QA_PASSWORD: password };
const collections = ['balls', 'users', 'predictions', 'chatmessages'];

async function plainConnect() {
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 12000 });
  assert.equal(mongoose.connection.db.databaseName, dbName);
  return mongoose.connection.db;
}

if (!mode) {
  let seeded = false;
  try {
    const db = await plainConnect();
    for (const n of collections) assert.equal(await db.collection(n).countDocuments(), 0, 'Refusing populated database: ' + n);
    await mongoose.disconnect();
    for (const phase of ['seed', 'restart']) {
      if (phase === 'seed') seeded = true;
      const child = spawnSync(process.execPath, [new URL(import.meta.url).pathname.replace(/^\/(?:([A-Z]):)/i, '$1:'), phase], { env, encoding: 'utf8', timeout: 90000 });
      // Only emit our explicit status lines; raw errors may include connection data.
      for (const line of (child.stdout || '').split(/\r?\n/)) if (line.startsWith('QA PASS')) console.log(line);
      if (child.status !== 0) throw new Error('QA subprocess failed in ' + phase + ' (' + (child.signal || child.status) + ')');
    }
  } finally {
    if (mongoose.connection.readyState) await mongoose.disconnect();
    if (seeded) {
      const db = await plainConnect();
      const user = await db.collection('users').findOne({ email }, { projection: { _id: 1 } });
      if (user) {
        const id = String(user._id);
        await db.collection('predictions').deleteMany({ userId: id, name: marker });
        await db.collection('chatmessages').deleteMany({ userId: id, name: marker });
        await db.collection('users').deleteOne({ _id: user._id, email, name: marker });
      }
      await db.collection('balls').deleteMany({ matchId: 'demo', 'event.qaFixture': marker });
      const counts = await Promise.all(collections.map(n => db.collection(n).countDocuments()));
      await mongoose.disconnect();
      assert(counts.every(n => n === 0), 'Unexpected records remain; no unrelated records were deleted');
      console.log('QA PASS exact fixture cleanup; all four collections empty; indexes retained');
    }
  }
} else {
  Object.assign(process.env, env);
  const { default: app } = await import('../src/app.js');
  const { connectMatchStore, getMatch, persistBall, getBallsSince, saveCommentary } = await import('../src/services/matchStore.js');
  const { initAuth } = await import('../src/services/auth.js');
  const { initPredictions, settlePredictions } = await import('../src/services/predictions.js');
  const { initChat } = await import('../src/services/chat.js');
  const { nextDelivery } = await import('../src/services/score.js');
  const { default: Ball } = await import('../src/models/Ball.js');
  const { default: User } = await import('../src/models/User.js');
  const { default: Prediction } = await import('../src/models/Prediction.js');
  const { default: ChatMessage } = await import('../src/models/ChatMessage.js');
  let server;
  try {
    await connectMatchStore(uri);
    await initAuth(); await initPredictions(); await initChat();
    assert.equal(mongoose.connection.db.databaseName, dbName);
    assert.equal(getMatch().storage, 'mongodb');
    server = createServer(app);
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    async function request(path, status, body, token, method = body ? 'POST' : 'GET') {
      const r = await fetch(base + path, { method, headers: { ...(body ? {'Content-Type':'application/json'} : {}), ...(token ? {Authorization:'Bearer ' + token} : {}) }, ...(body ? {body:JSON.stringify(body)} : {}) });
      assert.equal(r.status, status, path);
      return r.json();
    }
    if (mode === 'seed') {
      assert.equal(getMatch().sequence, 0);
      const account = await request('/api/auth/signup', 201, {name: marker, email: email.toUpperCase(), password, role:'admin'});
      assert.equal(account.user.role, 'fan');
      assert.equal(account.user.email, email);
      await request('/api/auth/signup', 409, {name: marker, email, password});
      const user = await User.findOne({ email });
      assert(user.passwordHash !== password && user.passwordHash.startsWith('$2'));
      const prediction = await request('/api/matches/demo/predictions', 201, {innings:1, over:1, bucket:'6-10'}, account.token);
      assert.equal(prediction.prediction.status, 'pending');
      await request('/api/matches/demo/predictions', 409, {innings:1, over:1, bucket:'6-10'}, account.token);
      await request('/api/matches/demo/chat', 201, {text: 'Synthetic QA message ' + marker}, account.token);
      const outcomes = [{runs:1,extras:0}, {runs:0,extras:1,extraType:'wide'}, {runs:1,extras:0}, {runs:1,extras:0}, {runs:1,extras:0}, {runs:1,extras:0}, {runs:1,extras:0}];
      for (const outcome of outcomes) {
        const {ball,next} = nextDelivery(getMatch(), outcome);
        ball.qaFixture = marker;
        await persistBall(ball,next);
        // Deliberately leave last-over settlement pending to exercise restart recovery.
      }
      assert.equal(getMatch().sequence, 7);
      assert.deepEqual(getMatch().scoreboard, {runs:7,wickets:0,legalBalls:6,overs:'1.0',runRate:7});
      await saveCommentary('demo', 7, {commentary:'Synthetic QA commentary',commentaryMode:'stored-data-preview'});
      const persisted = await Ball.findOne({matchId:'demo',sequence:7}).lean();
      await assert.rejects(Ball.create({matchId:'demo',sequence:7,event:persisted.event,state:persisted.state}), err=>err.code===11000);
      const row = await Prediction.findOne({userId:account.user.id}).lean();
      delete row._id;
      await assert.rejects(Prediction.create(row), err=>err.code===11000);
      console.log('QA PASS Atlas API signup/hash/unique email, fan role enforcement, prediction persistence/unique lock, chat and seven legal/extras deliveries; duplicate DB indexes enforced');
    } else if (mode === 'restart') {
      assert.equal(getMatch().sequence,7);
      assert.deepEqual(getMatch().scoreboard,{runs:7,wickets:0,legalBalls:6,overs:'1.0',runRate:7});
      const account = await request('/api/auth/login',200,{email,password});
      const feed=await request('/api/matches/demo/balls?since=3',200);
      assert.deepEqual(feed.balls.map(b=>b.sequence),[4,5,6,7]);
      assert.equal(feed.balls.at(-1).commentary,'Synthetic QA commentary');
      const personal = await request('/api/matches/demo/predictions',200,undefined,account.token);
      assert.equal(personal.predictions[0].status,'scored'); assert.equal(personal.predictions[0].points,10);
      assert.equal(personal.predictions[0].actualRuns,7);
      const ranking = await request('/api/matches/demo/leaderboard',200);
      assert.equal(ranking.leaderboard[0].points,10); assert.equal(ranking.leaderboard[0].userId,account.user.id);
      const chat=await request('/api/matches/demo/chat',200);
      assert(chat.messages.some(m=>m.authorId===account.user.id && m.text==='Synthetic QA message '+marker));
      const idx = await Promise.all([Ball.collection.indexes(), User.collection.indexes(), Prediction.collection.indexes(), ChatMessage.collection.indexes()]);
      assert(idx[0].some(i=>i.unique && i.key.matchId===1 && i.key.sequence===1));
      assert(idx[1].some(i=>i.unique && i.key.email===1));
      assert(idx[2].some(i=>i.unique && i.key.matchId===1 && i.key.userId===1 && i.key.innings===1 && i.key.over===1));
      assert(idx[3].some(i=>i.key.matchId===1 && i.key.createdAt===-1));
      console.log('QA PASS fresh-process login, restored sequence and scoreboard, ordered missed deliveries and persisted commentary, recovery settlement with correct leaderboard, chat history, all required indexes');
    } else throw new Error('Invalid phase');
  } catch (error) {
    console.log('QA failure:', error.name, error.code || '');
    process.exitCode = 1;
  } finally {
    if (server) { server.closeAllConnections(); await new Promise(r=>server.close(r)); }
    await mongoose.disconnect();
  }
}
