# Split a calendar block

Momentum task: "Split a calendar block at a point and move the two halves" (General list).

## Problem Statement

A two-hour block on the calendar often needs to become two pieces: work on a report for an hour, take a call, finish the report later. Today the user can only resize the block or delete it and create a second one by hand, retyping the title, copying the list, priority and tags, and losing the link between the two. Dragging the halves around afterwards is also impossible, because there is only one block.

## Solution

The user cuts a timed calendar block at a point: through a "Split here" action on the block (right-click or the block's menu, at the pointer's minute), or by pressing S with a block selected to cut at the middle. The block becomes two adjacent blocks that fill the same time. Each half can then be dragged or resized on its own like any other block. The two halves remember they belong together, so the app can show "part 1 of 2" and treat them as one piece of work for progress and for the auto-scheduler. Only Momentum-owned blocks can be cut: tasks and local events, never events from Google or Outlook or a subscription.

## User Stories

1. As a user, I want to cut a timed task block into two at a point I choose, so that I can fit something between the halves.
2. As a user, I want the cut point to snap to the calendar's 15-minute step, so that the halves line up with the grid.
3. As a user, I want to split with right-click "Split here" at the pointer's position, so that the cut lands where I point.
4. As a user, I want to split with a keyboard shortcut on a selected block (cut at the middle, snapped), so that I can do it without a mouse.
5. As a user, I want a keyboard way to move the cut point before confirming (Up/Down by one step), so that keyboard users can choose the point.
6. As a user, I want a preview line while I choose the cut point, so that I see where the block will divide.
7. As a user, I want both halves to look like normal blocks, so that I can drag, resize and open them as usual.
8. As a user, I want to drag each half to a different time or day independently, so that the cut is useful.
9. As a user, I want the halves to keep the original title, list, priority, tags, colour and reminders, so that I do not retype anything.
10. As a user, I want the second half's title to show it is part of a pair (for example "Report (2 of 2)") without changing the stored title of the first half, so that I can tell them apart at a glance.
11. As a user, I want the first half to keep the task's notes, subtasks and checklist, so that nothing is duplicated or lost.
12. As a user, I want the second half to start with no checklist and no subtasks, so that the same checklist items are not ticked twice.
13. As a user, I want to move a subtask or checklist item to the other half later, so that I can rebalance. (Default: through the normal task edit, not in this feature.)
14. As a user, I want ticking one half done not to complete the other, so that finishing part one is not finishing the job.
15. As a user, I want a piece I finish to count in my Progress as time done, so that splitting does not break my statistics.
16. As a user, I want the two halves shown as parts of one task when I open either, with a link to the other part, so that I can find its partner.
17. As a user, I want to join the halves back into one block when they are adjacent, so that a mistaken cut is easy to undo beyond Undo.
18. As a user, I want Undo to remove a split in one step (both halves back to the original block), so that a mistake costs one keypress.
19. As a user, I want to be stopped from splitting when either half would be shorter than 15 minutes, so that no zero-length or sliver block is made.
20. As a user, I want a short message that says why a split was refused ("Each half must be at least 15 minutes"), so that I understand.
21. As a user, I want the split action disabled for all-day items, so that only timed blocks can be cut.
22. As a user, I want the split action disabled for events from Google, Outlook or a subscription, with a hint that they are not Momentum's to change, so that synced events are never altered by a cut.
23. As a user, I want to split a local, unlinked event, so that my own events work like tasks.
24. As a user splitting a recurring block, I want to be asked whether to cut this occurrence only or the whole series, so that I control the scope.
25. As a user cutting this occurrence only, I want that occurrence detached from the series and then split into two ordinary blocks, with the series skipping it, so that other days stay unchanged.
26. As a user cutting the whole series, I want every future occurrence to be one block of the first half's length and a recurring second block of the second half's length, so that the series keeps its rhythm. (Default: the second half becomes its own series at the offset time.)
27. As a user, I want a one-time cut of a recurring block to follow the existing exception rules (exdates plus a detached copy), so that behaviour matches editing one occurrence today.
28. As a user, I want a block that crosses midnight to be cut only at a point within its start day or end day, with both halves staying valid timed blocks, so that no day boundary is lost.
29. As a user, I want a cut in a day that has a daylight-saving change to use wall-clock minutes consistently with the grid, so that halves do not shift by an hour.
30. As a user, I want the halves to inherit the original's reminders sensibly (the first half keeps its reminder, the second gets the same offset before its own start), so that I am reminded for both.
31. As a user, I want a timed task that is in a Waiting-for or Someday state to be unsplittable (they have no block), so that the action only appears where it makes sense.
32. As a user, I want a done task's block not to be splittable, so that finished work stays a record.
33. As a user, I want a split shared task (in a shared folder) to follow the same sharing as the original, so that both halves stay in the shared list.
34. As a user, I want the split to sync to my other devices as two ordinary tasks, so that the phone shows the same blocks.
35. As a phone user, I want to see both halves and drag them, and to split from the block's menu, so that the phone is not a lesser version. (Default: splitting on phone through the block menu, the cut at the middle with a step control.)
36. As a user of the auto-scheduler (see `auto-scheduler`), I want the halves treated as one task's progress (total duration, how much is done, how much remains), so that the scheduler does not plan the same work twice or think half the work is a separate task.
37. As a user who deletes one half, I want the other half to stay and become a normal standalone task, so that deleting is predictable.
38. As a user who edits the title of one half, I want the other half's pair label to update, so that the pair stays consistent.
39. As a screen-reader user, I want the split action reachable from the block's menu and announced ("Split block at 14:30"), so that the feature is usable without a pointer.
40. As a user, I want the feature to be listed in Help and the palette ("Split block at…"), so that I can find it.

