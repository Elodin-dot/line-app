// Local Expo config plugin for Line (runs during `expo prebuild`, in EAS):
//  1. MainActivity may show over the lock screen and wake the screen (incoming call).
//  2. Copies the ringtones into res/raw so the call notification channels can use them.
//  3. Starts the app on the night-green colour instead of a white flash.
//  4. Echo: the call library uses the phone's own echo canceller on Android 10 and newer, which is
//     weak on some budget phones. This switches only that one setting to WebRTC's software echo
//     canceller (the one older phones already use). Everything else is left alone.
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
      const root = mod.modRequest.projectRoot;
      const dir = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'raw');
      fs.mkdirSync(dir, { recursive: true });
      // The original ring keeps its name; the other tones are assets/sounds/ringtones/tone_<name>.wav.
      fs.copyFileSync(path.join(root, 'assets', 'sounds', 'ringtone.wav'), path.join(dir, 'ringtone.wav'));
      const tones = path.join(root, 'assets', 'sounds', 'ringtones');
      for (const file of fs.existsSync(tones) ? fs.readdirSync(tones) : []) {
        // Android resource names are lower case letters, digits and underscores only.
        if (/^[a-z0-9_]+\.wav$/.test(file)) fs.copyFileSync(path.join(tones, file), path.join(dir, file));
      }
      return mod;
    },
  ]);
}


// The echo canceller switch lives in a Kotlin file inside the call library, so it is edited here,
// during prebuild, before Gradle compiles it. If the library changes and the line is not found,
// the build carries on unchanged (with a warning) rather than failing.
function withSoftwareEchoCancellation(config) {
  return withDangerousMod(config, [
    'android',
    (mod) => {
      const file = path.join(
        mod.modRequest.projectRoot,
        'node_modules',
        '@livekit',
        'react-native',
        'android',
        'src',
        'main',
        'java',
        'com',
        'livekit',
        'reactnative',
        'LiveKitReactNative.kt'
      );
      if (!fs.existsSync(file)) {
        console.warn('[withLineAndroid] LiveKitReactNative.kt not found; echo setting unchanged');
        return mod;
      }
      const src = fs.readFileSync(file, 'utf8');
      const from = '.setUseHardwareAcousticEchoCanceler(useHardwareAudioProcessing)';
      const to = '.setUseHardwareAcousticEchoCanceler(false)';
      if (src.includes(to)) return mod; // already done
      if (!src.includes(from)) {
        console.warn('[withLineAndroid] echo canceller line not found; echo setting unchanged');
        return mod;
      }
      fs.writeFileSync(file, src.replace(from, to));
      console.log('[withLineAndroid] echo: software echo canceller enabled');
      return mod;
    },
  ]);
}

function withNightSplash(config) {
  return withAndroidColors(config, (mod) => {
    mod.modResults = AndroidConfig.Colors.assignColorValue(mod.modResults, {
      name: 'splashscreen_background',
      value: '#0D1424',
    });
    return mod;
  });
}

module.exports = (config) =>
  withSoftwareEchoCancellation(withNightSplash(withRingtone(withLockScreenActivity(config))));
