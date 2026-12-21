import AsyncStorage from '@react-native-async-storage/async-storage';
import { getMessaging, setBackgroundMessageHandler } from '@react-native-firebase/messaging';
import notifee, {
  AndroidCategory,
  AuthorizationStatus,
  AndroidForegroundServiceType,
  AndroidImportance,
  AndroidVisibility,
} from 'react-native-notify-kit';

import { callChannelId, channelSound, DEFAULT_RINGTONE, RINGTONES, type RingtoneId } from './ringtones';
import { cleanSettings, SETTINGS_KEY } from './settings';

// Channel settings cannot be changed after creation, so a new design needs a new id.
const ONGOING_CHANNEL = 'line-ongoing-v1';
const MISSED_CHANNEL = 'line-missed-v1';
const CALL_PREFIX = 'call-';
const MISSED_PREFIX = 'missed-';
const ONGOING_ID = 'line-ongoing';

/** The ringtone the person chose. Read straight from storage, because this also runs while the app is closed. */
export async function savedRingtone(): Promise<RingtoneId> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    return raw ? cleanSettings(JSON.parse(raw)).ringtone : DEFAULT_RINGTONE;
  } catch {
    return DEFAULT_RINGTONE;
  }
}

async function createCallChannel(tone: RingtoneId) {
  await notifee.createChannel({
    id: callChannelId(tone),
    name: 'Incoming calls',
    importance: AndroidImportance.HIGH,
    visibility: AndroidVisibility.PUBLIC,
    sound: channelSound(tone), // a file in res/raw (copied in by plugins/withLineAndroid.js) or the phone's ringtone
    vibration: true,
    vibrationPattern: [300, 400, 200, 400],
  });
}

export async function ensureChannels(tone?: RingtoneId) {
  await createCallChannel(tone ?? (await savedRingtone()));
  await notifee.createChannel({
    id: ONGOING_CHANNEL,
    name: 'Call in progress',
    importance: AndroidImportance.LOW,
  });
  await notifee.createChannel({
    id: MISSED_CHANNEL,
    name: 'Missed calls',
    importance: AndroidImportance.DEFAULT,
    visibility: AndroidVisibility.PUBLIC,
  });
}

/** Rings: a full-screen call notification over the lock screen, with the ringtone repeating. */
export async function showIncomingCall(callId: string, caller: string, ringMs: number) {
  const tone = await savedRingtone();
  await ensureChannels(tone);
  await notifee.displayNotification({
    id: CALL_PREFIX + callId,
    title: 'Incoming call',
    body: caller,
    android: {
      channelId: callChannelId(tone),
      category: AndroidCategory.CALL,
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PUBLIC,
      ongoing: true,
      autoCancel: false,
      loopSound: true,
      timeoutAfter: Number.isFinite(ringMs) && ringMs > 0 ? ringMs : 45000,
      pressAction: { id: 'default', launchActivity: 'default' },
      fullScreenAction: { id: 'default', launchActivity: 'default' },
    },
  });
}

/**
 * Makes the chosen ringtone the one the lock-screen ring uses, and removes the other tones' channels so
 * the phone's own settings do not fill up with copies of "Incoming calls".
 */
export async function applyRingtone(tone: RingtoneId) {
  await createCallChannel(tone);
  for (const r of RINGTONES) {
    if (r.id !== tone) await notifee.deleteChannel(callChannelId(r.id)).catch(() => {});
  }
}

/** Opens Android's own sound settings for incoming calls, where any sound on the phone can be picked. */
export async function openRingtoneSettings(tone: RingtoneId) {
  await createCallChannel(tone);
  await notifee.openNotificationSettings(callChannelId(tone));
}

/** A quiet note that someone rang and was not answered. One per person, so repeats do not pile up. */
export async function showMissedCall(caller: string, atMs?: number) {
  await ensureChannels();
  await notifee.displayNotification({
    id: MISSED_PREFIX + caller.toLowerCase(),
    title: 'Missed call',
    body: `${caller} called you`,
    android: {
      channelId: MISSED_CHANNEL,
      autoCancel: true,
      showTimestamp: true,
      timestamp: atMs && Number.isFinite(atMs) ? atMs : Date.now(),
      pressAction: { id: 'default', launchActivity: 'default' },
    },
  });
}

/** Removes the missed-call notes (the person has opened the app, so they have seen them). */
export async function clearMissedCalls() {
  const shown = await notifee.getDisplayedNotifications();
  const ids = shown
    .map((n) => n.id)
    .filter((id): id is string => typeof id === 'string' && id.startsWith(MISSED_PREFIX));
  if (ids.length) await notifee.cancelDisplayedNotifications(ids);
}

/**
 * The call that is ringing right now, read from its notification. Lets the app open
 * straight onto the incoming-call screen instead of waiting for the server to say so.
 */
export async function getRingingCall(): Promise<{ id: string; from: string } | null> {
  const shown = await notifee.getDisplayedNotifications();
  for (const n of shown) {
    const nid = typeof n.id === 'string' ? n.id : '';
    if (!nid.startsWith(CALL_PREFIX)) continue;
    const from = n.notification?.body;
    if (typeof from === 'string' && from) return { id: nid.slice(CALL_PREFIX.length), from };
  }
  return null;
}

/** Stops the ringing notification for one call, or for any call when no id is given. */
export async function dismissIncomingCall(callId?: string) {
  if (callId) {
    await notifee.cancelNotification(CALL_PREFIX + callId);
    return;
  }
  const shown = await notifee.getDisplayedNotifications();
  const ids = shown
    .map((n) => n.id)
    .filter((id): id is string => typeof id === 'string' && id.startsWith(CALL_PREFIX));
  if (ids.length) await notifee.cancelDisplayedNotifications(ids);
}

/**
 * Keeps the app (and its microphone) alive while a call is on, even with the screen off.
 * Android only allows a microphone service to be started while the app is on screen,
 * so this is started when the call is placed or answered.
 */
export async function setCallService(on: boolean) {
  if (!on) {
    await notifee.stopForegroundService();
    return;
  }
  await ensureChannels();
  await notifee.displayNotification({
    id: ONGOING_ID,
    title: 'Line',
    body: 'Call in progress',
    android: {
      channelId: ONGOING_CHANNEL,
      asForegroundService: true,
      foregroundServiceTypes: [AndroidForegroundServiceType.FOREGROUND_SERVICE_TYPE_MICROPHONE],
      ongoing: true,
      pressAction: { id: 'default', launchActivity: 'default' },
    },
  });
}

export async function askNotificationPermission(): Promise<boolean> {
  const s = await notifee.requestPermission();
  return s.authorizationStatus === AuthorizationStatus.AUTHORIZED;
}

/** Handles a push message while the app is closed or in the background. */
export async function handleBackgroundMessage(msg: { data?: Record<string, unknown> }) {
  const d = (msg.data || {}) as Record<string, string>;
  if (d.type === 'incoming' && d.callId) {
    await showIncomingCall(d.callId, d.caller || 'Someone', Number(d.ringMs));
  } else if (d.type === 'cancel' && d.callId) {
    await dismissIncomingCall(d.callId);
  } else if (d.type === 'missed' && d.caller) {
    await showMissedCall(d.caller, Number(d.at));
  }
}

/** Called once from index.ts, before the app starts. */
export function registerBackgroundHandlers() {
  setBackgroundMessageHandler(getMessaging(), handleBackgroundMessage);
  notifee.onBackgroundEvent(async () => {});
  // The foreground service has nothing to run: its job is only to keep the app alive.
  notifee.registerForegroundService(() => new Promise<void>(() => {}));
}
