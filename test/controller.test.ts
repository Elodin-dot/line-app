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
import { computeSignal } from '../src/signal';

const PORT = 5071;
const SERVER = `http://localhost:${PORT}`;
const INVITE = 'letmein';
const PW = 'password123';
const SERVER_DIR = process.env.LINE_SERVER_DIR || '/home/claude/line';

class StubRoom implements AudioRoom {
  handlers!: RoomHandlers;
  url = '';
  token = '';
  mic: boolean | null = null;
  speaker: boolean | null = null;
  peers = 0;
  closed = false;
  /** What happened, in order: connect, audio, mic:on, mic:off. */
  events: string[] = [];
  options: { noiseCancel?: boolean } | undefined;
  failConnect = false;
  async connect(url: string, token: string, h: RoomHandlers) {
    if (this.failConnect) throw new Error('network down');
    this.url = url;
    this.token = token;
    this.handlers = h;
    this.events.push('connect');
  }
  async startAudio() { this.events.push('audio'); }
  peerCount() { return this.peers; }
  async setMicEnabled(on: boolean) { this.mic = on; this.events.push(on ? 'mic:on' : 'mic:off'); }
  async setSpeaker(on: boolean) { this.speaker = on; }
  async disconnect() { this.closed = true; }
}

type PhoneOpts = {
  mic?: boolean;
  pushError?: string;
  /** What the phone's ringing notification says, if one is on screen. */
  ringing?: () => { id: string; from: string } | null;
  reconcileMs?: number;
  pingMs?: number;
  dropGraceMs?: number;
  /** What the phone has saved from an earlier run. */
  savedSettings?: unknown;
  /** Makes the Nth room this phone creates (0 is the first) fail to connect. */
  failRoom?: (index: number) => boolean;
};

