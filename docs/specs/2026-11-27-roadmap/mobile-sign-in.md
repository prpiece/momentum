# Faster sign-in on the phone

Momentum task: "Faster mobile sign-in" (Mobile list).

## Problem Statement

Signing in on the phone "took too long". Today the user types an email, switches on the Terms and Privacy consent switch, taps "Email me a code", leaves the app for their mail app, waits for the email, finds the 6-digit code, comes back (the app may have been closed in the meantime), types the code, and then waits while the first sync pulls everything before the app says it is done. Each step is small; together they are slow, and the email wait and the app switch are the worst of it.

## Solution

Cut the time where it actually goes, in the order that pays off, and say honestly what needs store accounts:

1. **Now, no new accounts needed:**
   - Keep the code, but make the round trip shorter. The code field autofills from the keyboard's one-tap suggestion (the field already asks for a one-time code), submits itself on the sixth digit, and survives the app being closed while the user reads the email.
   - Add a "magic link" button in the same email, which opens the app through the `momentum://` link and signs in without typing. The code stays as the fallback, so a link opened in the wrong place never strands anyone.
   - Show progress honestly after the code is accepted: "Signed in" at once, with the first sync continuing in the background and a visible status, instead of holding the sign-in screen until every row is pulled.
   - Remember the email on the device, so a returning user taps once.
