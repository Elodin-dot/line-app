// Local Expo config plugin for Line (runs during `expo prebuild`, in EAS):
//  1. MainActivity may show over the lock screen and wake the screen (incoming call).
//  2. Copies the ringtone into res/raw so the call notification channel can use it.
//  3. Starts the app on the night-green colour instead of a white flash.
const fs = require('fs');
const path = require('path');
const { AndroidConfig, withAndroidColors, withAndroidManifest, withDangerousMod } = require('@expo/config-plugins');

function withLockScreenActivity(config) {
  return withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application[0];
    const main = (app.activity || []).find((a) => a.$['android:name'] === '.MainActivity');
    if (!main) throw new Error('[withLineAndroid] MainActivity not found in the manifest');
    main.$['android:showWhenLocked'] = 'true';
    main.$['android:turnScreenOn'] = 'true';
    return mod;
  });
}

function withRingtone(config) {
  return withDangerousMod(config, [
    'android',
    (mod) => {
      const src = path.join(mod.modRequest.projectRoot, 'assets', 'sounds', 'ringtone.wav');
      const dir = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'raw');
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(src, path.join(dir, 'ringtone.wav'));
      return mod;
    },
  ]);
}

function withNightSplash(config) {
  return withAndroidColors(config, (mod) => {
    mod.modResults = AndroidConfig.Colors.assignColorValue(mod.modResults, {
      name: 'splashscreen_background',
      value: '#0B1F1B',
    });
    return mod;
  });
}

module.exports = (config) => withNightSplash(withRingtone(withLockScreenActivity(config)));
