# v2 redesign: feature inventory (phase 1)

Every entry in `FEATURES` (`src/domain/features.ts`) and every view in `SMART_LISTS` / `MODULE_VIEWS`, mapped to the hi-fi screen (`docs/design/momentum-hifi.html`) that houses it. "Nearest" means no screen shows it, so it takes the look of the named one.

## Views

| View | Home in v2 |
|---|---|
| today | Today (desktop, phone, working) |
| inbox | Inbox |
| upcoming | Upcoming |
| someday, waiting | Nearest: Inbox (smart list in More; Matrix "Someday", Weekly review "Waiting on someone") |
| calendar | Calendar week, month (day, 5 days, agenda share the week chrome) |
| `list:` | A course (list), A course (board) |
| `tag:`, `filter:` | Nearest: A course (list), reached from palette / pinned filters in More |
| home | Nearest: Today (kept as a view, Open to setting; reached from More and the palette) |
| habits / focus / progress / friends | Habits, Focus, Progress, Friends (sidebar More) |
| review | Weekly review |
| trash, logbook, activity | Nearest: Inbox list chrome; reached from More and the palette |
| settings | Settings (sections: General, Planning, Calendars, Appearance, Notifications, Friends and sharing, Agents, Data, Account, Help) |

## Features

| Feature (`id`) | Home in v2 |
|---|---|
| quick-add | Quick add window; the add row on Inbox / course list |
| tokens, planning-tokens | Quick add window ("Read as" chips) |
| bulk-import, external-import | Settings → Data; O3 working ("Import from Todoist…") |
| data-export, csv-export, auto-backup, ics-import | Settings → Data |
| print, pop-out, undo-history, from-template (templates) | Search and commands (palette) |
| attachment-preview, task-comments, task-history, edit-with-tokens, recurring-checklist, blocking, custom-repeat, skip-missed, assign-task | Task detail (Checklist / Notes / Activity tabs, fields) |
| voice | Inbox "Ways in"; Settings → General (shortcut) |
| palette, search-more | Search and commands |
| task-keys, undo | Every list (keyboard); `?` sheet |
| filter | Course list header (`/`); pinned filters under More |
| show-completed | Palette; Settings → General |
| lists, sections | Sidebar Courses/Lists; A course (list) section groups ("Exams and assignments", "Readings") |
| new-task-defaults, date-format, day-end, sample-data | Settings → General |
| deadline, duration | Task detail (Due, Length) |
| someday-waiting | Matrix Drop → Someday; Weekly review "Waiting on someone"; smart lists in More |
| one-thing | Today toolbar (tier 3: off by default) |
| snooze | Row context menu |
| high-contrast, appearance, background | Settings → Appearance |
| home | More / palette; Settings → General → Open to |
| smart-views, day-order | Today, Inbox, Upcoming |
| matrix-mode | Matrix (view switch on a course: List / Board / Timeline / Matrix) |
| board-timeline | A course (board); Timeline tab |
| calendar, plan-blocks, replan | Calendar week / month ("Planned by Momentum", "Not planned yet", Re-plan) |
| countdowns | Today → Deadlines card |
| calendar-subscriptions, calendar-sync | Settings → Calendars; O2 |
| habits, streak-reminder, habit-backfill, habit-pause | Habits |
| focus, focus-manual, auto-focus, mini-window | Focus ("Keep the timer on top") |
| trash, activity, logbook | More / palette (list chrome) |
| plan-day | Plan my day (morning), Shut down (evening) |
| weekly-review | Weekly review |
| progress, time-report | Progress |
| sync | Sidebar account row ("Synced"); Settings → Account; States → Offline |
| friends, sent-task, sharing, focus-together, buddies | Friends; Focus "Focusing now" |
| connections, agents, agent-access, agent-approvals | Settings → Agents (and Inbox "Ways in" → Settings) |
| report, help | Settings → Help; palette |
| planning-settings | Settings → Planning |
| plan-studying | Plan studying, Placed, Doesn't fit; course header button |

## Not in the app yet (agreed 2026-12-01)

Build: on-track / behind per deadline; catch-up session; Placed result; Doesn't-fit choices (Sunday, late evenings, move other sessions, plan what fits); Plan studying weekdays / finish by / ± total / preview / learned suggestion; Deadline passed card; quick-add "Plan time for it" chip; Today "Planned at" + free gaps + NOW block; Upcoming day load, Overloaded state, Deadlines only; perfect days, deadlines met, busiest day, perfect-day streak; course "Studied this week"; offline bar (with pending count if the engine has it); Ctrl Shift P and Ctrl R.

Changed or left out: course meta (instructor, times, room) left out; Progress Week / Month instead of Term; conflict dialog built as a component but not wired (sync merges); Inbox origin shows only what history records; re-plan note without a reason; board kind chip = study mode, else first tag.