## Implementation Decisions

**Model decision: two tasks, linked.** A calendar block is a selector over a task record with one `Schedule`, so a block cannot hold two time ranges without changing every selector, the sync format, the phone and the drag logic. Two tasks reuse every existing path: the layout, drag, resize, reminder, sync and undo code already handle one block per task. The alternative (one task with several time slots) is rejected because it needs a schema change to the core record and touches every consumer of the schedule. The cost of the chosen model is that the pair must be linked so it can be shown, joined and counted as one piece of work.

**The link.** Add one nullable column on tasks, `splitFromId`, set on the second half to the id of the first half (the original). The first half is the "head" and has no value. Several cuts chain to the head (a third piece points at the same head, not at the previous piece), so a group is the head plus everything pointing at it. Schema change: a new local migration, regenerated sync triggers, the phone migrations and the shared-columns mapping must all include it. Record a new D-number. Rejected alternatives: reusing the parent/subtask relation (it would put half a task inside the other in lists and views, and it conflicts with D196's subtask rules) and encoding the link in the title (fragile).

**Pure function in the domain layer.** `cutBlock` takes a block's schedule, the cut minute and the day, and returns the two schedules or a refusal reason: not timed, too short (either half under the minimum), cut outside the block. The minimum is the calendar's existing 15-minute step. It is wall-clock based, like the rest of the calendar logic. (Do not confuse with the existing `splitSeries`, which means "this and following" for recurrence.)

**Store action.** One store action on tasks performs the split inside a single undo step: it creates the second task as a copy of the first with new id, `splitFromId`, the second schedule, an empty checklist and no subtasks, and a fresh reminder derived from the first's offset; the first keeps notes, subtasks and checklist and gets the first schedule. The same action exists for local events (events have no checklist or subtasks; the pair link is not needed for events, so a split event is two plain events).

**Recurring blocks.** Reuse the existing scope prompt (this occurrence, or the whole series) and the exdate plus detached-copy mechanism (D13). "This occurrence": detach, then split the detached task. "Whole series": the first half stays the series with a shortened duration, and the second half becomes a new series (a copy with the same recurrence rule starting at the offset time), linked by `splitFromId` to the original series' id. Exceptions already detached stay as they are. Open question below on whether this whole-series case is worth shipping first.

**Refusals.** Split is unavailable (menu item disabled with a reason, shortcut shows a toast) for: all-day items, done or won't-do tasks, tasks without a time, items from a subscription or a Google or Outlook link (they are not Momentum-owned: the synced event's source of truth is the provider), habit and focus items, and cuts that leave a half under 15 minutes.

