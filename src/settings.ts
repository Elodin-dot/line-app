/**
 * Settings the person can change. To add one:
 *  1. add it to `Settings` and `DEFAULT_SETTINGS` below,
 *  2. add a row for it in the Settings screen (App.tsx, `SettingsScreen`),
 *  3. read it where it matters, with `controller.getState().settings.<name>`.
 * Settings are saved on the phone and restored on the next start; anything missing or
 * unknown in the saved copy falls back to its default, so adding one never breaks old installs.
 */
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
}

export const DEFAULT_SETTINGS: Settings = {
  ringSound: true,
  vibrate: true,
  keepScreenOn: true,
  screenOffAtEar: true,
  showPing: true,
};

/** Takes whatever was saved and keeps only the known settings that have the right type. */
export function cleanSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (raw && typeof raw === 'object') {
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      const v = (raw as Record<string, unknown>)[key];
      if (typeof v === 'boolean') out[key] = v;
    }
  }
  return out;
}
