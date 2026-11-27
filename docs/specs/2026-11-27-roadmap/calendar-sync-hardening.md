# Calendar sync stays correct when things go wrong

Momentum task: "Calendar sync hardening (Google + Outlook two-way)" (Backend list).

## Problem Statement

Two-way Google and Outlook sync was built (PLAN D345) and has unit tests against a fake provider, but it has never run against a real account: the OAuth apps in `docs/calendar-sync-setup.md` were never created. Nobody knows whether it works on real data. Beyond that, the parts of calendar sync that fail in real life are not covered:

- A change in Google or Outlook only shows up in Momentum on the next 10-minute run, or when the user presses Sync now. The user sees stale events.
- Disconnecting, revoking access in Google or Microsoft, or letting a 7-day testing grant expire leaves the user with a quiet error line and no clear way to reconnect.
- The same event can appear on two calendars of one account (an invite you accepted on a shared calendar), and Momentum shows it twice.
- A delete on one side and an edit on the other has a rule (the provider wins if it changed the event), but the rule is not written down for users, and the log of what happened is missing.
- Events marked "free" in Google or Outlook (a birthday, an "out of office" hint, a holiday) are treated like busy ones, so the planner thinks the user is booked.
- Wiping the local database or signing in on a new device and syncing again must not create duplicate events.

## Solution

Verify D345 end to end with real accounts first, then close the gaps:

1. A short real-account checklist run once for Google and once for Outlook, and the results recorded.
2. Provider change notifications (Google watch channels, Microsoft Graph subscriptions) that only wake the function, which then always runs the normal incremental sync. Channels and subscriptions are renewed before they expire, and a catch-up sync runs after any gap.
3. A clear "Reconnect" state when the provider says the grant is gone, with a one-tap Reconnect, and no events deleted.
4. The same event on two calendars of one account shows once.
5. Busy or free is read from the provider and respected by anything that looks for free time.
6. One written conflict rule for delete against edit, and a sync log row for each conflict decision.

Nothing here changes what the user does day to day. Events just show up faster, stop being duplicated, and the error states say what to do.

## User Stories

