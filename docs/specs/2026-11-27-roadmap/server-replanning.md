# Server-side replanning

Momentum task: "Server-side replanning (rebuild the plan when the calendar changes, app closed)" (Ai Features list).

## Problem Statement

A meeting is moved at 11 p.m. in Google Calendar. Momentum is closed on every device, so the plan still shows a task on top of that meeting. The user opens the app at 8 a.m. and either sees a wrong day or watches it reshuffle in front of them. A planner that is only right while open isn't one the user can trust at the start of the day.

## Solution

When a connected calendar changes, the server rebuilds the user's plan, even with every app closed. The user opens Momentum and the day is already right, with a short note of what moved overnight and why.

- Calendar changes arrive by push (webhooks) and are collected for a short quiet period, then planned once.
- The server runs exactly the same planner as the app (`auto-scheduler`) in the user's own time zone, and writes plan blocks that sync to every device.
- It never moves a hand-placed task, never overwrites something the user is editing, and records a "what moved and why" summary.

## User Stories

1. As a user, I want the plan to update when my Google or Outlook calendar changes while Momentum is closed, so that the day is right when I open it.
2. As a user, I want a burst of calendar changes (a bulk reschedule, an import) to produce one rebuild, not dozens, so that my plan doesn't flicker.
3. As a user, I want the rebuild to wait a short quiet period (default 60 seconds) after the last change, so that I don't get a plan built on a half-finished edit.
4. As a user, I want the rebuild limited to an upper bound of one per few minutes, so that a noisy calendar can't churn the plan.
5. As a user, I want hand-placed (timed) tasks never moved by the server, so that my own decisions are safe.
6. As a user, I want blocks that have started or passed left alone, so that history isn't rewritten overnight.
7. As a user, I want blocks inside the freeze window (the next 2 hours) left alone by overnight changes unless a meeting directly overlaps them, so that the hour I'm about to work doesn't jump.
8. As a user editing a task on my phone while the server rebuilds, I want my pending edit never overwritten, so that I don't lose work.
9. As a user, I want a rebuild that was based on older data than a newer edit to be discarded and rerun, so that the plan always reflects my latest edit.
10. As a user, I want the server to plan in my own time zone, not the server's, so that 9:00 means 9:00 for me.
11. As a user who has travelled and changed zone on my device, I want the server to use my latest zone, so that the plan follows me.
12. As a user, I want to open the app and see "While you were away: 3 blocks moved" with each change and its reason, so that nothing surprises me.
13. As a user, I want each reason to be specific ("Meeting 'Sprint review' moved to Thu 10:00 and overlapped 'Report'"), so that I understand the cause.
14. As a user, I want the summary to disappear once I've seen it and to stay in an activity history I can open, so that I can check later.
15. As a user, I want to undo an overnight rebuild in one click, restoring the previous blocks, so that a bad one is cheap to reverse.
16. As a user, I want the server to stay quiet when nothing moved, so that I only see summaries that matter.
17. As a user, I want a calendar change that doesn't affect any block (a meeting on a free evening) to cause no rebuild, so that stability is the default.
18. As a user, I want an all-day Free event to be ignored and a Busy one honoured, exactly as on my device, so that results are the same everywhere.
19. As a user, I want the server's plan and my device's plan to be identical for the same data, so that opening the app never changes it.
20. As a user whose server rebuild fails, I want the app to rebuild locally on open, so that I'm never left with a stale plan.
21. As a user with rebuilds turned off, I want a Settings switch for "Keep my plan up to date when the app is closed", so that I choose server involvement.
22. As a free user, I want to be able to use this feature only if Pro includes it, with a clear explanation, so that the paywall is visible.
23. As a Pro user, I want the feature on by default after I connect a calendar, so that it just works.
24. As a user, I want a way to see when the server last rebuilt my plan and why, so that I can tell when it's stale.
25. As a user who disconnects a calendar, I want pending rebuilds for it dropped, so that nothing runs for data that's gone.
26. As a user who deletes their account, I want queued rebuilds and stored summaries deleted, so that nothing lingers.
27. As a user, I want the privacy page to list that task titles, durations and deadlines are processed on the server for this feature, so that I know what the server sees.
28. As a user, I want the server to never read task notes or attachments for planning, so that private text stays out of it.
29. As a user, I want the work to run without an AI call, so that overnight rebuilds are free and predictable and don't use my AI allowance.
30. As the owner of a shared list, I want the server to plan only the tasks assigned to me or personal to me in shared lists, so that I'm not planning other people's work.
31. As a user whose calendar has hundreds of changes at once (first connect), I want one initial rebuild after the first sync, not one per event, so that connecting is calm.
32. As a user, I want a daily server limit on rebuilds per account, with a visible message if reached, so that abuse is bounded and I know why it stopped.

## Implementation Decisions

