import AsyncStorage from '@react-native-async-storage/async-storage';
import { setProximityScreenOff } from './proximity';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { getMessaging, getToken, onTokenRefresh } from '@react-native-firebase/messaging';
import { AppState, PermissionsAndroid, Platform as RNPlatform, Vibration } from 'react-native';
import { io } from 'socket.io-client';

import type { Platform, ToneKind } from './line';
import { LiveKitAudioRoom } from './livekitRoom';
import {
  applyRingtone,
  askNotificationPermission,
  clearMissedCalls,
  dismissIncomingCall,
  ensureChannels,
  getRingingCall,
  openRingtoneSettings,
  setCallService,
} from './notifications';
import { PHONE_RINGTONE_URI, type RingtoneId } from './ringtones';
import { SETTINGS_KEY } from './settings';

const KEEP_AWAKE_TAG = 'line-call';

// The bundled ringtones. (They also sit in res/raw for the lock-screen ring; see plugins/withLineAndroid.js.)
const RINGTONE_FILES: Record<Exclude<RingtoneId, 'phone'>, number> = {
  line: require('../assets/sounds/ringtone.wav'),
  brass: require('../assets/sounds/ringtones/tone_brass.wav'),
  marimba: require('../assets/sounds/ringtones/tone_marimba.wav'),
  glass: require('../assets/sounds/ringtones/tone_glass.wav'),
  drift: require('../assets/sounds/ringtones/tone_drift.wav'),
  classic: require('../assets/sounds/ringtones/tone_classic.wav'),
};
const RINGBACK_FILE: number = require('../assets/sounds/ringback.wav');

const players: Record<string, AudioPlayer> = {};
let currentKey: string | null = null;
let previewTimer: ReturnType<typeof setTimeout> | null = null;

const keyFor = (kind: ToneKind, tone: RingtoneId) => (kind === 'incoming' ? `incoming:${tone}` : 'ringback');

function silence() {
  if (currentKey) {
    try {
      players[currentKey]?.pause();
    } catch {
      // ignore
    }
    currentKey = null;
  }
  Vibration.cancel();
}

function playerFor(kind: ToneKind, tone: RingtoneId): AudioPlayer {
  const key = keyFor(kind, tone);
  let p = players[key];
  if (!p) {
    const source =
      kind === 'ringback' ? RINGBACK_FILE : tone === 'phone' ? { uri: PHONE_RINGTONE_URI } : RINGTONE_FILES[tone];
    p = createAudioPlayer(source);
    p.loop = true;
    players[key] = p;
  }
  return p;
}

/** Starts a tone repeating and remembers which one, so silence() can stop it. */
function startLoop(kind: ToneKind, tone: RingtoneId): AudioPlayer {
  currentKey = keyFor(kind, tone);
  const p = playerFor(kind, tone);
  void setAudioModeAsync({ playsInSilentMode: true });
  void p.seekTo(0);
  p.play();
  return p;
}

/**
 * The phone's own ringtone is read from Android's settings. If this phone does not let the app play it
 * (nothing is playing a moment later), Line's own ring is used instead so a call is never silent.
 */
function fallBackIfPhoneRingtoneSilent() {
  setTimeout(() => {
    if (currentKey !== keyFor('incoming', 'phone')) return; // already stopped or answered
    const p = players[currentKey];
    if (p && !p.playing) {
      silence();
      try {
        startLoop('incoming', 'line');
      } catch {
        // stay quiet rather than break the call
      }
    }
  }, 1500);
}

