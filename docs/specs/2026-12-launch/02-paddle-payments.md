# Paddle payments

Momentum task: "Sell Pro and Pro + AI through Paddle" (launch). Decisions: D190, D266, D404, D406. Replaces `docs/specs/2026-11-27-roadmap/payments-lemon-squeezy.md` (Lemon Squeezy isn't taking new sellers) and keeps its rules.

## Problem Statement

Spec 01 makes the server read a plan from `subscriptions`, but nothing writes that table. There's no checkout, no webhook, no billing page and no way to change plans. Paddle (Paddle Billing, not Paddle Classic) is the merchant of record, so it collects VAT and sales tax and issues invoices. Momentum must never touch a card or do tax maths.

## Solution

- Upgrade opens Paddle's checkout in the system browser, on a checkout page on Momentum's website.
- A signature-checked webhook is the only thing that changes a plan. It's safe to receive twice, late or out of order.
- Manage billing opens Paddle's customer portal (card, invoices, cancel).
- Switching between Pro and Pro + AI, or monthly and yearly, goes through a server endpoint that asks Paddle to change the subscription, prorated.
- The phone shows the plan but never links to checkout.
- Everything is built and tested in Paddle's sandbox before any real charge.

## Paddle setup (owner, in the dashboard)

Four prices on two products: Pro monthly, Pro yearly, Pro + AI monthly, Pro + AI yearly. The default payment link points to `https://<domain>/checkout`. Webhook destination: the `billing` function's `/webhook`. Events: `subscription.created`, `subscription.updated`, `subscription.activated`, `subscription.canceled`, `subscription.past_due`, `subscription.paused`, `subscription.resumed`, `transaction.completed`, `adjustment.created`, `adjustment.updated`. Sandbox and live each have their own API key and webhook secret.

## User Stories

1. As a free user, I want an Upgrade button in Settings → Account that shows Pro and Pro + AI side by side with what each adds, so that I can choose.
2. As a user, I want to pick monthly or yearly, with the yearly saving shown, before I pay.
3. As a user, I want checkout to open in my browser on Momentum's website, so that I pay on a page I trust.
4. As a user, I want the app never to ask for or see my card.
5. As a user, I want the app to show my new plan within about a minute of paying, without a restart.
6. As a user, I want my plan tied to my Momentum account, not to the email I typed at checkout.
7. As a user, I want Manage billing to open Paddle's portal, so that I can change my card, get invoices or cancel.
8. As a user, I want to cancel any time and keep my plan until the paid period ends, shown as "Pro until 3 Jan".
9. As a user, I want to undo a cancellation before it ends.
10. As a Pro user, I want to move to Pro + AI (or back) and between monthly and yearly from Settings, charged fairly for the change, so that I never pay twice for the same time.
11. As a user whose renewal failed, I want a calm notice with a link to update my card, and to keep my plan while Paddle retries.
12. As a user whose retries ran out, I want my account to fall back to Free, with nothing deleted.
13. As a user who was refunded or charged back, I want my plan to end then, with nothing deleted.
14. As a user who pays again after a downgrade, I want every limit to lift at once.
15. As a user in a country with VAT or sales tax, I want tax shown at checkout and a valid invoice (Paddle does this).
16. As a phone user, I want to see my plan, and the line "Manage your plan on the desktop app or the website", with no checkout link.
17. As a phone user who paid on the desktop, I want the phone to pick up the plan through `my_plan()`.
18. As the owner, I want a webhook with a bad signature refused and nothing changed.
19. As the owner, I want a repeated webhook to change nothing, and an older event after a newer one ignored.
20. As the owner, I want webhooks matched by the account id I put in the checkout, never by email.
21. As the owner, I want a payment with no matching account held and reported, never dropped.
22. As the owner, I want each webhook logged (event id, type, subscription id, time, outcome) for 90 days.
23. As the owner, I want sandbox events never to touch production accounts.
24. As the owner, I want the privacy page and terms to name Paddle and say what it receives (email, account id, country), and the site to have the pricing page and refund policy Paddle's review asks for.

## Implementation Decisions

**State machine** (from the Lemon Squeezy spec, unchanged). `PlanState` in `src/domain/plans.ts` (spec 01): `free | active | grace | cancelling | ended`. Paddle statuses map as:
- `active`, `trialing` → `active`.
- `past_due` → `grace`, with `grace_until` from the subscription's next retry window (default 14 days if Paddle gives none).
- `active` with `scheduled_change.action = 'cancel'` → `cancelling`, `ends_at` = the change's `effective_at`.
- `canceled`, `paused` → `ended`, `ended_at` = event time.
- An `adjustment` of type refund or chargeback for the subscription's latest transaction, once approved → `ended` at once.

Write the mapping as a pure function, `applyPaddleEvent(row | null, event) → row | null`, in `src/domain/billing.ts` with a test for every row of the list. The Edge Function bundles it the way `calendar` bundles `core.ts` (`scripts/bundle-inbound.mjs`, add `billing` to `FUNCTIONS`).

**Tables** (server migration).
- `subscriptions` (from spec 01) gains `paddle_subscription_id`, `paddle_customer_id`, `price_id`, `interval` (`month | year`), `last_event_at`, `sandbox boolean`.
- `billing_events(event_id text primary key, type, subscription_id, occurred_at, outcome text, account_id null, received_at)`. A daily pg_cron job deletes rows older than 90 days. No client policies.
- A daily pg_cron job moves `grace` rows past `grace_until` and `cancelling` rows past `ends_at` to `ended`, so the plan never depends on a last webhook arriving.

**`billing` Edge Function** (`supabase/functions/billing/`, `index.ts` + `app.ts` + `app_test.ts`, `verify_jwt = false` in `config.toml`, as `calendar` does):
- `POST /checkout` (user JWT, checked with `db.auth.getUser`): body `{price: "pro_month" | "pro_year" | "pro_ai_month" | "pro_ai_year"}`. Maps it to a Paddle price id from env, creates a transaction through Paddle's API with `custom_data: {account_id}` and the account email as the customer email, and returns the transaction's checkout URL. Refuses if the account already has an `active`, `grace` or `cancelling` row (use `/change` instead).
- `POST /change` (user JWT): body `{price}`. Updates the Paddle subscription's items to the new price with immediate proration. The webhook then writes the result.
- `POST /portal` (user JWT): creates a customer portal session for the account's Paddle customer and returns its URL.
- `POST /webhook`: verifies the `Paddle-Signature` header (`ts=…;h1=…`: HMAC-SHA256 of `ts + ":" + raw body` with the endpoint secret, constant-time compare, refuse if `ts` is more than 5 minutes old) before parsing anything. Then: event id already in `billing_events` → 200 and no change. Event older than the row's `last_event_at` → log as `stale` and ignore. Otherwise apply `applyPaddleEvent` and write the row, logging the outcome. No `account_id` in `custom_data` → log as `unmatched` and return 200.
- Env: `PADDLE_ENV` (`sandbox | production`), `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `PADDLE_PRICE_PRO_MONTH`, `PADDLE_PRICE_PRO_YEAR`, `PADDLE_PRICE_PRO_AI_MONTH`, `PADDLE_PRICE_PRO_AI_YEAR`. Document them in a new `docs/billing-setup.md`.

**Checkout page** (`site/checkout.html`, on the website's domain, which Paddle must approve). It loads Paddle.js, initialises it with the client-side token for the right environment, and opens the checkout for the `_ptxn` transaction id in the URL. Success shows "You're on Pro. Go back to Momentum." The app never loads Paddle.js.

**Desktop** (`src/features/settings/AccountSection.tsx`, plus a `PlanPicker` dialog in `src/features/settings/`):
- Free: Upgrade opens the picker (two plans, monthly/yearly segment, prices fetched from Paddle via the `billing` function or hard-coded display strings kept in one place; default: display strings in `src/domain/plans.ts`, checked by hand before launch). Continue calls `/checkout` and opens the URL with the opener plugin.
- After opening checkout, the app calls `loadPlan()` every 5 seconds for 2 minutes, or until the plan changes, then shows a toast "You're on Pro".
- Paid: Change plan (the picker, calling `/change`), Manage billing (`/portal`), and the state line from spec 01.
- `grace`: a notice in the Account block and a one-time toast, "Your payment didn't go through. Update your card", opening the portal.
- Gates from spec 01 that show an Upgrade action open the picker.

**Phone** (`mobile/src/app/account.tsx`): the plan block from spec 01 with the "Manage your plan on the desktop app or the website" line. No buttons that lead to payment.

**Web app**: Upgrade opens the same `/checkout` URL in a new tab.

**Site and legal**: `site/pricing.html` (plans, prices, what's included), a refund section in `site/terms.html` (default: Paddle's standard 14-day refund window, stated as such), Paddle named in `site/privacy.html` as payment processor with what it receives. Paddle reviews these pages before approving the account.

**Amendments.** D190 and D266: Paddle instead of Lemon Squeezy; three plans instead of one. Record as D406.

## Testing Decisions

- **Domain:** `billing.test.ts` covers `applyPaddleEvent` for every mapping, plus stale and repeated events.
- **Function seam:** `billing/app_test.ts` posts webhooks with a correctly computed signature, a wrong one, an old timestamp and a repeated event id, against a stub database client, and asserts the resulting row and log outcome. `/checkout`, `/change` and `/portal` run against a fake Paddle HTTP server. Prior art: `supabase/functions/calendar/app_test.ts`.
- **Server:** `supabase/tests/billing.test.ts`: after a webhook writes a row, `my_plan()` and `plan_limits` report the right plan; the daily job ends `grace` and `cancelling` rows at their dates.
- **Real check, sandbox:** buy Pro monthly with a Paddle test card, see the app turn Pro, invite a fourth member, switch to Pro + AI yearly, cancel, move the clock past the end, and see the fifth invite refused while existing members stay. Write the steps and results in the PR.

## Out of Scope

- In-app purchase on iOS or Android.
- Free trials, coupons, team plans, one-off purchases.
- Our own tax, invoicing or refund handling.
- What AI does or how it's metered (spec 04).

## Further Notes

- Depends on spec 01. Needs the domain and the new website live before Paddle approves the live account; sandbox works without them (point the sandbox payment link at a local or preview page).
- Open questions, with defaults:
  1. Prices. Default: Pro $3.99/month or $36/year, Pro + AI $7.99/month or $72/year, set in Paddle.
  2. Show live prices from Paddle or fixed strings? Default: fixed strings in one place, because prices rarely change and it saves an API call.
  3. Business details (legal name, ABN, payout account) must match the entity after the repo move. Owner checklist, no code.
