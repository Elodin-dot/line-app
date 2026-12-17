// Runs the real LineController against the real Line server (started by the test).
// Only the phone-specific parts (audio room, tones, mic) are stubbed.
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import { io } from 'socket.io-client';

import {
  type AudioRoom,
  LineController,
  type Platform,
  type RoomHandlers,
  type ToneKind,
} from '../src/line';

const PORT = 5071;
const SERVER = `http://localhost:${PORT}`;
const PASS = 'letmein';
const SERVER_DIR = process.env.LINE_SERVER_DIR || '/home/claude/line';

class StubRoom implements AudioRoom {
  handlers!: RoomHandlers;
  url = '';
  token = '';
  mic: boolean | null = null;
  speaker: boolean | null = null;
  peers = 0;
  closed = false;
  async connect(url: string, token: string, h: RoomHandlers) {
    this.url = url;
    this.token = token;
    this.handlers = h;
  }
  peerCount() { return this.peers; }
  async setMicEnabled(on: boolean) { this.mic = on; }
  async setSpeaker(on: boolean) { this.speaker = on; }
  async disconnect() { this.closed = true; }
}

function makePhone(opts: { mic?: boolean; pushError?: string } = {}) {
  const log = { tones: [] as string[], awake: [] as boolean[], rooms: [] as StubRoom[], service: [] as boolean[], push: [] as string[] };
  const platform: Platform = {
    fetch: (i, init) => fetch(i, init),
    createSocket: (server, auth) => io(server, { auth, forceNew: true, transports: ['websocket'] }) as any,
    createRoom: () => { const r = new StubRoom(); log.rooms.push(r); return r; },
    ensureMic: async () => opts.mic ?? true,
    startTone: (k: ToneKind) => { log.tones.push('start:' + k); },
    stopTone: () => { log.tones.push('stop'); },
    keepAwake: (on) => { log.awake.push(on); },
    callService: (on) => { log.service.push(on); },
    registerPush: async (_s, id) => {
      if (opts.pushError) throw new Error(opts.pushError);
      log.push.push('register:' + id);
    },
    unregisterPush: async (_s, id) => { log.push.push('unregister:' + id); },
  };
  const c = new LineController(platform, SERVER, { noticeMs: 60000 });
  return { c, log };
}

async function until(fn: () => boolean, label: string, ms = 4000) {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error('timed out waiting for: ' + label);
    await new Promise((r) => setTimeout(r, 15));
  }
}

let server: ChildProcess;
const phones: ReturnType<typeof makePhone>[] = [];
function phone(opts?: { mic?: boolean; pushError?: string }) { const p = makePhone(opts); phones.push(p); return p; }
async function signedIn(name: string, opts?: { mic?: boolean; pushError?: string }) {
  const p = phone(opts);
  assert.equal(await p.c.loadConfig(), true);
  assert.equal(p.c.login(name, PASS), true);
  await until(() => p.c.getState().banner === null, name + ' connected');
  return p;
}

before(async () => {
  server = spawn('node', ['server.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env, PORT: String(PORT), APP_PASSCODE: PASS, RING_TIMEOUT_MS: '1500',
      LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'devsecretdevsecretdevsecretdevsecret',
      LIVEKIT_URL: 'wss://example.livekit.cloud', CONTACTS: 'Daniel,Moses,John',
    },
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(SERVER + '/api/health')).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});

after(() => {
  phones.forEach((p) => p.c.logout(''));
  server.kill();
});

test('config lists people and requires the passcode', async () => {
  const p = phone();
  assert.equal(await p.c.loadConfig(), true);
  const s = p.c.getState();
  assert.deepEqual(s.people, ['Daniel', 'Moses', 'John']);
  assert.equal(s.passcodeRequired, true);
  assert.equal(p.c.login('Daniel', ''), false);
  assert.match(p.c.getState().loginError, /passcode/i);
});

test('unreachable server shows an error, and a wrong passcode signs out', async () => {
  const bad = phone();
  assert.equal(await bad.c.loadConfig('http://localhost:1'), false);
  assert.match(bad.c.getState().configError, /cannot reach/i);

  const p = phone();
  await p.c.loadConfig();
  p.c.login('Daniel', 'nope');
  await until(() => p.c.getState().me === null && p.c.getState().loginError !== '', 'wrong passcode');
  assert.equal(p.c.getState().loginError, 'Wrong passcode.');
});