**Presentation.** The second half shows its title with a "(part 2)" style suffix computed at display time; the stored title stays unchanged for both. The task details show "Part of: <head title>" with a link, and a "Join" action when the two parts are adjacent. Join merges the second back into the head (deleting the second task and extending the head), in one undo step.

**Progress and the auto-scheduler.** A group's total duration is the sum of its parts' durations; its done amount is the sum of the done parts. The auto-scheduler spec (`auto-scheduler`) must read groups through one shared helper in the domain layer (head id, parts, total minutes, done minutes, remaining minutes) rather than treating each part as a task. Statistics keep counting each part as a task, which matches existing behaviour for completed occurrences.

**Surfaces.** The block's context menu and the task menu get "Split block here"; the palette gets "Split block at…" for the selected block; S is the shortcut on a selected block; a preview line appears under the pointer while the menu item is chosen. Phone: the block's sheet gets the action with a step control. The feature registry gets an entry.

**Amended decisions.** Record a new D-number. It adds a column to the task record (touches D-numbers on the task schema and on sync triggers, CLAUDE.md "Sync" gotcha and the phone migration script) and uses D13 (recurrence exceptions) and D196 (subtasks) unchanged.

## Testing Decisions

Tests check external behaviour: for a block, a cut minute and a day, the two resulting schedules, or the refusal reason; that a recurring cut with each scope leaves the right occurrences; that the second task carries the link and empty checklist; that undo restores the original; that groups report the right total, done and remaining minutes.

**Seam (one): the pure `cutBlock` module and the group helper in the domain layer, with tests beside them**, plus one store-level test that drives the split action on a seeded store and reads back the tasks (this is the same highest seam the existing store tests use). Prior art: `src/domain/calendar.test.ts` (move, resize, nudge schedules, snapping), `src/domain/recurrence.test.ts` (detach and split series, exdates), and the store tests for occurrence edits. UI wiring (menu items, preview line, drag) is verified by hand and by the screenshot script, not unit-tested.

## Out of Scope

- Splitting all-day items, habits or focus entries.
- Splitting or editing events from Google, Outlook or a subscription.
- Merging non-adjacent parts, or merging two unrelated blocks.
- Splitting into more than two parts in one action (repeat the action instead).
- Drag-to-cut with a blade tool on the grid.
- The scheduling logic itself (see `auto-scheduler`).

## Further Notes

- Depends on `auto-scheduler`: it must use the group helper described above. If that spec lands first, adopt its notion of "remaining work" and align names.
- Open question 1: the link column on tasks versus a "no link, just copy" version. Default: ship the link, because the scheduler and Join need it.
- Open question 2: should the whole-series cut ship in the first release, or only "this occurrence"? Default: ship "this occurrence" first and refuse series cuts with a message, since the series rewrite is the riskiest part.
- Open question 3: which half keeps the checklist and subtasks. Default: the first (head) half.
- Open question 4: the suffix wording for the second half. Default: "(part 2)".
- GLOSSARY: "Duration" says to avoid "time block", and "Session" means a focus-timer run, so the halves are "parts" or "blocks", never "sessions". "Block" has no glossary entry; consider adding **Block** ("the box a timed task or event takes on the calendar") and **Part** ("one half of a split block, linked to its head").
- No conflict with ADRs. Note the existing `splitSeries` name means something else.
