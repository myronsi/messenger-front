# Smoke tests

`npm run test:smoke` runs every spec in this folder with Playwright. It starts Vite on port 5173 against `E2E_API_URL`. See [API contract and backend testing](../../docs/api-contract.md) for the disposable backend that CI uses.

## E2EE (`go-e2ee.spec.ts`)

These tests are skipped unless `E2E_E2EE=1`. CI does not set it, because the CI backend (`scripts/backend-up.sh`, the pinned release) runs without E2EE settings. Run them by hand against the messenger-back development stack with E2EE on.

| Test | What it checks | Needs |
|---|---|---|
| History protection and key query | Two new users turn on history protection in Settings. Before they share a chat, neither sees the other's devices. After a direct chat, each sees exactly one device of the other: signed by the self-signing key, which is signed by the master key, and the same as the owner sees. Only the owner sees their user-signing key. | `E2E_E2EE=1` |
| Encrypted direct chat | Both users turn on history protection. Anna sends one plain message, and the chat switches to encryption (system line "Messages below are end-to-end encrypted"). Ben reads her next message, while `/chats/{id}/messages` holds only ciphertext and `content: null`. Ben replies, Anna reads it, Ben still reads the text after a reload, and Anna's edit reaches Ben. A message from before the switch has no Edit. Ben reports the edited message: the server accepts the report with the franked text of both encrypted messages. Needs messenger-back with contract alpha.71 or later. | `E2E_E2EE=1`; the backend needs `E2EE_FRANKING_KEY` |
| Session limit | With `AUTH_MAX_SESSIONS` sessions open, the next sign-in gets `409 session_limit_reached` and shows the dialog. Signing out one session there finishes the sign-in, and the account still has `AUTH_MAX_SESSIONS` sessions. | `E2E_E2EE=1` and `E2E_SESSION_LIMIT` equal to the backend's `AUTH_MAX_SESSIONS` |

1. Start the development stack in `messenger-back` with a compose override that turns E2EE on and lowers the session limit:

   ```yaml
   services:
     api:
       environment:
         E2EE_SERVER_NAME: messenger-dev
         AUTH_MAX_SESSIONS: "2"
         E2EE_FRANKING_KEY: local1:<32 random bytes, base64>
     worker:
       environment:
         E2EE_SERVER_NAME: messenger-dev
         AUTH_MAX_SESSIONS: "2"
         E2EE_FRANKING_KEY: local1:<32 random bytes, base64>
   ```

   ```sh
   docker compose -f compose.dev.yaml -f e2ee-smoke.override.yaml up --build --detach --wait
   ```

   `CORS_ORIGINS` in the backend `.env` must include `http://localhost:5173`.

2. Run the specs from this repository:

   ```sh
   E2E_API_URL=http://localhost:8080/api/v2 E2E_E2EE=1 E2E_SESSION_LIMIT=2 VITE_E2EE=true npx playwright test go-e2ee
   ```

   `E2E_E2EE_SERVER_NAME` defaults to `messenger-dev`; set it when the backend uses another `E2EE_SERVER_NAME`. The two tests that run without `E2E_SESSION_LIMIT` take about 40 s together.