test('presence: contacts see who is online', async () => {
  const a = await signedIn('Daniel');
  await until(() => a.c.getState().online.includes('Daniel'), 'self online');
  const b = await signedIn('Moses');
  await until(() => a.c.getState().online.includes('Moses'), 'Daniel sees Moses');
  b.c.logout('');
  await until(() => !a.c.getState().online.includes('Moses'), 'Daniel sees Moses leave');
  a.c.logout('');
});

test('calling an offline person says so and returns to idle', async () => {
  const a = await signedIn('Daniel');
  await a.c.invite('John');
  await until(() => a.c.getState().notice.includes('offline'), 'offline notice');
  assert.equal(a.c.getState().phase, 'idle');
  assert.deepEqual(a.log.awake.slice(-1), [false]);
  a.c.logout('');
});

test('no microphone permission: call is not placed', async () => {
  const a = await signedIn('Daniel', { mic: false });
  const b = await signedIn('Moses');
  await a.c.invite('Moses');
  assert.equal(a.c.getState().phase, 'idle');
  assert.match(a.c.getState().notice, /microphone/i);
  assert.equal(b.c.getState().phase, 'idle');
  a.c.logout(''); b.c.logout('');
});

test('full call: ring, accept, token, room, mute, speaker, end', async () => {
  const a = await signedIn('Daniel');
  const b = await signedIn('Moses');
  await until(() => a.c.getState().online.includes('Moses'), 'presence');

  await a.c.invite('Moses');
  assert.equal(a.c.getState().phase, 'ringing-out');
  assert.equal(a.c.getState().canEnd, false);
  await until(() => b.c.getState().phase === 'ringing-in', 'Moses rings');
  assert.equal(b.c.getState().peer, 'Daniel');
  assert.ok(b.log.tones.includes('start:incoming'));
  assert.ok(a.log.tones.includes('start:ringback'));
  await until(() => a.c.getState().canEnd, 'caller can cancel once ringing');

  await b.c.accept();
  await until(() => a.log.rooms.length === 1 && b.log.rooms.length === 1, 'both join rooms');
  const ra = a.log.rooms[0], rb = b.log.rooms[0];
  await until(() => ra.token !== '' && rb.token !== '', 'tokens issued');
  assert.equal(ra.url, 'wss://example.livekit.cloud');
  // same room for both people
  const roomOf = (t: string) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()).video.room;
  assert.equal(roomOf(ra.token), roomOf(rb.token));
  await until(() => ra.mic === true && rb.mic === true, 'mics on');

  ra.peers = 1; ra.handlers.onPeerJoined();
  rb.peers = 1; rb.handlers.onPeerJoined();
  assert.equal(a.c.getState().phase, 'connected');
  assert.equal(b.c.getState().phase, 'connected');
  assert.ok(a.c.getState().connectedAt);

  await a.c.toggleMute();
  assert.equal(a.c.getState().muted, true);
  assert.equal(ra.mic, false);
  await a.c.toggleMute();
  assert.equal(ra.mic, true);
  await a.c.toggleSpeaker();
  assert.equal(a.c.getState().speaker, true);
  assert.equal(ra.speaker, true);

  a.c.end();
  assert.equal(a.c.getState().phase, 'idle');
  await until(() => b.c.getState().phase === 'idle', 'Moses call ends');
  assert.match(b.c.getState().notice, /ended/i);
  assert.equal(ra.closed, true);
  assert.equal(rb.closed, true);
  a.c.logout(''); b.c.logout('');
});

test('decline tells the caller', async () => {
  const a = await signedIn('Daniel');
  const b = await signedIn('Moses');
  await until(() => a.c.getState().online.includes('Moses'), 'presence');
  await a.c.invite('Moses');
  await until(() => b.c.getState().phase === 'ringing-in', 'rings');
  b.c.decline();
  await until(() => a.c.getState().phase === 'idle', 'caller returns');
  assert.match(a.c.getState().notice, /Moses declined/);
  assert.ok(b.log.tones.includes('stop'));
  a.c.logout(''); b.c.logout('');
});

test('caller cancels: callee sees a missed call', async () => {
  const a = await signedIn('Daniel');
  const b = await signedIn('Moses');
  await until(() => a.c.getState().online.includes('Moses'), 'presence');
  await a.c.invite('Moses');
  await until(() => b.c.getState().phase === 'ringing-in' && a.c.getState().canEnd, 'rings');
  a.c.end();
  await until(() => b.c.getState().phase === 'idle', 'callee returns');
  assert.match(b.c.getState().notice, /Missed call from Daniel/);
  a.c.logout(''); b.c.logout('');
});

