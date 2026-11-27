# Offline edits that merge cleanly on sync

Momentum task: "Offline edits that merge cleanly on sync" (Mobile list).

## Problem Statement

People edit on the phone with no signal (a train, a flight, a bad week of coverage) and expect everything to merge when the phone reconnects, with nothing lost. Most of this already works: edits queue in the outbox as field-level patches, the server keeps the newest edit of each field, and sets such as tags and exdates merge. Four cases are still unproven or wrong:

- One device deletes a task while another edits it. Today the outcome depends on which patch the server sees, and the user can lose the edit or the task without being told.
- A device with a wrong clock (hours behind, or a fast clock) stamps its edits with wrong times. The server uses the device's time to decide which edit wins, clamped only at five minutes ahead. A device running behind loses every clash, even for edits made last.
- After days offline, the user sees nothing but a small "offline" status. They can't tell how much is waiting, how old it is, or whether the phone is trying.
- If the auto-scheduler replans while the phone is offline, the plan it makes on another device can silently undo a manual move made on the phone.

## Solution

Prove today's behaviour for each case with tests first, then fix only what the tests show is wrong:

- A delete never destroys a newer edit. An edit stamped after the delete brings the task back (out of the Trash), and the user is told once.
- Edit times are corrected for the device's clock error, using the server's time, so a wrong clock cannot decide a clash.
- A visible "waiting to sync" status shows how many changes are waiting, since when, and the last time the phone reached the server.
- A manual move on the phone beats a scheduler plan made elsewhere while the phone was offline (see `auto-scheduler`).

## User Stories

1. As a phone user, I want to edit tasks with no signal and have every edit reach my other devices when I reconnect, so that being offline never costs me work.
2. As a user, I want edits to different fields of the same task (title on the phone, date on the desktop) to both survive, so that offline never forces a choice.
3. As a user, I want two edits to the same field to resolve to the one made last, so that the result matches what I remember doing.
4. As a user, I want "made last" to mean the real order I and my devices acted in, not a number my phone's clock invented, so that a wrong clock doesn't cost me edits.
5. As a user whose phone clock is three hours behind, I want my edits to still win when I made them after a desktop edit, so that a bad clock is harmless.
6. As a user whose phone clock is a day ahead, I want my edits not to win over later edits from other devices, so that I can't pin a field by accident.
7. As a user, I want the phone to learn its clock error from the server and correct its stamps, so that I never have to fix my clock.
8. As a user, I want edits queued before the phone learned its clock error to be corrected too, so that old queued edits are not wrongly ordered.
9. As a user, I want a task deleted on my desktop while I edited it on my phone to come back with my edit, if my edit was made after the delete, so that I never lose work I made on purpose.
10. As a user, I want a task I deleted after editing it elsewhere to stay deleted (in the Trash), so that a stale edit doesn't revive it.
11. As a user, I want a task that came back this way to show a one-line note ("Restored: you edited it on your phone after it was deleted"), so that the reappearance isn't a mystery.
12. As a user, I want a task that was permanently deleted (emptied from the Trash) on one device not to return because of a stale edit elsewhere, so that Empty Trash means what it says.
13. As a user, I want a trashed task whose edit arrived later to be found in the Trash, not lost, so that I can restore it by hand.
14. As a user, I want deleting a list while another device adds a task to it to keep the new task (in the Inbox), as it does today, so that nothing disappears.
15. As a user, I want a subtask edited offline whose parent was deleted elsewhere to survive on its own, so that the edit isn't dropped.
16. As a user, I want a completed task that was edited elsewhere to stay completed unless the edit was to the status itself, so that unrelated edits don't reopen it.
17. As a user, I want a check-in made on two devices the same day to add up correctly and never count twice (existing), so that streaks stay right.
18. As a user, I want tags and skipped recurring dates added on two devices to both survive (existing), so that nothing is lost.
19. As a user, I want a checklist edited on two devices offline not to lose either device's added items, as far as that is possible, and any real clash reported, so that I know what to check.
20. As a user, I want to see how many changes are waiting to sync, so that I know the phone has not forgotten them.
21. As a user, I want to see how long the oldest waiting change has waited, so that I notice when something has been stuck for days.
22. As a user, I want to see when the phone last reached the server, so that I know whether it is even connected.
23. As a user, I want that status on the phone's main screen only when there is something to say (offline with waiting changes, or waiting for more than a day), so that normal use stays uncluttered.
24. As a user, I want a Sync now button next to that status, so that I can try again when signal returns.
25. As a user, I want the phone to sync on its own as soon as signal returns, so that I don't need to open Settings.
26. As a user, I want a waiting change that the server refused (for example over a storage limit) listed with a reason, so that I can act.
27. As a user, I want a very long offline stretch (weeks) to still merge by the same rules, so that no special case exists.
28. As a user, I want the outbox to never silently drop or reorder changes during a long stretch, so that days of work arrive intact.
29. As a user, I want a phone that was restored from a backup (an old copy) not to overwrite newer work on the server, so that restoring is safe (existing SYNC-06 and D335 behaviour kept).
30. As a user, I want the auto-scheduler's plan, made on another device while my phone was offline, not to undo a time I moved by hand on the phone, so that my own moves always win.
31. As a user, I want a task I moved to a time by hand to count as hand-placed (it has a timed Planned date), so that the scheduler can see it and leave it alone.
32. As a user, I want plan blocks made before my offline move to be dropped once the move syncs, so that stale plans never overwrite fresh decisions.
33. As a user, I want a plan replaced by a manual move to show no error, so that I don't have to understand why.
34. As a shared-list member, I want these rules to hold in a share, with my personal layer (tags, pins, reminders) merged per account, so that my offline edits don't leak into someone else's.
35. As a maintainer, I want each case above proven by a test that fails before the fix, so that "merges cleanly" is checked, not claimed.
36. As a maintainer, I want the server's handling of device time to be explained in ADR 0005, so that it doesn't contradict itself.

