# Plans and limits

Momentum task: "Free, Pro and Pro + AI limits" (launch). Decisions: D266, D404, D405.

## Problem Statement

Momentum is about to sell three plans, but the server doesn't know about plans. `plan_limits(p_account)` (latest in `supabase/migrations/20261118030000_sync_quota.sql`) is `immutable`, ignores its argument and returns the same Pro numbers for everyone. Nothing limits devices. The calendar sync function, the hosted MCP function and the web app check no plan. The apps can't show which plan an account is on.

## Solution

Make `plan_limits` the one place a plan is read, and make every paid feature ask it.

- A `subscriptions` table holds each account's plan. Spec 02 (Paddle) writes it; this spec only reads it. No row means Free.
- `plan_limits` reads that row and returns the limits and feature flags for Free, Pro or Pro + AI.
- Each gate calls `plan_limits` on the server and answers with a typed error the apps turn into a clear message.
- A `my_plan()` RPC lets the apps show the plan, the limits and current usage.
- Development servers force a plan with a server setting, so building and testing never needs a payment.

## Limits

| Key | Free | Pro | Pro + AI | Enforced in |
|---|---|---|---|---|
| `devices` | 2 | null (unlimited) | null | `sync_push` |
| `share_members` | 3 | 25 | 25 | invite path in `20261114020000_shares.sql` (already calls it) |
| `storage_bytes` | 100 MB | 10 GiB | 10 GiB | `attachments` insert policy (already calls it) |
| `sync_rows`, `sync_bytes` | unchanged (250 000, 256 MiB) | same | same | `sync_usage_track` (already calls it) |
| `backups_keep` | 7 | 90 | 90 | `backups_room()` and the client prune |
| `history_days` | 90 | 365 | 365 | client prune of `task_activity` |
| `calendar_sync` | false | true | true | `calendar` Edge Function |
| `school_sync` | false | true | true | spec 05's function |
| `hosted_mcp` | false | true | true | `mcp` Edge Function |
| `web_app` | false | true | true | `sync_push` for a new `web` device |
| `ai_requests` | 0 | 0 | 200 a month | spec 04's function |

Trash stays 30 days for everyone, because the privacy page promises deleted content is cleared within 30 days (D227).

## User Stories

1. As a free user, I want every local feature to work with no plan check, so that paying is optional.
2. As a free user on a third device, I want sign-in to succeed but sync to say "Free syncs 2 devices. Remove one in Settings → Account or upgrade", so that I know exactly what to do.
3. As a user, I want removing a device in Settings → Account to free its slot at once, so that I can switch devices without paying.
4. As a Pro user, I want any number of devices, so that the limit never shows.
5. As a user whose Pro ended, I want my extra devices to keep syncing for 7 days with a notice naming the date, so that I can choose which to keep.
6. As a user whose Pro ended more than 7 days ago, I want my 2 most recently used devices to keep syncing and the others to show the device-limit message, so that the rule is predictable.
7. As a free user inviting a fourth member to a shared list, I want the invite refused with "Free shares with up to 3 people", so that I know the reason.
8. As a free user over 100 MB of attachments, I want new uploads refused with the limit named, and existing files kept, so that nothing is lost.
9. As a free user, I want to keep up to 7 cloud backups, and up to 90 on Pro, so that the setting's range matches my plan.
10. As a free user, I want 90 days of change history, and a year on Pro, so that older changes can still be undone on Pro.
11. As a free user, I want "Connect Google Calendar" to explain that two-way sync is a Pro feature, with Upgrade, so that the reason is clear.
12. As a user whose Pro ended, I want calendar sync to pause with "Paused: two-way sync needs Pro", keeping every synced event, so that nothing disappears.
13. As a free user, I want an AI agent using hosted MCP to get a clear "needs Pro" error, so that the agent can tell me why.
14. As a free user signing in to the web app, I want a screen that says the web app is part of Pro, with Upgrade and sign out, so that I'm not left with an empty app.
15. As a user, I want Settings → Account to show my plan, what it includes, and my usage (devices, storage, AI requests), so that I know where I stand.
16. As a phone user, I want the same plan details on the phone, so that every device agrees.
17. As a user, I want a plan change to show in the app within a minute of focusing it, so that I don't need to restart.
18. As a signed-out user, I want the app to behave as today, so that local use never meets a plan.
19. As the owner on a development server, I want every account to get the plan set in a server setting, so that I can test every gate without paying.
20. As the owner, I want no feature to check a plan anywhere except through `plan_limits`, so that changing a limit is one edit.

