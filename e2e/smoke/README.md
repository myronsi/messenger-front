# Smoke tests

`npm run test:smoke` runs every spec in this folder with Playwright. It starts Vite on port 5173 against `E2E_API_URL`. That Vite runs with end-to-end encryption off unless `VITE_E2EE=true` is set, because the CI backend has no E2EE (sign-up would otherwise make a device key and try to set up history protection). See [API contract and backend testing](../../docs/api-contract.md) for the disposable backend that CI uses.

## E2EE (`go-e2ee.spec.ts`, `go-e2ee-verify.spec.ts`, `go-e2ee-media.spec.ts`, `go-e2ee-report.spec.ts`, `go-e2ee-groups.spec.ts`, `go-e2ee-reactions.spec.ts`, `go-e2ee-history-clear.spec.ts`)

These tests are skipped unless `E2E_E2EE=1`. The normal `smoke` job in `ci.yml` does not set it, because its backend runs without E2EE settings. The workflow `e2ee-smoke.yml` runs every `go-e2ee*` spec, with all the feature flags below: nightly at 03:30 UTC and on pull requests that change it, against `go-master`, and on demand from Actions → E2EE smoke → Run workflow (the pinned backend unless a tag is given). Each spec file runs in its own job with its own backend, because the backend allows only 20 sign-ups per IP and hour. Each backend gets `E2EE_SERVER_NAME=messenger-ci`, a franking key generated for that run and `AUTH_MAX_SESSIONS=2`. The check `e2ee-smoke` fails when a test fails or is skipped. It is not a required check. Run them by hand against the messenger-back development stack with E2EE on. Since backend 1.52.0 (B11) a direct chat between two people who both have history protection starts encrypted, without a switch line; since front #364 (U2) it shows the start notice "Messages in this chat are end-to-end encrypted. Only people in this chat can read them." at the top instead. Since front #356 (S1), sign-up in a build with `VITE_E2EE=true` turns history protection on, so `turnOnHistoryProtection` only waits for "History protected" for those accounts. A switched chat below (`switchedChat` in `e2ee.ts`) needs a Ben without history protection: `signedUpWithoutProtection` registers him through the API, like an account from before sign-up setup, signs him in with his password and closes the "Protect your messages" prompt with **Later** (since front #365, U1, that prompt opens on every app load of such an account). He turns history protection on only after Anna's first plain message; `newEncryptedChat` checks the B11 path.

