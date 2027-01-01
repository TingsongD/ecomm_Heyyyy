# Wavelength

Wavelength is a character chat game for web, Android and iOS. Players swipe through a deck, match with fictional characters and build relationships through chat and dates. Energy refills over time. Gems unlock photos, refills and some dates.

[Client API changes](docs/CLIENT.md) · [Mobile builds and signing](docs/MOBILE.md) · [Development log](docs/DEVLOG.md)

## Run

```bash
npm ci
npm run dev      # API on :3000, Vite on :5173
npm test
npm run build && npm start   # production, serves dist/ on PORT (default 3000)
```

Data is stored in SQLite at `DATA_DIR/wavelength.db` (default `./data`). Requires Node 22.13 or newer (`node:sqlite`). `GET /healthz` checks SQLite and returns `{"ok":true}` with the `X-Wavelength-Service: api-v1` header. The mobile signing check expects both.

## How replies work

Players confirm they are at least 18 and accept the current terms before playing. Scripted replies work without a model key. With `OPENAI_API_KEY` configured and AI enabled in the dashboard, players can opt in to sharing new messages with the provider shown on screen. A change of provider origin requires a fresh opt-in.

AI can interpret photos and transcribe recordings. Characters with portraits can send generated pictures. In scripted mode the microphone is disabled and characters ask about pictures instead of describing them. The **Crisis support** button opens local guidance even when the server is offline. Recognized crisis text and three follow-ups are free and scripted. They earn no points or offers.

| Variable | Default | Used for |
| --- | --- | --- |
| `OPENAI_MODEL` | `gpt-6-luna` | Replies. Must accept pictures. `OPENAI_REASONING` (default `none`) sets how long it may think first. |
| `OPENAI_TTS_MODEL` | `gpt-realtime-2.1-mini` | Speaking. A name with `realtime` in it uses the live API, anything else `/audio/speech`. |
| `OPENAI_STT_MODEL` | `gpt-transcribe` | Hearing voice messages. |
| `OPENAI_IMAGE_MODEL` | `gpt-image-2.6-flare` | Pictures characters send, made from their first portrait. |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | Compatible API endpoint. The client displays OpenAI or the configured origin. Use the final endpoint because HTTP redirects are rejected. |

