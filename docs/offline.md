# Offline message database

Every message, photo, video and voice message the app loads stays on the device, encrypted, so chats can be read, scrolled and searched without a connection.

## Where the data lives

- One IndexedDB database per session: `messenger-offline-<hash of the session scope>`. Logging out, a remote sign-out or an account switch deletes it (`src/shared/offline/offlineSession.ts`).
- Stores: `messages` (key `[chatId, padded id]`, plus a `tokens` index for search), `chats` (when a chat was last opened), `media` (attachment files by URL, with the expiry the server allowed) and `meta` (keys and the sync cursor).
- Every message and file is encrypted with AES-GCM. The app derives two keys (HKDF) from one 32-byte key: one for the data, one HMAC key for search words. Both are kept as non-extractable `CryptoKey`s in the `meta` store, so the app starts instantly and works without a connection, while the raw key never stays on the device.
- Where the 32-byte key comes from (`openOfflineKeys` in `src/shared/offline/offlineKeys.ts`):
  - **End-to-end encryption on (L22, decision R3):** the device makes it: 32 random bytes from `crypto.getRandomValues` (`createDeviceOfflineKeys` in `cipher.ts`), wiped right after the two keys are derived. It is never sent to the server, and it is not derived from the end-to-end crypto store key: the two stores are independent, so resetting the crypto store does not lose the offline data and the reverse. The keys sit next to the data they protect, so they protect the files on disk read outside the app, not against code running in the app or a person using the unlocked browser profile.
  - **End-to-end encryption off:** the server sends it once per session (`POST /me/storage-key`).
  - Switching between the two makes a new key and empties the database, because the old records cannot be read with it.
- Search words are stored only as HMAC hashes of their prefixes (2 to 10 characters), never as text. Encrypted messages also store hashes of 3-letter pieces (see "Encrypted chats").

## How data gets in

- `getMessageHistory` (`src/entities/message/api/messageApi.ts`) stores every page it loads, and the open chat is written again a moment after it changes (`useHistorySnapshotSync`).
- Media that `mediaCache` downloads is stored with the lifetime from `Cache-Control`. Videos and music that stream through a playback URL are downloaded once more in the background (`keepOfflineCopy`).
- The recent chats are prefetched after start (`usePrefetchRecentChats`).

## How it stays correct

- `GET /sync/changes` returns what changed since a cursor: edits and reactions (as the message's current state), deletions for everyone or only for me, pins, cleared histories and chats deleted for me. The app applies them on start, after every reconnect, and a moment after realtime events of any chat (`src/shared/offline/offlineSync.ts`). An old cursor answers `reset_required`, and the app drops what it stored.
- New messages are not in that log; they arrive with the next page load of the chat.
- Chats that are missing from the chat list (left, removed, deleted) are dropped (`usePruneOfflineChats`).
- Deletions and cleared histories in the open chat are mirrored at once (`offlineMirror.ts`).

## Without a connection

- When the server cannot be reached (network error, 502, 503 or 504), history pages and the in-chat search are answered from the database.
- The search in the chat list (all chats, media, links, files) shows device results first and adds server results when they arrive. Without the server it shows only device results with an "On this device" note.
- Recent searches are stored encrypted in the `meta` store (`sealed`); "Clear offline data" removes them too.
- History pages load with a remembered session even before a new access token exists.

## Encrypted chats

The server cannot search end-to-end encrypted messages, so the device does it.

- **Decrypted text is indexed.** When a message is decrypted (`src/shared/lib/encryptedText.ts`, `onDecryptedText`), its record is written again with the text as `decrypted_text` inside the sealed record (AES-GCM, like every record) and with its search hashes (`indexText` in `offlineDb.ts`). A page stored before its messages are decrypted starts the decryption; a message whose key is missing stays unindexed and is read again when keys arrive. A record stored again keeps its text while the envelope is the same; an edit (new envelope) drops it until the new text is decrypted, and a deletion drops it.
- **3-letter pieces.** Besides the prefixes, every 3-character piece of each word with 4 or more characters is stored once per message as an HMAC with the search key over `g:` + piece, cut to 8 bytes. Messages that contain a link also carry an HMAC over `k:link`, which the links panel uses. Messages of plain chats, and plain messages from before a chat was switched, keep the prefix index only.
- **Search inside words.** For a query word of 3 or more characters the candidates are the prefix hits plus the messages that carry all of the word's pieces. Each candidate is checked on its decrypted text: the word starts with, or for encrypted messages contains, the query word. "meister" finds "Weltmeisterschaft"; candidates whose pieces match but whose text does not are dropped.
- **In-chat search** of an encrypted chat always answers from this database, online too, with the "On this device" note. "Search older messages" loads the rest of the chat's history page by page (100 messages) from the oldest stored message, decrypts each page and stores it, so it is indexed. It shows the count, can be cancelled, and resumes where it stopped (the place is kept sealed in `meta`, and starts over when the chat's stored history changed). It stops with a note at 95 % of the storage limit.
- **Global search** shows device results for encrypted chats next to server results for the rest.
- **Links panel** adds the links found in decrypted texts on the device to the server's list.

### Index size (decision S2)

`node scripts/measure-offline-index.mjs [count]` stores synthetic English, German and Russian messages (46 characters on average) with and without pieces and prints the size. The index size counts each hash twice (record and IndexedDB index) plus the key of the message per index entry.

| 50,000 messages | Hashes | Index | Records |
|---|---|---|---|
| Prefixes only | 1,413,096 | 117.2 MB | 17.8 MB |
| Prefixes and pieces | 2,488,875 | 190.1 MB | 20.5 MB |

Ratio 1.62, under the pass mark of 2 (S2), so pieces cover every message, not only the newest 10,000 per chat.

## Storage limit

Settings > Data and storage shows the space used and sets the limit: 100 MB, 500 MB (default), 2 GB or no limit, per device. Above the limit, the least recently used media go first, then the chats that were opened longest ago. "Clear offline data" empties the database of this session.

## Stores without encryption

Two small IndexedDB stores are not encrypted. They hold no decrypted text of end-to-end encrypted chats: no message text, captions, file names, franking keys or reaction emoji (`src/app/plainStores.test.ts` decrypts a message, then reads both stores).

- `messenger-chat-snapshots`: the direct and group chat lists exactly as the server sent them (`rememberChatSnapshot` stores the response, never a later patched cache entry). An encrypted last message is stored as its envelope; its preview is decrypted in memory only. History snapshots of older versions are deleted at start (`dropHistorySnapshots`).
- `messenger-query-cache`: only the account, security, privacy and user endpoints in `src/app/cachedQueries.ts`. No message, chat, reaction, poll or search endpoint is listed, and the test fails if one is added.

Anything that holds decrypted content belongs in the offline database above, never in these two stores.

## Not covered yet

- Opening a direct chat by link (`/dm/@name`) needs the network to resolve the name; opening it from the chat list works offline.