test('nobody answers: both sides time out', async () => {
  const a = await signedIn('Daniel');
  const b = await signedIn('Moses');
  await until(() => a.c.getState().online.includes('Moses'), 'presence');
  await a.c.invite('Moses');
  await until(() => a.c.getState().phase === 'idle' && b.c.getState().phase === 'idle', 'timeout', 5000);
  assert.match(a.c.getState().notice, /did not answer/);
  assert.match(b.c.getState().notice, /Missed call/);
  a.c.logout(''); b.c.logout('');
});

test('busy: a third person gets a busy message', async () => {
  const a = await signedIn('Daniel');
  const b = await signedIn('Moses');
  const j = await signedIn('John');
  await until(() => a.c.getState().online.length === 3, 'presence');
  await a.c.invite('Moses');
  await until(() => b.c.getState().phase === 'ringing-in', 'rings');
  await j.c.invite('Moses');
  await until(() => j.c.getState().notice.includes('another call'), 'busy notice');
  a.c.end();
  [a, b, j].forEach((p) => p.c.logout(''));
});

test('peer leaves the room: call ends and the other side is told', async () => {
  const a = await signedIn('Daniel');
  const b = await signedIn('Moses');
  await until(() => a.c.getState().online.includes('Moses'), 'presence');
  await a.c.invite('Moses');
  await until(() => b.c.getState().phase === 'ringing-in', 'rings');
  await b.c.accept();
  await until(() => !!(a.log.rooms[0]?.handlers && b.log.rooms[0]?.handlers), 'rooms');
  a.log.rooms[0].peers = 1; a.log.rooms[0].handlers.onPeerJoined();
  a.log.rooms[0].handlers.onPeerLeft();
  assert.equal(a.c.getState().phase, 'idle');
  await until(() => b.c.getState().phase === 'idle', 'peer notified');
  a.c.logout(''); b.c.logout('');
});

test('signing in on a second device signs the first one out', async () => {
  const first = await signedIn('Daniel');
  const second = await signedIn('Daniel');
  await until(() => first.c.getState().me === null, 'first signed out');
  assert.match(first.c.getState().loginError, /another device/);
  assert.equal(second.c.getState().me, 'Daniel');
  second.c.logout('');
});

test('push token is registered on sign-in and removed on sign-out', async () => {
  const a = await signedIn('Daniel');
  await until(() => a.log.push.includes('register:Daniel'), 'registered');
  a.c.logout('');
  await until(() => a.log.push.includes('unregister:Daniel'), 'unregistered');
});

test('a session replaced by another device keeps its push token', async () => {
  const first = await signedIn('Daniel');
  const second = await signedIn('Daniel');
  await until(() => first.c.getState().me === null, 'first signed out');
  assert.equal(first.log.push.includes('unregister:Daniel'), false);
  second.c.logout('');
});

test('the call service (keeps the mic alive) runs for the whole call', async () => {
  const a = await signedIn('Daniel');
  const b = await signedIn('Moses');
  await until(() => a.c.getState().online.includes('Moses'), 'presence');
  await a.c.invite('Moses');
  assert.deepEqual(a.log.service, [true]);
  await until(() => b.c.getState().phase === 'ringing-in', 'rings');
  await b.c.accept();
  assert.deepEqual(b.log.service, [true]);
  await until(() => a.c.getState().phase === 'connecting', 'caller sees the answer');
  a.c.end();
  assert.equal(a.log.service.at(-1), false);
  await until(() => b.c.getState().phase === 'idle', 'ended');
  assert.equal(b.log.service.at(-1), false);
  a.c.logout(''); b.c.logout('');
});

test('the screen says whether this phone is ready to ring when closed, and why not', async () => {
  const ok = await signedIn('Daniel');
  await until(() => ok.c.getState().pushStatus.endsWith('ready'), 'push ready');
  assert.match(ok.c.getState().pushStatus, /Ringing when closed: ready/);
  ok.c.logout('');

  const bad = await signedIn('Moses', { pushError: 'notifications are blocked' });
  await until(() => bad.c.getState().pushStatus.includes('NOT ready'), 'push not ready');
  assert.match(bad.c.getState().pushStatus, /NOT ready \(notifications are blocked\)/);
  bad.c.logout('');
});

test('the ring test says so when this phone is not registered for push', async () => {
  const a = await signedIn('John');
  await a.c.testPush();
  assert.match(a.c.getState().notice, /not registered/);
  a.c.logout('');
});
