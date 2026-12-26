import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import WebSocket from 'ws';

process.env.NODE_ENV = 'test';
process.env.USE_PG_MEM = 'true';
process.env.GROQ_API_KEY = '';

const { createApp } = await import('../src/app.js');
const { migrateAndSeed } = await import('../src/db/migrate.js');
const { resetPoolForTests } = await import('../src/db/index.js');
const { wsHub } = await import('../src/services/wsHub.js');
const { resetRateLimitForTests } = await import('../src/middleware/rateLimit.js');
const { config } = await import('../src/config.js');

let server;
let baseUrl;
let wsBaseUrl;
let fanToken;
let adminToken;

test.before(async () => {
  await resetPoolForTests();
  resetRateLimitForTests();
  await migrateAndSeed();

  const app = createApp();
  server = http.createServer(app);
  wsHub.attachToServer(server);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
  wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await wsHub.close();
  await new Promise((resolve) => server.close(resolve));
});

test('GET /api/health returns { status: "ok" }', async () => {
  const res = await request(baseUrl).get('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ok' });
});

test('M1: Auth signup/login and server-side role enforcement', async () => {
  // Attempt to pass role: admin on signup -> must still be fan
  const signup = await request(baseUrl)
    .post('/api/auth/signup')
    .send({ email: 'fan1@test.com', password: 'password123', name: 'Fan One', role: 'admin' });
  assert.equal(signup.status, 201);
  assert.ok(signup.body.token);
  assert.equal(signup.body.user.role, 'fan');
  fanToken = signup.body.token;

  // Fan cannot call admin-only simulate endpoint
  const fanSim = await request(baseUrl)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ action: 'step' });
  assert.equal(fanSim.status, 403);

  // Unauthenticated cannot call simulate
  const noAuthSim = await request(baseUrl)
    .post('/api/matches/demo/simulate')
    .send({ action: 'step' });
  assert.equal(noAuthSim.status, 401);

  // Admin login
  const adminLogin = await request(baseUrl)
    .post('/api/auth/login')
    .send({ email: config.adminEmail, password: config.adminPassword });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.body.user.role, 'admin');
  adminToken = adminLogin.body.token;
});

test('M2: Sequenced deliveries, wides do not increment legal balls, and ?since= replay', async () => {
  // Ball 1: 4 runs (legal)
  const b1 = await request(baseUrl)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      delivery: {
        batsman: 'Rohit Sharma',
        nonStriker: 'Virat Kohli',
        bowler: 'Mitchell Starc',
        runs: 4,
      },
    });
  assert.equal(b1.status, 200);
  assert.equal(b1.body.ball.seq, 1);
  assert.equal(b1.body.match.runs, 4);
  assert.equal(b1.body.match.overs, '0.1');

  // Ball 2: Wide (1 extra, 0 legal balls added)
  const b2 = await request(baseUrl)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      delivery: {
        batsman: 'Rohit Sharma',
        nonStriker: 'Virat Kohli',
        bowler: 'Mitchell Starc',
        runs: 0,
        extras: 1,
        extraType: 'wide',
      },
    });
  assert.equal(b2.status, 200);
  assert.equal(b2.body.ball.seq, 2);
  assert.equal(b2.body.match.runs, 5);
  assert.equal(b2.body.match.overs, '0.1');

  // REST replay since=1 must return only seq > 1
  const replay = await request(baseUrl).get('/api/matches/demo/balls?since=1');
  assert.equal(replay.status, 200);
  assert.equal(replay.body.balls.length, 1);
  assert.equal(replay.body.balls[0].seq, 2);
});

test('M3: WebSocket reconnect replay (since=seq) & 50-client fan-out under 1s', async () => {
  // 1. Reconnect replay from since=0 should receive balls 1 and 2 in order
  const replayed = [];
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=demo&since=0`);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball') {
        replayed.push(msg.seq);
        if (replayed.length === 2) {
          ws.close();
          resolve();
        }
      }
    });
    ws.on('error', reject);
    setTimeout(() => reject(new Error('Replay timeout')), 3000);
  });
  assert.deepEqual(replayed, [1, 2]);

  // 2. 50 concurrent WS clients receive live ball within 1s
  const clients = [];
  const receivedPromises = [];
  for (let i = 0; i < 50; i++) {
    const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=demo&since=2`);
    clients.push(ws);
    receivedPromises.push(
      new Promise((resolve, reject) => {
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'ball' && msg.seq === 3) {
            resolve(Date.now());
          }
        });
        ws.on('error', reject);
      })
    );
  }

  // Wait for all 50 sockets to open
  await Promise.all(
    clients.map((ws) => new Promise((resolve) => (ws.readyState === WebSocket.OPEN ? resolve() : ws.once('open', resolve))))
  );

  const startMs = Date.now();
  await request(baseUrl)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      delivery: {
        batsman: 'Rohit Sharma',
        nonStriker: 'Virat Kohli',
        bowler: 'Mitchell Starc',
        runs: 6,
      },
    });

  const times = await Promise.all(receivedPromises);
  const maxLatencyMs = Math.max(...times) - startMs;
  assert.ok(maxLatencyMs < 1000, `Expected <1000ms fan-out, got ${maxLatencyMs}ms`);

  for (const ws of clients) ws.close();
});

