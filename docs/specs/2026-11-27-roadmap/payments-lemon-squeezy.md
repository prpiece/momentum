# Pro payments through Lemon Squeezy, and hosted AI as a Pro feature

Momentum task: "Payments: Lemon Squeezy paywall for hosted AI" (New features list).

## Problem Statement

Pro is decided (PLAN D266, `docs/specs/v1.5-pro.md`): $5.99 a month or $61.10 a year, with Lemon Squeezy as merchant of record (D190). But nothing is built. Today the server function `plan_limits` returns Pro limits for every account, there is no `subscriptions` table, and no payment, webhook, upgrade button or billing page exists. Hosted AI (the `auto-scheduler` spec, running through a server function that holds the key, D144) costs real money per use, so it cannot ship free to everyone.

The Pro spec leaves these open: what happens when a renewal fails, how refunds and chargebacks are treated, duplicate and out-of-order webhooks, what the phone may show about upgrading under app-store rules, plan changes mid-cycle, and the business details behind the account.

## Solution

Build the Pro spec as written, and add the missing rules:

- Checkout and billing happen on Lemon Squeezy's pages in the system browser. The app never sees a card.
- A signature-checked webhook is the only thing that changes a plan. It is safe to receive twice, late or out of order.
- `plan_limits` reads the real plan. Hosted AI is a Pro feature with a monthly allowance; local features and bring-your-own-key AI stay free.
- A failed renewal gives a grace period, then the account falls back to Free. Nothing is deleted, ever.
- The phone shows the plan but does not link to checkout until the app-store rules are settled.
- The whole flow is tested in Lemon Squeezy's test mode before any real charge.

## User Stories

1. As a user, I want every local feature to stay free, so that paying is optional.
2. As a free user, I want a clear Upgrade button in Settings → Account that explains what Pro adds, so that I can decide.
3. As a user, I want Upgrade to open the checkout in my system browser, so that I pay on a page I trust.
4. As a user, I want the app never to ask for or see my card number, so that my payment data is safe.
5. As a user, I want my account to become Pro within about a minute of paying, and the app to show it without restarting, so that I see the result.
6. As a user, I want a paying plan to be tied to my Momentum account, not to the email I used at checkout, so that a different payment email does not matter.
7. As a user, I want to choose monthly or yearly before I pay, with the yearly saving shown, so that I can pick the better deal.
8. As a user, I want to see my plan, its renewal date, and what it includes in Settings → Account, so that I know where I stand.
9. As a user, I want a Manage billing button that opens Lemon Squeezy's customer portal, so that I can change my card, download invoices or cancel.
10. As a user, I want to cancel at any time and keep Pro until the end of what I paid for, so that cancelling never wastes money.
11. As a user, I want a cancelled plan to show "Pro until <date>", so that I know when it ends.
12. As a user, I want to resume a cancelled plan before it ends, so that changing my mind is easy.
13. As a user, I want to switch between monthly and yearly in the portal and be charged fairly for the change (prorated by Lemon Squeezy), so that I never pay twice for the same time.
14. As a user, I want the app to show the new plan after a switch without me doing anything, so that it matches the portal.
15. As a user whose renewal payment failed, I want a calm notice in the app ("Your payment didn't go through; update your card"), so that I can fix it.
16. As a user whose renewal failed, I want to keep Pro during a grace period while Lemon Squeezy retries the card, so that one failed charge does not cut me off.
17. As a user, I want the grace period to end after Lemon Squeezy gives up retrying, and the account to fall back to Free then, so that the rule has a clear end.
18. As a user who falls back to Free, I want nothing deleted: my devices, shares, files and events stay, so that downgrade is safe (the Pro spec rule, kept).
19. As a user over a limit after a downgrade, I want new devices, invites and uploads refused with a message naming the limit, so that I know what to do.
20. As a user, I want the oldest extra device signed out only after a 7-day notice (Pro spec), so that I can choose which to keep.
21. As a user who pays again after a downgrade, I want every limit to lift at once and nothing to need redoing, so that coming back is easy.
22. As a user who was refunded, I want my plan to end when the refund is issued, so that I don't keep a service I got my money back for.
23. As a user whose payment was disputed, I want Pro to end when the dispute is opened or lost, as Lemon Squeezy reports, so that the account matches what was paid.
24. As a user, I want a refund or dispute to never delete my data, so that money matters never cost me my planner.
25. As a user, I want paying from a country with VAT or sales tax to show the tax at checkout, with a valid invoice, so that I get the right paperwork (Lemon Squeezy does this as merchant of record).
26. As a project owner, I want to never calculate, collect or file tax myself, so that this stays Lemon Squeezy's job.
27. As a project owner, I want the account's business and payout details (name, ABN, bank account) to match the entity the project moves to, so that payouts and invoices are right after the move. (A checklist item before launch; no code.)
28. As a project owner, I want to test the whole flow in Lemon Squeezy's test mode with test cards, so that nothing real is charged while building.
29. As a project owner, I want the webhook to refuse any request whose signature does not match, so that nobody can give themselves Pro.
30. As a project owner, I want a webhook delivered twice to change nothing the second time, so that retries are safe.
31. As a project owner, I want a webhook that arrives late (an older state after a newer one) to be ignored, so that out-of-order delivery never downgrades a paying user.
32. As a project owner, I want each webhook stored (event name, subscription id, event time, outcome) for 90 days, so that I can investigate a complaint.
33. As a project owner, I want webhooks to be matched to an account by an id I put in the checkout, never by email alone, so that one payment can't upgrade a stranger.
34. As a project owner, I want a payment that arrives with no matching account to be held and reported, not discarded, so that a paying customer is never lost.
35. As a user on the phone, I want to see my plan and what it includes, so that I know my state on any device.
36. As a user on the phone, I want no upgrade button or link to a web checkout inside the iPhone and Android apps until app-store rules are checked, so that the app isn't rejected.
37. As a phone user who pays on the desktop, I want Pro to appear on the phone after its next sync, so that one purchase covers all my devices.
38. As a free user, I want hosted AI to tell me it is a Pro feature (with Upgrade) when I try it, rather than failing silently, so that the reason is clear.
39. As a Pro user, I want hosted AI to work with a monthly allowance that I can see (used and remaining), so that I know how much is left.
40. As a Pro user who used the allowance, I want a clear message and the date it resets, with local planning still working, so that nothing else stops.
41. As a free user, I want to keep using my own AI key where that exists, so that AI is never the only reason to pay.
42. As a user, I want AI to run only when I trigger it (D143) and only on what I choose to send, so that paying does not change my privacy.
43. As a development build user (the owner), I want development builds to keep returning Pro limits for every account (Pro spec), and release builds to read the real plan, so that testing is easy and release is honest.
44. As a project owner, I want one function (`plan_limits`) to be the only place a plan is read, so that no feature checks the plan itself (Pro spec acceptance).
45. As a user, I want the Account page to say "plan" and "Pro", never "subscription" or "premium", so that the words match the rest of the app.
46. As a project owner, I want the privacy page and terms to name Lemon Squeezy as the payment processor and say what is shared (email and account id), so that D346's rule holds.
47. As a project owner, I want a free trial not to exist in v1 of this feature, so that there is no trial-abuse case to build.

