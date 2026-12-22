# Line (Android app), V4.1

The native version of Line. It talks to the **same server** as the web app
(`https://call.projectline.name.ng`). Stage 2 needs the matching server update (`Line-Server-V2.zip`).

**What works in Stage 1:** pick a name, see who is online, call, ring, accept or decline,
mute, speaker, end. Ringing uses the phone's own sound and vibration, and the screen stays
on during a call.

**New in Stage 2:**
- **Rings when the app is closed or the phone is locked.** A push message (Firebase) wakes the
  phone and shows a full-screen incoming call with the ringtone. The server must have push set up
  (see the server README, "Push").
- **Calls keep their microphone with the screen off**, using a "Call in progress" notification.
- **Stays signed in**, so the app opens straight onto a ringing call.
- A card on the contacts screen explains the battery and auto-launch settings that Oppo, Xiaomi and
  Vivo phones need.

**Limits:** force-stopping the app blocks all push messages until it is opened again. If the phone
is off or offline, nothing can ring it. Google Play restricts full-screen call alerts to apps it
treats as calling apps, which matters only if you publish there.

`google-services.json` (your Firebase file) must sit next to `app.json`. It is not in this zip,
because your own copy is already in the folder.

## Build it in the cloud (no Android Studio needed)

Expo's build service (EAS) builds the APK on their servers, so the laptop only uploads the project.

Run these one at a time in the `start.bat` window, inside the `line-app` folder:

1. `npm install` (takes a few minutes the first time)
2. `npx eas-cli login` (your Expo account)
3. `npx eas-cli init` (answer Yes to create the project)
4. `npx eas-cli build --profile preview --platform android`

On the first build it asks about the Android keystore: let EAS generate it. The build waits in a
queue on the free plan, so it can take from ten minutes to a good while. When it finishes you get a
link and a QR code. Open the link **on the phone**, download the APK and install it
(allow "install from this source" for the browser when Android asks).

The `preview` build runs on its own, with no laptop needed. Each code change needs a new build.

## Optional: live reload while developing

1. Build with `--profile development` instead, and install that APK.
2. `npm start` on the laptop, with phone and laptop on the same Wi-Fi.
3. Open the Line dev app on the phone and pick the laptop from the list.

Some office Wi-Fi networks block devices from seeing each other. If the phone can't find the laptop, use the `preview` build instead.

## Checks you can run

```
npm run typecheck
npm test
```

`npm test` starts the real Line server from `../line` (set `LINE_SERVER_DIR` if it is somewhere
else) and runs the call logic against it: sign-in, presence, ringing, accept, decline, cancel,
timeout, busy, token, leaving a call, and signing in twice.

## Changing the server address

On the sign-in screen tap **Server address**, type the new address and tap **Save and reconnect**.
The default is set in `app.json` under `extra.defaultServer`.

## Files

- `src/line.ts` all the call logic, no native code
- `src/platform.ts` microphone permission, ringtone, vibration, keep-awake, push registration
- `src/notifications.ts` the ringing notification, the call service, push message handlers
- `plugins/withLineAndroid.js` lets the app show over the lock screen and installs the ringtone
- `src/livekitRoom.ts` the LiveKit audio room and speaker switch
- `App.tsx` the screens
- `app.json`, `eas.json` app and build settings (camera and overlay permissions are blocked on purpose)

## Before you hand the laptop back

`npx eas-cli logout`, then delete `%USERPROFILE%\.expo`, along with `C:\dev-dan`.

## Accounts (V3)

Sign up or sign in with a username and password. Add friends with **Add contact** (search by username). Recent calls
are under **Recent calls**. Hold a contact to remove it. The sign-in is kept on the phone (secure storage), so the
app opens straight onto a ringing call.

## V3.1

- **Instant call screen.** When a ring wakes the phone, the incoming-call screen is shown straight away from the notification, without waiting for the server. A saved sign-in also starts before the server answers, so a sleeping server no longer delays it. If the server says the call is already over, the screen clears itself ("Missed call from ...").
- **Missed-call notifications.** A "Missed call" note appears when you miss a call, one per person, and is cleared when you open the app.

## V3.2

- **Signal bar** on the contacts screen and the call screen: 0 to 4 bars, a label (No connection, Weak, Fair, Good, Excellent) and the server round-trip time. In a call it follows LiveKit's rating of the audio. See `src/signal.ts` for the thresholds.
- **Block people**: hold a contact or a name in Recent. A "Blocked people" link appears at the bottom of Contacts to unblock.
- **Calls survive short drops** of the server link: the call and audio carry on and the call screen shows "Reconnecting…". The call ends only if the link stays down for 30 seconds.

## V4: new look, icon, settings

- **Look:** deep navy and frost blue (Quantum Frost), with Marcellus for headings and Hanken Grotesk for text. Every colour and
  font is in `src/theme.ts`; the font files are in `assets/fonts` (SIL Open Font License, texts included).
- **Screens:** `src/screens/` (sign in, the four tabs, Settings, call screens) and shared pieces in `src/ui.tsx`.
- **Icon:** a frost-white "L" whose foot sends out signal arcs, on deep navy; `python3 tools/make-icons.py` redraws every icon. The images are in `assets/`.
- **Settings tab:** account (change password, sign out), calls (ringtone and vibration while the app is
  open, keep the screen on, show response time), blocked people, ring-when-closed help and the test call,
  and an About section.
