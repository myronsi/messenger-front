# Device verification

A new sign-in asks the account's other devices on its own. The trusted device asks "Is this you signing in?". After Approve it shows a QR code for the new device to scan. A new device without a camera picks "Use emoji instead", and both compare seven emoji. Secrets and cross-signing reach the new device only after a completed match, never from the sign-in approval alone.

## The QR code stays on screen while the dialog is open (L68)

The trusted device draws its QR code as soon as the request is ready, without a click. While the dialog stays open, the code stays on screen until the SDK's verification timeout (10 minutes) cancels the request. This is harmless:

- The code belongs to this one request between these two devices.
- A scan does not finish anything by itself: the trusted device still asks "Did the other device show a check mark?" and shares nothing before that answer.
- Closing the dialog cancels the request, and the code goes away.
