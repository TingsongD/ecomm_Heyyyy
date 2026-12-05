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

Replies are scripted per character by default. Set `OPENAI_API_KEY` (and optionally `OPENAI_BASE_URL`, `OPENAI_MODEL`) to generate them with an OpenAI-compatible model instead.
