# v2 redesign: parity report

Branch `redesign/v2` (PLAN D385). Every feature in `FEATURES` (`src/domain/features.ts`) and every view, where it lives now, and what changed or was left out. Mock screen numbers refer to `docs/design/momentum-hifi.html` (00 Today … 31 Settings).

## Views

| View | Lives now | Built from mock |
|---|---|---|
| Today | `src/features/today/` (new view): PageHead, add box, timeline, Deadlines and Habits cards, "Anytime today" list | 00, 01, 29, States |
| Inbox | `features/tasks/InboxView.tsx`: sort cards with Course / Day pickers, "Ways in" card | 02 |
| Upcoming | TaskView + day load line and fix, Everything / Deadlines only | 03 |
| Someday, Waiting | TaskView, sidebar More | nearest: Inbox |
| Calendar (day, 5 days, week, month, agenda) | `features/calendar/`, own PageHead, "Not planned yet" panel, legend | 06, 07 |
| List / course (list, board, timeline, matrix) | TaskView + `CoursePage.tsx` (crumb, stat strip, tables) and KanbanView | 08, 09, 11 |
| Tag, filter | TaskView; pinned filters in sidebar More | nearest: 08 |
| Home | `features/home/`, restyled; sidebar More, Settings → General → Open to | nearest: 00 |
| Habits, Focus, Progress, Friends | their features, sidebar More | 20, 19, 21, 22 |
| Weekly review | `features/review/` | 17 |
| Trash, Logbook, Activity | restyled; sidebar More and palette | nearest: 02 |
| Settings | `features/settings/`, sections General … Help | 31 |
| Onboarding | `features/onboarding/` (four steps) | 23–28, 30 |

## Features

