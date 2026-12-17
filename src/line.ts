/**
 * Line call controller.
 *
 * All the call logic lives here (the same flow as the web app): sign in, presence,
 * ring, accept / decline / cancel, token, audio room. It never touches React or
 * native modules directly. Everything platform specific comes in through
 * `Platform`, so the same code runs in the app and in the Node test.
 */

export type Phase = 'idle' | 'ringing-out' | 'ringing-in' | 'connecting' | 'connected';
export type ToneKind = 'incoming' | 'ringback';

export interface RoomHandlers {
  onPeerJoined(): void;
  onPeerLeft(): void;
  onDisconnected(): void;
}

export interface AudioRoom {
  connect(url: string, token: string, handlers: RoomHandlers): Promise<void>;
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
  createSocket(server: string, auth: { identity: string; passcode: string }): SocketLike;
  createRoom(): AudioRoom;
  ensureMic(): Promise<boolean>;
  startTone(kind: ToneKind): void;
  stopTone(): void;
  keepAwake(on: boolean): void;
  /** Keeps the app alive (microphone) while a call is on. Optional: not needed in tests. */
  callService?(on: boolean): void;
  /** Gives the server this phone's push token so it can be rung when the app is closed. */
  registerPush?(server: string, identity: string, passcode: string): Promise<void>;
  unregisterPush?(server: string, identity: string, passcode: string): Promise<void>;
}

export interface LineState {
  server: string;
  configLoaded: boolean;
  configError: string;
  people: string[];
  passcodeRequired: boolean;
  me: string | null;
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
}

const REASONS: Record<string, (who: string) => string> = {
  offline: (who) => `${who} is offline.`,
  busy: (who) => `${who} is on another call.`,
  'you-busy': () => 'You are already in a call.',
  invalid: () => 'That call could not be placed.',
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
  private passcode = '';
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private platform: Platform,
    server: string,
    private options: { configTimeoutMs?: number; noticeMs?: number } = {}
  ) {
    this.state = {
      server: normalizeServer(server),
      configLoaded: false,
      configError: '',
      people: [],
      passcodeRequired: false,
      me: null,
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
    this.listeners.forEach((l) => l());
  }

  /* ---------- setup and sign in ---------- */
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
        people: Array.isArray(cfg.people) ? cfg.people : [],
        passcodeRequired: !!cfg.passcodeRequired,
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

  login(name: string, passcode: string): boolean {
    if (!this.state.people.includes(name)) {
      this.set({ loginError: 'That name is not allowed.' });
      return false;
    }
    if (this.state.passcodeRequired && !passcode) {
      this.set({ loginError: 'Enter the passcode first.' });
      return false;
    }
    this.passcode = passcode;
    this.set({ me: name, loginError: '', online: [], banner: 'Connecting…', notice: '' });
    this.connectSocket();
    return true;
  }

  logout(message = '', forget = true) {
    if (this.state.phase !== 'idle') this.leaveCall({ notify: true });
    const s = this.socket;
    this.socket = null;
    if (s) s.disconnect();
    const { server, me } = this.state;
    // Only a real sign-out stops the phone ringing; a replaced session keeps its token.
    if (forget && me) void this.platform.unregisterPush?.(server, me, this.passcode)?.catch(() => {});
    this.passcode = '';
    this.set({ me: null, online: [], reachable: [], banner: null, loginError: message, notice: '' });
  }

  /** Called when the app returns to the foreground or the network comes back. */
  reconnectIfNeeded() {
    const s = this.socket;
    if (s && !s.connected) s.connect();
  }

  /* ---------- socket ---------- */
  private connectSocket() {
    const socket = this.platform.createSocket(this.state.server, {
      identity: this.state.me as string,
      passcode: this.passcode,
    });
    this.socket = socket;
    const mine = () => this.socket === socket;

    socket.on('connect', () => {
      if (!mine()) return;
      this.set({ banner: null });
      const me = this.state.me as string;
      const reg = this.platform.registerPush?.(this.state.server, me, this.passcode);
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
      this.set({ banner: 'Connection lost. Reconnecting…', online: [], reachable: [] });
      if (this.state.phase !== 'idle') {
        this.leaveCall({ notify: false, message: 'Connection lost.' });
      }
    });

    socket.on('connect_error', (err: Error) => {
      if (!mine()) return;
      if (err.message === 'wrong passcode') this.logout('Wrong passcode.');
      else if (err.message === 'unknown user') this.logout('That name is not allowed.');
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
      if (!mine() || this.state.phase !== 'idle') return;
      this.set({ phase: 'ringing-in', callId: data.id, peer: data.from, callError: '' });
      this.platform.startTone('incoming');
      this.platform.keepAwake(true);
    });

    socket.on('call:accepted', (data: { id: string }) => {
      if (!mine() || data.id !== this.state.callId) return;
      this.platform.stopTone();
      this.set({ phase: 'connecting', canEnd: true });
      void this.joinRoom();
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
    this.platform.startTone('ringback');
    this.platform.keepAwake(true);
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
  }

  decline() {
    if (this.state.phase === 'ringing-in') this.leaveCall({ notify: true });
  }

  /** Cancel, or hang up: one button for both. */
  end() {
    if (this.state.phase !== 'idle') this.leaveCall({ notify: true });
  }

  /* ---------- the audio call ---------- */
  private async fetchToken(): Promise<{ token: string; url: string }> {
    const { server, callId, me } = this.state;
    const url =
      `${server}/api/token?callId=${encodeURIComponent(callId as string)}` +
      `&identity=${encodeURIComponent(me as string)}`;
    const headers: Record<string, string> = this.passcode ? { 'x-passcode': this.passcode } : {};
    const res = await this.platform.fetch(url, { headers });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not start the call');
    return data;
  }

  private peerConnected() {
    if (this.state.phase === 'idle') return;
    this.set({ phase: 'connected', connectedAt: this.state.connectedAt ?? Date.now() });
  }

  private async joinRoom() {
    const callId = this.state.callId;
    try {
      const { token, url } = await this.fetchToken();
      if (this.state.callId !== callId || this.state.phase === 'idle') return;

      const room = this.platform.createRoom();
      this.room = room;
      await room.connect(url, token, {
        onPeerJoined: () => {
          if (this.room === room) this.peerConnected();
        },
        onPeerLeft: () => {
          if (this.room === room) this.leaveCall({ notify: true, message: 'Call ended.' });
        },
        onDisconnected: () => {
          // While still connecting, the catch block below reports the real error.
          if (this.room === room && this.state.phase === 'connected') {
            this.leaveCall({ notify: true, message: 'Call disconnected.' });
          }
        },
      });
      if (this.room !== room) {
        await room.disconnect();
        return;
      }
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

    // Reset first, so events that arrive while we shut down are ignored.
    this.room = null;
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
    const me = this.state.me;
    if (!me) return;
    try {
      const res = await this.platform.fetch(`${this.state.server}/api/push/test`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(this.passcode ? { 'x-passcode': this.passcode } : {}) },
        body: JSON.stringify({ identity: me }),
      });
      if (res.ok) {
        this.showNotice('Test call in 10 seconds. Lock the phone now and wait.');
      } else {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        this.showNotice(body.error || `The test could not start (${res.status}).`);
      }
    } catch {
      this.showNotice('Could not reach the server.');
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