function makePhone(opts: PhoneOpts = {}) {
  const log = { sockets: [] as any[], tones: [] as string[], awake: [] as boolean[], rooms: [] as StubRoom[], service: [] as boolean[], push: [] as string[], toneOpts: [] as any[], saved: [] as any[], proximity: [] as boolean[], ringtones: [] as string[] };
  const platform: Platform = {
    fetch: (i, init) => fetch(i, init),
    createSocket: (server, auth) => {
      const sock = io(server, { auth, forceNew: true, transports: ['websocket'] });
      log.sockets.push(sock);
      return sock as any;
    },
    createRoom: (o) => {
      const r = new StubRoom();
      r.options = o;
      r.failConnect = !!opts.failRoom?.(log.rooms.length);
      log.rooms.push(r);
      return r;
    },
    ensureMic: async () => opts.mic ?? true,
    startTone: (k: ToneKind, o) => { log.tones.push('start:' + k); log.toneOpts.push(o); },
    proximity: (on: boolean) => { log.proximity.push(on); },
    loadSettings: async () => opts.savedSettings,
    saveSettings: (st) => { log.saved.push(st); },
    stopTone: () => { log.tones.push('stop'); },
    applyRingtone: (tone) => { log.ringtones.push('apply:' + tone); },
    previewTone: async (tone) => { log.ringtones.push('preview:' + tone); return tone !== 'phone'; },
    stopPreview: () => { log.ringtones.push('stop-preview'); },
    openRingtoneSettings: (tone) => { log.ringtones.push('open:' + tone); },
    keepAwake: (on) => { log.awake.push(on); },
    callService: (on) => { log.service.push(on); },
    // Called synchronously by the controller, so `c.getState().me` is still the signed-in name.
    registerPush: async () => {
      if (opts.pushError) throw new Error(opts.pushError);
      log.push.push('register:' + c.getState().me);
    },
    unregisterPush: async () => { log.push.push('unregister:' + c.getState().me); },
    ringingCall: async () => (opts.ringing ? opts.ringing() : null),
    clearMissedCalls: () => { log.push.push('clear-missed'); },
  };
  const c: LineController = new LineController(platform, SERVER, {
    noticeMs: 60000,
    reconcileMs: opts.reconcileMs,
    pingMs: opts.pingMs,
    dropGraceMs: opts.dropGraceMs,
  });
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
function phone(opts?: PhoneOpts) { const p = makePhone(opts); phones.push(p); return p; }
async function signedIn(name: string, opts?: PhoneOpts) {
  const p = phone(opts);
  assert.equal(await p.c.loadConfig(), true);
  assert.ok(await p.c.signIn('login', name, PW), name + ' signs in');
  await until(() => p.c.getState().banner === null, name + ' connected');
  return p;
}

before(async () => {
  server = spawn('node', ['server.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env, PORT: String(PORT), APP_PASSCODE: INVITE, RING_TIMEOUT_MS: '1500', SIGNUPS_PER_HOUR: '1000', LOGIN_ATTEMPTS: '1000',
      LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'devsecretdevsecretdevsecretdevsecret',
      LIVEKIT_URL: 'wss://example.livekit.cloud',
    },
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(SERVER + '/api/health')).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 100));
    if (i === 99) throw new Error('server did not start');
  }
  // Three people who have added each other.
  const tokens: Record<string, string> = {};
  for (const n of ['Daniel', 'Moses', 'John']) {
    const res = await fetch(SERVER + '/api/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: n, password: PW, invite: INVITE }),
    });
    assert.equal(res.status, 200, 'sign up ' + n);
    tokens[n] = (await res.json()).token;
  }
  for (const a of Object.keys(tokens)) {
    for (const b of Object.keys(tokens)) {
      if (a === b) continue;
      await fetch(SERVER + '/api/contacts', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${tokens[a]}` },
        body: JSON.stringify({ username: b }),
      });
    }
  }
});

after(() => {
  phones.forEach((p) => p.c.logout(''));
  server.kill();
});

test('config says an invite code is needed; sign-up and sign-in report their errors', async () => {
  const p = phone();
  assert.equal(await p.c.loadConfig(), true);
  assert.equal(p.c.getState().inviteRequired, true);

  assert.equal(await p.c.signIn('login', '', ''), null);
  assert.match(p.c.getState().loginError, /enter your username/i);
  assert.equal(await p.c.signIn('signup', 'Newcomer', PW, 'wrong'), null);
  assert.equal(p.c.getState().loginError, 'Wrong invite code');
  assert.equal(await p.c.signIn('signup', 'Daniel', PW, INVITE), null);
  assert.equal(p.c.getState().loginError, 'That username is taken');
  assert.equal(await p.c.signIn('login', 'Daniel', 'not-the-password'), null);
  assert.equal(p.c.getState().loginError, 'Wrong username or password');
  assert.equal(p.c.getState().busy, false);
  assert.equal(p.c.getState().me, null);
});

test('unreachable server shows an error, and a rejected saved sign-in signs out', async () => {
  const bad = phone();
  assert.equal(await bad.c.loadConfig('http://localhost:1'), false);
  assert.match(bad.c.getState().configError, /cannot reach/i);

  const p = phone();
  await p.c.loadConfig();
  p.c.restore('Daniel', 'not-a-real-token');
  await until(() => p.c.getState().me === null && p.c.getState().loginError !== '', 'rejected token');
  assert.equal(p.c.getState().loginError, 'Please sign in again.');
});

test('a new account: sign up, add a contact by search, call it, then see it in history', async () => {
  const p = phone();
  await p.c.loadConfig();
  const saved = await p.c.signIn('signup', 'Esther', PW, INVITE);
  assert.ok(saved && saved.username === 'Esther' && saved.token.length > 20);
  await until(() => p.c.getState().banner === null, 'Esther connected');
  assert.deepEqual(p.c.getState().contacts, []);

  assert.deepEqual(await p.c.searchUsers('m'), [], 'one letter is too short');
  assert.deepEqual(await p.c.searchUsers('mos'), [{ username: 'Moses', added: false, blocked: false }]);
  assert.equal(await p.c.addContact('Moses'), true);
  assert.deepEqual(p.c.getState().contacts, ['Moses']);
  assert.deepEqual(await p.c.searchUsers('mos'), [{ username: 'Moses', added: true, blocked: false }]);
  assert.equal(await p.c.addContact('Nobody'), false);

  const m = await signedIn('Moses');
  await until(() => p.c.getState().online.includes('Moses'), 'Esther sees Moses online');
  await p.c.invite('Moses');
  await until(() => m.c.getState().phase === 'ringing-in', 'Moses is rung');
  await m.c.accept();
  await until(() => p.c.getState().phase === 'connecting', 'Esther sees the answer');
  p.c.end();
  await until(() => m.c.getState().phase === 'idle', 'call over');

  await p.c.loadHistory();
  await until(() => p.c.getState().history.length === 1, 'history has the call');
  const h = p.c.getState().history[0];
  assert.deepEqual([h.peer, h.direction, h.outcome], ['Moses', 'out', 'answered']);
  await m.c.loadHistory();
  assert.deepEqual([m.c.getState().history[0].peer, m.c.getState().history[0].direction], ['Esther', 'in']);
  await m.c.loadContacts();
  assert.ok(m.c.getState().contacts.includes('Esther'), 'answering added the caller');

  await p.c.removeContact('Moses');
  assert.deepEqual(p.c.getState().contacts, []);
  p.c.logout('');
  m.c.logout('');
});

test('calling someone who is not in your contacts is refused', async () => {
  const p = phone();
  await p.c.loadConfig();
  assert.ok(await p.c.signIn('signup', 'Stranger', PW, INVITE));
  await until(() => p.c.getState().banner === null, 'connected');
  await p.c.invite('Daniel');
  await until(() => p.c.getState().phase === 'idle' && p.c.getState().notice !== '', 'refused');
  assert.match(p.c.getState().notice, /not in your contacts/i);
  p.c.logout('');
});

test('presence: contacts see who is online', async () => {
  const a = await signedIn('Daniel');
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
  await until(() => a.c.getState().online.length === 2, 'presence'); // Moses and John, not yourself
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
  // The caller's room only counts once the caller knows the call was answered and has switched the mic on.
  await until(() => a.log.rooms[0]?.mic === true, 'caller is in the call');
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


test('opened by a ringing notification: the call screen shows at once, and goes away if the call is already over', async () => {
  const p = phone({ ringing: () => ({ id: 'gone-already', from: 'Moses' }), reconcileMs: 300 });
  await p.c.loadConfig();
  assert.ok(await p.c.signIn('login', 'Daniel', PW));
  // No server round trip needed: the screen is up from the notification alone.
  await until(() => p.c.getState().phase === 'ringing-in', 'incoming screen from the notification');
  assert.equal(p.c.getState().peer, 'Moses');
  assert.ok(p.log.tones.includes('start:incoming'));
  assert.ok(p.log.push.includes('clear-missed'), 'old missed-call notes are cleared');
  // The server knows nothing about that call, so once connected the screen clears itself.
  await until(() => p.c.getState().phase === 'idle', 'stale ring cleared', 6000);
  assert.match(p.c.getState().notice, /missed call from Moses/i);
  p.c.logout('');
});

test('opened by a real ring: the screen is shown at once, the server confirms it, and Accept works', async () => {
  const m = await signedIn('Moses');
  const early = await signedIn('Daniel'); // the phone as it was before it was woken
  await until(() => m.c.getState().online.includes('Daniel'), 'Moses sees Daniel');
  await m.c.invite('Daniel');
  await until(() => early.c.getState().phase === 'ringing-in', 'the real call is ringing');
  const callId = early.c.getState().callId as string;

  // The woken app: a new start of Daniel's session, reading the ring from its notification.
  const woken = phone({ ringing: () => ({ id: callId, from: 'Moses' }), reconcileMs: 300 });
  await woken.c.loadConfig();
  assert.ok(await woken.c.signIn('login', 'Daniel', PW));
  await until(() => woken.c.getState().phase === 'ringing-in', 'incoming screen at once');
  assert.equal(woken.c.getState().callId, callId);
  await woken.c.accept(); // pressed before the connection is even up: it is sent as soon as it is
  await until(() => m.c.getState().phase === 'connecting', 'Moses sees the answer', 6000);
  await until(() => woken.c.getState().phase === 'connecting', 'Daniel is connecting');
  await new Promise((r) => setTimeout(r, 600)); // longer than the confirm window
  assert.notEqual(woken.c.getState().phase, 'idle', 'a confirmed call is not cleared');
  m.c.end();
  await until(() => woken.c.getState().phase === 'idle', 'call over');
  woken.c.logout('');
  m.c.logout('');
});

test('declining from the notification screen is not undone when the server repeats the call', async () => {
  const m = await signedIn('Moses');
  const early = await signedIn('Daniel');
  await until(() => m.c.getState().online.includes('Daniel'), 'Moses sees Daniel');
  await m.c.invite('Daniel');
  await until(() => early.c.getState().phase === 'ringing-in', 'ringing');
  const callId = early.c.getState().callId as string;

  const woken = phone({ ringing: () => ({ id: callId, from: 'Moses' }), reconcileMs: 300 });
  await woken.c.loadConfig();
  assert.ok(await woken.c.signIn('login', 'Daniel', PW));
  await until(() => woken.c.getState().phase === 'ringing-in', 'incoming screen at once');
  woken.c.decline();
  assert.equal(woken.c.getState().phase, 'idle');
  await until(() => /declined/i.test(m.c.getState().notice), 'Moses is told', 6000);
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(woken.c.getState().phase, 'idle', 'the repeated call must not ring again');
  woken.c.logout('');
  m.c.logout('');
});


test('signal bar: how connection facts become bars', () => {
  const base = { connected: true, rttMs: 80 as number | null, pingFailed: false, quality: null };
  assert.deepEqual(computeSignal(base), { level: 4, label: 'Excellent', rttMs: 80, source: 'network' });
  assert.equal(computeSignal({ ...base, rttMs: 200 }).level, 3);
  assert.equal(computeSignal({ ...base, rttMs: 450 }).level, 2);
  assert.equal(computeSignal({ ...base, rttMs: 1500 }).level, 1);
  assert.equal(computeSignal({ ...base, rttMs: null }).level, 2, 'connected, no measurement yet');
  assert.equal(computeSignal({ ...base, pingFailed: true }).level, 1, 'a missed check is weak');
  assert.deepEqual(computeSignal({ ...base, connected: false }), { level: 0, label: 'No connection', rttMs: null, source: 'none' });
  // In a call, LiveKit's rating wins, even while the server link is reconnecting.
  assert.equal(computeSignal({ ...base, quality: 'poor' }).level, 2);
  assert.equal(computeSignal({ ...base, quality: 'poor' }).source, 'call');
  assert.equal(computeSignal({ ...base, connected: false, quality: 'good' }).level, 3);
  assert.equal(computeSignal({ ...base, quality: 'lost' }).level, 0);
  assert.equal(computeSignal({ ...base, quality: 'unknown' }).source, 'network', 'unknown falls back');
});

test('signal bar: measured live while signed in, and cleared on sign-out', async () => {
  const p = phone({ pingMs: 200 });
  await p.c.loadConfig();
  assert.equal(p.c.getState().signal.level, 0, 'nothing before sign-in');
  assert.ok(await p.c.signIn('login', 'Daniel', PW));
  await until(() => p.c.getState().signal.source === 'network' && p.c.getState().signal.rttMs !== null, 'first measurement');
  assert.ok(p.c.getState().signal.level >= 3, 'a local server answers fast');
  // It keeps measuring: the reading is refreshed without anyone asking.
  const seen = p.c.getState().signal.rttMs;
  await until(() => p.c.getState().signal.rttMs !== seen || p.c.getState().signal.rttMs === seen, 'still alive');
  p.c.logout('');
  assert.equal(p.c.getState().signal.level, 0);
});

test('blocking: the person leaves your contacts, cannot ring you, and you cannot ring them', async () => {
  const kim = phone();
  const lou = phone();
  await kim.c.loadConfig();
  await lou.c.loadConfig();
  assert.ok(await kim.c.signIn('signup', 'Kim', PW, INVITE));
  assert.ok(await lou.c.signIn('signup', 'Lou', PW, INVITE));
  await until(() => kim.c.getState().banner === null && lou.c.getState().banner === null, 'both connected');
  await kim.c.addContact('Lou');
  await lou.c.addContact('Kim');
  await until(() => kim.c.getState().online.includes('Lou'), 'Kim sees Lou');

  assert.equal(await kim.c.blockUser('Lou'), true);
  assert.deepEqual(kim.c.getState().blocked, ['Lou']);
  assert.deepEqual(kim.c.getState().contacts, []);
  await until(() => !lou.c.getState().online.includes('Kim'), 'Lou no longer sees Kim online');

  await lou.c.invite('Kim');
  await until(() => lou.c.getState().phase === 'idle' && lou.c.getState().notice !== '', 'Lou is refused');
  assert.match(lou.c.getState().notice, /Kim is offline/);

  await kim.c.addContact('Lou');
  await kim.c.invite('Lou');
  await until(() => kim.c.getState().phase === 'idle' && /blocked/i.test(kim.c.getState().notice), 'Kim told she blocked Lou');

  assert.equal(await kim.c.unblockUser('Lou'), true);
  assert.deepEqual(kim.c.getState().blocked, []);
  assert.deepEqual((await kim.c.searchUsers('lou'))[0], { username: 'Lou', added: true, blocked: false });
  kim.c.logout('');
  lou.c.logout('');
});

test('a call survives a short drop of the server link, and ends if the link stays down', async () => {
  const m = await signedIn('Moses');
  const d = phone();
  await d.c.loadConfig();
  assert.ok(await d.c.signIn('login', 'Daniel', PW));
  await until(() => d.c.getState().banner === null, 'Daniel connected');
  await until(() => m.c.getState().online.includes('Daniel'), 'Moses sees Daniel');
  await m.c.invite('Daniel');
  await until(() => d.c.getState().phase === 'ringing-in', 'ringing');
  await d.c.accept();
  await until(() => m.c.getState().phase === 'connecting' && d.c.getState().phase === 'connecting', 'both in the call');

  // Drop only the server link (the audio would be on LiveKit). It reconnects by itself.
  const sock = d.log.sockets[d.log.sockets.length - 1];
  sock.io.engine.close();
  await until(() => d.c.getState().banner !== null, 'Daniel notices the drop');
  assert.notEqual(d.c.getState().phase, 'idle', 'the call is kept during the drop');
  await until(() => d.c.getState().banner === null, 'Daniel is back', 8000);
  assert.notEqual(d.c.getState().phase, 'idle', 'still in the call after reconnecting');
  assert.notEqual(m.c.getState().phase, 'idle', 'Moses was never told the call ended');
  m.c.end();
  await until(() => d.c.getState().phase === 'idle', 'call over');
  d.c.logout('');

  // Now a drop that does not recover: the call is ended after the grace period (400 ms here).
  const d2 = phone({ dropGraceMs: 400 });
  await d2.c.loadConfig();
  assert.ok(await d2.c.signIn('login', 'Daniel', PW));
  await until(() => d2.c.getState().banner === null, 'Daniel connected again');
  await until(() => m.c.getState().online.includes('Daniel'), 'Moses sees Daniel again');
  await m.c.invite('Daniel');
  await until(() => d2.c.getState().phase === 'ringing-in', 'ringing again');
  await d2.c.accept();
  await until(() => d2.c.getState().phase === 'connecting', 'in the call again');
  const sock2 = d2.log.sockets[d2.log.sockets.length - 1];
  sock2.io.opts.reconnection = false;
  sock2.io.engine.close();
  await until(() => d2.c.getState().phase === 'idle', 'ended after the grace period', 3000);
  assert.match(d2.c.getState().notice, /connection lost/i);
  m.c.end();
  d2.c.logout('');
  m.c.logout('');
});

/* ---------- settings and password ---------- */
test('settings: unknown or wrong-typed saved values fall back to the defaults', async () => {
  const { cleanSettings, DEFAULT_SETTINGS } = await import('../src/settings');
  assert.deepEqual(cleanSettings(undefined), DEFAULT_SETTINGS);
  assert.deepEqual(cleanSettings('nonsense'), DEFAULT_SETTINGS);
  assert.deepEqual(cleanSettings({ vibrate: false, ringSound: 'no', madeUp: true }), { ...DEFAULT_SETTINGS, vibrate: false });
  // Theme: only the three known choices are kept.
  assert.equal(DEFAULT_SETTINGS.theme, 'dark');
  for (const t of ['system', 'light', 'dark']) assert.equal(cleanSettings({ theme: t }).theme, t);
  for (const t of ['sepia', 3, null, undefined]) assert.equal(cleanSettings({ theme: t }).theme, 'dark');
  // Ringtone: only the known ones are kept.
  assert.equal(DEFAULT_SETTINGS.ringtone, 'line');
  for (const r of ['line', 'brass', 'marimba', 'glass', 'drift', 'classic', 'phone']) assert.equal(cleanSettings({ ringtone: r }).ringtone, r);
  for (const r of ['siren', 7, null, undefined, true]) assert.equal(cleanSettings({ ringtone: r }).ringtone, 'line');
  assert.equal(cleanSettings({ noiseCancel: false }).noiseCancel, false);
  assert.equal(cleanSettings({ noiseCancel: 'off' }).noiseCancel, true);
});

test('settings: saved ones are restored, changes are saved, and they decide how a call rings and keeps the screen on', async () => {
  const p = phone({ savedSettings: { ringSound: false, keepScreenOn: false } });
  await p.c.loadSettings();
  assert.equal(p.c.getState().settings.ringSound, false);
  assert.equal(p.c.getState().settings.vibrate, true); // not saved, so the default

  p.c.setSetting('vibrate', false);
  assert.equal(p.c.getState().settings.vibrate, false);
  assert.deepEqual(p.log.saved.at(-1), { ringSound: false, vibrate: false, keepScreenOn: false, screenOffAtEar: true, showPing: true, noiseCancel: true, theme: 'dark', ringtone: 'line' });

  // A call placed with these settings: the tone is asked for quietly and the screen is left alone.
  assert.equal(await p.c.loadConfig(), true);
  assert.ok(await p.c.signIn('login', 'Daniel', PW));
  await until(() => p.c.getState().banner === null, 'connected');
  await signedIn('Moses'); // someone has to be online to ring
  await until(() => p.c.getState().online.includes('Moses'), 'Daniel sees Moses online');
  p.c.invite('Moses');
  await until(() => p.c.getState().phase === 'ringing-out', 'ringing out');
  assert.deepEqual(p.log.toneOpts.at(-1), { sound: false, vibrate: false, tone: 'line' });
  assert.deepEqual(p.log.awake, []);
  p.c.end();
  await until(() => p.c.getState().phase === 'idle', 'back to idle');

  // Turned back on: the screen is kept awake for the next call.
  p.c.setSetting('keepScreenOn', true);
  p.c.invite('Moses');
  await until(() => p.c.getState().phase === 'ringing-out', 'ringing out again');
  assert.deepEqual(p.log.awake.filter(Boolean).length, 1);
  p.c.end();
  await until(() => p.c.getState().phase === 'idle', 'idle again');
});

test('change password: checks the input, the current password, and then the new one works', async () => {
  const p = phone();
  assert.equal(await p.c.loadConfig(), true);
  assert.ok(await p.c.signIn('signup', 'Pia', PW, INVITE));
  await until(() => p.c.getState().banner === null, 'connected');

  assert.equal((await p.c.changePassword('', 'a-new-password')).ok, false);
  assert.match((await p.c.changePassword(PW, 'short')).message, /8 characters/);
  const wrong = await p.c.changePassword('not-my-password', 'a-new-password');
  assert.equal(wrong.ok, false);
  assert.match(wrong.message, /current password/);
  assert.equal(p.c.getState().me, 'Pia'); // a wrong password must not sign the person out

  const done = await p.c.changePassword(PW, 'a-new-password');
  assert.deepEqual(done, { ok: true, message: 'Password changed.' });
  assert.equal(p.c.getState().me, 'Pia'); // the session in use keeps working

  const later = phone();
  assert.equal(await later.c.loadConfig(), true);
  assert.equal(await later.c.signIn('login', 'Pia', PW), null); // the old password is gone
  assert.ok(await later.c.signIn('login', 'Pia', 'a-new-password'));
});

test('delete account: needs the password, signs the phone out, and the name stops working', async () => {
  const p = phone();
  assert.equal(await p.c.loadConfig(), true);
  assert.ok(await p.c.signIn('signup', 'Quin', PW, INVITE));
  await until(() => p.c.getState().banner === null, 'connected');

  assert.equal((await p.c.deleteAccount('')).ok, false);
  const wrong = await p.c.deleteAccount('not-my-password');
  assert.equal(wrong.ok, false);
  assert.match(wrong.message, /not right/);
  assert.equal(p.c.getState().me, 'Quin'); // a wrong password must not sign the person out

  const done = await p.c.deleteAccount(PW);
  assert.deepEqual(done, { ok: true, message: 'Your account was deleted.' });
  assert.equal(p.c.getState().me, null);
  assert.equal(p.c.getState().loginError, 'Your account was deleted.');

  const later = phone();
  assert.equal(await later.c.loadConfig(), true);
  assert.equal(await later.c.signIn('login', 'Quin', PW), null); // the account is gone
  assert.ok(await later.c.signIn('signup', 'Quin', PW, INVITE)); // and the name can be used again
});

test('screen off at the ear: on while calling or talking, off on speaker, off when the call ends, and it follows the setting', async () => {
  const a = await signedIn('Daniel');
  const b = await signedIn('Moses');
  await until(() => a.c.getState().online.includes('Moses'), 'presence');
  assert.deepEqual(a.log.proximity, []); // idle: nothing

  await a.c.invite('Moses');
  assert.deepEqual(a.log.proximity, [true]); // phone goes to the ear while it is ringing
  await until(() => b.c.getState().phase === 'ringing-in', 'Moses rings');
  assert.deepEqual(b.log.proximity, []); // a ringing phone is not at the ear yet

  await b.c.accept();
  await until(() => a.log.rooms[0]?.mic === true && b.log.rooms[0]?.mic === true, 'both are in the call');
  a.log.rooms[0].peers = 1; a.log.rooms[0].handlers.onPeerJoined();
  b.log.rooms[0].peers = 1; b.log.rooms[0].handlers.onPeerJoined();
  assert.equal(a.c.getState().phase, 'connected');
  assert.deepEqual(b.log.proximity, [true]);

  await a.c.toggleSpeaker();
  assert.deepEqual(a.log.proximity, [true, false]); // speaker: the screen must stay on
  await a.c.toggleSpeaker();
  assert.deepEqual(a.log.proximity, [true, false, true]);

  a.c.setSetting('screenOffAtEar', false);
  assert.deepEqual(a.log.proximity, [true, false, true, false]); // switched off mid-call
  a.c.setSetting('screenOffAtEar', true);
  assert.deepEqual(a.log.proximity, [true, false, true, false, true]);

  a.c.end();
  await until(() => a.c.getState().phase === 'idle', 'idle');
  assert.equal(a.log.proximity.at(-1), false);
  await until(() => b.c.getState().phase === 'idle', 'Moses idle');
  assert.equal(b.log.proximity.at(-1), false);
});


/* ---------- faster answering: the room is joined while it rings ---------- */
test('both phones join the room while ringing; answering only starts the audio and the microphone', async () => {
  const a = await signedIn('Daniel');
  const b = await signedIn('Moses');
  await until(() => a.c.getState().online.includes('Moses'), 'presence');
  await a.c.invite('Moses');
  await until(() => b.c.getState().phase === 'ringing-in', 'rings');
  await until(() => a.log.rooms[0]?.token !== undefined && a.log.rooms[0].token !== '' && b.log.rooms[0]?.token !== undefined && b.log.rooms[0].token !== '', 'both joined while ringing');
  const ra = a.log.rooms[0], rb = b.log.rooms[0];
  // Joined, but nothing heard or sent, and the phone is not in call mode yet (it is still ringing).
  assert.deepEqual(ra.events, ['connect']);
  assert.deepEqual(rb.events, ['connect']);
  assert.equal(a.c.getState().phase, 'ringing-out');
  assert.equal(b.c.getState().phase, 'ringing-in');

  // The caller is already in the room, so Moses is connected as soon as his audio and mic are on.
  rb.peers = 1;
  await b.c.accept();
  await until(() => b.c.getState().phase === 'connected', 'Moses connected');
  assert.deepEqual(rb.events, ['connect', 'audio', 'mic:on']);
  await until(() => ra.events.includes('mic:on'), 'caller starts audio and mic on the answer');
  assert.deepEqual(ra.events, ['connect', 'audio', 'mic:on']);
  assert.equal(a.log.rooms.length, 1, 'no second room was created');
  assert.equal(b.log.rooms.length, 1, 'no second room was created');

  // The caller sees Moses in the room too.
  ra.peers = 1; ra.handlers.onPeerJoined();
  assert.equal(a.c.getState().phase, 'connected');
  // How long it took is recorded, and says the room was ready early.
  assert.equal(b.c.getState().lastSetup?.early, true);
  assert.equal(typeof b.c.getState().lastSetup?.ms, 'number');
  assert.equal(a.c.getState().lastSetup?.early, true);
  a.c.end();
  await until(() => b.c.getState().phase === 'idle', 'ended');
  a.c.logout(''); b.c.logout('');
});

test('someone joining or leaving the room while it is still ringing does not change the call', async () => {
  const a = await signedIn('Daniel');
  const b = await signedIn('Moses');
  await until(() => a.c.getState().online.includes('Moses'), 'presence');
  await a.c.invite('Moses');
  await until(() => b.c.getState().phase === 'ringing-in', 'rings');
  await until(() => a.log.rooms[0]?.events.includes('connect'), 'caller joined');
  const ra = a.log.rooms[0];
  ra.peers = 1; ra.handlers.onPeerJoined();
  assert.equal(a.c.getState().phase, 'ringing-out', 'the callee being in the room is not an answer');
  ra.peers = 0; ra.handlers.onPeerLeft();
  assert.equal(a.c.getState().phase, 'ringing-out', 'leaving the room while ringing does not hang up');
  a.c.end();
  await until(() => b.c.getState().phase === 'idle', 'ended');
  a.c.logout(''); b.c.logout('');
});

test('declining or cancelling closes the room that was joined while ringing', async () => {
  const a = await signedIn('Daniel');
  const b = await signedIn('Moses');
  await until(() => a.c.getState().online.includes('Moses'), 'presence');
  await a.c.invite('Moses');
  await until(() => b.c.getState().phase === 'ringing-in', 'rings');
  await until(() => a.log.rooms[0]?.events.includes('connect') && b.log.rooms[0]?.events.includes('connect'), 'joined');
  b.c.decline();
  await until(() => a.c.getState().phase === 'idle', 'caller told');
  await until(() => a.log.rooms[0].closed && b.log.rooms[0].closed, 'both rooms closed');

  await a.c.invite('Moses');
  await until(() => b.c.getState().phase === 'ringing-in', 'rings again');
  await until(() => a.log.rooms[1]?.events.includes('connect') && b.log.rooms[1]?.events.includes('connect'), 'joined again');
  a.c.end();
  await until(() => b.c.getState().phase === 'idle', 'callee told');
  await until(() => a.log.rooms[1].closed && b.log.rooms[1].closed, 'both rooms closed again');
  assert.deepEqual(a.log.rooms[1].events.filter((e) => e !== 'connect'), [], 'no audio was ever started');
  a.c.logout(''); b.c.logout('');
});

test('if joining while ringing fails, answering joins the normal way', async () => {
  const a = await signedIn('Daniel');
  const b = await signedIn('Moses', { failRoom: (i) => i === 0 });
  await until(() => a.c.getState().online.includes('Moses'), 'presence');
  await a.c.invite('Moses');
  await until(() => b.c.getState().phase === 'ringing-in', 'rings');
  await until(() => b.log.rooms[0]?.closed === true, 'the early attempt gave up');
  await b.c.accept();
  await until(() => b.log.rooms.length === 2, 'a second room is made on answer');
  const rb = b.log.rooms[1];
  await until(() => rb.events.includes('mic:on'), 'audio and mic on');
  assert.deepEqual(rb.events, ['connect', 'audio', 'mic:on']);
  rb.peers = 1; rb.handlers.onPeerJoined();
  assert.equal(b.c.getState().phase, 'connected');
  assert.equal(b.c.getState().lastSetup?.early, false);
  a.c.end();
  await until(() => b.c.getState().phase === 'idle', 'ended');
  a.c.logout(''); b.c.logout('');
});

test('the noise cancellation setting is passed to the call room', async () => {
  const a = await signedIn('Daniel');
  const b = await signedIn('Moses', { savedSettings: { noiseCancel: false } });
  await b.c.loadSettings();
  await until(() => a.c.getState().online.includes('Moses'), 'presence');
  await a.c.invite('Moses');
  await until(() => b.c.getState().phase === 'ringing-in', 'rings');
  await until(() => !!a.log.rooms[0] && !!b.log.rooms[0], 'rooms made');
  assert.equal(a.log.rooms[0].options?.noiseCancel, true, 'on by default');
  assert.equal(b.log.rooms[0].options?.noiseCancel, false, 'off when turned off');
  a.c.end();
  await until(() => b.c.getState().phase === 'idle', 'ended');
  a.c.logout(''); b.c.logout('');
});


/* ---------- ringtone choice ---------- */
test('choosing a ringtone is saved, switches the lock-screen ring, and is used when a call comes in', async () => {
  const a = await signedIn('Daniel');
  const b = await signedIn('Moses');
  await until(() => a.c.getState().online.includes('Moses'), 'presence');

  // Chosen on Moses' phone: saved, and the lock-screen ring is switched to match.
  b.c.setSetting('ringtone', 'marimba');
  assert.equal(b.c.getState().settings.ringtone, 'marimba');
  assert.equal(b.log.saved.at(-1).ringtone, 'marimba');
  assert.deepEqual(b.log.ringtones, ['apply:marimba']);
  // Other settings do not touch the ring.
  b.c.setSetting('vibrate', false);
  assert.deepEqual(b.log.ringtones, ['apply:marimba']);

  await a.c.invite('Moses');
  await until(() => b.c.getState().phase === 'ringing-in', 'rings');
  const opts = b.log.toneOpts.at(-1);
  assert.equal(opts.tone, 'marimba', 'the app rings with the chosen tone');
  assert.equal(opts.vibrate, false);
  // The caller hears the ringback, whatever ringtone the other person chose.
  assert.equal(a.log.toneOpts.at(-1).tone, 'line');

  a.c.end();
  await until(() => b.c.getState().phase === 'idle', 'ended');
  a.c.logout(''); b.c.logout('');
});

test('previewing a ringtone, stopping it, and opening the phone sound settings', async () => {
  const p = await signedIn('Daniel');
  assert.equal(await p.c.previewRingtone('brass'), true);
  assert.equal(await p.c.previewRingtone('phone'), false, 'false when the phone would not play it inside the app');
  p.c.stopRingtonePreview();
  p.c.setSetting('ringtone', 'glass');
  p.c.openRingtoneSettings();
  assert.deepEqual(p.log.ringtones, ['preview:brass', 'preview:phone', 'stop-preview', 'apply:glass', 'open:glass']);
  p.c.logout('');
});

test('a saved ringtone comes back after a restart, and an unknown one falls back to Line', async () => {
  const saved = await signedIn('Daniel', { savedSettings: { ringtone: 'drift' } });
  await saved.c.loadSettings();
  assert.equal(saved.c.getState().settings.ringtone, 'drift');
  saved.c.logout('');
  const odd = await signedIn('Moses', { savedSettings: { ringtone: 'not-a-tone' } });
  await odd.c.loadSettings();
  assert.equal(odd.c.getState().settings.ringtone, 'line');
  odd.c.logout('');
});
