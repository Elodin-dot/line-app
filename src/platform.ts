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
  askNotificationPermission,
  clearMissedCalls,
  dismissIncomingCall,
  ensureChannels,
  getRingingCall,
  setCallService,
} from './notifications';

const KEEP_AWAKE_TAG = 'line-call';
const SETTINGS_KEY = 'line.settings';

const players: Partial<Record<ToneKind, AudioPlayer>> = {};
let currentTone: ToneKind | null = null;

function silence() {
  if (currentTone) {
    try {
      players[currentTone]?.pause();
    } catch {
      // ignore
    }
    currentTone = null;
  }
  Vibration.cancel();
}

function playerFor(kind: ToneKind): AudioPlayer {
  let p = players[kind];
  if (!p) {
    p =
      kind === 'incoming'
        ? createAudioPlayer(require('../assets/sounds/ringtone.wav'))
        : createAudioPlayer(require('../assets/sounds/ringback.wav'));
    p.loop = true;
    players[kind] = p;
  }
  return p;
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
      currentTone = kind;
      try {
        void setAudioModeAsync({ playsInSilentMode: true });
        const p = playerFor(kind);
        void p.seekTo(0);
        p.play();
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
