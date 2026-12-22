# Publishing Line on Google Play

A checklist written from Google's published rules (checked December 2026). Rules change, so read the
linked pages again before you submit.

## 1. Before you build

- Set these on Render (Environment), then redeploy:
  - `PRIVACY_CONTACT_EMAIL`: the email people can write to about privacy. It is shown on `/privacy`.
  - `DEVELOPER_NAME`: your name or business name, shown on `/privacy` and `/delete-account`.
- Open `https://call.projectline.name.ng/privacy` and `https://call.projectline.name.ng/delete-account`
  and read both. Have the privacy page checked by someone who knows Nigerian data-protection rules.
  It describes what the app does today; if you add recording, analytics or ads, change it first.

## 2. Build the release file

```
npx eas-cli build --profile production --platform android
```

- This makes an Android App Bundle (`.aab`), which is what Play wants. The preview profile still makes an
  installable `.apk` for friends.
- The version number goes up by itself on every production build (EAS keeps it on its server).
- The app targets Android 16 (API 36), which is Google's current requirement for new apps.
- Let EAS manage the signing key. Play also keeps its own app-signing key (Play App Signing).

## 3. Play Console

1. Create the developer account (one-time registration fee) and verify your identity.
2. Create the app. Name: Line. Default language, "App", "Free".
3. **Closed test first.** For a new personal account, Google requires a closed test with at least 12
   testers opted in for 14 days in a row before you can apply for production. Upload the `.aab` to a closed
   testing track, add testers by email, and keep them opted in. Whether an organisation account is exempt:
   check the current Play Console help.
4. App content, all required:
   - **Privacy policy URL:** `https://call.projectline.name.ng/privacy`
   - **Data safety form:** collected data is account info (username, password), contacts you add inside the
     app (usernames), call history and the notification address of each phone. Data is encrypted in transit.
     Users can ask for deletion: link `https://call.projectline.name.ng/delete-account`, and
     it is also in the app under Settings, Account, Delete account.
   - **Account deletion:** give the same web link when asked.
   - **Target audience and content rating:** you choose the age range; answer the rating questionnaire.
   - **Foreground service, microphone:** Line keeps the microphone running during a call when the screen
     is off. Describe it that way, say the call stops working if it is interrupted, and attach a short
     screen recording of a call with the screen locked.
   - **Full-screen intent:** Line shows an incoming-call screen over the lock screen. It is a calling app,
     which is the allowed use. Declare it as "incoming calls".
5. Store listing: short and full description, a 512 px icon (use `assets/icon.png` resized), a 1024 x 500
   feature graphic, and at least two phone screenshots.

## 4. After approval

- Update `APK_URL` on Render only for friends who are not on Play. Play users update from the store.
- Phones installing from Play do not get the "not seen before" install warning that sideloaded builds show.

Sources: Google Play Console Help, "App testing requirements for new personal developer accounts",
"Understanding Google Play's app-account deletion requirements", and the foreground service and
full-screen intent declaration pages.