1. As the project owner, I want a checklist for verifying Google sync against a real test account, so that I know D345 works before any user relies on it.
2. As the project owner, I want the same checklist for an Outlook.com account and a Microsoft 365 work account, so that both account types are proven.
3. As the project owner, I want each checklist step to record pass or fail in a file in the repo, so that "verified" means something.
4. As a user, I want to connect Google and see my events within a minute, so that I trust the connection worked.
5. As a user, I want a change I make in Google to appear in Momentum within a minute, not ten, so that my calendar isn't stale.
6. As a user, I want a change I make in Outlook to appear in Momentum within a few minutes, so that I don't need to press Sync now.
7. As a user, I want a missed notification to cost me at most one cron interval, so that a lost webhook never means a lost event.
8. As a user, I want the notification to only wake the sync, never to carry event data, so that a forged or replayed notification can't change my calendar.
9. As the function, I want to ignore a Google notification whose channel id and token don't match a channel I created, so that strangers can't trigger syncs.
10. As the function, I want to answer a Microsoft validation request by echoing the validation token as plain text within 10 seconds, so that a subscription can be created.
11. As the function, I want to check the `clientState` on each Microsoft notification, so that a forged notification is dropped.
12. As a user, I want Google watch channels renewed before they expire, so that fast sync doesn't quietly stop after a week.
13. As a user, I want Outlook subscriptions renewed before their (short, about three days) expiry, so that fast sync doesn't quietly stop.
14. As the function, I want one renewal job (the existing cron) that renews anything expiring within 24 hours, so that no new scheduler is needed.
15. As the function, I want to answer Microsoft's lifecycle notifications: `reauthorizationRequired` renews the subscription, `subscriptionRemoved` recreates it, `missed` triggers a catch-up sync.
16. As a user, I want a catch-up sync after any gap (a subscription that lapsed, a function outage, a failed renewal), so that changes made during the gap still arrive.
17. As the function, I want a missing or expired channel to fall back to the 10-minute cron without any error shown to the user, so that notifications stay an optimisation.
18. As the function, I want to stop a Google channel when the user disconnects, and delete the Graph subscription, so that the provider stops calling us.
19. As the function, I want a channel for each synced calendar to be created when the user ticks it and stopped when they untick it, so that I only hear about calendars the user chose.
20. As a user, I want a sync token that Google has expired (HTTP 410) to start a full read again without duplicating events, so that a long offline gap is harmless.
21. As a user, I want wiping my local database and syncing again to give me the same events, not copies, so that reinstalling the app is safe.
22. As a user, I want signing in on a new device to get calendar events through normal sync and not from a second provider read, so that two devices never create two sets of events.
23. As the function, I want provider events to use a deterministic Momentum id from calendar and external id, so that a retry or a full resync lands on the same record.
24. As a user, I want a recurring series from Google or Outlook to arrive as one series, so that my calendar isn't flooded with copies.
25. As a user, I want to change one occurrence of a Google series in Google and see that one occurrence changed in Momentum, so that exceptions work (a detached copy plus an exdate, D13).
26. As a user, I want to cancel one occurrence in Google and see it skipped in Momentum, so that I don't see a meeting that was cancelled.
27. As a user, I want to cancel one occurrence in Momentum and see it cancelled in Google, so that the change goes both ways.
28. As a user, I want deleting a whole series in Momentum to delete the whole series in Google, and deleting one occurrence to delete only that one, so that I never lose more than I asked.
29. As a user, I want an Outlook series to appear as the occurrences Outlook expands for the window, so that I see everything while series editing from Momentum stays unsupported for Outlook.
30. As a user, I want editing an Outlook occurrence in Momentum to change only that occurrence, so that I don't accidentally touch the series.
31. As a user, I want the same event on two of my calendars to show once, so that an invite I accepted into two calendars doesn't double up.
32. As a user, I want the dedupe to use the provider's own cross-calendar id (Google `iCalUID`, Graph `iCalUId`) plus the start time, so that two real events with the same title are never merged.
33. As a user, I want the copy I see to come from the calendar I can edit, and to follow the calendar that I ticked first when both are editable, so that edits go to a calendar that accepts them.
34. As a user, I want un-ticking one calendar to show the event from the other, so that it doesn't vanish.
35. As a user, I want an event the provider marks free to be shown as free, so that it doesn't block time.
36. As a user, I want all-day events marked free (birthdays, holidays) not to make a day look busy, so that the planner can still place tasks that day.
37. As a user, I want all-day events marked busy (a conference, travel) to count as busy for the whole day, so that nothing is scheduled over them.
38. As a user, I want busy or free to survive a round trip (Google to Momentum to Google), so that an edit in Momentum never silently flips it.
39. As a user who edited an event in Momentum while it was deleted in Google, I want the delete to win and the event to leave Momentum with a note in the sync log, so that Google stays the source of truth for events it owns.
40. As a user who deleted an event in Momentum while it was edited in Google, I want the Google edit to win and the event to come back, so that I never lose an edit made by someone else (for example the organiser).
41. As a user, I want the rule stated once in the help text of the connection: "if Google or Outlook changed an event since the last sync, its version wins", so that I know what to expect.
42. As a user, I want each conflict decision logged (event title, which side won, when), so that I can see why something changed.
43. As a user, I want the log to keep the last 50 entries per account and show them under the connection, so that it doesn't grow forever.
44. As a user who revoked Momentum's access in my Google or Microsoft account, I want sync to stop at once and show "Reconnect Google", so that I know what to do.
45. As a user whose connection needs reconnecting, I want my events kept, shown, and marked as not updating, so that I don't lose my calendar view.
46. As a user, I want Reconnect to keep my chosen calendars and my write calendar, so that I don't have to set up again.
47. As a user, I want a Google test-mode grant that expires after 7 days to show the same Reconnect prompt, so that it isn't a mystery.
48. As the function, I want a revoked grant to stop retrying every 10 minutes, so that we don't hammer the provider; I will retry only on reconnect.
49. As a user, I want a one-off provider outage (5xx, 429) to retry with backoff and show no error unless it lasts several runs, so that I'm not alarmed by blips.
50. As a user, I want disconnect to stop the channel, revoke the grant (Google), and offer to remove or keep the events, so that I stay in control (existing behaviour kept).
51. As a user, I want only people on Pro to be able to connect (D266), and an account that falls back to Free to stop syncing but keep its events, so that downgrade deletes nothing.
52. As the project owner, I want the function's logs never to contain tokens, event titles or emails, so that support doesn't leak data.
53. As the project owner, I want a short runbook line for each failure (revoked, expired channel, 429), so that I can respond without reading the code.
54. As a user of the phone app, I want Reconnect to say "open Momentum on your computer to reconnect" (connecting is desktop-only in v1), so that I'm not stuck.
55. As the project owner, I want the privacy page to say the function receives change notifications from Google and Microsoft, so that D346's rule holds.

