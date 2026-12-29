# Development log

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
| GitHub Actions | The [test run](https://github.com/TingsongD/ecomm_Heyyyy/actions/runs/52443312950) and [mobile run](https://github.com/TingsongD/ecomm_Heyyyy/actions/runs/52443312946) stopped before executing steps. Both cited account payments or a spending limit. |

### Before release

1. Clear the GitHub Actions account restriction and run the complete suite, including all characters, video scripts, WebSocket and HTTP/2 tests. Verify both production builds, Chrome smoke checks and native builds. Test notifications on configured devices.
2. Rehearse the [SQLite upgrade and rollback](../README.md#upgrading-an-existing-installation) with a backup. Coordinate the [client API update](CLIENT.md) across web and mobile. Reconcile historical codes with issuers before enabling real-value offers.
3. Verify the deployed service and push configuration using the [signing checklist](MOBILE.md#before-signing). Store signing and upload are separate manual actions.