- **Adding a setting:** add it to `src/settings.ts` (type and default), add a row in
  `src/screens/SettingsScreen.tsx`, and read it with `controller.getState().settings.<name>`. Saved
  settings missing a new one simply use its default.
- **Dependencies:** `expo-font` was added, so `package.json` and `package-lock.json` changed. Do not run
  `npm install` on the laptop: copy the two files from the zip and let EAS install.

## V4.1: ear sensor, echo, friend testing

- **Screen off at the ear:** `modules/line-proximity` uses Android's proximity wake lock while a call is
  being placed or running, and releases it on speaker and when the call ends. Setting: Settings, Calls,
  Screen off at the ear. It needs a new build (it is native code). A phone without the sensor does nothing.
- **Echo:** the call library uses the phone's own echo canceller on Android 10 and newer. The plugin now
  switches that one setting to WebRTC's software canceller. Echo cancellation, noise suppression and
  automatic gain are also spelled out in `src/livekitRoom.ts`. Two devices in the same room can still
  feed back into each other: no software can stop that, so test them in different rooms.
- **Friends:** the server serves an install page at `/install`. See the server README.

## V5: QR code and friend links (version 4.2.0)

- **My code:** Add tab, then My code. It shows a QR code of your personal link (`https://<server>/u/<username>`) and a Share link button. Friends scan it with their phone camera.
- **Opening a link:** the app registers the `projectline://` address. The server's link page opens Line through it, and Line asks "Add <name>?". `src/invite.ts` is the only place that reads these links, and it accepts only valid usernames.
- **QR drawing:** `src/qr.ts` (layout, tested) and `src/QrCode.tsx` (drawing). The library is `qrcode-generator`, plain JavaScript with no native code.
- **Fewer permissions:** the unused storage permissions are now blocked in `app.json`.
- **Package files changed:** `package.json` and `package-lock.json` include `qrcode-generator`. Copy them as they are and do not run `npm install` on the laptop.


## V6: quicker answering, noise cancellation, light and dark themes (version 4.3.0)

- **Answering is quicker.** Both phones join the call room while it is still ringing (no microphone, no
  call audio, so the ringtone is untouched). Answering then only starts the call audio and the microphone.
  If joining early fails for any reason, answering joins the normal way, so a call is never lost. Settings
  > About > "Last call setup" shows how long the last call took from answering to audio.
  Needs the server from this release (it hands out call tokens while ringing). Costs a little LiveKit time:
  each side is in the room while the phone rings, up to 45 seconds.
- **Noise cancellation (Krisp).** A new native module (`@livekit/react-native-krisp-noise-filter`, used
  with LiveKit Cloud) filters traffic, fans and crowds from your voice. Settings > Calls > Noise
  cancellation switches it; off uses the phone's basic filter. If Krisp cannot start, the basic filter is
  switched back on, so your voice is never left unfiltered. The package needs an `overrides` entry in
  `package.json` (its peer range predates the library version used here); do not remove it.
- **Appearance.** Settings > Appearance: System, Light or Dark. Light is frost white with navy ink;
  Dark is deep navy. Colours live in `src/theme.ts` as two palettes.
- **Package files changed.** Copy `package.json` and `package-lock.json` from this release and do not run
  `npm install` (the cloud build uses `npm ci`).

## V6.1: ringtones (version 4.3.1)

- **Settings > Calls > Ringtone** lists seven choices: Line (the original), Brass, Marimba, Glass, Drift and
  Classic, and **My phone's ringtone**, which follows the ringtone set in Android's own sound settings.
  Tapping one plays it. The choice is used when Line is open and when a call rings the locked phone.
- **How the lock-screen ring works:** Android plays that sound from a notification channel, and a channel's
  sound cannot be changed once it exists. So each ringtone has its own channel (`src/ringtones.ts`), the
  chosen one is created when you pick it, and the others are removed. The original ring keeps the channel id
  it always had.
- **Any sound on the phone:** "Choose another sound in Android settings" opens Android's own picker for the
  incoming-call channel. (Line does not ask for permission to read the phone's music or sound files.)
- **My phone's ringtone inside the app:** Line tries to play it itself. If the phone does not allow that
  (nothing is playing 1.5 seconds later), Line's own ring is used while the app is open. The locked-phone
  ring is made by Android, so it still uses the phone's ringtone.
- The five new tones are original and made by `tools/make-ringtones.py` (needs Python and numpy); run it to
  change them. Each file is in `assets/sounds/ringtones/` and `plugins/withLineAndroid.js` copies them into
  the Android app.


## V7: Quantum Frost, delete account, Play Store

- **New look:** `src/theme.ts` has the six Quantum Frost colours in a dark and a light palette (the accent
  key is still called `brass`). The icon, adaptive icon, monochrome icon, splash and favicon were redrawn.
- **Settings, Account, Delete account:** asks for the password, then removes the account on the server and
  signs the phone out. Settings, About, Privacy policy opens the server's `/privacy` page.
- **`eas.json`:** a `production` profile builds an Android App Bundle and raises the version number by
  itself (EAS keeps it on its server, `appVersionSource: remote`). `preview` still makes the installable APK.
- **Play Store:** see `PLAY-STORE.md`.
- **Plain `http://` server addresses no longer connect.** The Android app now blocks cleartext traffic
  (`usesCleartextTraffic: false` in `app.json`). The live server is HTTPS, so nothing changes for users.