async function ensureMic(): Promise<boolean> {
  if (RNPlatform.OS !== 'android') return true;
  const perm = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  if (await PermissionsAndroid.check(perm)) return true;
  const result = await PermissionsAndroid.request(perm, {
    title: 'Microphone',
    message: 'Line needs the microphone so the other person can hear you.',
    buttonPositive: 'Allow',
    buttonNegative: 'Not now',
  });
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

async function postToken(path: string, server: string, sessionToken: string, token: string) {
  const res = await fetch(`${server}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) throw new Error(`push ${path} answered ${res.status}`);
}

let stopTokenRefresh: (() => void) | null = null;
let notifPermissionAsked = false;
let notifPermissionOk = true;

export const nativePlatform: Platform = {
  fetch: (input, init) => fetch(input, init),

  createSocket(server, auth) {
    return io(server, {
      auth,
      forceNew: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelayMax: 5000,
    });
  },

  createRoom: (options) => new LiveKitAudioRoom(options),

  ensureMic,

  startTone(kind, options) {
    silence();
    const sound = options?.sound ?? true;
    const vibrate = options?.vibrate ?? true;
    if (kind === 'incoming') {
      // Off screen, the ringing notification makes the sound, so leave it alone.
      if (AppState.currentState !== 'active') return;
      // On screen, the app rings itself: stop the notification so it does not ring twice.
      void dismissIncomingCall().catch(() => {});
    }
    if (sound) {
      try {
        const tone = options?.tone ?? 'line';
        startLoop(kind, tone);
        if (kind === 'incoming' && tone === 'phone') fallBackIfPhoneRingtoneSilent();
      } catch {
        // A missing ringtone must never break a call.
      }
    }
    if (kind === 'incoming' && vibrate) Vibration.vibrate([0, 350, 150, 350, 1400], true);
  },

  proximity(on) {
    setProximityScreenOff(on);
  },

  async loadSettings() {
    try {
      const raw = await AsyncStorage.getItem(SETTINGS_KEY);
      return raw ? JSON.parse(raw) : undefined;
    } catch {
      return undefined;
    }
  },

  saveSettings(settings) {
    AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)).catch(() => {});
  },

  stopTone() {
    silence();
    void dismissIncomingCall().catch(() => {});
  },

  applyRingtone(tone) {
    void applyRingtone(tone).catch(() => {});
  },

  /** Plays a tone for a few seconds. Resolves false when this phone would not play it inside the app. */
  async previewTone(tone) {
    if (previewTimer) clearTimeout(previewTimer);
    silence();
    try {
      const p = startLoop('incoming', tone);
      previewTimer = setTimeout(silence, 6000);
      if (tone !== 'phone') return true;
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (p.playing) return true;
      silence();
      return false;
    } catch {
      silence();
      return false;
    }
  },

  stopPreview() {
    if (previewTimer) clearTimeout(previewTimer);
    silence();
  },

  openRingtoneSettings(tone) {
    void openRingtoneSettings(tone).catch(() => {});
  },

  callService(on) {
    void setCallService(on).catch(() => {});
  },

  ringingCall: () => getRingingCall().catch(() => null),

  clearMissedCalls() {
    void clearMissedCalls().catch(() => {});
  },

  async registerPush(server, sessionToken) {
    if (RNPlatform.OS !== 'android') return;
    if (!notifPermissionAsked) {
      notifPermissionAsked = true;
      notifPermissionOk = await askNotificationPermission().catch(() => false);
    }
    if (!notifPermissionOk) {
      throw new Error('notifications are blocked: allow them for Line in the phone settings');
    }
    await ensureChannels(); // so the ringing channel exists even before the first call
    const token = await getToken(getMessaging());
    await postToken('/api/push/register', server, sessionToken, token);
    stopTokenRefresh?.();
    stopTokenRefresh = onTokenRefresh(getMessaging(), (fresh: string) => {
      void postToken('/api/push/register', server, sessionToken, fresh).catch(() => {});
    });
  },

  async unregisterPush(server, sessionToken) {
    stopTokenRefresh?.();
    stopTokenRefresh = null;
    const token = await getToken(getMessaging());
    await postToken('/api/push/unregister', server, sessionToken, token);
  },

  keepAwake(on) {
    if (on) void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    else void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
  },
};
