# Auto-scheduler, with hosted AI for Pro

Momentum task: "Auto-scheduler (Motion-style), with hosted AI for paying users" (Ai Features list).

## Problem Statement

A user has a list of tasks with durations and deadlines, and a calendar with meetings. Every morning they work out by hand where each task fits, and every time a meeting moves or a task runs long they do it again. Today the app can show what is planned (Today, the calendar, the "Plan my day" ritual) but it never decides anything: it cannot say "this essay needs four hours before Friday, so put it here, here and here". Tools like Motion do this, but they feel rigid (a short-notice change reshuffles the whole day), they silently overflow when there isn't enough time, and they push work off a day whenever an all-day event exists.

The only AI today is the user's own Claude connected through the local MCP server (ADR 0007). There is nothing inside the app, and nothing for someone who doesn't run an agent.

## Solution

Momentum gets an **auto-plan**: it places open tasks that have a **Duration** into the free time of the user's **working hours**, in order of **Deadline**, priority and dependencies, and shows each placement as a **plan block** in the calendar, in Today and on the task.

- It is deterministic. The same tasks, calendar and settings always give the same plan. It runs on the device with no account and no network, free for everyone.
- It is stable. A block the user placed by hand never moves. Blocks already in the plan stay where they are unless something forces a change, and the plan can only be rebuilt automatically a limited number of times a day, so a small change doesn't reshuffle the week.
- It is honest. If there is more work than time before a deadline, the plan says so ("Essay is 2h short before Fri 4 Dec") and shows what doesn't fit. It never quietly lets a task run past its deadline or past working hours.
- It splits. A task longer than any free slot is split into chunks no shorter than a minimum chunk size.
- Calendars have a busy/free choice, so an all-day "Holiday" event can block the day while an all-day "Birthday" doesn't.

Paying users (Pro) also get **hosted AI** that sits on top of the plan: it turns a sentence ("keep mornings free for deep work, nothing after 6 on Fridays, put the essay before everything else") into plan settings the user reviews and accepts, and it explains the plan ("why is the report on Thursday?"). The AI never places blocks. If the AI is unavailable, over its limit or off, everything still works with the rule-based planner.

## User Stories

