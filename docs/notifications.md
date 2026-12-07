# Notifications

Profile → Notifications controls new-message alerts, optional sound, private previews, device push and per-chat
mutes (one hour, eight hours or until unmuted). Account settings are saved by the Go backend. System permission is
requested only after pressing **Enable on this device**. Live alerts work without granting system permission.
Push requires the backend notification migration, API, worker and provider configuration; deploy those first.

Web production builds keep the existing PWA worker and import `public/notification-worker.js`. Deploy both files
over HTTPS. The notification worker stores the current enabled account independently of the asset cache, rejects
pushes for other accounts, checks expiry, groups by conversation and focuses an existing app window on click.
A click never reloads an open app: the worker posts `{ type: 'open-chat', chatId, notification: true, reply }` to the
first app window and focuses it, and the app routes to `/chat/<id>?notification=1` in place
(`src/shared/lib/notifications/openChat.ts`, registered by the messenger route sync). The worker opens a new window
only when none exists. The in-app message toast uses the same in-app route.
The destination route resolves the conversation through the authenticated API before showing it. Logout clears
the worker account and removes the subscription and visible alerts. API session checks protect delivery if the
client is offline during cleanup. Browser permission denial must be reversed through browser/OS settings.

Visible clients with a healthy live connection report activity every ten seconds, suppressing push on that device;
the in-app toast covers them, focused or not, so a visible window never gets both. Hiding or closing the page
reports inactivity at once with a `keepalive` request (`visibilitychange`, `pagehide`); the backend checks a
skipped device once more after its lease, so a tab closed right after a message still gets the push. In-app
alerts skip own messages, stale messages, muted chats, chats in the Requests folder and the focused conversation.
"Stale" means older than a minute by the server's clock: when live messages show that the device clock runs more
than a minute ahead, the alert subtracts that lead. Web Locks and a bounded replay
marker prevent duplicate live alerts across tabs. Separate devices receive independent alerts. Notification
delivery is best effort at the OS/provider boundary; a worker crash just after provider acceptance can repeat an
alert, although notification tags/collapse identifiers replace the previous conversation alert.

## What a message notification shows

The worker never shows English placeholder text from the server. Without previews it shows the localized
"New message". With previews it uses `content_type` from the push: text shows the text; a photo, video, audio, file
or album shows its caption or else the localized label ("Photo", "Video", "Audio", "File", "Album"); a voice
message shows "Voice message"; a sticker shows "😀 Sticker", like the chat list. The labels follow the app language
(English, Russian, German, Spanish).

A direct chat shows the sender as the title and their lines; a group (`chat_type: "group"` with `chat_title`) shows
the group name and `Sender: text` on every line. The title never carries a message count. Up to ten messages are
stacked in one notification, newest first, so the collapsed view and systems that cut long text (Windows shows about
three lines) still show the newest message. Without previews the notification says "New message", or "3 new
messages" once several are stacked.

With previews, a photo, video, album, sticker or a message that is one custom emoji shows its picture as the
notification's large image (`image`, loaded by the system from `/notifications/avatar/<image_token>`): the photo,
the video's still, the album's first item, the sticker or the emoji. Only the newest message's picture is shown; a
newer text message removes it. Chrome on Android shows the image; on desktop it depends on the browser and system
(Firefox and Safari do not support it), and without it the text label stays.

The icon is the sender's photo (direct chat) or the group picture (group), cut to a circle, with the app icon in a
white ring in its bottom-right corner. The worker draws it with `OffscreenCanvas`, keeps it for ten minutes per
sender or group, and drops the cache when the account changes. Without `OffscreenCanvas`, or when the photo cannot
be loaded or drawn, it uses the plain photo URL; without previews the app icon. Call and birthday notifications use
the same icon. Where the icon appears is up to the system: Windows, macOS and ChromeOS show it on the left; Android
shows a web notification's icon on the right and the installed app's icon on the left. The Android layout with the
contact photo on the left needs a native app with conversation notifications (`MessagingStyle`).

## Encrypted chats

A push for an end-to-end encrypted chat has an empty `body`, `encrypted: true` and, while the payload fits in 3 KiB,
the message's `envelope`. With previews on, the worker decrypts it on the device:

- Production builds emit `/assets/e2ee-push-<hash>.js`, a classic-script crypto bundle
  (`src/features/e2ee/push/serviceWorkerEntry.ts`). The name carries the hash of its content, and the generated
  `sw.js` imports it by that name before `notification-worker.js`, so each service worker version runs exactly the
  bundle of its own build. The browser stores imported scripts with the service worker version, so the bundle is not
  precached a second time; if it cannot be loaded, the new service worker does not install and the previous one stays.
  Browsers do not check integrity on worker scripts, so the root of trust stays the origin's `sw.js`
  ([build-integrity.md](build-integrity.md)).