## Implementation Decisions

**Verify first.** The first work item is not code: create the OAuth apps as written in `docs/calendar-sync-setup.md`, deploy the function, and run a recorded checklist on a real Google account, an Outlook.com account and a Microsoft 365 account: connect, pick calendars, pull, edit both ways, series with an edited instance, delete both ways, disconnect, reconnect, revoke from the provider's own page. Any failing step becomes a bug under this task before the notification work starts. Record the outcome as an amendment to D345 (new D-number): "verified on <date> against <account kinds>".

**Notifications only wake.** A new public route on the existing `calendar` function receives Google push notifications (headers `X-Goog-Channel-ID`, `X-Goog-Channel-Token`, `X-Goog-Resource-State`) and Microsoft notifications and lifecycle notifications. It never reads event data from the body. It checks the channel token or `clientState` against the account's stored secret, then runs the same `syncAccount` used by cron and by the apps, behind the same per-account lease, so overlapping wake-ups collapse into one run. Always answer 2xx fast (the sync runs in the background); Microsoft requires a reply within about 10 seconds and the validation echo.

**Channel storage.** A new server table, `calendar_watches`, one row per account and calendar: provider, external channel or subscription id, resource id (Google), a random secret, expires_at, and last_renewed_at. Not readable by any client role, like `calendar_tokens`. Created and updated only by the function.

**Renewal and catch-up.** The existing 10-minute cron run (`/cron`) gains a step: for each due account, renew or recreate any watch whose `expires_at` is within 24 hours or already past, then continue with the normal sync. Google channels cannot be extended, so a renewal creates a new channel, then stops the old one. Graph subscriptions are extended with a PATCH of `expirationDateTime`, and recreated on a 404. A catch-up sync (a normal incremental pull) is the last step after any renewal, after any `missed` or `subscriptionRemoved` notification, and after a run that follows a gap longer than one cron interval. Because the incremental pull is always the thing that fetches data, a gap can never lose changes; it can only delay them.

**Where the cron fallback matters.** The 10-minute cron stays. A webhook outage, a lapsed subscription or a failed renewal degrade to the existing behaviour. No error is shown for a missing watch.

**Wipe and full resync.** Provider events already get deterministic ids and a re-read compares by external id, so a full resync lands on the same records. The spec adds the tests that prove it (see Testing) and one rule: a full read never runs from a device. Only the server pulls from the provider; devices only receive records through normal sync, so a wiped device gets the same records it had.

**Series and exceptions.** Keep D13 and D345: Google series are masters with a zoned RRULE and exdates, edited occurrences are detached copies linked to the master; Outlook series arrive expanded as single occurrences. This spec adds the missing pieces: cancelling one occurrence in Momentum writes a cancelled instance to Google; deleting a master deletes the series; for Outlook, editing or deleting an occurrence touches only that occurrence. Series editing for Outlook stays out of scope.

**Cross-calendar dedupe.** Two linked records with the same provider-wide id (Google `iCalUID`, Graph `iCalUId`) and the same start (and, for series instances, the same occurrence key) are one event. The function stores that id on the linked record, picks one record as the visible one (the one on a calendar the user can edit, otherwise the first ticked), and marks the other as hidden-duplicate by keeping it but excluding it from views. Unticking a calendar re-evaluates the pick. Hiding is a new boolean-free state: a `dup_of` pointer to the visible record, not a flag, so it is never inconsistent.

**Busy or free.** The mapping layer (the pure calendar-sync module, bundled into the function like D304) reads `transparency` from Google and `showAs` from Graph into a closed value: busy or free. Free marks "doesn't block time". Anything that looks for free time (the planner and the auto-scheduler spec) reads this value; all-day events obey it too. Momentum-created events default to busy and the value is written back on push. New synced column on `calendar_events`; a new local migration and the matching trigger regeneration (CLAUDE.md sync rules), and the mobile migrations file regenerated. The synced-column test requires phone support in the same release.

