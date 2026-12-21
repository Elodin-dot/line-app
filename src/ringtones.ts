/**
 * The ringtones a person can choose for incoming calls.
 *
 * - The bundled tones are original sounds made by tools/make-ringtones.py (and the first one, "Line",
 *   is the app's own). Each is a file in assets/sounds, copied into the Android app by
 *   plugins/withLineAndroid.js so the lock-screen ring can use it as well as the in-app ring.
 * - "My phone's ringtone" follows whatever ringtone is set in Android's own settings, so every sound
 *   on the phone is available that way.
 *
 * This file has no screen or phone code, so it can be tested on its own.
 */
export type RingtoneId = 'line' | 'brass' | 'marimba' | 'glass' | 'drift' | 'classic' | 'phone';

export interface RingtoneInfo {
  id: RingtoneId;
  label: string;
  note: string;
}

export const RINGTONES: RingtoneInfo[] = [
  { id: 'line', label: 'Line', note: 'The original ring' },
  { id: 'brass', label: 'Brass', note: 'Bright, rising bells' },
  { id: 'marimba', label: 'Marimba', note: 'Playful and quick' },
  { id: 'glass', label: 'Glass', note: 'Soft and calm' },
  { id: 'drift', label: 'Drift', note: 'A gentle cascade' },
  { id: 'classic', label: 'Classic', note: 'An old telephone bell' },
  { id: 'phone', label: "My phone's ringtone", note: "Whatever is set in your phone's sound settings" },
];

export const RINGTONE_IDS: RingtoneId[] = RINGTONES.map((r) => r.id);
export const DEFAULT_RINGTONE: RingtoneId = 'line';

export function isRingtone(value: unknown): value is RingtoneId {
  return typeof value === 'string' && (RINGTONE_IDS as string[]).includes(value);
}

export function ringtoneLabel(id: RingtoneId): string {
  return RINGTONES.find((r) => r.id === id)?.label ?? 'Line';
}

/** Android's address for the ringtone chosen in the phone's own settings. */
export const PHONE_RINGTONE_URI = 'content://settings/system/ringtone';

/**
 * A notification channel keeps its sound for good once it exists, so each ringtone gets its own channel.
 * "Line" keeps the id the app has always used, so anything a person already changed in the phone's
 * settings for it is kept.
 */
export function callChannelId(id: RingtoneId): string {
  return id === 'line' ? 'line-calls-v1' : `line-calls-${id}-v1`;
}

/** What Android's notification channel is told to play (a file name in res/raw, or an address). */
export function channelSound(id: RingtoneId): string {
  if (id === 'phone') return PHONE_RINGTONE_URI;
  return id === 'line' ? 'ringtone' : `tone_${id}`;
}
