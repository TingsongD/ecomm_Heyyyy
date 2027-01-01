# Wavelength for Android and iOS

The phone apps are the same React app, packaged with [Capacitor](https://capacitorjs.com) 9.
The web build is bundled inside each app, so screens open instantly, and without a connection the app
says so and tries again by itself. The apps call the same Express server as the website and load the
characters' portraits from it, so new portraits need no app update and do not make the app bigger.

## What is different in the apps

| Area | Website | Apps |
| --- | --- | --- |
| Sign-in | HttpOnly `wl_uid` session cookie | Send the stored token as `Authorization: Bearer <token>`. Write and read back `X-WL-Token` replacements before using them. A storage error pauses startup for retry. |
| Live updates | `EventSource`, closed a minute after the tab is hidden | A streamed `fetch` with the bearer header (`src/events.js`), closed in the background. Both reconnect by themselves and fetch what they missed. |
| Pictures and voice | Loaded by URL | Fetched with the header and shown as blob URLs (`src/media.js`), full-screen viewer on tap. |
| Notifications | None | APNs (iOS) and Firebase Cloud Messaging (Android). The server suppresses push while a live stream is open for the player. |
| First run | Name, optional interests, 18+ confirmation, acceptance of current terms and a choice of scripted or AI replies when available. The opt-in names the configured provider. | Same as the website. |
| Settings | AI consent, saved gifts, privacy policy, terms and account deletion. | Same, plus information about notification settings. |
| Reporting | Same | Flag button in each chat to report a character reply. Reports show under Reports in the dashboard. |
| Back button | Browser | Android back closes the picture, dialog or menu on top, then goes back, then leaves the app. |
| Status bar and keyboard | - | Capacitor's built-in SystemBars, set in `capacitor.config.ts`. Screens pad themselves with the safe-area insets. |

Read the [upgrade steps](../README.md#upgrading-an-existing-installation) and [client API changes](CLIENT.md) before updating a shipped client. `server/sessions.js` handles session migration. `server/app.js` handles onboarding and AI settings. `server/mobile.js` handles app origins, bearer tokens, reports, deletion and push registration. `server/push.js` sends notifications.

## Build on a computer

Capacitor's CLI needs **Node 24** or newer.

```bash
npm ci
export VITE_API_BASE=https://your-server.example  # replace with your server origin
export VITE_PUSH=0
npm run android   # builds and syncs the web app, then opens Android Studio
npm run ios       # builds and syncs the web app, then opens Xcode on a Mac
```

Each command runs `cap:sync` again, so keep the environment variables set in that shell. To sync both projects without opening an IDE, use `npm run cap:sync`.

### App build settings

| Variable | Meaning |
| --- | --- |
| `VITE_API_BASE` | HTTPS address of the Wavelength server the apps talk to. Required. |
| `VITE_PUSH` | Defaults to off. Set `1` once Firebase and APNs are ready. Android builds with push enabled require `android/app/google-services.json` with a client matching `APP_ID`. |
| `APP_ID` | Bundle ID / application ID. Default `com.robanka.wavelength`. It cannot be changed after the first store upload. |
| `VERSION_CODE`, `VERSION_NAME` | Android version numbers. CI uses the run number. |

### Server settings

| Variable | Meaning |
| --- | --- |
| `APP_ORIGINS` | Extra allowed exact origins, comma separated (valid scheme/host casing and default `:443`/`:80` ports are normalized; wildcards `*`, credentials, paths/queries/fragments, and malformed hosts/ports are ignored). `capacitor://localhost` and `https://localhost` are always allowed; `http://localhost` is allowed only when `NODE_ENV !== 'production'` (for local dev and CI smoke flows). Legacy Ionic WebView clients are not allowed by default and can opt in with `APP_ORIGINS=ionic://localhost`. |
| `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID` | Apple push key (.p8 text or path), its id, team id and bundle id. `APNS_SANDBOX=1` for development builds. |
| `FCM_SERVICE_ACCOUNT` | Firebase service account JSON (text or path) for Android push. |

App icons and the iOS launch picture are made from `public/icon.svg`:
`npm i --no-save sharp && node scripts/make-app-icons.mjs`. Android draws its launch logo from
`res/drawable/splash_icon.xml`.

## GitHub Actions

The [test workflow](../.github/workflows/test.yml) runs `npm test` on Node 22 for pull requests and pushes to `main`. The [mobile workflow](../.github/workflows/mobile.yml) runs on Node 24 for the same events unless only Markdown or files under `docs/` changed. It can also be started manually.

| Job | What it checks |
| --- | --- |
| `web` | Full test suite, app and website builds, and Chrome smoke tests at phone and desktop sizes. |
| `android` | Debug APK and unsigned release bundle. Signed AAB only on a manual release run. |
| `android-smoke` | Release APK signed with a temporary key. Checks launch, Back and offline behavior on an emulator. |
| `ios` | Simulator build, launch and screenshot. |
| `ios-release` | Signed IPA only on a manual release run. TestFlight upload is a separate option on that run. |

The emulator and simulator use localhost with push disabled. On iOS, the Debug configuration uses `ios/App/App/Info-Debug.plist` (which enables `NSAllowsLocalNetworking` for simulator smoke tests), while Release builds use `ios/App/App/Info.plist` with standard App Transport Security (HTTPS only, no local-network exception). Test notification permission after the first match on a configured device. Background all clients for that player, send a test reply and check that tapping the notification opens the intended chat.

## Before signing

1. Deploy the updated server at the approved public HTTPS origin. Check that the proxy preserves the service header and responds directly to `GET /healthz` within ten seconds.
2. Set the GitHub variable `API_BASE` to that origin. Independently set `RELEASE_API_ORIGIN` to the approved origin. Both must match and contain no path, query, credentials or fragment. Use a public hostname. IP literals and localhost fail the check.
3. Check the local terms and privacy pages. The signing check looks for an effective date label, a contact link and unresolved placeholders. Review the published pages against the actual deployment as well.
4. If `PUSH_ENABLED=1`, set the Firebase secret below and verify the Android package. Confirm the server has the corresponding delivery credentials.
5. Run **Mobile apps** manually with **release** selected to sign the AAB and IPA. Select **upload_testflight** only when an upload is intended. Merging to `main` does not sign or upload store builds.

To run the same server and notice checks locally, export `API_BASE` and `RELEASE_API_ORIGIN` in the current shell, then run the command from the repository root.

```bash
VITE_API_BASE="$API_BASE" node scripts/check-release.mjs
```

### Repository secrets

| Secret | What it is |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Upload keystore (`base64 -w0 upload.jks`). Keep a backup: Play App Signing holds the app key, but you need this one to upload. |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Its passwords and alias. |
| `GOOGLE_SERVICES_JSON` | Firebase `google-services.json` required when push is enabled. The Android client package must match `APP_ID`. |
| `APPLE_TEAM_ID` | Apple Developer team id. |
| `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` | App Store Connect API key (App Manager role) used for signing and TestFlight upload. |

Repository variables: `API_BASE` (server address), `RELEASE_API_ORIGIN` (approved origin), `APP_ID`, `PUSH_ENABLED` (`1` once push is set up).

## Hosting the server

The notices identify Google Cloud as the host. Use a persistent disk for `DATA_DIR` and allow long-lived event streams over HTTPS. Run a single application instance against the SQLite database. The [Dockerfile](../Dockerfile) defaults to port 3000 and stores data in `/data`. Mount the persistent volume there when using the image.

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
