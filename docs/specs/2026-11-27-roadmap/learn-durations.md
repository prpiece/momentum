# Learn durations

Momentum task: "Learn durations: estimated vs actual time, auto-adjust estimates" (Ai Features list).

## Problem Statement

People guess task lengths badly and in the same direction every time: "essay, 2 hours" takes three. The plan built from those guesses is wrong from the start. Momentum already records focus time per task and can show "Actual 45m vs estimate 30m" in the drawer, and Progress shows a median accuracy over a range. But nothing uses that history. The user keeps entering the same optimistic number, and the plan keeps missing.

## Solution

Momentum learns from the user's own finished tasks. For each list it works out how far the user's estimates are off ("essays in Chemistry take 1.4 times your estimate") and uses that in two places:

1. **Suggestion.** When the user sets a Duration on a task in a list with enough history, a quiet line offers the adjusted number ("You usually take longer on these: 2h 50m?"), one tap to accept.
2. **Planning.** Optionally, auto-plan reserves the adjusted time while the task keeps the user's own Duration. The user's number is never rewritten behind their back.

A list with no history changes nothing. Noisy data (a timer left running overnight, a task ticked days after it was done) is ignored.

## User Stories

1. As a user, I want Momentum to learn from my finished tasks, so that I don't have to correct my estimates by hand.
2. As a user, I want the learning to use focus-timer time on the task, so that it is based on real work.
3. As a user, I want sessions on the same task across several days or sittings to be added together, so that a split task counts as one.
4. As a user, I want to see "You underestimate tasks in Chemistry by about 40%" in Progress, so that I understand my own habit.
5. As a user, I want the figure to be per list, so that essays and quick errands are not averaged together.
6. As a user, I want the figure to need at least five finished tasks with both an estimate and time before it's used, so that a couple of data points don't mislead.
7. As a user, I want a list with fewer than five such tasks to leave my estimate unchanged, so that new kinds of work aren't guessed.
8. As a user, I want a global figure used only when it is clearly different from 1 and a list has too little history, if I turn that on, so that new lists inherit my general habit (off by default).
9. As a user, I want the median of actual divided by estimate, so that one huge outlier doesn't skew everything.
10. As a user, I want only my most recent 20 tasks in a list to count, so that my habits can improve over time.
11. As a user, I want the adjustment capped (never below 0.5 and never above 3), so that one odd stretch can't produce silly numbers.
12. As a user, I want the suggested number rounded to the nearest 5 minutes, so that it looks like a number a person would write.
13. As a user, I want the suggestion shown when I set or change a Duration, not forced on me, so that I choose.
14. As a user, I want one tap to accept it and one tap to dismiss it for that task, so that it isn't nagging.
15. As a user, I want a setting with three choices, "Off", "Suggest" (default) and "Suggest and use in planning", so that I decide how far it goes.
16. As a user, I want the planning mode to leave the task's own Duration untouched and show both ("You said 2h, planned 2h 50m"), so that I can see what happened.
17. As a user, I want the planned time to be the learned time only when the list qualifies, and the user's estimate otherwise, so that behaviour is predictable.
18. As a user, I want a timer left running overnight not to poison my history, so that one forgotten timer doesn't make me "slow".
19. As a user, I want any focus session over 4 hours excluded from learning by default, so that obviously runaway sessions don't count.
20. As a user, I want to be asked on the next open about a session that ran suspiciously long ("This timer ran for 11 hours. Keep 11h, or trim it?"), so that I can fix it.
21. As a user, I want to trim the session to an amount I enter, and the corrected time counted from then on, so that the record is right.
22. As a user, I want a task marked done days after I finished it to be ignored for learning, so that late ticking doesn't look like a long task.
23. As a user, I want a task to count only if it was completed within one day of its last focus session ending, so that completion time is a fair signal.
24. As a user, I want tasks with no estimate, or no focus time, to be left out, so that missing data isn't treated as zero.
25. As a user, I want tasks that were won't-do, trashed or reopened to be excluded, so that only real completions count.
26. As a user, I want to enter how long a task took by hand on the task when I didn't use the timer, so that my history isn't only timer-based.
27. As a user, I want a hand-entered actual to count the same as timed work, and to override timer time for that task, so that corrections win.
28. As a user, I want repeating tasks to count each finished occurrence as its own data point, so that a habit-like task learns quickly.
29. As a user, I want subtasks counted as their own tasks and the parent's time not double counted, so that numbers are correct.
30. As a user, I want to reset what's been learned for a list, so that after a big change (a new job) I start fresh.
31. As a user, I want to see which finished tasks fed the figure and exclude any of them, so that I trust it.
32. As a user, I want the same figure on desktop and phone, so that they agree.
33. As a user, I want the learning to run on my device with no account and no network, so that it stays local-first.
34. As a user who uses the auto-planner, I want the planner's input minutes to be the learned minutes when I chose planning mode, so that plans fit reality.
35. As a user of study mode, I want learned figures not to change my target hours, so that the exam target stays my decision.
36. As a user who connects Claude through the agent API, I want the agent to be able to read the learned figure per list, so that it can give better advice.