## Implementation Decisions

This spec extends `docs/specs/v1.5-pro.md`; read that first. Everything it decides stays: prices, limits, merchant of record, system-browser checkout, the `subscriptions(account, status, plan, renews_at)` table written by a signature-verified webhook, `plan_limits` as the only reader, "nothing is deleted", Manage billing through the customer portal, development builds returning Pro. This spec only adds.

**Current state to correct.** The latest `plan_limits` is a fixed function that returns the Pro numbers for everyone, with no device limit and no reading of any table. The Pro spec's "v1.4 call sites" exist for share members and storage, but device limits do not. This spec makes `plan_limits` read the `subscriptions` row and return Free numbers when there is none, with development builds (a server setting, off in production) forcing Pro.

**Table.** `subscriptions`: one row per account, keyed by account. Columns beyond the Pro spec: Lemon Squeezy subscription id, customer id, variant (monthly or yearly), status, `renews_at`, `ends_at` (set when cancelled), `last_event_at` (the provider's event time of the newest event applied), `grace_until`. A second table, `payment_events`, stores each webhook once: event id, event name, subscription id, provider event time, outcome, received at; kept 90 days. Both are unreadable by clients except the owner's own subscription row (read-only). Server migration with the usual version bump (D289).

**Account matching.** The checkout link is created by a server function that signs in the user, then creates the Lemon Squeezy checkout with the Momentum account id in its custom data and the account email prefilled. The webhook reads the account id from the custom data. Email is never used to match. A webhook with no valid account id is stored as unmatched in `payment_events` and reported to the owner.

**Webhook function.** A new Edge Function verifies the signature header (HMAC-SHA256 of the raw body with the signing secret) before reading anything, refuses mismatches with 401, and is idempotent: an event id already in `payment_events` returns 200 with no change. Ordering: each event carries the provider's event time; an event older than the row's `last_event_at` is recorded and ignored. Because Lemon Squeezy sends the full subscription object each time, the function applies state from the object (status, renewal date, end date, variant), not from the event name alone, so a missed intermediate event cannot leave the row wrong.

**Status mapping.** Lemon Squeezy statuses map to Momentum's closed set:
- active, on_trial: `active` (Pro).
- past_due: `grace` (Pro, with the payment notice) until `grace_until`, set from the provider's retry window.
- unpaid, expired: `ended` (Free).
- cancelled: still Pro until `ends_at`, then `ended`. Shown as "Pro until <date>".
- paused: `ended` for limits; resumes on unpause.
- refunded, or a dispute lost or opened (reported on the subscription or order): `ended` immediately.
A scheduled job also moves `grace` and cancelled rows to `ended` at their date, so the app doesn't depend on a last webhook arriving. This is a state machine, listed so it can't drift:

```
type PlanState = "free" | "active" | "grace" | "cancelling" | "ended"
```
(`free` and `ended` return Free limits; `ended` means "was Pro".)

**Grace and downgrade.** Grace is the span in which Lemon Squeezy is still retrying the card; the app shows the notice and keeps Pro. When it ends the account returns to Free limits and the Pro spec's rules run (nothing deleted, new additions refused, oldest extra device signed out after 7 days' notice). Two-way calendar sync pauses and keeps its events (see `calendar-sync-hardening`). Hosted AI stops; local features are untouched.