| Feature | Where it lives now | Changed / left out |
|---|---|---|
| quick-add | Add box on Today (44px, voice button), Inbox, lists; quick add window; sidebar + | Quick add window gains "Plan time for it" |
| tokens, planning-tokens | Every add box; quick add window "Read as" chips | — |
| bulk-import, external-import | Palette "Import tasks…"; Settings → Data; onboarding O3 working | — |
| data-export, csv-export, auto-backup, ics-import | Settings → Data | — |
| print, pop-out, undo-history, templates | Palette; Today's … menu (Print) | — |
| attachment-preview | Task detail → Notes tab | — |
| task-comments, task-history | Task detail → Activity tab | — |
| custom-repeat, skip-missed | Task detail → Repeats row; drawer More menu | — |
| edit-with-tokens, recurring-checklist | Task detail | — |
| blocking | Task detail → Checklist tab | — |
| assign-task | Task detail → More properties | — |
| voice | Today add box mic; Inbox "Ways in"; Settings → General | — |
| palette, search-more | Search in the sidebar, Ctrl K; Commands / Tasks / Help groups | Adds "Plan studying for…" |
| task-keys, undo, day-order | Every list and Today's timeline blocks | — |
| filter | PageHead filter field, `/` | — |
| show-completed | Palette; Settings → General; Today's … menu | — |
| lists, sections | Sidebar Courses / Lists (colour dots), folders; course tables per section | List `tint` no longer drawn (colour is a dot only) |
| new-task-defaults, date-format, day-end, sample-data | Settings → General | Sample data follows What fills your week |
| deadline, duration | Task detail Due / Length rows (learned-estimate note) | — |
| someday-waiting | Sidebar More; Weekly review sections; Matrix Drop → Someday | — |
| one-thing | Today's … menu (Low energy inside it) | Moved from the toolbar |
| snooze | Row context menu | — |
| high-contrast, appearance, background | Settings → Appearance | Blue is the default accent; Marigold still resolves |
| home | Sidebar More; Open to | — |
| smart-views | Sidebar Today, Inbox, Upcoming | — |
| matrix-mode | View switch (List / Board / Timeline / Matrix); G M | Quadrants renamed Do, Schedule, Delegate, Drop |
| board-timeline | View switch | — |
| calendar, plan-blocks, replan | Calendar; Today Re-plan; Ctrl R | Plan blocks dashed in the course colour |
| countdowns | Bottom of Today's Deadlines card | Old countdown pills removed |
| calendar-subscriptions, calendar-sync | Settings → Calendars; onboarding O2 | Moved from Data / Connections |
| habits, streak-reminder, habit-backfill, habit-pause | Habits cards, habit detail (dots or name), card … menu | Day picker replaced by week dots and detail |
| focus, focus-manual, auto-focus, mini-window | Focus view ("Keep the timer on top"), Settings → Notifications | "+5 min" not built (timer can't extend a phase); "Skip" in its place |
| trash, activity, logbook | Sidebar More; palette | — |
| plan-day | Plan my day (Ctrl Shift P), Shut down | Still a dialog, laid out like the mock's page; Doesn't fit panel no longer inside it |
| weekly-review | Weekly review | Reviews the week just ending on its last day, else the previous full week |
| time-report, progress | Progress (Week / Month), older charts below | Month instead of the mock's Term (agreed) |
| sync | Sidebar account row (Synced / Offline · N changes waiting), offline bar, Settings → Account | Conflict dialog built, not wired (agreed) |
| friends, sent-task, sharing, focus-together, buddies | Friends view; Focus "Focusing now" | "Change" opens the share dialog; no "checked in"/"last active" status lines (no data) |
| connections, agents, agent-access, agent-approvals | Settings → Agents | Connections split into Calendars and Agents |
| report, help | Settings → Help; palette | — |
| planning-settings | Settings → Planning; planning hours follow What fills your week until edited | — |
| plan-studying | Course header, Today menu, Deadlines rows, Inbox, palette, task detail, quick add | Weekdays, finish by, ± total, preview, Placed, Doesn't fit choices, catch-up are new |
| week-fill, setup (new) | Onboarding O1; Settings → General; "Set up again" | New in v2 |

## Built from the mock that the app didn't have (agreed 2026-12-01)

On track / behind per deadline (`domain/onTrack.ts`), catch-up session, Placed result, Doesn't-fit choices (`domain/fitChoices.ts`), Today's NOW block, free gaps and "Planned at" (`domain/dayPlan.ts`), Upcoming day load and Move (`domain/dayLoad.ts`), Overloaded and Deadline passed states, perfect days, deadlines met, busiest day (`domain/periodStats.ts`), course stat strip (`domain/courseStats.ts`), offline bar, Ctrl Shift P and Ctrl R.

## Left out or different

- Course meta (instructor, times, room): no fields; the sub line shows the open count.
- Inbox origins only where the change history records them ("From Discord", "From an agent"); no "From your phone" / "By voice".
- Re-plan note has no reason line.
- Upcoming's "done by 17:00" and "0 of 3" per day: no per-day plan end or done count.
- Events on Today and the calendar show no location (not in the calendar item data).
- "Study on Sunday" / "two late evenings" hand-place the sessions that land in the extra time, since the planner has no one-off hours.
- The mock's muted grey #797A7D is darkened to #6B6C6F for AA.

## Not verified

- Screens were checked headlessly in the browser build (dev seed) at 1280×800 in light mode: Today, Inbox, Upcoming, Calendar week, a list, Habits, Focus, Progress, Friends, Settings, Review. Not checked by eye: dark mode on every screen, the phone layout below 720px, onboarding, Plan studying / Placed / Doesn't fit, task detail, quick add window, Shut down.
- The phone app (`mobile/`) only typechecks; nothing ran on a device.
- Tauri-only parts (voice button, Keep the timer on top, quick-add popup resize, window controls over the new title strip) were not run in the desktop app.
- `mobile/assets/images/icon.png` and `src-tauri/icons/*` still need regenerating from `assets/app-icon.svg` (the M); the in-app mark and tray icon already use it.
