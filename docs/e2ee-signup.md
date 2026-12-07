# History protection at sign-up

When the build has end-to-end encryption on, sign-up turns on history protection right away, so a new account
never has a second recovery key.

1. **One key.** Before `POST /auth/register` the app makes the recovery key K (32 random bytes) and sends only its
   verifier (`recovery_verifier`). The server then sends no `recovery_key`. The recovery step shows K in the usual
   QR / file step, with a line that it also unlocks the message history (on screen and in the file). This step is
   required: there is no "Continue without saving", so the user must save K and tick the box. A server that still
   sends a `recovery_key` gets the old behaviour: that key is shown, it can be skipped, and nothing else starts.
2. **Setup in the background.** Only after the user confirms that K is saved, `signupProtection.ts` writes the
   interrupted-setup marker, starts the crypto worker for the new session (the app is not mounted yet) and runs the
   normal setup (`protectHistory`) with K. Writes that need a re-auth grant get it with K's verifier, so the user is
   never asked for the password. The worker keeps running into the app.
3. **Interrupted.** If the page closes before the user confirms, nothing is set up with K and no marker is written;
   the user turns protection on later in Settings with a new key. If the setup fails or the page closes after the
   confirmation, the marker stays, and Settings → History protection offers **Finish setup** with the saved key.
4. **Passkey.** When the user adds a passkey in the sign-up offer, the creation ceremony also asks for a PRF result
   (`registerPasskey(body, salt)`). The PRF result never goes to the server. Once the setup is done, the passkey is
   added as a history unlock: with the PRF result from the creation, without another prompt; when the authenticator
   gives PRF only on sign-in, with one more passkey prompt. A passkey without PRF is only a sign-in passkey, as before.
   The salt is the fixed history-unlock salt that passkey sign-in also asks for (`HISTORY_UNLOCK_PRF_SALT`), so the
   same registration (`passkey_signin_<hash>`) unlocks the history inside a later passkey sign-in.

## Accounts from before end-to-end encryption

Accounts made before sign-up setup have no history protection, so their direct chats stay unencrypted. When the
app opens (also right after sign-in) and history protection is off, it shows **Protect your messages** once per load.

1. **Same key step.** The dialog makes a new key K on the device and shows it in the recovery-key step (save it and
   tick the box). It says that K replaces the old recovery key. Right after a sign-in (password, two-factor or
   passkey; not QR) the server takes the new key without the password. Otherwise the dialog asks for the password
   once. Then the usual setup (`protectHistory`) runs. Settings uses the same step (`protectionSetup.ts`).
2. **Later, for 7 days.** The first time the dialog opens, the app stores the date in the synced client settings
   (`e2ee_setup_prompted_at`); the server keeps the first value, so another device does not restart the count.
   Until 7 days after it, **Later** closes the dialog, and a banner at the top of the chat list opens it again.
3. **Then required.** After 7 days the dialog has no **Later**. Chats still open and read, but the composer of every
   chat is replaced by a bar that opens the dialog, until the setup is done.
4. **Set up elsewhere.** An account with history protection on another device is not asked to set it up again; it
   keeps the verify or unlock path in Settings → History protection. An interrupted setup offers **Finish setup**.
