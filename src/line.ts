/**
 * Line call controller.
 *
 * All the call logic lives here (the same flow as the web app): sign in, presence,
 * ring, accept / decline / cancel, token, audio room. It never touches React or
 * native modules directly. Everything platform specific comes in through
 * `Platform`, so the same code runs in the app and in the Node test.
 */

import { computeSignal, NO_SIGNAL, type CallQuality, type Signal } from './signal';
import { cleanSettings, DEFAULT_SETTINGS, type Settings } from './settings';
import type { RingtoneId } from './ringtones';
export type { Settings } from './settings';
export type { CallQuality, Signal } from './signal';

export type Phase = 'idle' | 'ringing-out' | 'ringing-in' | 'connecting' | 'connected';
export type ToneKind = 'incoming' | 'ringback';

export interface RoomHandlers {
  onPeerJoined(): void;
  onPeerLeft(): void;
  onDisconnected(): void;
  /** LiveKit's rating of the audio connection, whenever it changes. */
  onQuality?(quality: CallQuality): void;
}

export interface AudioRoom {
  /** Joins the room. Starts no audio, so it can happen while the phone is still ringing. */
  connect(url: string, token: string, handlers: RoomHandlers): Promise<void>;
  /** Starts the phone's call audio (speaker and earpiece routing). Call once the call is answered. */
  startAudio(): Promise<void>;
  peerCount(): number;
  setMicEnabled(enabled: boolean): Promise<void>;
  setSpeaker(on: boolean): Promise<void>;
  disconnect(): Promise<void>;
}

/** The small part of a socket.io-client Socket that the controller uses. */
export interface SocketLike {
  connected: boolean;
  on(event: string, handler: (...args: any[]) => void): unknown;
  emit(event: string, ...args: any[]): unknown;
  connect(): unknown;
  disconnect(): unknown;
}

export interface Platform {
  fetch: typeof fetch;
  createSocket(server: string, auth: { token: string }): SocketLike;
  createRoom(options?: { noiseCancel?: boolean }): AudioRoom;
  ensureMic(): Promise<boolean>;
  startTone(kind: ToneKind, options?: { sound: boolean; vibrate: boolean; tone?: RingtoneId }): void;
  stopTone(): void;
  /** Makes this ringtone the one the lock-screen ring uses. */
  applyRingtone?(tone: RingtoneId): void;
  /** Plays a ringtone for a few seconds. Resolves false when it could not be played inside the app. */
  previewTone?(tone: RingtoneId): Promise<boolean>;
  stopPreview?(): void;
  /** Opens Android's own sound settings for incoming calls. */
  openRingtoneSettings?(tone: RingtoneId): void;
  keepAwake(on: boolean): void;
  /** Keeps the app alive (microphone) while a call is on. Optional: not needed in tests. */
  callService?(on: boolean): void;
  /** The call whose ringing notification is on screen right now, if any (read from the notification). */
  ringingCall?(): Promise<{ id: string; from: string } | null>;
  /** Removes "missed call" notifications once the person has opened the app. */
  clearMissedCalls?(): void;
  /** Saved settings, if any (the controller cleans them). */
  /** Turns the screen off while the phone is at the ear (Android). */
  proximity?(on: boolean): void;
  loadSettings?(): Promise<unknown>;
  saveSettings?(settings: Settings): void;
  /** Gives the server this phone's push token so it can be rung when the app is closed. */
  registerPush?(server: string, sessionToken: string): Promise<void>;
  unregisterPush?(server: string, sessionToken: string): Promise<void>;
}

export interface HistoryEntry {
  id: string;
  peer: string;
  direction: 'in' | 'out';
  outcome: 'answered' | 'missed' | 'declined' | 'cancelled';
  /** When the call started (milliseconds since 1970). */
  at: number;
  /** Seconds of talking, 0 when it was not answered. */
  duration: number;
}

export interface SearchResult {
  username: string;
  added: boolean;
  /** You blocked this person. */
  blocked?: boolean;
}