- It loads the precached WASM only on the first encrypted push after the worker starts and keeps it for later pushes,
  through the same SHA-384-checked loader as the crypto worker; a service worker has no blob URLs, so it passes the
  checked bytes as a data URL.
- The page records which user owns each session's wrapped crypto store key in IndexedDB. The worker decrypts only for
  the one session of the current notification account.
- When an app page of that session holds the Web Lock `e2ee-crypto:<session>`, the worker asks the page
  (`e2ee-push-decrypt` over a `MessageChannel`), which reads the message through the same text cache as the chat.
  Otherwise the worker takes the lock, opens the store, decrypts and closes it. Page and worker never use the store
  at the same time. When no page is open but the lock is taken (another push of the same burst is being decrypted),
  the worker waits for it up to 2 seconds.
- A poll shows its question after 📊.
- Without an envelope, without the room key on the device yet, when the page does not answer or the lock does not
  come free within 2 seconds, on any error and for anything but text and polls, the notification shows the localized
  label as without a decrypted text.
  It never shows ciphertext, an error or the server's `body`. With previews off nothing is decrypted.
- The worker keeps no replay binding: a replayed envelope can show its text in one notification, while the chat
  shows "This message can't be decrypted".

## Call notifications

Call invitations arrive as web pushes with `type: "call"` (see [audio calls](calls.md)). The chat of a call is in
`call_chat_id`; the worker ignores `chat_id` on call pushes. `ring` shows one notification per call (tag
`call-<call_id>`, localized "Incoming call", `requireInteraction`). Every accepted call push leaves a notification,
because browsers penalise pushes that show nothing (WebKit drops the subscription, Chrome shows a generic one):

- When the ring expires, the worker replaces it with a short "Missed call" notification under the same tag.
- `cancel` replaces the ring with "Missed call" (`reason` `missed` or `declined`), "Answered on another device"
  (`answered`) or "Call ended" (`ended` or no reason), without `requireInteraction`.
- A ring that arrives expired or after its `cancel` shows the same result notification instead of ringing.
- Pushes for another account show nothing, exactly like message pushes.

A click opens the chat like a message notification. Chat mutes do not apply to calls.

## Native setup

The client includes `@capacitor/push-notifications` for Capacitor 8. Native project creation/signing remains a
separate setup step, as described in `mobile.md`; no generated Android/iOS projects are checked in currently.

1. Generate the native project, build with the real Go API URL (`https://…/api/v2`), and run `npm run cap:sync`.
2. Android: register the exact application id in Firebase and place `google-services.json` in `android/app/`.
   Do not commit credentials. The plugin supplies the FCM integration and Android permission handling. The app
   creates separate sound and silent message channels; users retain control of their OS channel settings.
3. iOS: enable the Push Notifications capability in Xcode with the correct development/production entitlement.
   Add these callbacks to `ios/App/App/AppDelegate.swift`:

```swift
func application(_ application: UIApplication,
                 didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
}

func application(_ application: UIApplication,
                 didFailToRegisterForRemoteNotificationsWithError error: Error) {
    NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
}
```

4. Configure FCM/APNs credentials on API and worker using the backend's `docs/notifications.md`. Match APNs topic
   to the actual bundle id and sandbox mode to the signed build. Never put server signing keys in the frontend.
5. Run on physical devices and test permission denial, foreground/background delivery, cold-start taps, login,
   direct/group navigation, token refresh, silent/sound channels and logout. The Capacitor build intentionally
   disables the web service worker and uses native registration instead.

Reference: [Capacitor push plugin setup](https://capacitorjs.com/docs/apis/push-notifications).

## Local checks and release

Run lint, typecheck, Vitest, contract pin validation and the production build. Notification tests cover live
privacy/suppression, replay, account changes, background worker actions, localized content labels, group stacks
and the drawn icon. Real delivery needs configured
providers and a deployed HTTPS origin; these unit tests do not exercise Google or Apple delivery.

The frontend pins the released contract `2.1.0-alpha.2` and uses its generated notification types. The smoke stack
pins backend `v1.2.0-alpha.1`, whose matching deployment bundle and migrations are started by `backend-up.sh`.
Deploy and verify that backend before releasing this frontend. Android native and Apple push remain unconfigured.