**One shared planner.** The planner from `auto-scheduler` is bundled for Deno the same way `supabase/functions/calendar` bundles shared code, with a staleness test. The server never has its own planning rules. A rebuild is a pure function of a snapshot of inputs: given the same snapshot, the app and the server produce the same blocks (#13).

**Trigger.** `calendar-sync-hardening` delivers webhooks and watch-channel renewals. When a calendar change is applied to the account's synced events, the calendar function records a pending rebuild for the account with a due time (now plus the quiet period). Further changes push the due time later, up to a maximum wait (default 5 minutes) so a continuous stream still rebuilds. A scheduled job (the existing cron mechanism) picks up due rows and runs a rebuild; this is the debounce. A rebuild runs only when a change touched an event that overlaps a block or the planning window, otherwise the pending row is cleared without planning.

**Snapshot and conflict handling.** The rebuild reads the account's tasks, events, settings, plan blocks and records the highest update stamp it saw (the plan revision). It writes blocks only if no input record has a newer stamp than that revision at write time (one conditional write); otherwise it discards and requeues. Writes use the same merge-and-stamp path as calendar writes, so devices receive them by normal sync. A device that is mid-edit holds a pending change that has not synced; when it does sync the stamp is newer, so the next rebuild includes it, and a device-side pending change is never lost because the server only touches plan blocks, never tasks.

**Time zone.** The user's IANA zone is stored in synced settings by the device (updated when the device zone changes). The server reads it and passes it to the planner. If the zone is missing, the server skips planning and the app rebuilds on open (never guess the server's zone).

**What moved and why.** After a successful rebuild the server diffs old and new blocks and stores one summary record per rebuild: a list of moved, added, removed and unfit items, each with a reason code (event added, event moved, event removed, task changed, deadline pressure) and the triggering event title. The summary is synced and shown once on open; it is also written to the activity history of `agent-activity-log` as an event from the "planner". Reason codes come from the planner's diff, not from free text. Notes are never sent to the server by the planner and never included in summaries.

**Undo.** The summary keeps the previous blocks so "Undo" restores them as one write.

**Limits and gating.** Per-account rebuild cap per day (default 48). Feature available to Pro (amends D266: record a new D-number) and gated by the entitlement from `payments-lemon-squeezy`. A Settings switch controls it. No AI is called.

**Shared lists.** Only the account's own tasks and tasks assigned to it are inputs (existing share model, D262).

**Privacy and data deletion.** New server-side processing is declared on the privacy page (D346). Queue rows and summaries are removed with the account.

**Amendments.** D345 (calendar function) gains an enqueue step; D346 covers it; D266 gains the Pro line; ADR 0001 (local-first) is respected because the app still plans locally without any account. Consider an ADR if the "server and app produce identical plans from shared bundled code" decision is kept.

## Testing Decisions

A good test supplies a snapshot and a sequence of change events with times, and asserts the plan blocks written, the summary and the number of rebuilds. It doesn't peek at the queue's internals.

- **Seam: the rebuild handler of the Edge Function**, with a fake clock and an in-memory data layer (the pattern used by the calendar function's `app_test.ts`). Cases: a burst of 50 changes causes one rebuild, the maximum wait forces a rebuild under a continuous stream, a change that touches nothing causes none, hand-placed tasks unmoved, a newer user edit between read and write discards and requeues, the zone from settings is used (not the server's), missing zone skips, daily cap reached, summary reasons correct, undo restores, shared-list tasks of others excluded, disconnected calendar dropped.
- Parity: the planner's own tests (`auto-scheduler`) plus one test that the bundled planner equals the source planner for a fixed snapshot (the existing bundle-staleness test pattern).
- Prior art: `supabase/functions/calendar/app_test.ts`, `calendarSync.test.ts`, `serverStatus.test.ts`, and the server tests that run against `supabase start`.

## Out of Scope

- Planning from email or chat content.
- Push notifications to the phone when the plan changes (the summary shows on open).
- Server-side AI calls, and planning for users with no account.
- Resolving calendar conflicts between providers (that is `calendar-sync-hardening`).
- Rebuilding for calendar subscriptions (.ics) that the server doesn't fetch.

## Further Notes

- Depends on: `auto-scheduler` (the planner, plan blocks, freeze window, reason codes), `calendar-sync-hardening` (webhooks, reliable change detection, renewals), `agent-activity-log` (history of overnight changes), `payments-lemon-squeezy` (Pro entitlement). `study-mode` sessions are planned like any other item.
- Conflicts found: D345 says push notifications (webhooks/watch channels) are left out, so this spec is blocked until that hardening lands; the zone isn't stored in synced settings today, so a settings field is needed; ADR 0007 says only the main window writes, but plan blocks are derived sync records written through the same merge path as the calendar function, so this is consistent, as long as the server writes blocks and never tasks.
- Open questions for the user:
  1. Pro-only (default) or free for one connected calendar?
  2. Quiet period 60 s and maximum wait 5 min: change?
  3. Freeze window 2 hours: change?
  4. Should the overnight summary also be emailed or pushed (default: no)?