## Implementation Decisions

**Domain (pure, `src/domain/plans.ts` + test).**
```ts
type Plan = "free" | "pro" | "pro_ai";
type PlanState = "free" | "active" | "grace" | "cancelling" | "ended"; // spec 02 owns transitions
type PlanLimits = { devices: number | null; shareMembers: number; storageBytes: number;
  backupsKeep: number; historyDays: number; calendarSync: boolean; schoolSync: boolean;
  hostedMcp: boolean; webApp: boolean; aiRequests: number };
type PlanInfo = { plan: Plan; state: PlanState; renewsAt: string | null; endsAt: string | null;
  graceUntil: string | null; limits: PlanLimits; usage: { devices: number; storageBytes: number; aiRequests: number } };
type PlanBlock = { kind: "needs_plan"; feature: "calendar_sync" | "school_sync" | "hosted_mcp" | "web_app" | "ai"; plan: Plan }
  | { kind: "limit"; limit: "devices" | "share_members" | "storage_bytes" | "ai_requests"; max: number };
```
`parsePlanInfo(json)` validates `my_plan()` output at the boundary (unknown plan → Free). `parsePlanBlock(error)` maps server error codes to `PlanBlock`. `planBlockText(block)` gives the one-line message for every case. Every message names the limit and the plan that lifts it.