| Test | What it checks | Needs |
|---|---|---|
| History protection and key query | Two new users turn on history protection in Settings. Before they share a chat, neither sees the other's devices. After a direct chat, each sees exactly one device of the other: signed by the self-signing key, which is signed by the master key, and the same as the owner sees. Only the owner sees their user-signing key. | `E2E_E2EE=1` |
| Encrypted direct chat (milestone 2) | Anna turns on history protection and sends Ben one plain message; Ben has no setup yet, so the chat starts plain. Ben then turns on history protection, and the chat switches to encryption: both see the line "Messages above this line are not end-to-end encrypted.". Then, each read on the other side: Anna's text; Ben's reply, with Anna's text in its quote; Anna's edit, which replaces the text in Ben's bubble; Ben's edit of his reply. Anna deletes a message for both, and it disappears for Ben too. A plain `POST /chats/{id}/messages` answers `409 chat_encrypted`. For both users, `/chats/{id}/messages` contains none of the texts: only the message from before the switch has `content`, and the two live messages carry only `encrypted`. After both reload, everything is readable, with no "waiting for the key" or "can't be decrypted" text. The message from before the switch has no Edit. Needs messenger-back with contract alpha.70 or later. | `E2E_E2EE=1` |
| New own device reads history (`go-e2ee-verify.spec.ts`) | Anna and Ben share an encrypted direct chat (as in milestone 2), and Anna sends a message. Anna then signs in a second time in a new browser with her password. The new sign-in asks her other devices on its own and says "On your other device, tap Approve.". The first device asks "Is this you signing in?"; after Approve it shows a QR code, and the second sign-in, a desktop here, shows its own code first (a phone would open its scanner) and then picks "Use emoji instead". Both show the same seven emoji. After "They match" on both, both say the device is verified, history protection shows as on, and the second sign-in reads Anna's earlier message without the recovery key. Uses two of Anna's sessions, so `AUTH_MAX_SESSIONS` must be 2 or more. | `E2E_E2EE=1` |
| QR sign-in gets no keys | As above, but the second device signs in with a QR code that Anna's first device approves. The approval starts no verification on the first device, and the second device cannot read the earlier message. After an emoji comparison that ends with "They don't match", both devices say nothing was verified, Settings still says "Set up on another device", and after a reload the message is still unreadable. | `E2E_E2EE=1` |
| Contact verification and changed keys | In an encrypted direct chat, Anna opens Ben's profile and picks "Verify". Ben accepts, both see the same emoji and confirm, and Ben's profile shows "Verified". Ben then signs in on a new browser, picks "Try another way" in the automatic request to his other device, and sets up history protection again there, which gives him new keys. Anna's chat shows "…Sending is paused until you accept the change or verify again." with OK and "Verify again". A message Anna sends then does not reach Ben's new device. After OK the warning goes away, and Anna's next message reaches Ben's new device. Uses two of Ben's sessions. The changed-keys half is its own test, marked as an expected failure (`test.fail`): since back #345 (L136) setting up again needs two-factor or a recovery key set at least 24 hours ago, which a new smoke account cannot have, so the check stays green while it fails and turns red once it passes again. | `E2E_E2EE=1` |
| Franked report (`go-e2ee-report.spec.ts`) | In a switched direct chat, Anna sends three texts. Ben reports the middle one as spam. The report answers 2xx and shows "Report sent. Thank you.". Its `franked` list holds exactly the three texts as Ben decrypted them, the reported one under its message id. The same report with the reported text changed answers `422`. Needs messenger-back v1.49.0 or later (contract alpha.72). | `E2E_E2EE=1` |
| Encrypted group (`go-e2ee-groups.spec.ts`, milestone 4) | Anna, Ben and Cara turn on history protection. Anna creates a group in the dialog with the pre-selected type "Encrypted (up to 500)" and picks Ben and Cara. The group has `encrypted_since`. Anna and Cara each send a text that the other two read; the server keeps only envelopes (`content: null`, no text in `/chats/{id}/messages`). Cara leaves; Anna and Ben keep chatting and read each other, Cara is no longer in `member-ids` and cannot load the messages. Skipped on a contract before alpha.74 (backend v1.50.0). | `E2E_E2EE=1` |
| Session limit | With `AUTH_MAX_SESSIONS` sessions open, the next sign-in gets `409 session_limit_reached` and shows the dialog. Signing out one session there finishes the sign-in, and the account still has `AUTH_MAX_SESSIONS` sessions. | `E2E_E2EE=1` and `E2E_SESSION_LIMIT` equal to the backend's `AUTH_MAX_SESSIONS` |
| Encrypted file (milestone 3) | In a switched direct chat (as in milestone 2), Anna sends a text file with a caption. Ben sees the file name and the caption, downloads it, and gets the same name and the same bytes. `/chats/{id}/messages` contains neither the name, the caption nor the file text: the message has `content: null` and an envelope, and its attachment is `encrypted: true`, with an empty `filename`, `application/octet-stream` and no thumbnail or display copy. The stored file is ciphertext, without the file text. A plain upload sent as a `file` message answers `409 chat_encrypted`. After both reload, the file is still readable, and Ben's second download has the same bytes. Runs only with `E2E_E2EE_FILES=1`: set it once the tested front has F6a. With the flag set, a missing attach button fails the test instead of skipping it. Skipped on a contract before alpha.72. | `E2E_E2EE=1`, `E2E_E2EE_FILES=1` |
| Encrypted photo and album (milestone 3) | Anna sends one PNG with a caption and then an album of three. Ben sees the photo and the three album images decoded; so do both again after a reload. The album has three files and one encrypted thumbnail part per photo. The server copies are `encrypted: true`, `kind: image`, with no name, dimensions or preview, and the stored bytes do not start like a PNG, JPEG, WebP or GIF. Runs only with `E2E_E2EE_PHOTOS=1` (F6b). Skipped on a contract before alpha.72. The plain-upload `409` is checked only in the file test. | `E2E_E2EE=1`, `E2E_E2EE_PHOTOS=1` |
| Forward between encrypted chats (`go-e2ee-forward.spec.ts`, F13) | Anna has encrypted direct chats with Ben (switched) and with Cleo (new, so encrypted from the start). She sends a photo with a caption to Ben and forwards it to Cleo from the message menu. The forward makes no `POST /attachments`. Cleo sees the photo decoded, with the caption and "Forwarded from". The server copy is an envelope with `content: null`, `forwarded_from` names the original message, and it links the same encrypted file as the original. Runs only with `E2E_E2EE_FORWARDS=1`. | `E2E_E2EE=1`, `E2E_E2EE_FORWARDS=1` |
| Franked photo report (`go-e2ee-report.spec.ts`) | Anna sends a photo with a caption in a switched chat, and Ben reports it as spam. The report answers 2xx and shows "Report sent. Thank you.". The photo's `franked` entry has no `text` but the whole decrypted `content` (`m.image`, the caption, the file with its key), without `franking_key`. The same report with one character of the file key changed answers `422`. Needs messenger-back v1.50.0 or later (B5). | `E2E_E2EE=1`, `E2E_E2EE_PHOTOS=1` |
| Old history clear (`go-e2ee-history-clear.spec.ts`, milestone 6) | Anna turns on history protection and sends Ben a plain message; Ben has no setup yet, so it stays plain. Ben then turns on history protection, the chat switches, and both see "Messages above this line are not end-to-end encrypted." Anna clicks **Delete older messages** in the line and picks **Delete for everyone**; after the undo countdown `POST /chats/{id}/clear` with `up_to: encryption` answers 2xx. Without a reload, both lines change to the start notice "Messages in this chat are end-to-end encrypted. Only people in this chat can read them." and the plain message is gone; after Ben reloads, it stays gone. Needs messenger-back with B12 (contract alpha.78). | `E2E_E2EE=1` |
| Encrypted reactions (`go-e2ee-reactions.spec.ts`) | Both users turn on history protection first, so the new direct chat starts encrypted (B11, backend 1.52.0): the start notice at the top and no switch line, `encrypted_since` set, and the first message stored only as an envelope. Then, Anna reacts 👍 to her message from the reaction menu, and Ben sees it. Ben reacts 👍 too, and both see the count 2. The message in `/chats/{id}/messages` has two `encrypted_reactions`, `reaction_total: 2`, no plain reactions, and the emoji appears nowhere in the history. After a reload Anna still sees 2. When Anna removes hers, Ben sees only his own 👍. Needs messenger-back v1.50.0 or later (B9, contract alpha.75). | `E2E_E2EE=1` |
| Sealed quiz (`go-e2ee-polls.spec.ts`, milestone 5) | In a switched direct chat, Anna creates a quiz with two options, the second correct, and an explanation. `/chats/{id}/messages` holds the poll only as an envelope with `sealed_poll` (`quiz: true`, anonymous) and no plain `poll`, and none of the question, options or explanation. Ben sees the question but not the explanation, picks the wrong option, and then sees it marked wrong, the other one correct, the explanation, and no more choices. Anna sees "1 vote". Skipped on a contract before alpha.76. The criteria ask for a quiz in an encrypted group; that needs encrypted groups in the front (F9). | `E2E_E2EE=1` |
| Encrypted voice message (milestone 3) | Anna holds the record button in a switched direct chat for about 2.5 s (fake microphone). The server keeps one `voice` message with `content: null`, an envelope and an `encrypted: true` attachment of kind `voice`, with no name and `application/octet-stream`; the stored bytes do not start like WebM, Ogg or WAV. After a reload, Ben and then Anna see the voice message decrypted and play it. Runs only with `E2E_E2EE_VOICE=1` (F7). Skipped on a contract before alpha.72. | `E2E_E2EE=1`, `E2E_E2EE_VOICE=1` |

