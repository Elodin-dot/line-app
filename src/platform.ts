import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { PermissionsAndroid, Platform as RNPlatform, Vibration } from 'react-native';
import { io } from 'socket.io-client';

import type { Platform, ToneKind } from './line';
import { LiveKitAudioRoom } from './livekitRoom';

const KEEP_AWAKE_TAG = 'line-call';

const players: Partial<Record<ToneKind, AudioPlayer>> = {};
let currentTone: ToneKind | null = null;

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

  createRoom: () => new LiveKitAudioRoom(),

  ensureMic,

  startTone(kind) {
    this.stopTone();
    currentTone = kind;
    try {
      void setAudioModeAsync({ playsInSilentMode: true });
      const p = playerFor(kind);
      void p.seekTo(0);
      p.play();
    } catch {
      // A missing ringtone must never break a call.
    }
    if (kind === 'incoming') Vibration.vibrate([0, 350, 150, 350, 1400], true);
  },

  stopTone() {
    if (currentTone) {
      try {
        const p = players[currentTone];
        if (p) p.pause();
      } catch {
        // ignore
      }
      currentTone = null;
    }
    Vibration.cancel();
  },

  keepAwake(on) {
    if (on) void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    else void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
  },
};