1. As a user, I want to turn auto-plan on in Settings, so that nothing changes for me until I ask for it.
2. As a user, I want to set my working hours per weekday (several ranges a day, e.g. 9-12 and 13-17, or a day off), so that tasks are never placed at 3 a.m. or on my weekend.
3. As a user, I want working hours that cross midnight (e.g. 22:00-02:00 for a night shift) to belong to the day they start, so that overnight work is planned correctly.
4. As a user, I want a buffer between blocks and before meetings, so that I'm not run straight from one thing to the next.
5. As a user, I want to set a minimum chunk size (e.g. 30 min) and an optional maximum chunk size, so that long tasks are split sensibly and I don't get a 10-minute fragment of an essay.
6. As a user, I want a task with a duration and a deadline to be placed before its deadline automatically, so that I don't have to find time myself.
7. As a user, I want tasks with a planned day (no time) to be placed on that day if there's room, so that "today" tasks get a slot today.
8. As a user, I want higher-priority and earlier-deadline tasks to get earlier slots, so that the important work is done first.
9. As a user, I want tasks with no duration left out of the plan and listed as "needs a duration", so that I know why they weren't placed.
10. As a user, I want tasks that are Someday, done, trashed or Waiting for something to be skipped, so that the plan only holds work I can do.
11. As a user, I want a task that is Waiting for another task to be placed after that task's last block, so that B is never planned before A.
12. As a user, I want a task whose prerequisite is itself unplaceable to be reported as blocked, not silently placed anyway, so that the plan stays truthful.
13. As a user, I want a task I placed at a specific time (a timed task) to be treated as fixed and never moved, so that my own decisions beat the planner.
14. As a user, I want to drag a plan block to another time and have it become a normal timed task, so that dragging means "keep it exactly here".
15. As a user, I want to unlock such a task back to auto-plan from its menu, so that I can hand it back.
16. As a user, I want a block I have started (focus timer running on it) or that has already passed to stay put, so that the plan never rewrites the past or my current hour.
17. As a user, I want repeating tasks to be placed for each upcoming occurrence in the planning window, so that a daily 30-minute task gets a slot every day.
18. As a user, I want a repeating task I've given a time to be treated as a fixed busy slot, so that it isn't double-booked.
19. As a user, I want timed events from my calendar (including Google/Outlook, subscriptions and habits with a time) to be treated as busy, so that tasks never land on top of a meeting.
20. As a user, I want a per-calendar "Busy / Free" choice for all-day events, so that an all-day event I mark Free doesn't push my tasks to the next day.
21. As a user, I want all-day events to default to Free for countdowns and birthdays and to Busy for everything else, so that the defaults are sensible.
22. As a user, I want a single all-day event to be marked Busy or Free on its own too, so that "Out of office" blocks the day even in a Free calendar.
23. As a user, I want the plan to say when a task can't fit before its deadline, with how much is missing, so that I can move the deadline, cut the work or free up time.
24. As a user, I want unplaceable tasks shown in a "Doesn't fit" list with the reason (no time before the deadline, deadline already passed, longer than the whole window, blocked by a prerequisite), so that nothing is lost.
25. As a user, I want a task that doesn't fit before its deadline to be placed as early as possible anyway and flagged "late by X", only if I turn on "Plan late tasks", so that the default is never a silent overflow.
26. As a user, I want a warning when a day is planned over my daily maximum, so that I see overload before it happens.
27. As a user, I want a daily limit on planned work (optional), so that I'm not planned for 10 focused hours.
28. As a user, I want a task longer than every free slot to be split into chunks across slots and days, so that big tasks still get planned.
29. As a user, I want the chunks of one task shown as "Essay 1/3, 2/3, 3/3", and completing the task to clear the rest, so that I'm not left with orphan blocks.
30. As a user, I want the plan to leave my existing blocks alone when I add a new task, so that adding something doesn't shuffle my week.
31. As a user, I want the plan to move only the blocks that are in the way when a meeting appears on top of a block, so that the change is as small as possible.
32. As a user, I want a daily limit on how many times the plan is rebuilt automatically, with a "Re-plan now" button that always works, so that I stay in control of when things move.
33. As a user, I want a missed block (its time passed and the task isn't done) to be re-placed in the next free slot, with the task unchanged, so that slipping doesn't lose work.
34. As a user, I want the day I just finished to remain visible as it was, so that I can see what I actually did.
35. As a user, I want a short "what moved and why" note after a rebuild ("Report moved to Thu because a meeting was added Wed 2-3"), so that changes are never a surprise.
36. As a user, I want to undo the last rebuild in one click, so that a bad plan is cheap to throw away.
37. As a user, I want the plan to follow my time zone, including after I travel or the clocks change, so that a 9:00 block stays at 9:00 local time.
38. As a user, I want blocks that fall in a day with 23 or 25 hours (daylight saving) to have the right real length, so that a 2-hour block doesn't become 1 or 3 hours.
39. As a user, I want to give a task a "not before" date (its planned day) so that auto-plan doesn't start it earlier, so that "start Monday" is respected.
40. As a user on the phone app, I want to see the same plan blocks and drag them to lock them, so that the phone shows the same day as the desktop.
41. As a user with several devices, I want the plan to sync like my other data, so that all devices show the same blocks.
42. As a Pro user, I want to type my planning preferences in plain language and review the settings the AI proposes before they apply, so that I don't have to find every setting.
43. As a Pro user, I want to ask "why is X on Thursday?" and get an explanation drawn from the actual plan data, so that I trust the plan.
44. As a Pro user, I want the AI to refuse or ignore anything that isn't a planning preference, so that it cannot change or delete my tasks.
45. As a Pro user, I want to see how much AI I've used this month and the limit, so that I'm not surprised when it stops.
46. As a Pro user, I want the app to fall back to the normal planner with a short notice if the AI call fails or I'm over my limit, so that planning never stops working.
47. As a free user, I want auto-plan to be fully available without the AI, so that the core feature isn't paywalled.
48. As a user who is offline, I want planning to work with no network, so that the app stays local-first.
49. As a user who connects Claude through the MCP server, I want the agent tools to read the plan blocks and the "doesn't fit" list, so that my own agent can reason about the plan too.
50. As a privacy-conscious user, I want the Settings page and the privacy page to say exactly what is sent to the AI (task titles, durations, deadlines and the preference sentence, never notes or attachments), so that I can decide.
51. As a user, I want to turn off the AI entirely and keep auto-plan, so that nothing leaves my device.

## Implementation Decisions

**Vocabulary.** Add glossary terms **Auto-plan**, **Plan block** (one placed stretch of a task; a split task has several), **Working hours**, **Doesn't fit**. UI copy says "plan", never "schedule" (the Planned date entry avoids it) and never "time block" (the Duration entry avoids it). A **hand-placed** task is one with a timed Planned date; it is not a stored flag.

**The planner is pure domain logic.** One new module in the domain layer (no React, no Tauri, no DOM, no network, no clock: "now" and the zone are inputs). It is bundled for Deno the way the calendar and inbound functions bundle shared code, so `server-replanning` runs the identical code. One entry point with this shape:

- Input: `now` (instant), `zone` (IANA name), horizon (days), working hours (per weekday, list of local `HH:mm` ranges, a range may cross midnight and belongs to its start day), buffers, minimum and maximum chunk, optional daily cap, a list of items, a list of busy intervals (instants), the previous plan blocks, group caps, and a "plan late tasks" switch.
- Item: `key` (a task id, or task id plus occurrence key for a repeating task, since occurrences are virtual), `minutes`, `notBefore` (local date or null), `deadline` (local date or null), `priority`, `after` (item keys that must finish first), `group` (string or null), `splittable`.
- Output: blocks (`key`, `chunk` index and count, `start`, `end` as UTC instants), `unplaced` (`key`, minutes missing, one reason), and `warnings`.
- Warning and reason are discriminated unions: no time before deadline, deadline passed, no duration, blocked by prerequisite, day over cap, hand-placed task overlaps another, window too short. Never a string or boolean flag.
- Algorithm (a decision, not a code listing): resolve dependencies into an order, then place items by earliest deadline, then priority, then existing sort order, each into the earliest free gaps that respect working hours, buffers and chunk limits, preferring to keep an item's previous blocks when they are still valid (stability beats optimality). Items that cannot meet the deadline are reported, and placed late only when "plan late tasks" is on. Deterministic tie-breaking by key.
- Time handling follows CLAUDE.md: busy and block times are UTC instants, working hours and deadlines are local wall-clock in the user's zone, DST days use real elapsed minutes, all-day items and deadlines never become instants. The planner converts local ranges to instants itself, per day.
- Repeating tasks: expand occurrences in the horizon through the existing recurrence code, keyed by occurrence. A timed occurrence is busy, an untimed one is an item. Detached copies are ordinary tasks.
- Dependencies come from the existing Waiting-for-a-task link; no new dependency field. In the UI the word "dependency" stays out (glossary).

**Stability and thrash control.**
- Locked means hand-placed (timed Planned date), started, or in the past. These are busy intervals.
- Previous blocks that are still valid are kept; only displaced or new items are placed.
- Auto rebuilds are limited per local day (default 6) and coalesced; "Re-plan now" ignores the limit. Limit and counter live in settings and the plan state.
- A missed block is re-placed from `now` forward; the task is never changed.

**Data.** New synced table for plan blocks (task id, occurrence key, chunk index, start, end, plan revision), so that every device and the server see the same blocks without recomputing and so a split task can have several blocks, which a single Planned date cannot hold. The task's own Planned date stays the user's intent and is never overwritten by the planner. Settings gain working hours, buffers, chunk sizes, daily cap, "plan late tasks", rebuild limit, the AI switch; calendars gain a busy/free choice (per connected or subscribed calendar and per all-day event override). New migration, trigger regeneration for the new synced table, mobile migration regeneration, and the shared-column mapping so the phone doesn't drop columns. Plan blocks are derived data (the plan can be rebuilt from the inputs); they are stored for sync and stability, not as a second source of truth for tasks.

**Surfaces.** Plan blocks render in the calendar (distinct from timed tasks, draggable; dragging writes a timed Planned date and removes the block), in Today and Upcoming as the task's time, and on the task drawer ("Planned Tue 9:00-10:30, 2 more blocks"). A "Doesn't fit" panel and warnings sit in the Plan my day ritual and the calendar's Arrange panel. The agent API gets read tools for blocks and "doesn't fit".

**Hosted AI (Pro).** A new Edge Function takes the signed-in account, a free-text sentence and a minimal context (task titles, durations, deadlines, current planning settings) and returns a proposed settings change as a validated structure (boundary validation: unknown keys dropped, ranges clamped) or an explanation string built from plan data passed in. It calls a model with a server-held key. Nothing it returns is applied without the user accepting it. Metering: a per-account usage record (calls and tokens per calendar month) checked before each call, with a monthly limit for Pro and none for free; a clear "limit reached, resets on the 1st" response. On any failure, timeout or limit, the app shows a one-line notice and keeps using the rule-based planner. Add a line to the privacy page for this network call (D346). No notes, attachments or other people's data are sent.

**Amendments.** Amends D266 (Pro now includes hosted AI and its limits; record a new D-number), extends D346 (new network call), complements ADR 0007 (user-supplied Claude stays; hosted AI is an addition, not a replacement, and still never writes data itself), and relies on D13 (virtual occurrences), D12 (schedule union), and D345 (calendar events). No ADR is reversed. Add an ADR if the "planner is shared pure code that runs on device and server" decision is accepted, since it is hard to reverse.

## Testing Decisions

A good test gives the planner an input and asserts the blocks, unplaced list and warnings, and never looks inside it. No test reads internal ordering or helper functions.

- **Seam: the planner entry point in the domain layer**, tested with table-driven cases beside it: free-slot fit, deadline order, priority tie-break, working hours and day off, midnight-crossing hours, buffers, chunk splitting and minimum chunk, dependency order and blocked prerequisite, impossible plans (missing minutes and reason), hand-placed and started tasks immovable, stability (adding one task moves nothing else), displaced-block re-placement, busy all-day vs free all-day, repeating occurrences, DST spring and autumn days in a named zone, determinism (same input twice, shuffled item order, same output).
- The settings and busy/free parsing is covered by the existing settings test seam (`parseSettings`) and the shared-columns test.
- Hosted AI: one server test seam on the Edge Function's handler with a stubbed model, asserting metering (limit reached), validation of proposed settings, and failure returning the fallback signal. No live model calls in tests.
- Prior art: `recurrence.test.ts`, `planDay` tests, `calendarSync.test.ts` (pure mapping bundled for Deno), the bundle-staleness test for the Edge Function bundles, tests run in TZ=America/New_York.

## Out of Scope

- Travel time between locations and map lookups.
- Per-attendee availability, scheduling meetings with other people, booking links.
- Energy or time-of-day preference learning beyond the settings the user states (see `learn-durations` for durations).
- The AI placing, creating or deleting tasks.
- A web app.
- Study-specific planning (see `study-mode`) and server-side rebuilds (see `server-replanning`).

## Further Notes

- Depends on: `payments-lemon-squeezy` (Pro entitlement and its limits), `calendar-sync-hardening` (reliable busy data). Used by: `study-mode` (supplies items and group caps), `server-replanning` (runs the same planner on the server and writes blocks), `learn-durations` (supplies adjusted minutes as the item's `minutes`), `agent-activity-log` (the "what moved and why" notes).
- Conflicts found: no working-hours, buffer or calendar busy/free setting exists yet; `Task.pinned` already means something else, so "locked" is derived from a timed Planned date rather than a flag; GLOSSARY says to avoid "schedule" and "time block" in UI copy, so the feature is named "plan" and "plan block"; D266's Pro list has no AI.
- Open questions for the user:
  1. Defaults: working hours Mon-Fri 9-17, buffer 5 min, minimum chunk 30 min, no maximum chunk, daily cap off, rebuilds 6 a day. Change?
  2. Which tasks does auto-plan take: every open task with a Duration (default), or only tasks in lists the user marks "auto-plan"?
  3. Monthly AI limit for Pro (default: 200 requests a month) and whether free users get a small trial (default: none).
  4. Should a rebuild ever move a block within the next 2 hours (default: no, "freeze window" of 2 hours)?
  5. Provider and model for the hosted AI, and the cost per request the Pro price can bear.
