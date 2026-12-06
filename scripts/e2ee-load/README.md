# E2EE load harness (milestone 4, T2)

Measures what one sender's app does after a member leaves an encrypted group of 1,000 (the H4 pass mark of
milestone 4). It runs the app's own crypto code in Node: `createCryptoRuntime`, `protectHistory`,
`trackGroupMembers`, `encryptText` and `decryptEnvelopes` on the real `OlmMachine`, with an in-memory store
instead of IndexedDB.

## What a run does

1. Signs in as the senders of the seed (`loadtest/seed -e2ee-group` in the backend) and sets each one up like the
   app does (cross-signing, backup, secret storage, with a recovery key that stays in memory).
2. Each sender tracks the group's members and sends one message: the first share, with one-time key claims.
3. The first sender (the owner) removes one member (by default the highest member id that is not a sender).
4. The senders send one message each, `E2EE_LOAD_SPREAD_MS` apart (10 senders within a minute by default). The
   next sender is the recipient of each message and records how long it takes to decrypt it.
5. Signs every sender out.

For each send it records the devices shared to (one Olm encryption each), the to-device requests and bytes, the
claims, the time from send to the server's answer and the part of it spent in the crypto code, every request's
time, and whether the sender started a new session after the leave. The report goes to the console and to
`scripts/e2ee-load/out/<label>-<time>.md` and `.json` (git-ignored). It holds usernames, user ids and numbers only.

Not measured here: the server's own request times, inbox rows and drops, steal and CPU credits (read them on the
host), and a phone.

## Running

```sh
E2EE_LOAD_API=https://staging.messenger.viserix.com/api/v2 \
E2EE_LOAD_SEED=<the seed's -out file> \
LOADTEST_PASSWORD_FILE=<file with the seed's LOADTEST_PASSWORD> \
E2EE_LOAD_LABEL=run1 \
npm run e2ee:load
```

| Variable | Meaning |
|---|---|
| `E2EE_LOAD_API` | API base URL. Only `localhost`, `127.0.0.1` or an `https` host with a `staging` label; anything else is refused. |
| `E2EE_LOAD_SEED` | The JSON file `loadtest/seed -e2ee-group … -out` wrote: the group id and the senders. |
| `LOADTEST_PASSWORD_FILE` or `LOADTEST_PASSWORD` | The senders' password, the seed's `LOADTEST_PASSWORD`. Keep it in a file outside the repository; it is never printed. |
| `E2EE_LOAD_SENDERS` | How many of the seed's senders take part (default: all, at least 2). |
| `E2EE_LOAD_REMOVE` | The member id to remove (default: the highest id that is not a sender). The removed member is banned from the group. |
| `E2EE_LOAD_SPREAD_MS` | Time between the senders' messages after the leave (default 6000). |
| `E2EE_LOAD_DECRYPT_LIMIT_MS` | How long a recipient tries to decrypt before it counts as not decrypted (default 30000). |
| `E2EE_LOAD_HTTP` | `2` (default for an `https` API): each sender talks HTTP/2 over one connection, as a browser does with staging, so parallel requests share one connection. `1.1` (default for a local `http` stack): Node's `fetch`, one connection per request in flight. |
| `E2EE_LOAD_GZIP` | `1` sends to-device bodies gzip-compressed like the app on its own origin (`Content-Encoding: gzip`); after a `415` the run sends them plain. KB sent then counts the compressed bytes. |
| `E2EE_LOAD_LABEL`, `E2EE_LOAD_OUT` | Name and folder of the report (default `run`, `scripts/e2ee-load/out`). |

Every run signs the senders in again, so they get new devices. The first run creates their cross-signing keys and
backup; later runs replace them, confirming with the same password (`/e2ee/reauth`).
