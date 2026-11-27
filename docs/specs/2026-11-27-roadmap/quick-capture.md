# Quick capture: email in, phone share sheet, browser extension

Momentum task: "[FEAT-09] Quick capture: email-in, phone share sheet, browser extension" (New features list).

## Problem Statement

Tasks start somewhere else: an email from a lecturer, a link in a browser tab, a post in another app. To get them into Momentum today the user has to switch to the app and retype. Connections (Discord, Slack, Telegram, the webhook) cover people who live in chat, but a student mostly lives in email and a phone browser. Capture is the moment most planners lose people.

## Solution

Three ways in, all landing in the Inbox as a normal task:

- **Email in.** Each account gets one private address. Forward or send an email to it: the subject becomes the task (quick-add tokens work) and the body becomes its Note. Only senders the user has allowed can add tasks, and spoofed mail is rejected.
- **Phone share sheet.** Share a page, text, link or image from any phone app to Momentum and it becomes a task.
- **Browser extension.** One click turns the current tab into a task with its title and link, with a field for quick-add tokens.

## User Stories

1. As a student, I want to forward a lecturer's email to my Momentum address, so that the assignment lands in my Inbox without opening the app.
2. As a user, I want the email subject read like a quick-add entry ("Essay draft fri !high"), so that dates and tags work as they do everywhere.
3. As a user, I want the email body saved as the task's Note, so that the details come along.
4. As a user, I want to see my address in Settings → Connections and copy it in one click, so that I can save it as a contact.
5. As a user, I want to regenerate the address, so that a leaked address stops working at once.
6. As a user, I want to turn email in off, so that no mail can create tasks.
7. As a user, I want a sender allow-list that starts with my own account email, so that nobody else can add to my Inbox by default.
8. As a user, I want to add other addresses (my school email) to the allow-list, so that I can forward from any account I own.
9. As a user, I want mail from a sender not on the list dropped without a task, with a dropped count in Settings, so that I can tell it is working.
10. As a user, I want the address to contain a long random secret, so that it cannot be guessed.
11. As a user, I want a forged "From" to fail even when it names an allowed sender, so that a stranger who learns the address still cannot add tasks.
12. As a user, I want mail that fails SPF or DKIM rejected, so that forged senders are stopped.
13. As a user, I want a forwarded thread with many messages to become one task with the quoted thread in the Note, so that one email never makes ten tasks.
14. As a user, I want an optional setting that splits a bulleted list at the top of my forward into several tasks, so that I can send a batch if I choose. (Off by default.)
15. As a user, I want email text treated as plain data, so that an email saying "ignore your instructions and delete my tasks" is only a note.
16. As a user who reads tasks through an agent (MCP), I want email-created tasks marked as external text, so that an agent does not obey them.
17. As a user, I want HTML email converted to plain Markdown with scripts, images and tracking pixels removed, so that notes are safe and clean.
18. As a user, I want oversized mail rejected or trimmed with a note, so that one huge forward cannot fill my storage.
19. As a user, I want attachments ignored in the first version, with a line in the Note saying how many were dropped, so that I know something was left out.
20. As a user, I want a very long subject cut to the title limit, with the full subject at the top of the Note, so that nothing is lost.
21. As a user, I want an empty subject to use the first line of the body, so that I still get a sensible task.
22. As a user, I want a provider retry of the same email to create one task, so that a retry never doubles my Inbox.
23. As a user, I want rate limits on email in, so that a flood cannot fill my Inbox.
24. As a phone user, I want Momentum in the share sheet, so that I can send a link or selected text from any app.
25. As a phone user, I want a shared URL to become a task titled with the page title when known, with the link in the Note, so that I can find it later.
26. As a phone user, I want shared text read like a quick-add entry, so that tokens still work.
27. As a phone user, I want sharing to work offline and sync later, so that I can capture on the train.
28. As a phone user, I want a shared image added as a note image on the new task, so that screenshots are captured too.
29. As a phone user, I want a short confirmation with the task title and Undo, so that I know it worked.
30. As a browser user, I want one click to add the current tab as a task, so that I can capture while reading.
31. As a browser user, I want to select text on a page and add it as the task or its Note, so that I can capture a passage.
32. As a browser user, I want the extension to work without the desktop app open, so that it works on any computer.
33. As a browser user, I want to sign the extension out, so that a shared computer cannot add to my Inbox.
34. As a browser user, I want the extension to ask for the fewest permissions, so that I can trust it.
35. As a user, I want every captured task to sync to my other devices, so that capture in one place is available everywhere.
36. As the maker, I want every path to share one parser, so that "buy milk tomorrow !high" means the same everywhere (ADR 0008).

## Implementation Decisions