## Implementation Decisions

**Start with tests that pin today's behaviour** for each case: edit against delete (both orders, on soft delete and on purge), a device with a clock hours behind and hours ahead, a long outbox pushed in one go, and a plan block made before a manual move synced. Only cases whose test shows a wrong outcome get a fix. Expected from reading the code: the delete-against-edit and clock cases fail; the rest pass.

**Ordering today.** ADR 0005 says device clocks never decide, but its amendment (D342) made the server keep a per-field stamp of "client time plus device id", clamped to at most five minutes ahead of the server. So client clocks do decide clashes, and a slow clock always loses. This spec amends D342: the stamp becomes a corrected time. Record a new D-number, and rewrite the first paragraph of ADR 0005 so it no longer says clocks never decide.

**Clock correction.** The push response (and pull response) carries the server's current time. The client keeps, per signed-in device, a clock offset (server time minus device time at the moment of the response, using the midpoint of the request). New edits are stamped with the corrected time. Edits already in the outbox keep their original device-time stamp plus a record of the offset in force when each was made; since the offset can be learned later, the client re-stamps queued edits at push time by adding the latest known offset, but only if it was not offline for the whole span (the offset is assumed constant: a clock drifts slowly, so one measurement is correct to within seconds over days). A device that has never reached the server (first push after install) sends no corrections and relies on the server's existing clamp. The server still clamps to now plus five minutes, and additionally clamps a stamp to no earlier than the time of the previous successful push of that device. No new network call.

**Delete against edit.** The server today treats the delete marker as one more field with its own stamp. Decision: a delete wins over an edit only when the delete's stamp is later than every edit stamp on that record. When an edit field is stamped later than the delete, the record is revived: the server clears the delete marker as part of applying that patch and keeps the edit. This applies to soft deletes (Trash). A purge (`_purged`, D333) stays final: the record's data is gone from every device and a later edit finds no row to apply to, which is the existing behaviour and is documented as such. The device that receives the revival shows the task back where it was, and records a one-line note on the task once, in its activity history (so no new UI surface is needed beyond what the activity history already shows). Amends D333's deletion paragraph (new D-number).

