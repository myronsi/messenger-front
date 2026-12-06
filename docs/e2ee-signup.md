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