## Implementation Decisions

**Only the learning half.** `estimateAccuracy`, `focusBreakdown`, `actualMinutes` and `actualVsEstimate` already exist and are not respecified. The new work reuses their per-task minutes logic (focus time per task, split across days) and adds a pure function that, given finished tasks, sessions and settings, returns a learned figure per list or nothing.

**Shape of the result** (a discriminated union, never a number with a flag): `none` (not enough usable history) or `learned` with the factor, the count of tasks used and the median actual and estimate for display. A second function takes a task's Duration and the list's learned result and returns the adjusted minutes (rounded to 5, capped to the factor limits), or the original minutes when the result is `none`.

**What counts as a data point** is decided in one place: task is done and not trashed or won't-do, has a Duration estimate, has usable actual minutes, and was completed within one day of its last session end (or has a hand-entered actual). Sessions longer than 4 hours are excluded unless the user trimmed or confirmed them. Per-task actual is the sum of its sessions, or the hand-entered actual when set. The factor is the median of actual divided by estimate over the latest 20 data points in the list, only when there are at least 5; clamped to 0.5-3.

**Data.** One new optional per-task field for a hand-entered actual (minutes), and one per-session mark for "trimmed/confirmed" so a long session stops being flagged. Both are synced columns: new migration, shared-column mapping, phone migration regeneration. Per-list "reset learning" stores a cutoff date in settings; data points before it are ignored. The setting for the three modes is a settings field (synced). No learned figure is stored: it is recomputed from tasks and sessions, so it can never be stale.

**Long-session prompt.** On app open, one query finds sessions over the long-session threshold that aren't yet confirmed; a single dialog handles them one at a time (keep or trim). It never blocks the app and can be dismissed ("Ask later").

**Surfaces.** A line in the details panel under Duration, the figure in Progress next to the existing accuracy line (reuse its component), a list of contributing tasks with exclude, and a Settings entry. A FEATURES registry entry with help text is added (CLAUDE.md rule). The glossary gets **Learned estimate** (Avoid: "AI estimate"); UI copy says "estimate" only here, since Duration's avoid-list bans "Estimate" for the field itself, so the learning line says "You usually take X on these".

**Planner link.** In planning mode the item minutes passed to `auto-scheduler` are the adjusted minutes. The task's stored Duration is never changed by learning; the UI shows both.

**Amendments.** Extends D341(b) (actual vs estimate in the drawer) and FEAT-11's accuracy report; record a new D-number. No ADR amended. No network call, so no privacy-page change.

## Testing Decisions

A good test provides tasks and sessions and asserts the learned result and the adjusted minutes. It never checks internals.

- **Seam: the learning function in the domain layer**, tests beside it, in the style of `timeReport.test.ts`. Cases: fewer than 5 points gives `none` and unchanged minutes; median rather than mean with an outlier; latest 20 only; clamping at 0.5 and 3; rounding to 5; split sessions summed; a session over 4 hours excluded and a trimmed one included; done-days-later excluded; no estimate or no actual excluded; won't-do and trashed excluded; hand-entered actual overrides; repeating occurrences each counted; subtasks not double counted; reset cutoff respected; three modes (off, suggest, planning) returning the right minutes for the planner.
- The long-session prompt's selection (which sessions are asked about) is part of the same function's test file, since it is pure.
- Prior art: `timeReport.test.ts`, `stats.test.ts`, `taskViews.test.ts`.

## Out of Scope

- Predicting duration from a task's title or notes (that is an AI feature, later).
- Learning working hours, energy or best time of day.
- Per-tag or per-person learning.
- Changing a task's stored Duration automatically.
- Team or cross-user averages.

## Further Notes

- Depends on: `auto-scheduler` (consumes adjusted minutes). Does not depend on any server or Pro feature. `study-mode` ignores it for targets. `server-replanning` uses the same adjusted minutes only if the learned setting is part of the synced settings, which it is; the factor must be computable on the server from synced tasks and sessions (sessions must be available to the server snapshot).
- Conflicts found: GLOSSARY says Duration avoids "Estimate" (the existing code and FEAT-11 use "estimate" in the drawer line, so the wording is already mixed); sessions record `seconds` and start/end but have no confirmed/trimmed mark, so a column is needed; the stats day boundary (`getDayEndHour`) affects which day a session belongs to but not the learning.
- Open questions for the user:
  1. Thresholds: 5 data points minimum, last 20, clamp 0.5-3, long session 4 hours, completion within 1 day. Change?
  2. Grouping: by list only (default), or tag first and then list?
  3. Show a "How long did it take?" prompt on completing a task with an estimate and no timer (default: no, entry is in the drawer only)?
  4. Default mode "Suggest" (default) or "Off" until the user opts in?