test('M4: Predictions lock, no double prediction, scoring & leaderboard', async () => {
  // Over 1 already started -> locked (409)
  const locked = await request(baseUrl)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ innings: 1, over: 1, bucket: '6-10' });
  assert.equal(locked.status, 409);

  // Over 2 not started -> allowed
  const pred = await request(baseUrl)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ innings: 1, over: 2, bucket: '6-10' });
  assert.equal(pred.status, 201);

  // Double prediction for Over 2 -> 409
  const dup = await request(baseUrl)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ innings: 1, over: 2, bucket: '0-5' });
  assert.equal(dup.status, 409);

  // Complete Over 1 (4 more legal balls: currently 2 legal balls bowled in Over 1)
  for (let i = 0; i < 4; i++) {
    await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        delivery: { batsman: 'Rohit Sharma', nonStriker: 'Virat Kohli', bowler: 'Mitchell Starc', runs: 1 },
      });
  }

  // Complete Over 2 with 8 runs total (bucket '6-10' -> exact hit = 10 pts)
  for (let i = 0; i < 6; i++) {
    await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        delivery: {
          batsman: 'Virat Kohli',
          nonStriker: 'Rohit Sharma',
          bowler: 'Pat Cummins',
          runs: i < 2 ? 4 : 0,
        },
      });
  }

  const lb = await request(baseUrl).get('/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  assert.equal(lb.body.leaderboard.length, 1);
  assert.equal(lb.body.leaderboard[0].points, 10);
});

test('M5: Fan chat moderation (422) and rate limit (5 msgs / 10s -> 429)', async () => {
  // Abusive message -> 422
  const abusive = await request(baseUrl)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ text: 'You are an asshole!' });
  assert.equal(abusive.status, 422);

  // Obfuscated abuse & spam links -> 422
  const obfuscated = await request(baseUrl)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ text: 'total f*ck1ng scam https://spam.example' });
  assert.equal(obfuscated.status, 422);

  // Use a fresh fan for clean 5-msg / 10s rate-limit verification
  const fan2 = await request(baseUrl)
    .post('/api/auth/signup')
    .send({ email: 'fan2@test.com', password: 'password123', name: 'Fan Two' });
  assert.equal(fan2.status, 201);
  const fan2Token = fan2.body.token;

  // 5 valid messages succeed
  for (let i = 1; i <= 5; i++) {
    const ok = await request(baseUrl)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ text: `Go India! #${i}` });
    assert.equal(ok.status, 201);
  }

  // 6th message within 10s -> 429
  const limited = await request(baseUrl)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fan2Token}`)
    .send({ text: 'Message 6 should be rate limited' });
  assert.equal(limited.status, 429);
});

test('M6: Ask the match grounded in stored stats and refuses unanswerable questions', async () => {
  const topScorer = await request(baseUrl)
    .post('/api/matches/demo/ask')
    .send({ question: 'Who is the top scorer?' });
  assert.equal(topScorer.status, 200);
  assert.match(topScorer.body.answer, /Rohit Sharma/);
  assert.match(topScorer.body.answer, /14 runs/);

  const playingXI = await request(baseUrl)
    .post('/api/matches/demo/ask')
    .send({ question: 'Is kohli there in indian playing 11?' });
  assert.equal(playingXI.status, 200);
  assert.match(playingXI.body.answer, /Yes, Virat Kohli is in the India Playing XI/);

  const fuzzyPlayer = await request(baseUrl)
    .post('/api/matches/demo/ask')
    .send({ question: 'how is bumrha doing?' });
  assert.equal(fuzzyPlayer.status, 200);
  assert.match(fuzzyPlayer.body.answer, /Jasprit Bumrah/);

  const unanswerable = await request(baseUrl)
    .post('/api/matches/demo/ask')
    .send({ question: 'What is the stadium wifi password?' });
  assert.equal(unanswerable.status, 200);
  assert.match(unanswerable.body.answer, /only answer questions using the stored match data/i);
});
