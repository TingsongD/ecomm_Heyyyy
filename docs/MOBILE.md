# Wavelength for Android and iOS

The phone apps are the same React app, packaged with [Capacitor](https://capacitorjs.com) 9.
The web build is bundled inside each app, so screens open instantly, and without a connection the app
says so and tries again by itself. The apps call the same Express server as the website, and load the
characters' portraits from it, so new portraits need no app update and do not make the app bigger.

## What is different in the apps

| Area | Website | Apps |
| --- | --- | --- |
| Sign-in | HttpOnly `wl_uid` session cookie | Session token in app storage, sent as `Authorization: Bearer`. Save replacements from `X-WL-Token`. Player IDs are separate from these tokens. |
| Live updates | `EventSource`, closed a minute after the tab is hidden | A streamed `fetch` with the bearer header (`src/events.js`), closed in the background. Both reconnect by themselves and fetch what they missed. |
| Pictures and voice | Loaded by URL | Fetched with the header and shown as blob URLs (`src/media.js`), full-screen viewer on tap. |
| Notifications | None | Push through APNs (iOS) and Firebase Cloud Messaging (Android), only when the app is closed. |
| First run | Name, interests, 18+ confirmation and a choice between scripted replies and sharing new messages with OpenAI | Same as the website. |
| Settings | Same | AI replies on or off, privacy policy, terms, delete my data. |
| Reporting | Same | Flag button in each chat to report a character reply. Reports show under Reports in the dashboard. |
| Back button | Browser | Android back closes the picture, dialog or menu on top, then goes back, then leaves the app. |
| Status bar and keyboard | - | Capacitor's built-in SystemBars, set in `capacitor.config.ts`. Screens pad themselves with the safe-area insets. |

The server uses `server/sessions.js` for sign-in and credential migration. See the [upgrade steps](../README.md#upgrading-an-existing-installation) before deploying. App-specific routes live in `server/mobile.js` (CORS, bearer tokens, reports, settings, account
deletion, push tokens) and `server/push.js` (APNs and FCM senders with no extra packages).
`server/mobile.test.js` covers them.

## Build on a computer

Capacitor's CLI needs **Node 24** or newer.

```bash
npm ci
VITE_API_BASE=https://your-server.example npm run cap:sync   # builds dist/ and copies it into android/ and ios/
npm run android   # opens Android Studio
npm run ios       # opens Xcode (Mac only, Xcode 27 for Capacitor 9)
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

App icons and the iOS launch picture are made from `public/icon.svg`:
`npm i --no-save sharp && node scripts/make-app-icons.mjs`. Android draws its launch logo from
`res/drawable/splash_icon.xml`.

## GitHub Actions

`.github/workflows/mobile.yml` runs on every pull request, except ones that only change documents:

- **web**: tests, both web builds, and a new player's first visit in Chrome on a phone-sized and a
  computer-sized screen (`scripts/smoke-web.mjs`), with pictures of each screen.
- **android**: debug APK (downloadable from the run) and an unsigned release bundle, so a setting that only
  breaks the release build is caught before release day.
- **android-smoke**: starts the server and runs the shrunk release app, signed with a throwaway key, on an
  Android emulator. Checks the first screen, the Back button and what shows without a connection
  (`scripts/smoke-android.sh`), saves screenshots and notes the app's size, start time and memory on the run.
- **ios**: simulator build with Xcode 27, runs it on an iPhone simulator, saves a screenshot.

The repository is private, so macOS minutes count ten times.

Deploy the updated server first. Set `API_BASE` to its public HTTPS origin and independently set `RELEASE_API_ORIGIN` to the approved origin (no path). Signed CI builds verify both match, check the local notices, and request `/healthz` without redirects. The response must include `X-Wavelength-Service: api-v1` and `{"ok":true}`. Run `VITE_API_BASE="$API_BASE" node scripts/check-release.mjs` with `RELEASE_API_ORIGIN` exported to check locally. Localhost is for development only.

Run it by hand with **release** ticked to get a signed Play Store AAB and an App Store IPA, and
**upload_testflight** to send the IPA to TestFlight. Those need these repository secrets:

| Secret | What it is |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Upload keystore (`base64 -w0 upload.jks`). Keep a backup: Play App Signing holds the app key, but you need this one to upload. |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Its passwords and alias. |
| `GOOGLE_SERVICES_JSON` | Firebase `google-services.json` required when push is enabled. The Android client package must match `APP_ID`. |
| `APPLE_TEAM_ID` | Apple Developer team id. |
| `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` | App Store Connect API key (App Manager role) used for signing and TestFlight upload. |

Repository variables: `API_BASE` (server address), `RELEASE_API_ORIGIN` (approved origin), `APP_ID`, `PUSH_ENABLED` (`1` once push is set up).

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
  Apple 1.2 requires a way to report content and a contact address people can find. Someone needs to read
  and act on reports: they are under Reports in the dashboard, and the overview counts the open ones.
- **AI data sharing**: Apple 5.1.2(i) needs clear consent before personal data goes to a third-party
  AI. The first-run screen asks, and Settings can turn it off.
- **Account deletion**: both stores require it. Settings > Delete my data does it in the app. Google
  Play also asks for a web address that explains deletion; the privacy policy covers it.
- **Payments**: gems are free today. If gems, energy or photos are ever sold, the apps must use Apple
  In-App Purchase and Google Play Billing. Offer cards with coupon codes for outside shops should
  not link to buying digital goods outside the app.
- **Privacy**: Check the operator, contact address, Google Cloud hosting and effective date in `public/privacy.html` and `public/terms.html` against the deployed service. The iOS
  privacy manifest (`ios/App/App/PrivacyInfo.xcprivacy`) declares chat content, audio, photos and a
  name, user id, game content, all linked to the person's id and none used for tracking. The App Store privacy labels and Play data safety form should
  match it.
- **Google Play testing rule**: new personal developer accounts must run a closed test with at
  least 12 testers for 14 days before production. Organization accounts (D-U-N-S number) skip it.
- **SDK levels**: Google Play has required API 36 since August 31, 2026, and the app targets 37. Apple has
  required Xcode 26 and the iOS 26 SDK since April 28, 2026; CI builds with Xcode 27, which Capacitor 9 asks for.
