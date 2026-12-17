import { getMessaging, setBackgroundMessageHandler } from '@react-native-firebase/messaging';
import notifee, {
  AndroidCategory,
  AuthorizationStatus,
  AndroidForegroundServiceType,
  AndroidImportance,
  AndroidVisibility,
} from 'react-native-notify-kit';

// Channel settings cannot be changed after creation, so a new design needs a new id.
const CALL_CHANNEL = 'line-calls-v1';
const ONGOING_CHANNEL = 'line-ongoing-v1';
const CALL_PREFIX = 'call-';
const ONGOING_ID = 'line-ongoing';

export async function ensureChannels() {
  await notifee.createChannel({
    id: CALL_CHANNEL,
    name: 'Incoming calls',
    importance: AndroidImportance.HIGH,
    visibility: AndroidVisibility.PUBLIC,
    sound: 'ringtone', // res/raw/ringtone.wav, copied in by plugins/withLineAndroid.js
    vibration: true,
    vibrationPattern: [300, 400, 200, 400],
  });
  await notifee.createChannel({
    id: ONGOING_CHANNEL,
    name: 'Call in progress',
    importance: AndroidImportance.LOW,
  });
}

/** Rings: a full-screen call notification over the lock screen, with the ringtone repeating. */
export async function showIncomingCall(callId: string, caller: string, ringMs: number) {
  await ensureChannels();
  await notifee.displayNotification({
    id: CALL_PREFIX + callId,
    title: 'Incoming call',
    body: caller,
    android: {
      channelId: CALL_CHANNEL,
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
  }
}

/** Called once from index.ts, before the app starts. */
export function registerBackgroundHandlers() {
  setBackgroundMessageHandler(getMessaging(), handleBackgroundMessage);
  notifee.onBackgroundEvent(async () => {});
  // The foreground service has nothing to run: its job is only to keep the app alive.
  notifee.registerForegroundService(() => new Promise<void>(() => {}));
}