**Visible outbox status on the phone.** The shared sync health value (pending count, oldest waiting change, last successful push) already exists (D336). Add a phone surface: one quiet row on the home screen and in Settings → Account, shown only when offline with changes waiting, or when the oldest change is more than a day old. A Sync now action sits next to it. Refused changes appear in the existing Sync issues list with the reason. No new data is stored; this is presentation over the existing value.

**Scheduler and manual moves.** Settled by `auto-scheduler` and `server-replanning`: the auto-plan writes only **plan blocks** (their own synced table), never task fields, and a **hand-placed** task is one with a timed Planned date (no stored marker). So a manual move on the phone is an ordinary task write that no scheduler write competes with. When it syncs, the task becomes hand-placed and the next plan run removes that task's plan blocks. The only rule this spec adds: a plan block whose task became hand-placed after the plan ran is ignored by every surface until the next run removes it. No scheduler-specific merge code is needed in the sync engine.

**Checklist and reminders.** They stay last-writer-wins (D334 decided that per-item ids are needed to do better). This spec does not change that; story 19 is satisfied by reporting a clash, not by merging. Reporting reuses Sync issues.

**Schema.** Server: the push and pull responses gain a server-time field (additive; older clients ignore it, so no schema break). A migration is needed for the revival rule in `sync_push`. Client: an `offset` kept in the existing sync state table; no new table. Record all as new D-numbers; bump the server schema version as every migration does (D289).

## Testing Decisions

A good test starts two or three fake devices and a server, performs edits in a stated order with stated clocks, reconnects, and asserts the resulting records on every device. It does not look at the outbox format or at which function stamped what.

**Seam: the sync engine flow test harness plus the server sync tests.** The engine tests already drive the engine against a fake driver and server; the server tests drive `sync_push` and `sync_pull` for real. Use the server tests for the ordering rules (delete against edit, clock, long outbox), because the rules live in the push function, and use the engine harness only for the two client behaviours: offset correction of queued edits and the health value. That keeps to one seam per rule.

Cases:
- Edit stamped after delete revives; edit stamped before delete does not; purge is final.
- A device with a clock three hours behind, after its first push, stamps correctly and wins a clash it should win; one three hours ahead does not pin a field.
- A device that reconnects after seven days of queued edits (a few hundred patches, including several to the same record) lands every field once, in order.
- A plan block for a task that became hand-placed after the plan ran is not shown, and the next run removes it.
- Health value after a failed push, an offline start, and a recovery.

Prior art: the existing engine flow tests ("pushes one patch for a run of edits to one task, with each field's edit time", "counts the changes still waiting and remembers the last push", "never counts a check-in increment twice") and the server sync and shares tests.

## Out of Scope

- Merging checklist items or reminders per item (needs per-item ids; D334).
- Real-time collaboration, cursors, or presence.
- Showing a field-by-field conflict history for every edit; only the revival note and refused changes are shown.
- A different sync architecture (ADR 0005 stays).
- Phone widgets or notifications for sync state.

## Further Notes

- Depends on `auto-scheduler` for story 30 to 33 (the hand-placed rule and plan blocks). Related to `server-push` only in that a revived task must reschedule its reminders locally.
- Open questions, with defaults:
  1. Revival: an edit after a delete restores the task. Alternative: delete always wins and the edit goes to the Trash. Default is restore, because losing work is worse than seeing a task again.
  2. Clock correction assumes a constant offset; a phone that keeps changing its clock by hand could still misorder. Default: accept, the server clamp limits the damage.
  3. Home-screen status after how long offline? Default: shown immediately when offline with changes waiting, and after one day when online but stuck.