**Conflict rule (delete against edit), one place.** The provider wins whenever it changed the event since the last sync (existing rule). Concretely: provider deleted and Momentum edited gives a delete; Momentum deleted and provider edited gives the edit (the event returns, un-deleted, and the Momentum delete is dropped). Each decision appends a row to a per-account sync log (the last 50 rows, kept by the function). The log is readable by the owner under the connection. This amends D345's conflict paragraph (new D-number).

**Revocation and reconnect.** The function already raises "Reconnect" on `invalid_grant`. Add: store a structured state on the account (`ok`, `reconnect`, `error`) instead of only an error string, stop scheduling syncs for `reconnect` accounts, keep events and chosen calendars, and make the apps show Reconnect. Reconnecting an existing row updates its token and returns the state to `ok` (existing "reconnecting keeps connected_at" behaviour). Transient errors (5xx, 429) retry with backoff and only raise `error` after three consecutive failed runs.

**Downgrade.** A lapsed plan (spec `payments-lemon-squeezy`, D266) moves a connected account to a paused state: no pulls, no pushes, events kept. Upgrading resumes it with a catch-up sync.

**Privacy.** Add a line to the privacy page that provider change notifications arrive at the server and carry no event content. Record under D346's rule.

**Amends.** D345 (conflict rule, "left out: push notifications, Outlook series" is half-lifted: notifications are now in; Outlook series stay out), D13 (no change, referenced), D333 (a purge from the provider is still `_purged`). Record a new D-number.

## Testing Decisions

A good test drives the function through its public entry (`handle` for HTTP, `syncAccount` for a run) with a fake provider and a fake database, and asserts what ended up in the records and what was sent to the provider. It does not assert which helper was called.

**Seam: the calendar function's `handle` and `syncAccount` in the existing Deno test file**, with the fake provider and database already used there. One seam covers everything on the server side, including the notification routes, renewal and catch-up.

Cases, each as one test:
- Wipe plus full resync gives the same record ids and no duplicates (run twice, compare ids).
- A 410 or Graph reset mid-run starts a full read and does not duplicate.
- A Google notification with a wrong channel token is ignored; a right one runs one sync; two at once run one sync.
- The Microsoft validation request echoes the token; a wrong `clientState` is dropped.
- A watch near expiry is renewed (new one created, old one stopped); a 404 on a Graph subscription recreates it.
- `missed` and `subscriptionRemoved` end with a catch-up pull.
- Revoked grant (`invalid_grant`) sets reconnect state, keeps events, and the next cron run skips it.
- Same `iCalUID` and start on two calendars gives one visible record; unticking one keeps the other visible.
- Free all-day event maps to free and round-trips.
- Delete on one side against edit on the other, both directions, with a log row each.
- One occurrence cancelled in Momentum cancels only that occurrence in the provider.

Prior art: the existing tests in that file ("a sync pulls a series and its edited instance...", "a first full read removes linked events the provider no longer has", "two overlapping syncs of one account create the event once", "a full Outlook read never treats events beyond its window as gone").

Pure mapping (busy or free, dedupe key) goes in the shared domain calendar-sync module with its test beside it, per the CLAUDE.md rule, but it is exercised through the function seam above; no separate seam.

The real-account checklist is a manual test, run once and recorded; it is not automated.

## Out of Scope

- Attendees, Meet or Teams links, time-blocked tasks as events (still left out by D345).
- Editing an Outlook series from Momentum.
- Connecting from the phone (desktop-only in v1).
- Apple Calendar (CalDAV) and other providers.
- Google app verification itself (tracked by D259; this spec only notes its impact).
- Changing the 10-minute cron interval.

## Further Notes

- Depends on the OAuth setup being done (the first step) and on `payments-lemon-squeezy` for the downgrade behaviour (Pro gates two-way sync, D266). Busy or free is read by `auto-scheduler`.
- Open questions for the user, with the default chosen:
  1. Hide cross-calendar duplicates, or merge them into one record? Default: hide with `dup_of`, because merging would break per-calendar push.
  2. Delete against edit: provider-wins as written. Alternative: Momentum edit wins over a provider delete. Default stays provider-wins.
  3. Notifications for Outlook calendars other than the default: Graph subscriptions work per calendar, so default is one subscription per ticked calendar.
  4. Is the Google 7-day test-grant expiry acceptable until app verification? Default: yes, with the Reconnect prompt.