1. Start the development stack in `messenger-back` with a compose override that turns E2EE on and lowers the session limit:

   ```yaml
   services:
     api:
       environment:
         E2EE_SERVER_NAME: messenger-dev
         AUTH_MAX_SESSIONS: "2"
     worker:
       environment:
         E2EE_SERVER_NAME: messenger-dev
         AUTH_MAX_SESSIONS: "2"
   ```

   ```sh
   docker compose -f compose.dev.yaml -f e2ee-smoke.override.yaml up --build --detach --wait
   ```

   `CORS_ORIGINS` in the backend `.env` must include `http://localhost:5173`.

2. Run the specs from this repository:

   ```sh
   E2E_API_URL=http://localhost:8080/api/v2 E2E_E2EE=1 E2E_SESSION_LIMIT=2 VITE_E2EE=true npx playwright test go-e2ee
   ```

   `E2E_E2EE_SERVER_NAME` defaults to `messenger-dev`; set it when the backend uses another `E2EE_SERVER_NAME`. The two tests that run without `E2E_SESSION_LIMIT` take about 50 s together.

3. When you are done, start the stack again without the override, so E2EE and the session limit are back to the development defaults:

   ```sh
   docker compose -f compose.dev.yaml up --detach --wait
   ```

Every test deletes the accounts it signed up when it ends, also when it fails, times out or a page crashes: the `throwaways` fixture in `throwaways.ts` records each account before it signs up and deletes it afterwards, through the open page or, if that is gone, by signing in with `/auth/login` and calling `DELETE /me`. Their sessions, keys and messages go with them. It also closes every browser context the test opened.