export interface LineState {
  server: string;
  /** The person's settings (saved on the phone). */
  settings: Settings;
  configLoaded: boolean;
  configError: string;
  inviteRequired: boolean;
  /** True while a sign-in or sign-up request is running. */
  busy: boolean;
  me: string | null;
  /** The people this person has added. */
  contacts: string[];
  /** The people this person has blocked. */
  blocked: string[];
  /** The live connection bar. */
  signal: Signal;
  history: HistoryEntry[];
  online: string[];
  /** People who are not connected but can be rung by a push message. */
  reachable: string[];
  /** Whether this phone is registered to be rung while the app is closed (empty when unknown). */
  pushStatus: string;
  /** null when the socket is connected, otherwise the banner text. */
  banner: string | null;
  loginError: string;
  notice: string;
  phase: Phase;
  callId: string | null;
  peer: string | null;
  canEnd: boolean;
  muted: boolean;
  speaker: boolean;
  connectedAt: number | null;
  callError: string;
  /** How long the last call took from answering to audio, and whether the room was ready early. */
  lastSetup: { ms: number; early: boolean } | null;
}

const REASONS: Record<string, (who: string) => string> = {
  offline: (who) => `${who} is offline.`,
  busy: (who) => `${who} is on another call.`,
  'you-busy': () => 'You are already in a call.',
  invalid: () => 'That person is not in your contacts.',
  blocked: (who) => `You blocked ${who}. Unblock them to call.`,
};