2. **Later, when store accounts exist:** Sign in with Apple and Google sign-in (they ship together, because Apple requires Apple when a third-party login is offered), and passkeys (they need the app's domain associated with the site and a real signed build).

## User Stories

1. As a new phone user, I want to see where my sign-in time goes, so that we fix the slow step and not a guess. (Measured once before the build: send, email arrival, code entry, verify, first sync.)
2. As a phone user, I want the six-digit code to autofill from my keyboard's suggestion with one tap, so that I don't switch back and forth to read it.
3. As a phone user, I want the sign-in to start as soon as the sixth digit is in, so that I don't have to find and tap "Sign in".
4. As a phone user, I want a wrong code to show a clear message and keep my email on screen, so that I retry without retyping.
5. As a phone user, I want an expired code to say "That code has expired" and offer "Send a new code" in one tap, so that the 10-minute limit (SOC-22) doesn't strand me.
6. As a phone user, I want to be warned that the code lasts 10 minutes when it's sent, so that I know why an old email doesn't work.
7. As a phone user, I want "Send a new code" to be limited by a short cooldown with a visible countdown, so that I don't hit the email limit by mashing the button.
8. As a phone user, I want the app to remember the email I just typed if iOS or Android kills the app while I'm reading the email, so that I land back on the code field, not the start.
9. As a phone user, I want to tap a link in the email to sign in without typing the code, so that signing in takes one tap after the email arrives.
10. As a phone user, I want the link to open Momentum directly, so that I don't end up in a browser tab that can't sign the phone in.
11. As a phone user who opens the link on a different device than the one I asked from, I want to be told "Open this on the phone you signed in from, or use the code", so that I'm not left on a blank page.
12. As a phone user whose mail app opens links in its own in-app browser, I want the page to give me a button to open Momentum and to show the code too, so that I can still finish.
13. As a phone user who opens an expired or already-used link, I want a plain message and a way to send a new code, so that I'm not stuck.
14. As a phone user, I want the link to work after the app was closed completely, so that the app being killed doesn't break it. (The sign-in must not depend on state held only in memory.)
15. As a phone user, I want the consent switch ("I'm 13 or older, I accept the Terms and Privacy policy") remembered after I've agreed once on this device, so that I'm not asked again at the next sign-in.
16. As a returning user, I want my last email prefilled, so that I only tap "Email me a code".
17. As a user, I want to be signed in the moment the code is accepted, with sync status shown after that, so that I can start using the app without waiting for a first pull. If the sign-in merge needs a decision (another account's data on this phone), I want that question asked right then.
18. As a user, I want the first sync to show progress ("Syncing 120 of 640") and never block the Today screen, so that a big account doesn't feel like a hang.
19. As a user, I want to stay signed in across app updates, so that an update never asks for a code again. This already works through the stored refresh token; it must stay true and be tested.
20. As a user whose stored refresh token can't be read right after an update or restore, I want the app to retry and not sign me out, so that a storage hiccup doesn't cost me a code.
21. As a user with no network, I want the sign-in screen to say I'm offline and to keep working locally, so that I know sign-in needs a connection.
22. As a user, I want Sign in with Apple and Google sign-in as one-tap options once the store accounts exist, so that I skip email entirely.
23. As a user who signs in with Google using the same email as my code account, I want to land in the same account, so that I don't get a second empty one.
24. As a user, I want to add a passkey from Account after signing in once, so that the next sign-in is a fingerprint or face scan. (Later; needs a signed build and the domain association.)
25. As a user who loses or removes a passkey, I want the code and link to remain available, so that I can always get back in.
26. As a security-minded user, I want codes to stay short-lived and one-use, so that faster sign-in doesn't mean weaker sign-in.
27. As a user, I want the "Delete account" grace period rule to still apply: signing in during it cancels the deletion, however I signed in.
28. As a VoiceOver or TalkBack user, I want the code field announced as a one-time code and the progress changes announced, so that the flow works by ear.
29. As a developer, I want the whole flow to work against the local Supabase stack with its mail inbox, so that I can test it without sending real email.

## Implementation Decisions

- **Today's flow (mapped):** the phone's Account screen calls `sendCode` (Supabase `signInWithOtp` with `shouldCreateUser`) and `verifyCode` (`verifyOtp`, type email), both in the shared sync code. After verify, `verifyCode` decides the sign-in situation (fresh, resume or another account's data) and awaits `enableSync`, which runs the first sync before it returns. The message "Signed in. Added N tasks…" is shown only then. The email template for both the magic-link and confirmation messages is the single 6-digit code template; it contains no link. The Supabase client uses the PKCE flow, keeps sessions in memory and stores only the refresh token in the secure store. The code lifetime is 10 minutes (config says so; SOC-22 asks to confirm the hosted project matches).
- **Where the time goes (to confirm by measuring first):** (a) email delivery and the app switch, which the product can shorten but not remove; (b) manual typing and a separate "Sign in" tap; (c) holding the screen until the first sync finishes, which can be many seconds for a large account. (c) is the one the app controls fully.
- **Await less:** split sign-in into "verified" and "synced". `verifyCode` returns as soon as the account is verified and the merge question is answered, and starts the first sync without awaiting it. The sync status store already reports progress; the Account screen and a banner show it. The "Added N tasks" summary (D118) moves to when the sync ends. D118's merge rules do not change.
- **Autosubmit:** the phone submits when the sixth digit is entered. Wrong-code and expired-code messages are separate (the server error distinguishes them).
- **Resume across app death:** the pending email and "code sent at" time are saved in the secure store (not the synced database; they are device-private). The sign-in screen reads them on open and returns to the code step while the code is still valid.
- **Magic link:** add a link to the email template next to the code, pointing at a small page on the site that opens `momentum://` with the token. This is blocked by one fact: the client holds the PKCE verifier only in memory, so a link opened after the app was killed can't exchange. Decision: for the email flow, switch the phone's client to the same code-and-link token exchange that does not need a verifier (`verifyOtp` with the token hash from the link), which works after a kill. The desktop client is unchanged. Record the exact approach in a new D-number, and amend D350's description if the template or settings change the confirmation email.
- **Wrong browser or app:** the link target page shows the code too and a button "Open Momentum". It never signs in inside the browser. A link opened on a second device that has no matching pending sign-in shows the "use the code" message.
- **Deep link handling:** the phone's router handles an incoming `momentum://` sign-in URL on cold and warm start. It validates the scheme, host and shape of the URL before using the token (boundary rule), and ignores anything else.
- **Remembered consent and email:** stored in the secure store, device-private. The consent switch still appears on a device that never consented.
- **Stay signed in across updates:** the refresh token already lives in the secure store and `restoreSession` already treats a storage error as "try later", not "ended". Add a test for that behaviour; no change to the design.
- **Google and Apple:** App Store rule 4.8 means they ship together. Both need store accounts (the Apple and Google developer accounts, EAS builds, associated domains), which are deferred (memory: build Android locally, iPhone via Expo Go). Expo Go can't do native Apple or Google sign-in with this project's own bundle id, and passkeys need a signed build with the domain association file on the site. So **now** means the code, the link and the sync change, which run on today's local Android builds and in Expo Go (the link works in Expo Go only through its own `exp://` scheme, so test the link on the Android build). **Later** means Apple, Google and passkeys.
- **Recommendation between Google and passkeys:** Google first (with Apple beside it): it works on Android with one tap and on iPhone as a second option, and uses Supabase's built-in provider. Passkeys come after, and only if Supabase's passkey support is stable by then; the config has a commented, disabled passkey section today.
- **Server:** Supabase email limits are small (D259: 2 an hour on the built-in sender). A faster flow that invites resends makes this limit bite sooner, so custom SMTP is needed before launch regardless; note it in the launch checklist. The cooldown on "Send a new code" is client-side only.
- **Privacy page:** no new destinations for the code and link. Google sign-in adds Google as an identity provider; add a line to `site/privacy.html` when it ships.
- **Decisions amended:** D228 (email code only; its Apple and Google timing stays "later"); D118 is unchanged but its summary message moves; D350 for template changes. Record a new D-number.
- **Glossary:** use "Sign-in" and "Account"; never "login" or "session" in copy.

## Testing Decisions

- A good test drives the sign-in functions and the deep-link parser with fake responses and checks the result the user sees (state, message, whether sync was awaited). No screen rendering.
- **Seam: the shared sign-in module** (`sendCode`, `verifyCode`, the link parser and the pending-sign-in store), tested with the Supabase client faked, in the existing account tests next to the sync code. Cases: verified returns before the first sync ends; wrong versus expired code messages; a link token with a wrong scheme is rejected; the pending email survives a restart; `restoreSession` returns "offline" on a secure-store error and doesn't delete the token.
- Prior art: `src/lib/sync/engine.flow.test.ts` and `engine.test.ts` for sign-in and sync flows; the supabase hardening tests for auth settings (`npm run test:server` needs `supabase start`).
- The real email round trip (link opens the app after a kill, mail app in-app browser) is verified by hand on an Android device, with the local Mailpit inbox.
- Measure before and after: time from tapping "Email me a code" to a usable Today screen, on the local stack and on the hosted project.

## Out of Scope

- Passwords. (The server trigger in D350 exists, but the app doesn't offer them.)
- Sign in with Apple, Google and passkeys in this release (specified here as the later step; they wait for store accounts).
- SMS codes.
- Desktop sign-in changes.
- Changing code length.
- A custom domain or custom SMTP setup (a launch task).

## Further Notes

- Open questions, with defaults chosen: (1) Keep the six-digit code even once links work: yes. (2) Autosubmit on the sixth digit: yes. (3) Link target page lives on the existing site, not a Supabase page: yes. (4) First sync runs in the background after sign-in: yes. (5) Google before passkeys: yes. (6) The hosted project's code lifetime really is 10 minutes (SOC-22): must be checked in the dashboard by the user.
- User must decide: whether to accept custom SMTP cost before launch, and when to open the Apple and Google developer accounts, since both unlock the "later" half.
- Related specs in this folder: none depend on this. `offline-merge` is relevant only in that first sync after sign-in merges the phone's local data (D118).