### Against staging

The milestone 2, verification and milestone 3 tests also run against staging, through `playwright.staging.config.ts`. That config uses the deployed app and blocks the service worker, so the run always loads the newest build. The deployed front must be a build with `VITE_E2EE=true`, and the staging backend must run with `E2EE_SERVER_NAME` set; otherwise sign-up makes no device keys and every test fails at history protection:

```sh
E2E_API_URL=https://staging.messenger.viserix.com/api/v2 E2E_E2EE=1 npx playwright test -c playwright.staging.config.ts go-e2ee -g "switches to encryption"
```

The milestone 3 media tests run with `E2E_E2EE_FILES=1` (and `E2E_E2EE_PHOTOS=1` once F6b is deployed, `E2E_E2EE_VOICE=1` once F7 is deployed) and `go-e2ee-media` instead of `go-e2ee -g …`. The verification tests run as `go-e2ee-verify`. Count the passed tests in the report: a skipped test proves nothing.

- Each test creates throwaway accounts such as `smoke_e2ee_anna_*` and `smoke_e2ee_ben_*` and deletes them when it ends. Their passwords and recovery keys exist only in the test run and are never printed. A run that is killed (a cancelled job, a closed terminal) leaves its accounts; the sweep below deletes them.
- The backend allows 20 registrations per IP and hour (`register_ip`). Every run uses two of them, so a `429` on `/auth/register` means the limit, not a bug.

### Sweep leftover accounts

`smoke-sweep.spec.ts` deletes the `smoke_e2ee_*` accounts that are more than two hours old, so a run still in progress keeps its own. The creation time is in the name. For each account it signs in with the smoke password (signing one session out when the session limit is reached) and calls `DELETE /me`. It registers one account of its own to search with and deletes that one too. It stops early when the backend answers `429`; run it again later. It is skipped unless `E2E_SWEEP=1`, so the normal smoke runs never delete anything.

```sh
E2E_API_URL=https://staging.messenger.viserix.com/api/v2 E2E_SWEEP=1 npx playwright test -c playwright.staging.config.ts smoke-sweep
```

The `swept` annotation in the report says how many accounts it found and deleted. Against the development stack, use `E2E_API_URL=http://localhost:8080/api/v2` and the default config.
