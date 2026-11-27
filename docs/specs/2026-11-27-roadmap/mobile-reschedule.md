# Reschedule tasks on the phone

Momentum task: "allow users to reschedule tasks on phone" (Mobile list).

## Problem Statement

On the phone, moving a task to a new day or time is clumsier than it should be. I can swipe a row left to pick a new day, and I can long-press a timed block in the calendar and drag it. But I can't give a task a new time from the swipe, I can't drag a day-only task (one in the all-day row) onto a time slot, and nothing tells me when the new slot collides with something else. I also can't tell whether the auto-scheduler will undo my choice. When I'm offline the move should simply work, and I should be able to trust that it will merge properly later.

## Solution

The phone already has the basic moves, so this spec fills only the gaps:

1. The reschedule sheet (swipe left, the Overdue "Reschedule" button, the row's accessibility action) gains time-aware quick picks next to the day picks: Later today, This evening, Tomorrow morning, plus "Pick a day and time…". Day-only picks still keep a task's existing time.
2. In the calendar's day and 3-day views, a day-only (all-day row) task can be long-pressed and dragged onto a time slot. It becomes a timed task there, using its duration or the default 60 minutes.
3. When the new slot overlaps a hand-placed task or an event, the move still happens (the user decides), but a toast says "Overlaps <title>" with Undo. Nothing is silently refused.
4. Moving a task to a time makes it **hand-placed** (it has a timed Planned date), and the auto-plan (see `auto-scheduler`) never moves a hand-placed task. There is no separate lock flag: to hand the task back to the auto-plan, the user clears its time.

## User Stories

1. As a phone user, I want to swipe a task left and pick "This evening", so that I reschedule to a time in one gesture.
2. As a phone user, I want "Later today" to pick the next free half hour at least 2 hours away, so that I never get a time in the past.
3. As a phone user, I want "Tomorrow morning" to mean 09:00 tomorrow, so that I don't have to open a time picker.
4. As a phone user, I want "Pick a day and time…" to show the day picker and then the time picker in one flow, so that I can set both without opening task details.
5. As a phone user, I want to skip the time step and keep the day only, so that a day-only task stays day-only.
6. As a phone user, I want the existing day quick picks (Today, Tomorrow, This weekend, Next week, Pick a date, No date) to behave as they do today, so that nothing I rely on changes.
7. As a phone user, I want a day pick to keep a task's time and duration, so that "Tomorrow" doesn't lose its 14:00.
8. As a phone user, I want to long-press a task in the calendar's all-day row and drag it onto a time slot, so that I can time-block it without leaving the calendar.
9. As a phone user, I want the dragged block to snap to 15 minutes and show the live time, as timed blocks already do, so that placing it feels the same.
10. As a phone user, I want a task with a duration to keep it when dropped, and a task without one to get 60 minutes, so that the block has a sensible length.
11. As a phone user, I want a drop outside the grid to cancel without any change, so that a slip doesn't move anything.
12. As a phone user, I want haptic ticks while dragging, as the calendar already gives, so that I feel each snap.
13. As a phone user, I want an Undo on every reschedule toast, so that a wrong move is one tap to reverse.
14. As a phone user, I want to be told when the new time overlaps a hand-placed task or an event, so that I can decide whether it matters.
15. As a phone user, I want to be told when the new time overlaps an event, so that I don't double-book by accident.
16. As a phone user, I want the overlap warning to name the first thing it overlaps and say "and 2 more" when there are several, so that the toast stays short.
17. As a phone user, I want the move to go ahead even with an overlap, so that I'm never blocked from a deliberate double-booking.
18. As a phone user, I want read-only imported (.ics) events never to count as something I can move onto or off, so that I'm not confused by calendars I can't change. They still count for overlap warnings, since they're real commitments.
19. As a phone user, I want a task I moved by hand to stay where I put it, so that the auto-plan doesn't move it straight back.
20. As a phone user, I want the task's details to say "Placed by you. The plan leaves it alone." when it has a time I set, so that I know why it stays.
21. As a phone user, I want a "Let the plan place it" action in details that clears the time (keeping the day and duration), so that I can hand the task back to the auto-plan.
22. As a phone user, I want dragging a plan block to give the task a timed Planned date (and remove the block), so that a block I moved by hand counts as placed by me, while blocks the plan places never do.
23. As a phone user, I want moving a task to a day only (no time) to leave it free for the auto-plan to place within that day, so that a day pick isn't mistaken for a fixed appointment.
24. As a phone user, I want rescheduling a task in a recurring series to still ask "this one or the series" through the existing scope prompt, so that I don't change the whole series by accident.
25. As a phone user, I want a recurring occurrence moved to a time by hand to become hand-placed for that occurrence only (a detached copy, D13), so that the rest of the series stays plannable.
26. As a phone user, I want to reschedule offline, so that the move applies at once and syncs later.
27. As a phone user, I want my offline move to win over a desktop auto-schedule that ran in the meantime, so that my deliberate choice isn't overwritten (see `offline-merge`).
28. As a phone user, I want my offline move to a time to arrive on the desktop as a timed Planned date, so that the desktop auto-plan treats it as hand-placed after sync.
29. As a phone user, I want rescheduling tasks I only view (a view-only share) to be unavailable, so that I never see a move that can't save. The row's swipe and the drag stay disabled, as they are today.
30. As a phone user with a screen reader, I want a "Reschedule" action on every row and a "Move to a time" action on all-day items, so that I can do all of this without dragging.
31. As a phone user with large text, I want the quick-pick sheet to scroll rather than clip, so that every pick stays reachable.
32. As a phone user, I want quick-pick labels to follow my 12/24 hour setting and my week start, so that "This evening, 6:00 PM" reads the way I expect.
33. As a phone user, I want bulk reschedule from the Overdue header to keep working with the same picks, and the time picks to apply to every overdue task as the same clock time on today's date, so that I can clear the backlog fast.
34. As a phone user, I want a bulk move to produce one Undo, as it does now, so that one tap reverses the batch.
35. As a phone user, I want a bulk "Later today" to place tasks one after another from the first free slot rather than all at the same minute, so that I don't create a pile-up of overlaps.
36. As a desktop user, I want tasks rescheduled on the phone to look the same as ones I moved myself, so that nothing about them is second-class.

## Implementation Decisions

- **What exists today (do not rebuild):** swipe-left and the Overdue header already open a day picker; task details has Planned (day) and Time fields; the calendar already supports press-and-hold drag and resize of timed blocks with 15-minute snapping; the shared schedule store already handles recurrence scope, Undo and read-only imported events. All of this stays as is.
- **Shared pure helpers in `src/domain/` (new, tested beside the file):**
  - A function that turns a named quick pick ("later today", "this evening", "tomorrow morning") plus now, week start and the task's current schedule into a `Schedule`. The existing `droppedSchedule` stays the one place that turns a day or a slot into a schedule; the new function calls it. Phone and desktop can both use it later.
  - A function that, given a proposed `Schedule`, the calendar items and the moved task's id, returns the items it overlaps. Hand-placed tasks and events are both calendar items, so the overlap rule is plain interval overlap on timed items; day-only items never overlap.
  - A function that places a list of tasks one after another from a start time, skipping the occupied spans, for the bulk "Later today".
- **Quick-pick sheet:** the day picker's choice list gets the time picks above the day picks when the caller asks for them. Task details' Planned field keeps today's day-only list. "Pick a day and time…" runs the day picker, then the time picker; cancelling either cancels the whole move.
- **All-day to timed drag:** the calendar's all-day row items get the same long-press pan as timed blocks. A drop on a slot calls the existing schedule store with a timed schedule built by `droppedSchedule` in its slot mode. A drop that doesn't land on a column does nothing.
- **Conflict feedback:** after a successful move, the phone runs the overlap helper and, if it finds any, adds the "Overlaps …" line to the Undo toast. The move is never refused. Conflicts are advisory because a deliberate double-booking is legitimate.
- **Hand-placed, not locked (follows `auto-scheduler`):** `auto-scheduler` defines a hand-placed task as one with a timed Planned date; it is not a stored flag. Every phone path that sets a time (time quick picks, details, all-day-to-slot drag, dragging a plan block, bulk) therefore makes the task hand-placed with no extra write. Day-only moves leave the task plannable. "Let the plan place it" clears the time through the existing schedule store.
- **Recurring tasks:** a timed move follows the existing scope answer: "this one" detaches that occurrence (D13), "all" sets the series' time.
- **Offline:** no new code path. A reschedule is a local write that syncs as a field patch. The auto-plan writes plan blocks, not tasks (`auto-scheduler`, `server-replanning`), so a phone move never races a scheduler write to the same task field; merging two people's edits to the same task belongs to `offline-merge`.
- **Roles:** every path checks that the user may edit the task's list, as the phone already does through its role helper.
- **Accessibility:** a "Move to a time" custom action on all-day items opens the same time picks sheet.
- **Decisions to amend:** none contradicted. PLAN D229 (phone scope, "move and resize by press-and-hold drag") gains the all-day drag; record a new D-number. The Planned/Time fields (D267) are unchanged. Add the new quick-pick vocabulary to the feature registry entry for rescheduling on the phone, if one exists, otherwise add one with the feature.
- **No schema change here.**

## Testing Decisions

- A good test calls a domain function with a schedule and a clock and checks the schedule or overlap list that comes back. It never renders a screen.
- **One seam: the pure helpers in `src/domain/`**, tested in a `*.test.ts` beside them (quick picks near midnight and across a DST change, since tests run in America/New_York; "later today" late at night rolls to tomorrow morning; overlap includes hand-placed tasks and events and excludes day-only items and the moved task itself; the bulk placer skips occupied spans and stays inside the day).
- Prior art: `calendar.test.ts` for `droppedSchedule` and `resizedSchedule`; the schedule store tests for scope and Undo.
- The drag gesture and the sheet are checked by hand on a device, as the v1.2 mobile spec's verification list already does (drag, resize, recurring occurrence, all-day items).

## Out of Scope

- Drag-and-drop between days in the Today, Upcoming or list screens.
- A week view or drag in the month view.
- Suggesting free slots (that is the auto-scheduler's job).
- Refusing or blocking overlapping moves.
- Rescheduling events (they already move by drag; this spec is about tasks).
- Snooze for reminders (a different action).
- Desktop changes.

## Further Notes

- Depends on `auto-scheduler` (the hand-placed rule, plan blocks) and `offline-merge` (merging when two devices edited the same task). If `auto-scheduler` isn't built yet, ship the quick picks, the all-day drag and the overlap toast first; the "Placed by you" line and "Let the plan place it" follow.
- Open questions, with defaults chosen: (1) "Later today" = now plus 2 hours, rounded up to the half hour, rolling to tomorrow 09:00 after 20:00. (2) "This evening" = 18:00 today; once it's past 18:00 the pick is hidden and "Later today" covers the rest of the day. (3) A timed move makes the task hand-placed silently; the "Placed by you" line in details is the only cue. (4) Overlap is a toast line, not a blocking dialog.
- Task details labels: say "Planned", never "Due" or "Schedule" in UI copy (GLOSSARY: Planned date).
