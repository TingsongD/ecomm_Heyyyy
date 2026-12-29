# Client API changes for PR #7

Use this guide when updating the web and Capacitor clients together. Older builds can fail onboarding, spending or deletion requests. Follow the [database upgrade steps](../README.md#upgrading-an-existing-installation) before rollout.

## Startup and consent

1. Restore the session before contacting the server. Browsers use the `wl_uid` cookie. The apps use a bearer token and verify that a replacement from `X-WL-Token` can be read back from storage before using it.
2. Call `GET /api/me` at startup. With no credentials this creates a visitor. Use `GET /api/profile` for refreshes. It requires a session and returns the same profile, wallet and rules without creating a visitor.
3. If `me.onboarded` is false, show the current terms and collect an explicit adult confirmation. Submit `POST /api/onboarding` with `name`, optional `interests`, `adult: true`, `termsVersion`, `aiOk`, `provider` and `aiEpoch`. Use the version, provider and epoch returned in `me`.
4. For `POST /api/settings`, send the selected boolean `aiOk` and the current `aiEpoch` and `provider`. Wait for each write before making another. Refresh the profile on a settings event, a conflict or a reconnect. Ignore responses older than the last applied consent version or wallet timestamp.

On native clients, await the Capacitor Preferences module and access its plugin inside the caller. Returning the plugin proxy from an async function can stall startup.

If `me.ageHold` is true or an API refusal includes `ageHold: true`, refresh the profile and show the hold screen. Keep the player ID, local support, status check and deletion controls accessible. Moderator clearance still requires fresh onboarding.

Only offer AI when `me.aiAvailable` is true. Recording also requires `me.aiOk` and `me.voiceAvailable`. A temporary outage leaves consent on file. A provider change invalidates it. Re-enabling AI starts a new context. Previous chat remains visible to the player.

On a **401**, offer to reconnect. If the player explicitly chooses a separate profile, send `POST /api/session/new` with `{"confirm":true}`. This does not recover the original account. To erase an account, send `DELETE /api/me` with the confirmed `playerId` in the JSON body. Wait for `{"ok":true}` before clearing local credentials.

## Chat and recovery

For each `POST /api/chat/:id/send`, capture the consent version when the player taps Send. Use `null` for scripted mode. Keep that value with the payload and its `requestId` across delays, other sends and retries. A stale or missing epoch keeps text and pictures scripted. Voice requires current permission.

- Use a unique 16–80 character ID containing letters, digits, underscores or hyphens. A lost response can be retried with the same ID and unchanged payload. A successful replay returns the original message and the current wallet. A deliberate repeat gets a fresh ID.
- A JSON error response ends that attempt, including **402**, **429**, **502** and **503**. Keep the receipt ID when the response is missing or ambiguous. Keep retryable voice data in memory. Capture the recorder MIME type at startup, before the browser can clear it.
- The [outbox](../src/outbox.js) stores a fingerprint for each unresolved attachment in session storage. To retry after navigation, reattach the same file and use the same caption.
- A pending reply can delay an ordinary send. Allow cancellation and prioritize urgent text. Stop automatic retries on rejection for insufficient energy. The local crisis support dialog works independently of the chat request.
- Return each `choiceId` exactly as received. A stale prompt or date scene returns **409**. Refresh the chat once and let the player choose again. Keep the last unanswered prompt visible through gifts and date follow-ups. Merge live messages newer than the fetched page. Use the date’s `art` key when supplied.
- Acknowledge a nonlegacy `ping` event with `POST /api/events/ack` and `{"token":"<event data>"}`. An unacknowledged stream stops suppressing push after 50 seconds. The legacy ping value `1` needs no reply.

## Spending and saved codes

Use the amounts displayed to the player, including zero. If a quote changes, refresh the profile and affected chat and ask for confirmation before submitting again.

| POST route | JSON fields |
| --- | --- |
| `/api/energy/refill` | `cost` from `rules.refillCost` |
| `/api/messages/:id/unlock` | `cost` from `message.meta.cost ?? rules.unlockCost` |
| `/api/chat/:id/rekindle` | `cost` from `rules.rekindleCost` |
| `/api/date/:id/start` | `idx`, current `completed` count, `energy` from `rules.dateEnergy` and `cost` from the selected date's gems. Replays use zero gems. |
| `/api/date/:id/start` for an active date | `{"resume":true}` resumes without a second date charge. |
| `/api/date/:id/choose` | `choiceId` from the current scene |

Use `GET /api/gifts` for **Settings → Saved gifts**. Starting over clears chats but preserves the wallet and issued codes. The committed offer card is the source of the code and its terms. Show only `redeemBy` (YYYY-MM-DD) as the last day to use a code. `expiresAt` is the distribution cutoff.

See [server regression tests](../server/safeguards.test.js) and [client retry and credential tests](../src/outbox.test.js) for executable examples.
