# Encrypted groups

Milestone 4 of end-to-end encryption on the web app. An encrypted group works like an encrypted direct chat: the
server stores only envelopes, and the app encrypts with Megolm, one session per sender per group. The server side is
in the backend's `docs/e2ee-groups.md` (B7) and `docs/e2ee-keys.md` (B8).

## Creating one

The create dialog offers two group types when the build has end-to-end encryption on:

| Type | Sends | Notes |
|---|---|---|
| Encrypted (up to 500), pre-selected | `encrypted: true` | Needs history protection on this device, otherwise the option is disabled with a hint. People who have not finished setup get an invitation instead of being added (the server decides); the dialog says so once someone is picked. |
| Large group (up to 10,000, not encrypted) | nothing | The server keeps the messages readable. |

Channels never show the choice. Switching an existing group, the setup path for members without setup and the
switch back to a large group come in F11.

## Sending

- **Settings:** `roomCrypto.ts` `encryptionSettings()` is the one place for direct chats and groups: identity-based
  sharing (only cross-signed devices), `historyVisibility: Shared` (room keys carry `shared_history`, for the history
  bundles of F10) and the library's rotation defaults (100 messages or 7 days).
- **Member list:** before every send the app asks `GET /groups/{id}/member-ids` with the last `ETag`
  (`entities/group/api/memberIds.ts`); `304` keeps the known list. A membership line (`member_added`, `member_joined`,
  `member_left`, `member_removed`) or `group_updated` drops the cached list, so the next send loads it in full. A send
  never uses a list older than the server's list at the time of that send.
- **Rotation:** the library starts a new session when a user who had the old one is no longer in the list, or when one
  of their devices was deleted. Nothing in the app tracks this.
- **Tracked users:** opening an encrypted group tracks all its members, which sends one `keys/query`; after that only
  `device_lists.changed` updates them.
- **Big shares** run in the crypto worker. A share that takes over a second shows "Securing message for N members…"
  above the composer. The library splits a share into to-device requests of 250 messages; the app sends up to six of
  them at once (`roomKeyShares.ts`) and leaves out the library's `org.matrix.msgid` (a log id) from each device's
  message. A `429` on any key request is sent again after its `Retry-After` (at most 60 s, five times).
- **Compressed to-device bodies** (`toDeviceGzip.ts`): a `PUT /e2ee/to-device` body of 1 KiB or more goes out with
  `Content-Encoding: gzip` (`CompressionStream`), but only when the API is on the page's own origin: elsewhere the
  header needs a CORS preflight that the server does not allow yet. A `415` (a server without gzip) sends that request
  again plain, and the app sends plain for the rest of the page's life.
- **E3:** when a member you verified changed identity, the share fails and the message is marked as not sent. The
  app then finds the changed members and shows the same banner as in direct chats for each of them; after **OK** or
  verifying again, resending works.
- Mentions go as ids next to the envelope; `@all` sets `mentions_all` for owners and admins.

## Reading

Messages, replies, chat-list previews and pushes read through the same text cache as direct chats. Reads that arrive
in the same tick (a page of up to 50 messages) go to the crypto engine as one batch: one `trackUsers` for all senders,
one key flush and one backup check, instead of one round each (L24).

## Direct-chat switch back-off (L23)

The automatic switch of a direct chat stops posting after a `409` for that chat until the page reloads, and after a
`429` it waits for `Retry-After`.

## History for new members (F10)

A member who joins an encrypted group gets the room keys of earlier messages from the person who brought them in, as
an MSC4268 key bundle (`historyBundles.ts`, `historySharing.ts`).

- **Who shares:** the app of the user in the join line's `invited_by` (the adder, the inviter, or the link creator).
  For `member_added` and an accepted invitation always; for a link join (`member_joined` with `joined_by_link: true`,
  B13) only while "New members by link see earlier messages" is on (`history_for_link_joins`, off by default, owners
  and admins switch it on the group's invite-links page).
- **Trust of `joined_by_link` (L126):** it is a cleartext claim of the server, with the same trust as the membership
  itself. `member_joined` lines from before B13 carry no flag, so the app treats those old link joins as invitations.
- **No bundle** when the sharer or the joiner is no longer a member, or the group is no longer encrypted. The member
  then reads from the join on.
- **How:** the crypto worker builds the bundle (`buildRoomKeyBundle`), the app uploads it with `purpose: key_bundle`,
  `chat_id` and `recipient_id` (resumable over 10 MiB, a progress toast over 5 MB), claims Olm sessions for the new
  member's devices and sends the bundle data to them (`shareRoomKeyBundleData`). A bundle over 100 MiB is not sent;
  the app logs only its size.
- **Once per join:** shared joins are marked in `localStorage` per user (`historyMarks.ts`, kept 60 days). At each
  start the app reads the latest 100 messages of every encrypted group and shares for join lines it missed while
  offline.
- **The new member:** at the join line the app stores a pending bundle for the inviter (`storeRoomPendingKeyBundle`)
  and the group shows "Loading earlier messages…". When the bundle data arrives (to-device), the app downloads the
  file, checks its SHA-256 against the bundle's encryption info, imports it and the earlier messages decrypt in place.
  A pending bundle is forgotten after 7 days; a file whose hash does not match is not imported.
- **History requests after a switch (H5):** owners and admins answer `GET /groups/{id}/history-requests` at start and
  `group_history_requested` events: the first app online shares a bundle and calls
  `POST /groups/{id}/history-requests/{user_id}/done`; a `409` means another admin was faster. The member sees
  "Loading earlier encrypted messages…" while `my_history_pending` is set and takes a bundle from any owner or admin.