The defaults replaced `gpt-4o-mini-tts`, `gpt-4o-mini`, `gpt-image-2` and `gpt-4o-mini-transcribe`, which [OpenAI shuts down](https://developers.openai.com/api/docs/deprecations) on January 6, January 14, February 10 and February 26, 2027. If a server names one of those in its settings, change it there too.

The server stores pending replies in SQLite. If delivery fails, it retries and returns the energy when it cannot deliver the first paid reply. After an interruption, speech may arrive as text and a generated picture may be omitted. The server records that fallback before starting paid media work.

## Check a change locally

Use `npm test` for the full suite. To check the consent, session, retry, wallet, gift and release changes while iterating, run the focused tests from the repository root.

```bash
node --test server/safeguards.test.js src/outbox.test.js
```

For a browser check, run `npm run build` and start the server with `DATA_DIR="$(mktemp -d)" npm start`. From a second terminal run `node scripts/smoke-web.mjs http://localhost:3000 web-smoke` with Chrome installed. The script creates test players and saves screenshots under `web-smoke/`. Use an isolated server with no live provider credentials.

## Upgrading an existing installation

1. Stop the old server and take a consistent SQLite backup of `DATA_DIR/wavelength.db` (use SQLite's `.backup` command). Treat the backup as sensitive. Test the upgrade on a copy first.
2. Start one updated server against the database. It replaces player IDs and updates references on startup. Chats, wallets and grants are preserved. The first `GET /api/me` with a legacy credential returns a new session token. The old credential expires when the replacement is used, or after a year. Keep the old server offline. To roll back, restore both the backup and the previous build before accepting new traffic.
3. Coordinate the web and mobile upgrade. Older apps lack required confirmation, price and prompt fields. Players must reconfirm age and terms and choose whether to share new messages with the displayed AI provider. Changing providers resets AI permission. Old messages remain visible in the game.
4. Reconcile historical codes with issuers before activating real-value offers. The upgrade pauses unpooled gift cards and reserves issued cards and grants whose original type cannot be verified. Confirmed shared coupons remain reusable. Settings → Saved gifts survives Start over. Deleting the player removes their access.
5. Refresh open chats. Unconfirmed sends reuse individual request IDs. A stale quote or choice requires a fresh confirmation. An interrupted voice reply can arrive as text and a pending generated picture may be omitted to avoid a second paid request. A date pauses if the chat ends. After reconnection, resume it without paying the date fee again.
6. Review the [privacy notice](public/privacy.html) and [terms](public/terms.html). When changing the terms, update `termsVersion` in `server/app.js` to prompt players to accept the new version. Follow the [mobile release checks](docs/MOBILE.md#before-signing) before signing.

The runtime container uses the unprivileged `node` user. For a bind mount or an existing volume, check that this user can read and write the SQLite file, its WAL and the containing `/data` directory before switching versions. A mount hides the image’s directory permissions.

## Phone apps

Android and iOS apps are built from the same code with Capacitor. See [docs/MOBILE.md](docs/MOBILE.md) for building, signing, push notifications, hosting and store review notes. Production CORS allows `capacitor://localhost` and `https://localhost` by default (`http://localhost` is added only when `NODE_ENV !== 'production'`); legacy Ionic WebView clients can opt in via `APP_ORIGINS=ionic://localhost`.

## Admin dashboard and offers

Set `ADMIN_PASSWORD` to switch on the dashboard at `/admin` (it stays off without one). It shows usage, and manages users (gems, energy, delete), characters (role, tagline, bio, hide from Discover), replies people reported, the energy, gem and picture limits, the AI on/off switch, and the offers database.

Leave `TRUST_PROXY` unset (or `0` / `false` / `off`) for direct connections: forwarded headers (`X-Forwarded-For`, `X-Forwarded-Proto`) are ignored so a direct client cannot spoof its IP or HTTPS status (`Strict-Transport-Security` and `Secure` cookies rely strictly on `req.secure`). Wildcards (`true`, `*`) and negative hop counts (e.g. `-1`) are rejected at startup because proxy topology is an explicit operator decision. For the [Google Cloud external Application Load Balancer](https://docs.cloud.google.com/load-balancing/docs/https/index), use `TRUST_PROXY=2` only when the backend is reachable exclusively through that path and the forwarding list ends with the client IP followed by the load balancer IP. A single trusted proxy that appends just the client IP uses `1`. Verify every ingress path before trusting a hop count. From two different networks, check that Express resolves the expected visitor address and HTTPS status, including with an extra client-supplied forwarding entry. Avoid logging full addresses or exposing a diagnostic route. Sign-in, new-player and card limits depend on this setting.

**Account support.** Search Users by player ID or name and page through the results. A player ID locates a record. Independently verify ownership before acting on an email request. A direct under-18 disclosure in a message or transcript pauses play, turns off AI, cancels pending replies and removes push registrations. Only release a hold after independently verifying adult status. The player then completes onboarding again. The hold screen retains crisis guidance and deletion.

Model calls are capped per player and per day (`aiPerUserPerDay`, `aiPerDay` in the dashboard); past either, replies are scripted. One network can start at most `newUsersPerHour` new players an hour.

Offers are gift cards and coupon codes the characters send in chat as a card with a code to copy. Each has a moment it is sent at (a new level, after a date, when the user asks for one, unprompted after a warm message, or any of these), a minimum relationship level, an optional cap on how many people get it and separate optional send and redemption deadlines. The issuer’s redemption date is an inclusive calendar date, checked against UTC when granting. Older cards without that date show no use-by date. A person gets a given offer at most once. Gift cards require a pool of unique codes pasted one per line. Coupons can use a pool or a shared code. Each pooled code can go to only one person across all offers. The dashboard shows how many people got and copied each offer, and which code went to whom.

Gift cards require an account at least 24 hours old. One network (IPv4 address or IPv6 /64) can receive one card in a rolling 24 hours across accounts, offers and characters. Shared networks share the limit. The server rechecks the keyed network digest at delivery. A missing network prevents a card grant. Coupons are exempt from these two controls. These limits reduce abuse but cannot verify identity.

By default a character can give a player one gift per calendar month once they reach Close. The dashboard controls both limits. The server checks the offer revision, trigger, relationship level and remaining stock again at delivery. Editing an offer cancels pending grants for its old revision. The dashboard tracks grants and copies. Confirm redemptions separately with the issuer.

To review a reported picture or voice reply, sign in to **Reports** and open the attachment before marking the report resolved. Access ends on resolution, chat reset or account deletion. The moderation view uses the original attachment and stores no second copy.

## Classic characters

200 adults from public-domain classics (100 men, 100 women) join the original six. Each one is a single JSON file in `server/classics/characters/<id>.json` holding the full character sheet (background, personality, voice, boundaries) and the game content (opener, replies, prompts, date scenes, level lines). `server/classics/index.js` loads them all and merges them into `CHARACTERS`, `MORE`, `EXTRA`, `LEVELED`, `APPEARANCE` and the voice settings, so the engine treats them like the originals. `server/classics/SCHEMA.md` describes the format.

- Check the files: `node scripts/validate-classics.mjs`
- Make portraits: `node scripts/make-portraits.mjs <id> [<id> ...]` writes `portraits/<id>-1.jpg` to `-3.jpg` from each sheet's appearance and scenes, and the small WebP files people download to `public/people`. For portraits made elsewhere, save them in `portraits/` under those names and run `npm i --no-save sharp && node scripts/optimize-portraits.mjs`. Until a character has photos, the app draws their avatar, and they do not offer to send pictures.
- Names on screen use each sheet's `callName` (for example "Lady Macbeth" or "Mr. Darcy") rather than the first word of the full name.

### Stage video messages

Each classic character has four short video message scripts in `server/classics/video-messages/<id>.json`, one per relationship stage: `friend`, `good_friend`, `dating` and `deep_in_love`. They unlock at the app levels Acquainted, Friends, Close and Inseparable. Each line is written to fit its stage but not any particular moment, so it can be sent whenever the match is at that stage. The app does not send them yet: they are ready for when the videos are. Each entry has the spoken `script`, a one-line `scene` for making the video from the character's portrait, and `estSeconds` (8 to 11). `CLASSICS.VIDEO_MESSAGES` loads them by character id. `server/classics/VIDEO_MESSAGES.md` is the writing brief.

- Check the library: `node scripts/validate-video-messages.mjs` (also runs in `npm test`)
- Rebuild its index: `node scripts/build-video-messages-index.mjs`
