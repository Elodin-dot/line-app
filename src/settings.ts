import { DEFAULT_RINGTONE, isRingtone, type RingtoneId } from './ringtones';

/**
 * Settings the person can change. To add one:
 *  1. add it to `Settings` and `DEFAULT_SETTINGS` below,
 *  2. add a row for it in the Settings screen (App.tsx, `SettingsScreen`),
 *  3. read it where it matters, with `controller.getState().settings.<name>`.
 * Settings are saved on the phone and restored on the next start; anything missing or
 * unknown in the saved copy falls back to its default, so adding one never breaks old installs.
 */
/** How the app looks: follow the phone's light or dark mode, or always one of them. */
export type ThemeMode = 'system' | 'light' | 'dark';
export const THEME_MODES: ThemeMode[] = ['system', 'light', 'dark'];

/** Where the app keeps its settings on the phone. Read by the lock-screen ring too, so it lives here. */
export const SETTINGS_KEY = 'line.settings';

export interface Settings {
  /** Play the ringtone while the app is open and a call comes in. */
  ringSound: boolean;
  /** Vibrate while the app is open and a call comes in. */
  vibrate: boolean;
  /** Keep the screen on during calls. */
  keepScreenOn: boolean;
  /** Turn the screen off and lock touches while the phone is held to the ear (not on speaker). */
  screenOffAtEar: boolean;
  /** Show the response time (in ms) next to the signal bars. */
  showPing: boolean;
  /** Remove background noise from your voice during calls (Krisp). Applies from the next call. */
  noiseCancel: boolean;
  /** Light, dark, or follow the phone. */
  theme: ThemeMode;
  /** The sound an incoming call makes. */
  ringtone: RingtoneId;
}

export const DEFAULT_SETTINGS: Settings = {
  ringSound: true,
  vibrate: true,
  keepScreenOn: true,
  screenOffAtEar: true,
  showPing: true,
  noiseCancel: true,
  theme: 'dark',
  ringtone: DEFAULT_RINGTONE,
};

/** Takes whatever was saved and keeps only the known settings that have the right type. */
export function cleanSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (raw && typeof raw === 'object') {
    const saved = raw as Record<string, unknown>;
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      if (key === 'theme' || key === 'ringtone') continue;
      const v = saved[key];
      if (typeof v === 'boolean') (out as any)[key] = v;
    }
    if (THEME_MODES.includes(saved.theme as ThemeMode)) out.theme = saved.theme as ThemeMode;
    if (isRingtone(saved.ringtone)) out.ringtone = saved.ringtone;
  }
  return out;
}
