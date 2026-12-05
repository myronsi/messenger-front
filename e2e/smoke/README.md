# Smoke tests

`npm run test:smoke` runs every spec in this folder with Playwright. It starts Vite on port 5173 against `E2E_API_URL`. See [API contract and backend testing](../../docs/api-contract.md) for the disposable backend that CI uses.

## E2EE (`go-e2ee.spec.ts`, `go-e2ee-verify.spec.ts`)

These tests are skipped unless `E2E_E2EE=1`. CI does not set it, because the CI backend (`scripts/backend-up.sh`, the pinned release) runs without E2EE settings. Run them by hand against the messenger-back development stack with E2EE on.

| Test | What it checks | Needs |
|---|---|---|
| History protection and key query | Two new users turn on history protection in Settings. Before they share a chat, neither sees the other's devices. After a direct chat, each sees exactly one device of the other: signed by the self-signing key, which is signed by the master key, and the same as the owner sees. Only the owner sees their user-signing key. | `E2E_E2EE=1` |
| Encrypted direct chat (milestone 2) | Both users turn on history protection. Anna sends one plain message, and the chat switches to encryption: both see the line "Messages below are end-to-end encrypted". Then, each read on the other side: Anna's text; Ben's reply, with Anna's text in its quote; Anna's edit, which replaces the text in Ben's bubble; Ben's edit of his reply. Anna deletes a message for both, and it disappears for Ben too. A plain `POST /chats/{id}/messages` answers `409 chat_encrypted`. For both users, `/chats/{id}/messages` contains none of the texts: only the message from before the switch has `content`, and the two live messages carry only `encrypted`. After both reload, everything is readable, with no "waiting for the key" or "can't be decrypted" text. The message from before the switch has no Edit. Needs messenger-back with contract alpha.70 or later. | `E2E_E2EE=1` |
| New own device (`go-e2ee-verify.spec.ts`) | Anna turns on history protection, then signs in a second time in a new browser. There, Settings offers "Verify with another device". The first device shows the request; after Accept both show the same seven emoji. After "They match" on both, both say the device is verified, and the second sign-in shows history protection as on, because it received the keys. Uses two of Anna's sessions, so `AUTH_MAX_SESSIONS` must be 2 or more. | `E2E_E2EE=1` |
| Session limit | With `AUTH_MAX_SESSIONS` sessions open, the next sign-in gets `409 session_limit_reached` and shows the dialog. Signing out one session there finishes the sign-in, and the account still has `AUTH_MAX_SESSIONS` sessions. | `E2E_E2EE=1` and `E2E_SESSION_LIMIT` equal to the backend's `AUTH_MAX_SESSIONS` |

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

### Against staging

The milestone 2 test also runs against staging, through `playwright.staging.config.ts`. That config uses the deployed app and blocks the service worker, so the run always loads the newest build:

```sh
E2E_API_URL=https://staging.messenger.viserix.com/api/v2 E2E_E2EE=1 npx playwright test -c playwright.staging.config.ts go-e2ee -g "switches to encryption"
```

- Each run creates two throwaway accounts, `smoke_e2ee_anna_*` and `smoke_e2ee_ben_*`. Their passwords and recovery keys exist only in the test run and are never printed. The prefix makes the accounts easy to find and delete later.
- The backend allows 20 registrations per IP and hour (`register_ip`). Every run uses two of them, so a `429` on `/auth/register` means the limit, not a bug.
