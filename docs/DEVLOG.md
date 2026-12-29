# Development log

## 2026-12-29 · Mobile startup and follow-up review

The review covered [the PR #7 merge](https://github.com/TingsongD/ecomm_Heyyyy/commit/0f9ebc201ec04d13cc94140e02ee25010701f11f). Both phone launch checks failed there. Awaiting the Capacitor storage proxy could leave startup waiting indefinitely. The client now imports the module and calls the plugin directly. A proxy regression test exercises sign-in, recovery and deletion.

- Chat preserves browser recording formats, unanswered choices and messages received during a refresh. Explicit send refusals leave the outbox. Classic dates select illustrations from the title and opening scene.
- Expanded scripted crisis detection, made all four support previews neutral and added a persistent age hold. A provider outage preserves previous consent. A change of provider still requires a fresh choice.
- Gift cards require 24 hours of account age and a 24-hour network limit. The admin view separates distribution and redemption dates, respects the minimum relationship level, retains the original sender after reset and supports player lookup and paging. Ordinary agreement no longer counts as a request for a deal.
- The container runs as `node`. The [upgrade guide](../README.md#upgrading-an-existing-installation) covers existing volumes, and the proxy guidance covers Google’s forwarding chain. Signed release runs have a separate concurrency group.
- Added heartbeat acknowledgements and retired timed-out Apple connections. The original reports of signal loss and live APNs stalls still need device verification.

### Verification before push

113 selected Node 26 tests passed using Express, SQLite and an in-memory transport with a subset of classics, placeholder portraits and simulated services. The upgrade rehearsal passed on a temporary database. React with jsdom exercised receipt recovery, a queued message across a permission change, a refusal at zero energy, support and the age hold. GitHub runs the complete suite and native launch checks on push. Deployment, signing and store upload remain on hold.

## 2026-12-28 · Player safeguards and mobile release checks

[PR #7](https://github.com/TingsongD/ecomm_Heyyyy/pull/7) · [Initial review snapshot](https://github.com/TingsongD/ecomm_Heyyyy/commit/ac969f653b9b45a801510e7805acb7828a3e777c) · [Follow-up fixes](https://github.com/TingsongD/ecomm_Heyyyy/commit/711aee5c5baa336469fc24f691f64d0dac77cd51)

### What changed

- Separated player IDs from sign-in credentials. Existing players reconfirm their age, accept the current terms and make a fresh AI choice. The server records the approved provider. Queued sends and delayed media retain the consent version from the original send.
- Added offline crisis guidance, free scripted support turns and a way for moderators to inspect the attachment on an open report. Updated the [privacy notice](../public/privacy.html) and [terms](../public/terms.html) with the operator, contact, hosting provider and effective date.
- Made refills atomic and tied purchases to displayed costs. Each unresolved send retains its own receipt ID. Failed reply writes retry before an energy refund. Interrupted speech can fall back to text and an interrupted picture can be skipped to avoid a second paid request.
- Bound choices to individual prompts and scenes. Support and repeated messages no longer advance milestones. First-date follow-ups survive concurrent replies and restarts.
- Reserved historical gift cards and codes of uncertain origin. A grant checks the original trigger, offer revision and availability at delivery. Players can recover issued codes under **Settings → Saved gifts** after starting over.
- Added Android Firebase package checks. The signed-build workflow now checks the approved API origin, service response and local notices.

### Verification at the code revision

| Check | Result |
| --- | --- |
| Selected Node 26 tests | 99 passed. Tested Express and SQLite through an in-memory HTTP transport with a subset of characters, placeholder portraits and simulated provider responses. |
| Upgrade from [the previous main revision](https://github.com/TingsongD/ecomm_Heyyyy/commit/b9479a11c865ac2f85f12f3f175ab5677721b726) | Passed on a temporary database. Verified ten player references, wallet balances, credential rotation, historical codes, prompt migration, restart, foreign keys and database integrity. |
| React with jsdom | Passed onboarding, lost-receipt recovery, queued consent, urgent text after an energy rejection and wallet refresh. Used cached React 18, simulated events and a stub native bridge. |
| Build preparation | Parsed JSX and workflow YAML, syntax-checked the web smoke script and bundled client code with external packages and CSS. |
| GitHub Actions | After the initial account restriction cleared, the merge ran 105 tests on each of Node 22 and 24. Web builds, browser checks, Android builds and the iOS simulator build passed. Both native launch checks failed. |

### Before release

1. Verify both native launches, actual recordings and notifications on configured devices.
2. Rehearse the [SQLite upgrade and rollback](../README.md#upgrading-an-existing-installation) with a backup. Coordinate the [client API update](CLIENT.md) across web and mobile. Reconcile historical codes with issuers before enabling real-value offers.
3. Verify the deployed service and push configuration using the [signing checklist](MOBILE.md#before-signing). Store signing and upload are separate manual actions.