**Mid-cycle changes.** Switching monthly and yearly, and the credit for it, is done by Lemon Squeezy in its portal. Momentum reads the new variant and renewal date from the webhook and does no money maths.

**Refunds and disputes.** Lemon Squeezy handles the dispute process and the money. Momentum only ends Pro when told (a refund or dispute event), and never deletes data.

**Hosted AI gate.** The AI function (D144, built in the `auto-scheduler` spec) calls `plan_limits` and refuses free accounts with a typed "needs Pro" answer that the app turns into an Upgrade prompt. For Pro it meters a monthly allowance per account; the number is a product decision (default below) and lives in the limits function so there is one place to change it. Bring-your-own-key AI, where it exists, is unaffected and never checks the plan. Amends D144 (the meter now exists) and D266 (hosted AI joins the Pro table). Record a new D-number.

**Phone.** The phone reads the plan like any synced value and shows it in Settings → Account, with no Upgrade link and no checkout. Apple's rules for digital subscriptions (in-app purchase, or limited external-link allowances that differ by country and change) and Google Play's billing rules need a decision before the phone links out; the default is a read-only plan row with the text "Manage your plan on the desktop app or the website". Revisit when the store accounts exist.

**Business details.** Before going live, the Lemon Squeezy store's legal name, ABN, address, tax details, bank account and support email must match the entity the project moves to (the repo move and ABN decisions in the project's notes). This is a launch checklist item, not code; a live webhook secret and test-mode secret are kept apart.

**Test mode.** Lemon Squeezy has a test mode with test cards and its own webhook secret. The function reads which secret to use from the environment and records whether an event was a test; test events never touch a production account. The Pro spec's real-app check runs in test mode.

**Privacy and terms.** Add Lemon Squeezy to the privacy page and terms as the payment processor, and the hosted AI call as a new network call. Amends D190 and D266 only where stated; record a new D-number.

## Testing Decisions

A good test posts a webhook (with a computed signature, or a deliberately wrong one) to the function and then asks `plan_limits` what plan the account has, or asks for a share invite or upload, and asserts the answer. It does not inspect the table layout.

**Seam: the webhook function's entry point, with the real limits function behind a local database**, as in the existing server tests and in the Deno style of the calendar function tests. One seam covers signature, idempotency, ordering, mapping and downgrade.

Cases:
- A bad or missing signature is refused and changes nothing.
- Created, renewed, cancelled, expired and resumed events give the right plan.
- The same event twice, and an older event after a newer one, change nothing.
- A payment-failed event keeps Pro until the grace date, then Free (with the clock moved).
- A refund or lost dispute ends Pro at once; data is intact.
- A webhook with no or a wrong account id is held as unmatched.
- Limits at each boundary for Free, Pro and a downgraded account with too many devices, members and files (the Pro spec's tests).
- A free account is refused hosted AI with the "needs Pro" answer; a Pro account is metered and stops at the allowance.
- Development mode forces Pro; production mode does not.

Prior art: the existing server tests for sync and shares, and the calendar function tests for signed values and fake HTTP.

The full buy, upgrade, cancel and limit flow is checked by hand once in Lemon Squeezy's test mode (the Pro spec's real-app check).

## Out of Scope

- Free trials and coupons.
- Selling anything other than Pro (no one-off purchases, tips or team plans).
- In-app purchase on iOS and Android.
- Our own tax, invoicing or refund handling.
- Usage-based billing for AI beyond the monthly allowance.
- Annual price changes for existing customers.
- Choosing the AI model or what AI does (that is `auto-scheduler`).

## Further Notes

- Depends on `auto-scheduler` (what hosted AI is), and is depended on by `calendar-sync-hardening` (Pro gates two-way sync) and `server-push` (no plan check planned; pushes are free).
- Conflicts and gaps found: D266 and the Pro spec say device registration, invites and uploads "already call" `plan_limits` and that development builds return Pro. Today the function ignores plans entirely and has no device limit; this spec adds both. The glossary says to avoid "subscription" in UI copy for Pro, so the table may be called `subscriptions` but every screen says "plan".
- Open questions, with defaults:
  1. Hosted AI monthly allowance for Pro. Default: 300 AI requests a month, shown as used and remaining.
  2. Grace period length. Default: follow Lemon Squeezy's retry window (about two weeks) rather than a Momentum number.
  3. Phone upgrade link. Default: none until the store accounts exist and the current Apple and Google rules are checked.
  4. Does a free account get a small hosted-AI taste (for example 5 requests, once)? Default: no.
  5. Refund policy window to state in the terms. Default: the Lemon Squeezy default, stated as is.
