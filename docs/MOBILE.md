# Wavelength for Android and iOS

The phone apps are the same React app, packaged with [Capacitor](https://capacitorjs.com) 9.
The web build is bundled inside each app, so screens open instantly and work offline enough to
show a "Can't reach Wavelength" screen. The apps call the same Express server as the website.

## What is different in the apps

| Area | Website | Apps |
| --- | --- | --- |
| Sign-in | `wl_uid` cookie | Same id sent as `Authorization: Bearer`, kept in app storage. New ids come back in the `X-WL-Token` header. |
| Live updates | `EventSource` | A streamed `fetch` with the bearer header (`src/events.js`). |
| Pictures and voice | Loaded by URL | Fetched with the header and shown as blob URLs (`src/media.js`), full-screen viewer on tap. |
| Notifications | None | Push through APNs (iOS) and Firebase Cloud Messaging (Android), only when the app is closed. |
| First run | Name and gender | Also asks for 18+ confirmation and whether replies may be written by AI (sent to OpenAI). |
| Settings | - | AI replies on or off, privacy policy, terms, delete my data. |
| Reporting | - | Flag button in each chat to report a character reply. Reports show in the admin API. |
| Back button | Browser | Android back closes dialogs, then goes back, then leaves the app. |

The server changes live in `server/mobile.js` (CORS, bearer tokens, reports, settings, account
deletion, push tokens) and `server/push.js` (APNs and FCM senders with no extra packages).
`server/mobile.test.js` covers them.

## Build on a computer

Capacitor's CLI needs **Node 24** or newer.

```bash
npm ci
VITE_API_BASE=https://your-server.example npm run cap:sync   # builds dist/ and copies it into android/ and ios/
npm run android   # opens Android Studio
npm run ios       # opens Xcode (Mac only, Xcode 26 or newer)
```

App build settings (read at build time):

| Variable | Meaning |
| --- | --- |
| `VITE_API_BASE` | HTTPS address of the Wavelength server the apps talk to. Required. |
| `VITE_PUSH` | `1` to ask for notification permission. Leave unset until Firebase and APNs are set up, because Android crashes on push registration without `google-services.json`. |
| `APP_ID` | Bundle ID / application ID. Default `com.robanka.wavelength`. It cannot be changed after the first store upload. |
| `VERSION_CODE`, `VERSION_NAME` | Android version numbers. CI uses the run number. |

Server settings for the apps:

| Variable | Meaning |
| --- | --- |
| `APP_ORIGINS` | Extra allowed origins, comma separated. `capacitor://localhost` and `https://localhost` are always allowed. |
| `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID` | Apple push key (.p8 text or path), its id, team id and bundle id. `APNS_SANDBOX=1` for development builds. |
| `FCM_SERVICE_ACCOUNT` | Firebase service account JSON (text or path) for Android push. |

App icons and splash screens are made from `public/icon.svg`:
`npm i --no-save sharp && node scripts/make-app-icons.mjs`.

## GitHub Actions

`.github/workflows/mobile.yml` runs on every pull request:

- **web**: tests and both web builds.
- **android**: debug APK (downloadable from the run).
- **android-smoke**: starts the server, runs the app on an Android emulator, saves a screenshot.
- **ios**: simulator build with Xcode 26, runs it on an iPhone simulator, saves a screenshot.

Run it by hand with **release** ticked to get a signed Play Store AAB and an App Store IPA, and
**upload_testflight** to send the IPA to TestFlight. Those need these repository secrets:

| Secret | What it is |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Upload keystore (`base64 -w0 upload.jks`). Keep a backup: Play App Signing holds the app key, but you need this one to upload. |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Its passwords and alias. |
| `GOOGLE_SERVICES_JSON` | Firebase `google-services.json` for Android push (optional). |
| `APPLE_TEAM_ID` | Apple Developer team id. |
| `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` | App Store Connect API key (App Manager role) used for signing and TestFlight upload. |

Repository variables: `API_BASE` (server address), `APP_ID`, `PUSH_ENABLED` (`1` once push is set up).

## Hosting the server

The apps need the server on a public HTTPS address. It needs a **persistent disk** (SQLite in
`DATA_DIR`) and must allow **long-lived connections** (live updates). A small VM with Caddy or a
host with volumes (Fly.io, Railway, Render with a disk) works. `Dockerfile` in the repo root
builds and runs it; mount a volume at `/data`.

## Store review notes

These are the parts of the store rules this app is most likely to be judged on.

- **Apple 4.2 (minimum functionality)**: apps that are only a website in a frame are rejected. This
  one bundles its screens and adds push, native onboarding consent, haptics, share-free picture
  viewer, Android back handling and offline handling. Reviewers may still push back; the reply is
  that it is a native chat client for its own service.
- **Age rating**: romance-style chat with AI characters. Answer the questionnaires honestly; expect
  18+ (Apple) and Mature 17+ or Adults only (Google). The app asks for 18+ confirmation on first run.
- **AI content**: Google Play requires in-app reporting of offensive AI output (the flag button) and
  Apple 1.2 requires a way to report content. Someone needs to read and act on reports
  (`GET /admin-api/reports`).
- **AI data sharing**: Apple 5.1.2(i) needs clear consent before personal data goes to a third-party
  AI. The first-run screen asks, and Settings can turn it off.
- **Account deletion**: both stores require it. Settings > Delete my data does it in the app. Google
  Play also asks for a web address that explains deletion; the privacy policy covers it.
- **Payments**: gems are free today. If gems, energy or photos are ever sold, the apps must use Apple
  In-App Purchase and Google Play Billing. Offer cards with coupon codes for outside shops should
  not link to buying digital goods outside the app.
- **Privacy**: `public/privacy.html` and `public/terms.html` are drafts with placeholders. The iOS
  privacy manifest (`ios/App/App/PrivacyInfo.xcprivacy`) declares chat content, audio, photos and a
  device id, none used for tracking. The App Store privacy labels and Play data safety form should
  match it.
- **Google Play testing rule**: new personal developer accounts must run a closed test with at
  least 12 testers for 14 days before production. Organization accounts (D-U-N-S number) skip it.
- **SDK levels**: Android targets API 37. iOS builds must use Xcode 26 / iOS 26 SDK; CI picks the
  latest stable Xcode.