export function normalizeServer(input: string): string {
  let s = (input || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  return s;
}

export class LineController {
  private state: LineState;
  private listeners = new Set<() => void>();
  private socket: SocketLike | null = null;
  private room: AudioRoom | null = null;
  /**
   * The call room joined while the phone is still ringing, so answering only has to start the
   * audio. It is used if it is ready, and the old way (join after answering) is the fallback.
   */
  private warm: { callId: string; room: AudioRoom; ready: Promise<boolean> } | null = null;
  private acceptAt: number | null = null;
  private setupEarly = false;
  /** The call whose room is being joined (or already joined), so answering twice does not join twice. */
  private joiningId: string | null = null;
  private sessionToken = '';
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  /** A call put on screen from its notification, before the server has confirmed it. */
  private provisionalId: string | null = null;
  private reconcileTimer: ReturnType<typeof setTimeout> | null = null;
  /** Calls this phone has already finished, so a late message cannot bring one back. */
  private endedIds = new Set<string>();
  /** Signal bar inputs. */
  private rttMs: number | null = null;
  private pingFailed = false;
  private callQuality: CallQuality | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private dropTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private platform: Platform,
    server: string,
    private options: {
      configTimeoutMs?: number;
      noticeMs?: number;
      reconcileMs?: number;
      /** How often the connection is timed. */
      pingMs?: number;
      /** How long a call is kept when the server link drops. */
      dropGraceMs?: number;
    } = {}
  ) {
    this.state = {
      server: normalizeServer(server),
      settings: { ...DEFAULT_SETTINGS },
      lastSetup: null,
      configLoaded: false,
      configError: '',
      inviteRequired: false,
      busy: false,
      me: null,
      contacts: [],
      history: [],
      blocked: [],
      signal: NO_SIGNAL,
      online: [],
      reachable: [],
      pushStatus: '',
      banner: null,
      loginError: '',
      notice: '',
      phase: 'idle',
      callId: null,
      peer: null,
      canEnd: true,
      muted: false,
      speaker: false,
      connectedAt: null,
      callError: '',
    };
  }

  /* ---------- store API (for useSyncExternalStore) ---------- */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = () => this.state;

  private set(patch: Partial<LineState>) {
    this.state = { ...this.state, ...patch };
    this.applyProximity();
    this.listeners.forEach((l) => l());
  }

  private proximityOn = false;

  /** Screen off at the ear: only while a call is being placed or is running, and never on speaker. */
  private applyProximity() {
    const { phase, speaker, settings } = this.state;
    const inCall = phase === 'ringing-out' || phase === 'connecting' || phase === 'connected';
    const want = settings.screenOffAtEar && inCall && !speaker;
    if (want === this.proximityOn) return;
    this.proximityOn = want;
    try {
      this.platform.proximity?.(want);
    } catch {
      // the screen just stays on
    }
  }

  /* ---------- setup and sign in ---------- */
  /** Sets the server address without contacting it (used to start a saved session at once). */
  setServer(server: string) {
    this.set({ server: normalizeServer(server) });
  }

  async loadConfig(server?: string): Promise<boolean> {
    if (server !== undefined) this.set({ server: normalizeServer(server) });
    const base = this.state.server;
    if (!base) {
      this.set({ configLoaded: false, configError: 'Enter the server address.' });
      return false;
    }
    this.set({ configLoaded: false, configError: '' });

    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), this.options.configTimeoutMs ?? 30000);
    try {
      const res = await this.platform.fetch(`${base}/api/config`, { signal: ac.signal });
      if (!res.ok) throw new Error(`Server answered ${res.status}`);
      const cfg = await res.json();
      if (this.state.server !== base) return false; // address changed while loading
      this.set({
        configLoaded: true,
        configError: '',
        inviteRequired: !!cfg.inviteRequired,
      });
      return true;
    } catch (e: any) {
      if (this.state.server !== base) return false;
      const msg =
        e && e.name === 'AbortError'
          ? 'The server did not answer. It may be waking up, so try again in a minute.'
          : 'Cannot reach the server. Check your internet and the address.';
      this.set({ configLoaded: false, configError: msg });
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Signs in, or creates an account. Returns the saved-session details, or null on failure. */
  async signIn(
    mode: 'login' | 'signup',
    username: string,
    password: string,
    invite = ''
  ): Promise<{ username: string; token: string } | null> {
    const name = username.trim();
    if (!name || !password) {
      this.set({ loginError: 'Enter your username and password.' });
      return null;
    }
    if (this.state.busy) return null;
    this.set({ busy: true, loginError: '' });
    try {
      const res = await this.platform.fetch(`${this.state.server}/api/${mode === 'signup' ? 'signup' : 'login'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: name, password, invite }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        this.set({ busy: false, loginError: data.error || `The server answered ${res.status}.` });
        return null;
      }
      this.set({ busy: false });
      this.start(data.username, data.token);
      return { username: data.username, token: data.token };
    } catch {
      this.set({ busy: false, loginError: 'Cannot reach the server. Check your internet.' });
      return null;
    }
  }

  /** Continues a sign-in saved on this phone. */
  restore(username: string, token: string) {
    this.start(username, token);
  }

  private start(username: string, token: string) {
    this.sessionToken = token;
    this.set({
      me: username,
      loginError: '',
      online: [],
      reachable: [],
      contacts: [],
      history: [],
      blocked: [],
      signal: NO_SIGNAL,
      banner: 'Connecting…',
      notice: '',
    });
    this.connectSocket();
    this.platform.clearMissedCalls?.();
    void this.checkRingingCall();
  }

  /**
   * If the app was opened by a ringing notification, show the incoming-call screen straight
   * away instead of waiting for the server. The server confirms it a moment later; if it
   * does not (the caller already hung up), the screen goes away again.
   */
  async checkRingingCall() {
    const find = this.platform.ringingCall;
    if (!find || !this.state.me || this.state.phase !== 'idle') return;
    let ringing: { id: string; from: string } | null = null;
    try {
      ringing = await find.call(this.platform);
    } catch {
      return;
    }
    if (!ringing || this.endedIds.has(ringing.id)) return;
    if (!this.state.me || this.state.phase !== 'idle') return; // something else happened meanwhile
    this.provisionalId = ringing.id;
    this.set({ phase: 'ringing-in', callId: ringing.id, peer: ringing.from, callError: '', notice: '' });
    this.platform.startTone('incoming', this.toneOptions());
    this.keepScreenOn();
    if (this.socket?.connected) this.armReconcile();
  }

  private armReconcile() {
    this.clearReconcile();
    if (!this.provisionalId) return;
    const id = this.provisionalId;
    this.reconcileTimer = setTimeout(() => {
      this.reconcileTimer = null;
      if (this.provisionalId !== id || this.state.callId !== id || this.state.phase === 'idle') return;
      this.leaveCall({ notify: false, message: `Missed call from ${this.state.peer}.` });
    }, this.options.reconcileMs ?? 4000);
  }

  private clearReconcile() {
    if (this.reconcileTimer) clearTimeout(this.reconcileTimer);
    this.reconcileTimer = null;
  }

  private confirmProvisional(id: string) {
    if (this.provisionalId !== id) return;
    this.provisionalId = null;
    this.clearReconcile();
  }

  logout(message = '', forget = true) {
    if (this.state.phase !== 'idle') this.leaveCall({ notify: true });
    this.dropWarm();
    const s = this.socket;
    this.socket = null;
    this.stopPing();
    this.clearDropTimer();
    this.rttMs = null;
    this.pingFailed = false;
    this.callQuality = null;
    if (s) s.disconnect();
    const { server, me } = this.state;
    const token = this.sessionToken;
    // Only a real sign-out stops the phone ringing; a replaced session keeps its token.
    if (forget && me && token) void this.platform.unregisterPush?.(server, token)?.catch(() => {});
    this.sessionToken = '';
    this.set({
      me: null,
      online: [],
      reachable: [],
      contacts: [],
      history: [],
      blocked: [],
      signal: NO_SIGNAL,
      banner: null,
      loginError: message,
      notice: '',
    });
  }

  /** Called when the app returns to the foreground or the network comes back. */
  reconnectIfNeeded() {
    const s = this.socket;
    if (s && !s.connected) s.connect();
    if (this.state.me) {
      this.platform.clearMissedCalls?.();
      void this.checkRingingCall();
    }
  }

  /* ---------- signal bar ---------- */
  private updateSignal() {
    const connected = !!this.socket && this.socket.connected;
    const next = computeSignal({
      connected,
      rttMs: this.rttMs,
      pingFailed: this.pingFailed,
      quality: this.state.phase === 'connecting' || this.state.phase === 'connected' ? this.callQuality : null,
    });
    const cur = this.state.signal;
    if (cur.level !== next.level || cur.rttMs !== next.rttMs || cur.source !== next.source) {
      this.set({ signal: next });
    }
  }

  private pingNow() {
    const s = this.socket;
    if (!s || !s.connected) return;
    const t0 = Date.now();
    let done = false;
    const timer = setTimeout(() => {
      if (done || this.socket !== s) return;
      done = true;
      this.pingFailed = true;
      this.updateSignal();
    }, 3000);
    s.emit('net:ping', () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (this.socket !== s) return;
      this.rttMs = Date.now() - t0;
      this.pingFailed = false;
      this.updateSignal();
    });
  }

  private startPing() {
    this.stopPing();
    this.pingNow();
    const t = setInterval(() => this.pingNow(), this.options.pingMs ?? 4000);
    // Never keep a test process alive just for this (not available in the app, harmless there).
    (t as unknown as { unref?: () => void }).unref?.();
    this.pingTimer = t;
  }

  private stopPing() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private clearDropTimer() {
    if (this.dropTimer) clearTimeout(this.dropTimer);
    this.dropTimer = null;
  }

  private inCall() {
    return this.state.phase === 'connecting' || this.state.phase === 'connected';
  }

  /* ---------- socket ---------- */
  private connectSocket() {
    const socket = this.platform.createSocket(this.state.server, { token: this.sessionToken });
    this.socket = socket;
    const mine = () => this.socket === socket;

    socket.on('connect', () => {
      if (!mine()) return;
      this.set({ banner: null });
      if (this.provisionalId) this.armReconcile();
      this.rttMs = null;
      this.pingFailed = false;
      this.startPing();
      // Back after a drop in the middle of a call: the call carried on without us, so ask
      // the server whether it is still on.
      this.clearDropTimer();
      if (this.inCall() && this.state.callId) socket.emit('call:sync', { id: this.state.callId });
      void this.loadContacts();
      const reg = this.platform.registerPush?.(this.state.server, this.sessionToken);
      if (reg) {
        this.set({ pushStatus: 'Ringing when closed: checking...' });
        reg.then(
          () => mine() && this.set({ pushStatus: 'Ringing when closed: ready' }),
          (err: unknown) =>
            mine() &&
            this.set({
              pushStatus: `Ringing when closed: NOT ready (${err instanceof Error ? err.message : String(err)})`,
            })
        );
      }
    });

    socket.on('disconnect', () => {
      if (!mine()) return;
      this.stopPing();
      this.set({ banner: 'Connection lost. Reconnecting…', online: [], reachable: [] });
      this.updateSignal();
      if (this.inCall()) {
        // The audio goes through LiveKit, not this connection, so keep the call and give the
        // connection time to come back. Only a long outage ends it.
        this.clearDropTimer();
        this.dropTimer = setTimeout(() => {
          this.dropTimer = null;
          if (this.inCall() && !(this.socket && this.socket.connected)) {
            this.leaveCall({ notify: false, message: 'Connection lost.' });
          }
        }, this.options.dropGraceMs ?? 30000);
      } else if (this.state.phase !== 'idle') {
        this.leaveCall({ notify: false, message: 'Connection lost.' });
      }
    });

    socket.on('connect_error', (err: Error) => {
      if (!mine()) return;
      if (err.message === 'please sign in') this.logout('Please sign in again.', false);
      else this.set({ banner: 'Cannot reach the server. Retrying…' });
    });

    socket.on('session:replaced', () => {
      if (mine()) this.logout('You signed in on another device, so this one was signed out.', false);
    });

    socket.on('presence', (data: { online?: string[]; reachable?: string[] }) => {
      if (mine()) this.set({ online: data.online || [], reachable: data.reachable || [] });
    });

    socket.on('call:ringing', (data: { id: string }) => {
      if (!mine() || this.state.phase !== 'ringing-out') return;
      this.set({ callId: data.id, canEnd: true });
      this.startWarm(data.id);
    });

    socket.on('call:unavailable', (data: { to?: string; reason?: string }) => {
      if (!mine() || this.state.phase !== 'ringing-out') return;
      const who = data.to || 'That person';
      const make = REASONS[data.reason || ''];
      this.leaveCall({
        notify: false,
        message: make ? make(who) : 'Call could not be placed.',
      });
    });

    socket.on('call:incoming', (data: { id: string; from: string }) => {
      if (!mine() || this.endedIds.has(data.id)) return;
      if (this.state.phase !== 'idle') {
        // The call we already showed from its notification: the server has now confirmed it.
        if (data.id === this.state.callId) {
          this.confirmProvisional(data.id);
          if (this.state.phase === 'ringing-in') this.startWarm(data.id);
        }
        return;
      }
      this.set({ phase: 'ringing-in', callId: data.id, peer: data.from, callError: '' });
      this.platform.startTone('incoming', this.toneOptions());
      this.keepScreenOn();
      this.startWarm(data.id);
    });

    socket.on('call:accepted', (data: { id: string }) => {
      if (!mine() || data.id !== this.state.callId) return;
      this.confirmProvisional(data.id);
      this.platform.stopTone();
      if (this.acceptAt === null) this.acceptAt = Date.now();
      // The answering phone may already be connected (it starts joining the moment Accept is tapped),
      // so the server's confirmation must never move the call backwards.
      this.set(this.state.phase === 'connected' ? { canEnd: true } : { phase: 'connecting', canEnd: true });
      void this.joinRoom();
      void this.loadContacts(); // whoever you talk to is added, so refresh the list
    });

    socket.on('call:declined', (data: { id: string }) => {
      if (!mine() || data.id !== this.state.callId) return;
      this.leaveCall({ notify: false, message: `${this.state.peer} declined the call.` });
    });

    socket.on('call:cancelled', (data: { id: string }) => {
      if (!mine() || data.id !== this.state.callId) return;
      this.leaveCall({ notify: false, message: `Missed call from ${this.state.peer}.` });
    });

    socket.on('call:missed', (data: { id: string; role?: string }) => {
      if (!mine() || data.id !== this.state.callId) return;
      this.leaveCall({
        notify: false,
        message:
          data.role === 'caller'
            ? `${this.state.peer} did not answer.`
            : `Missed call from ${this.state.peer}.`,
      });
    });

    socket.on('call:ended', (data: { id: string }) => {
      if (!mine() || data.id !== this.state.callId) return;
      this.leaveCall({ notify: false, message: 'Call ended.' });
    });
  }

  /* ---------- starting and answering ---------- */
  async invite(peer: string) {
    const s = this.state;
    if (s.phase !== 'idle') return;
    if (!this.socket || !this.socket.connected) {
      this.showNotice('Not connected to the server yet. Wait a moment and try again.');
      return;
    }
    if (!(await this.platform.ensureMic())) {
      this.showNotice('Microphone permission is needed to make calls. Allow it in Settings.');
      return;
    }
    if (this.state.phase !== 'idle' || !this.socket) return;

    this.set({
      phase: 'ringing-out',
      callId: null,
      peer,
      canEnd: false, // enabled once the server confirms it is ringing
      muted: false,
      speaker: false,
      connectedAt: null,
      callError: '',
      notice: '',
    });
    this.platform.startTone('ringback', this.toneOptions());
    this.keepScreenOn();
    this.platform.callService?.(true);
    this.socket.emit('call:invite', { to: peer });
  }

  async accept() {
    if (this.state.phase !== 'ringing-in') return;
    const id = this.state.callId;
    this.platform.stopTone();
    const micOk = await this.platform.ensureMic();
    // The caller may have hung up while the permission box was open.
    if (this.state.phase !== 'ringing-in' || this.state.callId !== id) return;
    if (!micOk) {
      this.leaveCall({ notify: true, message: 'Microphone is blocked, so the call was declined.' });
      return;
    }
    this.acceptAt = Date.now();
    this.set({
      phase: 'connecting',
      canEnd: true,
      muted: false,
      speaker: false,
      connectedAt: null,
      callError: '',
    });
    this.platform.callService?.(true);
    this.socket?.emit('call:accept', { id });
    // Do not wait for the server to confirm: the room is usually joined already, so this is quick.
    // If the call turns out to be over, the "ended" message tears everything down again.
    void this.joinRoom();
  }

  decline() {
    if (this.state.phase === 'ringing-in') this.leaveCall({ notify: true });
  }

  /** Cancel, or hang up: one button for both. */
  end() {
    if (this.state.phase !== 'idle') this.leaveCall({ notify: true });
  }

  /* ---------- the audio call ---------- */
  private async fetchToken(callId: string): Promise<{ token: string; url: string }> {
    const res = await this.api('GET', `/api/token?callId=${encodeURIComponent(callId)}`);
    if (!res.ok) throw new Error(res.data.error || 'Could not start the call');
    return res.data;
  }

  private peerConnected() {
    if (this.state.phase === 'idle') return;
    if (this.state.phase !== 'connected' && this.acceptAt !== null) {
      this.set({ lastSetup: { ms: Date.now() - this.acceptAt, early: this.setupEarly } });
      this.acceptAt = null;
    }
    this.set({ phase: 'connected', connectedAt: this.state.connectedAt ?? Date.now() });
  }

  /** What a room reports. Only the room this call is using may change the call. */
  private roomHandlers(room: AudioRoom): RoomHandlers {
    return {
      onQuality: (q) => {
        if (this.room !== room) return;
        this.callQuality = q;
        this.updateSignal();
      },
      onPeerJoined: () => {
        if (this.room === room) this.peerConnected();
      },
      onPeerLeft: () => {
        if (this.room === room) this.leaveCall({ notify: true, message: 'Call ended.' });
      },
      onDisconnected: () => {
        // While still connecting, joinRoom's catch block reports the real error.
        if (this.room === room && this.state.phase === 'connected') {
          this.leaveCall({ notify: true, message: 'Call disconnected.' });
        }
      },
    };
  }

  /**
   * Joins the call's room while the phone is still ringing (both sides). No microphone and no audio
   * session yet, so nothing is heard or sent. If it fails for any reason, answering falls back to
   * joining the normal way, so a call is never lost because of this step.
   */
  private startWarm(callId: string) {
    if (!this.state.me || !this.sessionToken || this.endedIds.has(callId)) return;
    if (this.warm?.callId === callId) return;
    this.dropWarm();
    const room = this.platform.createRoom({ noiseCancel: this.state.settings.noiseCancel });
    const warm: { callId: string; room: AudioRoom; ready: Promise<boolean> } = {
      callId,
      room,
      ready: Promise.resolve(false),
    };
    this.warm = warm;
    warm.ready = (async () => {
      try {
        const { token, url } = await this.fetchToken(callId);
        if (this.warm !== warm) throw new Error('call is over');
        await room.connect(url, token, this.roomHandlers(room));
        if (this.warm !== warm) throw new Error('call is over');
        return true;
      } catch {
        if (this.warm === warm) this.warm = null;
        void room.disconnect().catch(() => {});
        return false;
      }
    })();
  }

  private dropWarm() {
    const warm = this.warm;
    this.warm = null;
    if (warm) void warm.room.disconnect().catch(() => {});
  }

  private async joinRoom() {
    const callId = this.state.callId;
    if (!callId || this.joiningId === callId) return;
    this.joiningId = callId;
    const gone = () => this.state.callId !== callId || this.state.phase === 'idle';
    try {
      let room: AudioRoom | null = null;

      // Use the room joined during ringing, if it is ready (or about to be).
      const warm = this.warm;
      if (warm && warm.callId === callId && (await warm.ready) && this.warm === warm) {
        this.warm = null;
        room = warm.room;
        this.setupEarly = true;
        if (gone()) {
          await room.disconnect();
          return;
        }
        this.room = room;
      }

      // Otherwise join now, the way every call worked before.
      if (!room) {
        const { token, url } = await this.fetchToken(callId);
        if (gone()) return;
        room = this.platform.createRoom({ noiseCancel: this.state.settings.noiseCancel });
        this.room = room;
        await room.connect(url, token, this.roomHandlers(room));
        if (this.room !== room) {
          await room.disconnect();
          return;
        }
      }

      await room.startAudio();
      if (this.room !== room) return;
      await room.setMicEnabled(true);
      if (this.room === room && room.peerCount() > 0) this.peerConnected();
    } catch (err: any) {
      if (this.state.callId !== callId) return;
      this.leaveCall({ notify: true, message: err?.message || 'Could not connect the call.' });
    }
  }

  async toggleMute() {
    const room = this.room;
    if (!room || this.state.phase !== 'connected') return;
    const muting = !this.state.muted;
    try {
      await room.setMicEnabled(!muting);
      this.set({ muted: muting, callError: '' });
    } catch {
      this.set({ callError: 'Could not change the microphone.' });
    }
  }

  async toggleSpeaker() {
    const room = this.room;
    if (!room) return;
    const on = !this.state.speaker;
    try {
      await room.setSpeaker(on);
      this.set({ speaker: on, callError: '' });
    } catch {
      this.set({ callError: 'Could not change the speaker.' });
    }
  }

  /* ---------- leaving a call (any reason) ---------- */
  leaveCall({ notify, message }: { notify: boolean; message?: string }) {
    const { phase, callId } = this.state;
    if (phase === 'idle') return;
    const room = this.room;
    if (callId) this.endedIds.add(callId);
    this.provisionalId = null;
    this.clearReconcile();
    this.clearDropTimer();
    this.callQuality = null;

    // Reset first, so events that arrive while we shut down are ignored.
    this.room = null;
    this.dropWarm();
    this.joiningId = null;
    this.acceptAt = null;
    this.setupEarly = false;
    this.set({
      phase: 'idle',
      callId: null,
      peer: null,
      canEnd: true,
      muted: false,
      speaker: false,
      connectedAt: null,
      callError: '',
    });
    this.updateSignal();
    this.platform.stopTone();
    this.platform.keepAwake(false);
    this.platform.callService?.(false);

    if (notify && callId && this.socket) {
      const event =
        phase === 'ringing-out' ? 'call:cancel' : phase === 'ringing-in' ? 'call:decline' : 'call:end';
      this.socket.emit(event, { id: callId });
    }

    this.showNotice(message || '');
    if (room) void room.disconnect().catch(() => {});
  }

  /** Asks the server to send this phone a pretend incoming call in 10 seconds (push test). */
  async testPush() {
    if (!this.state.me) return;
    try {
      const res = await this.api('POST', '/api/push/test', {});
      if (res.ok) {
        this.showNotice('Test call in 10 seconds. Lock the phone now and wait.');
      } else {
        this.showNotice(res.data.error || `The test could not start (${res.status}).`);
      }
    } catch {
      this.showNotice('Could not reach the server.');
    }
  }

  /* ---------- contacts and history ---------- */
  private async api(
    method: string,
    path: string,
    body?: unknown
  ): Promise<{ ok: boolean; status: number; data: any }> {
    const res = await this.platform.fetch(`${this.state.server}${path}`, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.sessionToken}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data: any = await res.json().catch(() => ({}));
    // The saved sign-in no longer works (expired, or the account is gone).
    if (res.status === 401 && this.sessionToken) this.logout('Please sign in again.', false);
    return { ok: res.ok, status: res.status, data };
  }

  async loadContacts() {
    const me = this.state.me;
    if (!me) return;
    try {
      const res = await this.api('GET', '/api/me');
      if (res.ok && this.state.me === me) {
        this.set({ contacts: res.data.contacts || [], blocked: res.data.blocked || [] });
      }
    } catch {
      // keep what we have; the next reconnect tries again
    }
  }

  /** People whose username starts with `query` (2 letters or more). */
  async searchUsers(query: string): Promise<SearchResult[]> {
    const q = query.trim();
    if (q.length < 2 || !this.state.me) return [];
    try {
      const res = await this.api('GET', `/api/users/search?q=${encodeURIComponent(q)}`);
      return res.ok && Array.isArray(res.data.users) ? res.data.users : [];
    } catch {
      return [];
    }
  }

  async addContact(username: string): Promise<boolean> {
    try {
      const res = await this.api('POST', '/api/contacts', { username });
      if (res.ok) this.set({ contacts: res.data.contacts || [] });
      else this.showNotice(res.data.error || 'Could not add that person.');
      return res.ok;
    } catch {
      this.showNotice('Could not reach the server.');
      return false;
    }
  }

  async removeContact(username: string) {
    try {
      const res = await this.api('DELETE', `/api/contacts/${encodeURIComponent(username)}`);
      if (res.ok) this.set({ contacts: res.data.contacts || [] });
    } catch {
      this.showNotice('Could not reach the server.');
    }
  }

  /** Blocks someone: they leave your contacts and can no longer ring you. */
  async blockUser(username: string): Promise<boolean> {
    try {
      const res = await this.api('POST', '/api/blocks', { username });
      if (res.ok) {
        this.set({ blocked: res.data.blocked || [], contacts: res.data.contacts || [] });
        this.showNotice(`${username} is blocked.`);
      } else this.showNotice(res.data.error || 'Could not block that person.');
      return res.ok;
    } catch {
      this.showNotice('Could not reach the server.');
      return false;
    }
  }

  async unblockUser(username: string): Promise<boolean> {
    try {
      const res = await this.api('DELETE', `/api/blocks/${encodeURIComponent(username)}`);
      if (res.ok) {
        this.set({ blocked: res.data.blocked || [], contacts: res.data.contacts || [] });
        this.showNotice(`${username} is unblocked. Add them again to call them.`);
      }
      return res.ok;
    } catch {
      this.showNotice('Could not reach the server.');
      return false;
    }
  }

  async loadHistory() {
    if (!this.state.me) return;
    try {
      const res = await this.api('GET', '/api/history');
      if (res.ok) this.set({ history: res.data.calls || [] });
    } catch {
      // keep the old list
    }
  }

  /* ---------- settings ---------- */
  private toneOptions() {
    const { ringSound, vibrate, ringtone } = this.state.settings;
    return { sound: ringSound, vibrate, tone: ringtone };
  }

  private keepScreenOn() {
    if (this.state.settings.keepScreenOn) this.platform.keepAwake(true);
  }

  /** Loads the saved settings (call once at start). */
  async loadSettings() {
    try {
      const raw = await this.platform.loadSettings?.();
      if (raw !== undefined) this.set({ settings: cleanSettings(raw) });
    } catch {
      // keep the defaults
    }
  }

  setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    const settings = { ...this.state.settings, [key]: value };
    this.set({ settings });
    try {
      this.platform.saveSettings?.(settings);
    } catch {
      // not saved: it still applies until the app closes
    }
    // The lock-screen ring is made by Android from a notification channel, which has to be switched too.
    if (key === 'ringtone') this.platform.applyRingtone?.(value as RingtoneId);
  }

  /** Plays a ringtone for a few seconds. Resolves false when it could not be played inside the app. */
  async previewRingtone(tone: RingtoneId): Promise<boolean> {
    return (await this.platform.previewTone?.(tone)) ?? false;
  }

  stopRingtonePreview() {
    this.platform.stopPreview?.();
  }

  openRingtoneSettings() {
    this.platform.openRingtoneSettings?.(this.state.settings.ringtone);
  }

  /** Changes the password of the signed-in account. `message` is ready to show. */
  async changePassword(current: string, next: string): Promise<{ ok: boolean; message: string }> {
    if (!this.state.me) return { ok: false, message: 'Sign in first.' };
    if (!current) return { ok: false, message: 'Enter your current password.' };
    if (next.length < 8) return { ok: false, message: 'The new password needs at least 8 characters.' };
    try {
      const res = await this.api('POST', '/api/password', { current, next });
      if (res.ok) return { ok: true, message: 'Password changed.' };
      return { ok: false, message: res.data.error || `The password was not changed (${res.status}).` };
    } catch {
      return { ok: false, message: 'Could not reach the server.' };
    }
  }

  /**
   * Deletes the signed-in account for good, after asking the server to check the password.
   * On success the phone is signed out and the sign-in screen says so.
   */
  async deleteAccount(password: string): Promise<{ ok: boolean; message: string }> {
    if (!this.state.me) return { ok: false, message: 'Sign in first.' };
    if (!password) return { ok: false, message: 'Enter your password to delete the account.' };
    try {
      const res = await this.api('POST', '/api/account/delete', { password });
      if (!res.ok) return { ok: false, message: res.data.error || `The account was not deleted (${res.status}).` };
      this.logout('Your account was deleted.', false);
      return { ok: true, message: 'Your account was deleted.' };
    } catch {
      return { ok: false, message: 'Could not reach the server.' };
    }
  }

  showNotice(text: string) {
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = null;
    this.set({ notice: text });
    if (text) {
      this.noticeTimer = setTimeout(() => this.set({ notice: '' }), this.options.noticeMs ?? 6000);
    }
  }
}