**Server.**
- New migration: `subscriptions(account_id uuid primary key references auth.users on delete cascade, plan text check (plan in ('pro','pro_ai')), state text, renews_at, ends_at, grace_until, ended_at, provider ids…)`. Spec 02 adds the provider columns; this spec creates the table with `account_id, plan, state, renews_at, ends_at, grace_until, ended_at, updated_at`. RLS on, no client policies: clients read it only through `my_plan()`.
- Replace `plan_limits(p_account)`: `stable security definer`, `search_path = ''`. Effective plan = `server_secrets.force_plan` when that row exists, else the `subscriptions` row's plan when its state is `active`, `grace` or `cancelling`, else `free`. Return the keys in the table above, plus `plan`. Keep the existing callers working: same keys `share_members`, `storage_bytes`, `sync_rows`, `sync_bytes`.
- `my_plan()`: `security definer`, uses `public.me()`, returns `PlanInfo` as JSON, including usage (`count(*)` of devices, `storage_used()`, the month's AI count from spec 04's table once it exists, else 0).
- **Devices** in `sync_push`: when the device id is new for the owner and `devices` is not null and the owner already has that many, raise `device_limit` (keep the errcode scheme the quota error uses). After a downgrade: when the count exceeds the limit and `subscriptions.ended_at` is more than 7 days ago, refuse pushes from any device not among the `devices` most recently seen. Before that, accept them; `my_plan()` reports `devicesOverUntil` so the app can show the date.
- **Web app** in `sync_push`: today `sync_push(p_device, p_schema, p_patches)` gets no platform; the client sets it afterwards with `devices.update({platform})` (`src/lib/sync/engine.ts`). Add a parameter `p_platform text default null` (a new migration redefining `sync_push`, latest in `20261127050000_sync_revive_clock.sql`), write it on the device insert, and have every client pass it (desktop `src/main.tsx`, phone `mobile/src/boot.ts`, and `'web'` from the web app). A new `web` device on a plan without `web_app` raises `needs_plan` with feature `web_app`. Existing web devices after a downgrade follow the device rule above. This is a soft gate: a modified client could claim another platform, which is acceptable because the device limit still applies.
- **Backups**: `backups_room()` and the `backups_cap` trigger (`20261202010000_audit_hardening.sql`) both hard-code 70 files; both compare against `backups_keep + 3` instead.
- **Development**: create `supabase/seed.sql` (already listed in `supabase/config.toml`'s `sql_paths`, but missing) to insert `server_secrets('force_plan','pro_ai')`. Production has no such row. A test asserts that without the row, a new account is Free.

**Edge Functions.**
- `calendar` (`supabase/functions/calendar/app.ts`): `/connect/<provider>` returns 403 `{error:"needs_plan", feature:"calendar_sync"}` without `calendar_sync`. The `/cron` sync skips such accounts and sets `calendar_accounts.error = 'needs_plan'` without touching their events. When the plan returns, the next cron clears the error and syncs.
- `mcp` (`supabase/functions/mcp/app.ts`): after the bearer resolves to an account, a plan without `hosted_mcp` gets a JSON-RPC error with code `-32001` and message "Hosted MCP is part of Momentum Pro. The local MCP server in the desktop app is free." The approve page shows the same text instead of the consent form.

**Clients.**
- `src/lib/sync/plan.ts`: `loadPlan()` calls `my_plan()`, parses it, and stores it in the account store. It runs on sign-in, when a window gains focus (at most once a minute), and on demand after checkout (spec 02). Signed out: no plan, and nothing is gated.
- Errors from `sync_push`, share invites, uploads, the calendar connect call and AI calls go through `parsePlanBlock` and show `planBlockText` in the existing toast or inline error, with an Upgrade action where a desktop checkout exists (spec 02; until then, no action).
- Settings → Account (`src/features/settings/AccountSection.tsx`, phone `mobile/src/app/account.tsx`): a Plan block with the plan name, state line ("Renews 3 Jan", "Pro until 3 Jan", "Payment didn't go through"), the limits as a short list, and usage bars for devices, storage and AI requests. Spec 02 adds the buttons.
- Backups (`src/db/backup.ts`, `DataSection.tsx`): the keep control's maximum is `limits.backupsKeep` when signed in, 7 when signed out (local backups only). `AutoBackup.keep`'s validator accepts up to 90.
- Change history: `expiredEntries` in `src/domain/changeHistory.ts` already takes a `days` argument. Thread a `days` parameter through the private `pruneLog()` in `src/db/repo.ts` and pass `limits.historyDays` when signed in, else `KEEP_DAYS` (90).
- Web app: after sign-in, a plan without `web_app` shows a full-panel screen ("The web app is part of Pro") with Upgrade and Sign out, and never opens the database.

**Amendments.** D266's "every local feature free" stays. D266's "development builds give every account Pro" becomes the server setting above, because a build can't be trusted to say what it is. Record as D405.

## Testing Decisions

- **Domain:** `plans.test.ts` covers `parsePlanInfo` (bad input becomes Free), `parsePlanBlock` for each server code, and `planBlockText` for every block.
- **Server seam:** `supabase/tests/plans.test.ts` sets a `subscriptions` row (or none), then calls the real paths: `sync_push` from a third device, a fourth invite, an upload over quota, `my_plan()`. It asserts on the outcome, not on table layout. It also covers the 7-day device grace with the clock moved, `force_plan` on and off, and a `web` device on Free. Prior art: `supabase/tests/shares.test.ts`. Update its existing assertion that the plan is "pro".
- **Functions:** `calendar/app_test.ts` gains connect-refused and cron-paused cases; add an `mcp` test for the `-32001` error.
- **Real app:** with `force_plan` removed locally, sign in on a third device and see the message; remove a device and see sync resume.

## Out of Scope

- Payments, upgrade buttons and plan changes (spec 02).
- What AI does (spec 04) and school sync itself (spec 05).
- Per-feature trials.

## Further Notes

- `plan_limits` is `immutable` today, so Postgres may cache its result inside a statement. Making it `stable` is required, not cosmetic.
- Open questions, with defaults:
  1. Free backups kept. Default: 7 (today's default setting). Users with a higher setting are clamped to 7, and the next upload prunes the rest.
  2. Should the phone count as one of the 2 free devices? Default: yes; every device counts.
