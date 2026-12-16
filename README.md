# Wavelength

A browser character chat app: swipe a deck of original characters, match, and chat. Replies are paced by the server (typing, delays, read receipts), each chat has a relationship level, messages cost energy that refills over time, and gems unlock photos, refills and dates.

## Run

```bash
npm install
npm run dev      # API on :3000, Vite on :5173
npm test
npm run build && npm start   # production, serves dist/ on PORT (default 3000)
```

Data is stored in SQLite at `DATA_DIR/wavelength.db` (default `./data`). Requires Node 22.5+ (`node:sqlite`).

Replies are scripted per character by default. Set `OPENAI_API_KEY` to have an OpenAI-compatible model write them instead: it also reads pictures the user sends, hears voice messages and answers them out loud (`OPENAI_STT_MODEL`, default `gpt-4o-mini-transcribe`; `OPENAI_TTS_MODEL`, default `gpt-4o-mini-tts`), and lets characters send generated pictures of their own, made from their first profile photo (`public/people`, regenerate with `node scripts/make-portraits.mjs`) so they show the same person. Optional: `OPENAI_BASE_URL`, `OPENAI_MODEL` (default `gpt-4o-mini`, must accept images) and `OPENAI_IMAGE_MODEL` (default `gpt-image-2`). Without a key, pictures can still be sent, and the character asks about them instead of describing them.

## Phone apps

Android and iOS apps are built from the same code with Capacitor. See [docs/MOBILE.md](docs/MOBILE.md) for building, signing, push notifications, hosting and store review notes.

## Admin dashboard and offers

Set `ADMIN_PASSWORD` to switch on the dashboard at `/admin` (it stays off without one). It shows usage, and manages users (gems, energy, delete), characters (role, tagline, bio, hide from Discover), the energy, gem and picture limits, the AI on/off switch, and the offers database.

Behind a proxy (Render, Fly, Cloudflare), set `TRUST_PROXY` (for example `1`) so visitor addresses and HTTPS are read correctly; the admin sign-in limit and the new-player limit go by that address.

Model calls are capped per player and per day (`aiPerUserPerDay`, `aiPerDay` in the dashboard); past either, replies are scripted. One network can start at most `newUsersPerHour` new players an hour.

Offers are gift cards and coupon codes the characters send in chat as a card with a code to copy. Each has a moment it is sent at (a new level, after a date, when the user asks for one, unprompted after a warm message, or any of these), a minimum relationship level, an optional cap on how many people get it and an optional last day. A person gets a given offer at most once. An offer can use one shared code, or a pool of unique codes pasted one per line, so each person gets their own (use a pool for gift cards). The dashboard shows how many people got and copied each offer, and which code went to whom.

Gifting has two settings in the dashboard: the lowest relationship level at which characters send gifts (default Close, the level above Friends), and how many gifts each character may send one person in a calendar month (default 1).

## Classic characters

200 adults from public-domain classics (100 men, 100 women) join the original six. Each one is a single JSON file in `server/classics/characters/<id>.json` holding the full character sheet (background, personality, voice, boundaries) and the game content (opener, replies, prompts, date scenes, level lines). `server/classics/index.js` loads them all and merges them into `CHARACTERS`, `MORE`, `EXTRA`, `LEVELED`, `APPEARANCE` and the voice settings, so the engine treats them like the originals. `server/classics/SCHEMA.md` describes the format.

- Check the files: `node scripts/validate-classics.mjs`
- Make portraits: `node scripts/make-portraits.mjs <id> [<id> ...]` writes `public/people/<id>-1.jpg` to `-3.jpg` from each sheet's appearance and scenes. Until a character has photos, the app draws their avatar instead.
- Names on screen use each sheet's `callName` (for example "Lady Macbeth" or "Mr. Darcy") rather than the first word of the full name.

### Stage video messages

Each classic character has four short video message scripts in `server/classics/video-messages/<id>.json`, one per relationship stage: `friend`, `good_friend`, `dating` and `deep_in_love`. They unlock at the app levels Acquainted, Friends, Close and Inseparable. Each line is written to fit its stage but not any particular moment, so it can be sent whenever the match is at that stage. Each entry has the spoken `script`, a one-line `scene` for making the video from the character's portrait, and `estSeconds` (8 to 11). `CLASSICS.VIDEO_MESSAGES` loads them by character id. `server/classics/VIDEO_MESSAGES.md` is the writing brief.

- Check the library: `node scripts/validate-video-messages.mjs` (also runs in `npm test`)
- Rebuild its index: `node scripts/build-video-messages-index.mjs`
