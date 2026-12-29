# Wavelength

A browser character chat app: swipe a deck of original characters, match, and chat. Replies are paced by the server (typing, delays, read receipts), each chat has a relationship level, messages cost energy that refills over time, and gems unlock photos, refills and dates.

## Run

```bash
npm install
npm run dev      # API on :3000, Vite on :5173
npm test
npm run build && npm start   # production, serves dist/ on PORT (default 3000)
```

Data is stored in SQLite at `DATA_DIR/wavelength.db` (default `./data`). Requires Node 22.13 or newer (`node:sqlite`). `GET /healthz` answers `{"ok":true}` for a host's health check.

Replies are scripted per character by default. Set `OPENAI_API_KEY` to enable model replies for players who opt in. It also reads pictures the user sends, hears voice messages and answers them out loud, and lets characters that have a portrait send pictures of their own. Without a key, pictures can still be sent, and the character asks about them instead of describing them.

| Variable | Default | Used for |
| --- | --- | --- |
| `OPENAI_MODEL` | `gpt-6-luna` | Replies. Must accept pictures. `OPENAI_REASONING` (default `none`) sets how long it may think first. |
| `OPENAI_TTS_MODEL` | `gpt-realtime-2.1-mini` | Speaking. A name with `realtime` in it uses the live API, anything else `/audio/speech`. |
| `OPENAI_STT_MODEL` | `gpt-transcribe` | Hearing voice messages. |
| `OPENAI_IMAGE_MODEL` | `gpt-image-2.6-flare` | Pictures characters send, made from their first portrait. |
| `OPENAI_BASE_URL` | OpenAI | Any OpenAI-compatible API. Only options every provider knows are sent to it. |

The defaults replaced `gpt-4o-mini-tts`, `gpt-4o-mini`, `gpt-image-2` and `gpt-4o-mini-transcribe`, which [OpenAI shuts down](https://developers.openai.com/api/docs/deprecations) on January 6, January 14, February 10 and February 26, 2027. If a server names one of those in its settings, change it there too.

Replies on their way are kept in the database, so a restart or a deploy loses none. `docker build` makes an image that keeps its data in `/data`.

## Upgrading an existing installation

1. Stop the old server and take a consistent SQLite backup of `DATA_DIR/wavelength.db` (use SQLite's `.backup` command). Treat the backup as sensitive. Test the upgrade on a copy first.
2. Start one updated server against the database. It replaces player IDs and updates references on startup. Chats, wallets and grants are preserved. The first `GET /api/me` with a legacy credential returns a new session token. The old credential expires when the replacement is used, or after a year. Keep the old server offline. To roll back, restore both the backup and the previous build before accepting new traffic.
3. Coordinate the web and mobile upgrade. Older apps lack required confirmation, price and prompt fields. Players must reconfirm age and terms and choose whether to share new messages with the displayed AI provider. Changing providers resets AI permission. Old messages remain visible in the game.
4. Reconcile historical codes with issuers before activating real-value offers. The upgrade pauses unpooled gift cards and reserves issued cards and grants whose original type cannot be verified. Confirmed shared coupons remain reusable. Settings → Saved gifts survives Start over. Deleting the player removes their access.
5. Refresh open chats. Unconfirmed sends reuse individual request IDs. A stale quote or choice requires a fresh confirmation. An interrupted voice reply can arrive as text and a pending generated picture may be omitted to avoid a second paid request. A date pauses if the chat ends. After reconnection, resume it without paying the date fee again.
6. Review the notices and update the terms version in the server when changing them. For signed builds, follow the deployment and push checks in [docs/MOBILE.md](docs/MOBILE.md).

## Phone apps

Android and iOS apps are built from the same code with Capacitor. See [docs/MOBILE.md](docs/MOBILE.md) for building, signing, push notifications, hosting and store review notes.

## Admin dashboard and offers

Set `ADMIN_PASSWORD` to switch on the dashboard at `/admin` (it stays off without one). It shows usage, and manages users (gems, energy, delete), characters (role, tagline, bio, hide from Discover), replies people reported, the energy, gem and picture limits, the AI on/off switch, and the offers database.

Behind a proxy (Render, Fly, Cloudflare), set `TRUST_PROXY` (for example `1`) so visitor addresses and HTTPS are read correctly; the admin sign-in limit and the new-player limit go by that address.

Model calls are capped per player and per day (`aiPerUserPerDay`, `aiPerDay` in the dashboard); past either, replies are scripted. One network can start at most `newUsersPerHour` new players an hour.

Offers are gift cards and coupon codes the characters send in chat as a card with a code to copy. Each has a moment it is sent at (a new level, after a date, when the user asks for one, unprompted after a warm message, or any of these), a minimum relationship level, an optional cap on how many people get it and an optional last day. A person gets a given offer at most once. Gift cards require a pool of unique codes pasted one per line. Coupons can use a pool or a shared code. Each pooled code can go to only one person across all offers. The dashboard shows how many people got and copied each offer, and which code went to whom.

Gifting has two settings in the dashboard: the lowest relationship level at which characters send gifts (default Close, the level above Friends), and how many gifts each character may send one person in a calendar month (default 1).

## Classic characters

200 adults from public-domain classics (100 men, 100 women) join the original six. Each one is a single JSON file in `server/classics/characters/<id>.json` holding the full character sheet (background, personality, voice, boundaries) and the game content (opener, replies, prompts, date scenes, level lines). `server/classics/index.js` loads them all and merges them into `CHARACTERS`, `MORE`, `EXTRA`, `LEVELED`, `APPEARANCE` and the voice settings, so the engine treats them like the originals. `server/classics/SCHEMA.md` describes the format.

- Check the files: `node scripts/validate-classics.mjs`
- Make portraits: `node scripts/make-portraits.mjs <id> [<id> ...]` writes `portraits/<id>-1.jpg` to `-3.jpg` from each sheet's appearance and scenes, and the small WebP files people download to `public/people`. For portraits made elsewhere, save them in `portraits/` under those names and run `npm i --no-save sharp && node scripts/optimize-portraits.mjs`. Until a character has photos, the app draws their avatar, and they do not offer to send pictures.
- Names on screen use each sheet's `callName` (for example "Lady Macbeth" or "Mr. Darcy") rather than the first word of the full name.

### Stage video messages

Each classic character has four short video message scripts in `server/classics/video-messages/<id>.json`, one per relationship stage: `friend`, `good_friend`, `dating` and `deep_in_love`. They unlock at the app levels Acquainted, Friends, Close and Inseparable. Each line is written to fit its stage but not any particular moment, so it can be sent whenever the match is at that stage. The app does not send them yet: they are ready for when the videos are. Each entry has the spoken `script`, a one-line `scene` for making the video from the character's portrait, and `estSeconds` (8 to 11). `CLASSICS.VIDEO_MESSAGES` loads them by character id. `server/classics/VIDEO_MESSAGES.md` is the writing brief.

- Check the library: `node scripts/validate-video-messages.mjs` (also runs in `npm test`)
- Rebuild its index: `node scripts/build-video-messages-index.mjs`