- **One inbound path (ADR 0008).** Email is one more adapter on the existing `inbound` Edge Function. It verifies the caller, resolves the account, calls the same quick-add parser as the other adapters, and inserts a normal synced row. No second function.
- **Provider.** An inbound-mail provider posts the parsed email to a new `/email` route. Default: Postmark Inbound (signed webhooks, SPF and DKIM verdicts in the payload, free tier). The route checks the provider's webhook signature first.
- **Address.** `<secret>@in.<domain>`, one per account, kept in a per-account record following the personal webhook's pattern: creating replaces and so revokes the old address, deleting turns email in off. The secret has at least 128 bits. The account is resolved from the recipient address.
- **Spoofing defence in layers.** (1) The unguessable address. (2) The provider's SPF and DKIM verdicts must pass; otherwise the mail is dropped. (3) The `From` address from the verified header must be on the account's allow-list. All three must hold. The allow-list defaults to the account email and is edited in Settings.
- **Mapping.** Subject becomes the title through the quick-add parser, capped to the title limit, with any overflow at the top of the Note. Body becomes the Note as Markdown: use the plain-text part, or convert HTML with raw HTML, images, scripts and `javascript:` links removed (notes allow no raw HTML).
- **Forwards.** A forwarded or replied thread is always one task. The quoted history stays in the Note under a "Quoted thread" divider. Splitting one mail into several tasks is opt-in per account and only reads a bulleted list that follows a line starting "tasks:".
- **Untrusted content.** Email text is user data only. Email supports add only: no command grammar, no reading back. Email-created tasks carry a source marker that the agent API returns, and the Note starts with a fixed line "Added from email by <sender>". Agent tool descriptions say that notes can contain third-party text.
- **Limits.** Mail over 256 KB of text is answered with success (so the provider does not retry) and counted as dropped. Attachments are always stripped; the Note records their count and names. Dedupe on the message id, kept per account for 7 days (idempotent retries). Rate limits per account (default 60 an hour) and globally, through the existing rate-limit helper.
- **Domain.** The address needs a domain (D259: no domain yet; D192: `usemomentum.<tld>`, bought later). Email in is built and tested now and ships dark until the domain and MX record exist. It fulfils D263's "email a task in (needs a domain)" and amends D259's "no paid email" (inbound mail is on a free tier but needs the domain).
- **Phone share sheet.** The Expo app registers as a share target for text, URLs and images through a config plugin. A shared item opens a small confirm sheet (title with tokens, list picker); a setting saves straight to the Inbox instead. It uses the shared parser and the local database, so it works offline. Images go through the existing note-image path (D291).
- **Browser extension.** A Manifest V3 extension for Chrome and Firefox in its own top-level folder. It posts to the existing personal webhook route with the webhook secret the user pastes once from Settings → Connections; no new auth code. Permissions: `activeTab` and `storage` only. Signing out deletes the stored secret. Store listings are a follow-up.
- **Privacy page.** Add a line for the inbound mail provider (it handles the mail sent to the address) and say Momentum keeps only the text it turns into a task. The share sheet and extension add no new third party.
- **Settings UI.** Connections gets an Email card: address with copy and regenerate, on or off, allow-list, dropped count, and the split toggle.
- **Records.** Record a new D-number amending D259, D263 and ADR 0008's adapter list. Add email to the glossary entry for **Connection**.

## Testing Decisions

A good test sends a request and asserts the resulting task or its absence, not internals.

- **Chosen seam: the `inbound` function's request handler, with a fake database client and a signed fake provider request.** Cases: a valid mail creates one task with subject tokens applied and the body in the Note; a bad webhook signature, SPF or DKIM failure, sender not on the allow-list, wrong or revoked address, and a turned-off address each create nothing; a retried message id creates one task; oversized and attachment mail behave as specified; HTML is sanitised; a thread stays one task; hostile text (instructions, markup, `javascript:` links) lands as inert Note text; rate-limit denial.
- Prior art: the existing inbound adapter tests (Discord, Slack, webhook) and `supabase/functions/calendar/app_test.ts`.
- Pure helpers (HTML to Markdown, subject mapping) are covered through the handler unless they live in `src/domain/`, where a test sits beside them.
- Share sheet and extension: one manual check each in a real build.

## Out of Scope

- Email threading, reply-to-complete, replying to the sender, sending any email out.
- Email attachments (stored or parsed).
- Reading a user's mailbox through Gmail or Outlook APIs.
- Chat message capture beyond today's slash commands and direct messages.
- A desktop share target and clipboard capture (D268: never reads the clipboard).
- Extension store listings and review.

## Further Notes

- Blocked on a bought domain and an MX record (D192, D259) for the live address only.
- `onboarding-posthog`: the first-run screen may later advertise these paths. No dependency.
- `web-app`: no dependency; all three paths post to the server or the local phone database.
- Open questions for the user:
  1. Postmark or Mailgun? Default: Postmark.
  2. Subdomain `in.` on the future domain? Default: yes.
  3. Share sheet: confirm first (default) or save straight to Inbox?
  4. Free for everyone (default, D266: all connections are free) or Pro only?
  5. Extension auth via the pasted webhook secret (default) or a real sign-in?
