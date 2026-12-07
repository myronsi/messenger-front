# Contents of encrypted chats

What the app sends and shows for reactions, stickers, locations, contacts, pins and previews once a chat is end-to-end encrypted (F12). Text, files, photos and voice messages are covered by the E2EE milestones before it. Encrypted direct chats and encrypted groups behave the same way.

## What goes inside the envelope

| Kind | Plaintext content (`msgtype`) | What the server sees |
| --- | --- | --- |
| Reaction | `io.messenger.reaction` `{ emoji, body }` | WS `reaction_add` with `encrypted` and `franking_commitment`; the ack returns `reaction_id`. Removal is `reaction_remove` with that `reaction_id`. |
| Sticker | `io.messenger.sticker` `{ sticker_id, body: emoji }` | `POST /chats/{id}/messages` with `type: 'sticker'`, the envelope and the cleartext `sticker_id`, which the server checks. No attachment. |
| Location | `m.location` `{ lat, lon, accuracy_m, title, geo_uri, body }` | `type: 'text'` plus the envelope. No coordinates or title. |
| Contact | `io.messenger.contact` `{ user_id, body: '👤' }` | `type: 'text'` plus the envelope. No user id. |

Every kind except `m.text` commits `canonicalJson(content)` for franking, so a reported reaction, sticker, location or contact can be checked like a text. Polls are not offered in encrypted chats (`noPolls`), because the server needs to see their options.

The receiving side checks every value before it shows it (`src/entities/message/model/sealedContent.ts`): latitude and longitude in range, a title of at most 100 characters, a contact id of digits, a reaction emoji of at most 64 characters. An envelope that holds a reaction is never shown as a message, and a message envelope is never counted as a reaction.

## Reactions

- `src/entities/message/model/encryptedReactions.ts` decrypts `encrypted_reactions` and merges them with plain reactions from before the switch. Reactions of one user with the same emoji count once and keep all their `reaction_ids`, so removing one sends one `reaction_remove` per id.
- Each envelope is bound to `${messageId}/reaction/${reactionId}`, so a reaction cannot be replayed onto another message.
- One user can have at most 20 reactions on a message. The app refuses the 21st with "You can add up to 20 reactions" and sends nothing; removing one still works.
- History carries at most 50 reactions per message plus `reaction_total`. Opening the reaction details loads the rest from `GET /chats/{chat_id}/messages/{message_id}/reactions` in pages of 100.
- Sealing happens in `useEncryptingSocket` (`src/features/chat-core/model/encryptedSend.ts`): every plain `reaction_add` the UI sends through the chat socket is sealed before it leaves. If it cannot be sealed, nothing is sent and "Couldn't encrypt this message. Try again." appears.
- Reactions never trigger a push.

## Stickers, locations and contacts

- A sticker shows like any sticker; the image comes from the sticker pack by `sticker_id`.
- A location is drawn from map tiles (`/maps/tiles/{z}/{x}/{y}`, zoom 16, `LocationTiles.tsx`). It never asks `/maps/static`, which would tell the server the coordinates together with the chat.
- A contact loads the user by `GET /users/{user_id}`, so it shows what the recipient may see of that user. A 404 shows "This account is no longer available".
- Chat list, pins, reply quotes and notifications label these kinds as "📍 title", "👤 Contact" and "🐱 Sticker".

## Reply quotes (L15, L77)

`ReplyPreview.encrypted` is deprecated, and the app ignores it. A quote of an encrypted message (`sealed_reply`) shows "Encrypted message" first. The app then loads the quoted message by its id, from the device database or with `fetchHistoryPage({ chatId, limit: 3, aroundId })`, decrypts it and shows its text (`src/entities/message/model/quotedMessage.ts`).

## Chat list (L78)

When the last message's envelope is larger than 3 KiB, the server sends `encrypted: null` and `encrypted_truncated: true`. The chat list then shows the text if this device already decrypted that message, and otherwise "Encrypted message".

## Decrypted text after a refresh (L21, U3)

Quotes and reactions are kept only in memory. Decrypted message results (text, content, header, the confirmed flag and the franking key) are also kept on the device, so a refresh shows them on the first paint instead of "Encrypted message" until the crypto worker is ready (`src/shared/lib/decryptedCache.ts`, decision 7 Dec).

- **At rest.** One IndexedDB database, `messenger-decrypted-texts`. Each result is sealed with AES-GCM under a non-extractable WebCrypto key made for this device and session; the additional data is the session scope and the message place (`chatId|messageId`), so a record cannot be moved to another message or session.
- **Matching.** A record is used only for the same message id and the same envelope (sender, session id and ciphertext, compared exactly). Another envelope at that place (an edit) drops the record. When the crypto worker is ready, every result shown from the cache is decrypted again in the background and replaced if it differs, so the confirmed flag and failures stay current.
- **Order.** The cache is read on the main thread at app start. The worker starts at app start too (`E2eeRuntime`), and messages on screen are decrypted before the rest.
- **Removed.** The whole database and its key are deleted at sign-out, account deletion, a sign-out from another tab, when the session ends because this device was removed, when protection is set up again, and when the offline sync has to start over (`reset_required`), because then the deletions in between are not known. Another account or session on the same device starts over with a new key. A message's record is removed when it is edited or deleted (live and in the offline sync), when history is cleared and when the chat is deleted or no longer in the chat list. At most 3,000 results are kept; the oldest go first.

## Pins

Encrypted messages can be pinned. The pinned bar, the pinned list and the profile panel show the decrypted text, or "Encrypted message" until it is decrypted.

## Link previews

Settings → Privacy has a "Link previews" switch. Off means the app never calls `/link-preview`, so the server does not learn which links appear in a chat. The setting is stored on the device only (`messenger.linkPreviews`) until the server's `ClientSettings` has a field for it.

## Not covered yet

- Search in encrypted chats (F15).
- The server's own `limit_reached` answer shows the generic error; the app's check usually stops the 21st reaction first.
