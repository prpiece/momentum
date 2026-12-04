# School sync: Canvas and Google Classroom

Momentum task: "Assignments from Canvas and Google Classroom" (launch). Decisions: D345 (pattern), D404, D409.

## Problem Statement

Students copy every assignment and due date from their school system into their planner by hand, and miss changes when a teacher moves a date. Momentum can already follow a Canvas calendar feed (`.ics`, D281), but those come in as calendar events, not tasks with deadlines, and nothing tells Momentum an assignment was handed in.

## Solution

Pro users connect Canvas or Google Classroom in Settings → Connections. The server checks every 30 minutes and keeps one Momentum list per course with one task per assignment: title, deadline and a link back to the assignment. When the student hands work in, the task is ticked. When a teacher changes a date, the deadline follows, unless the student edited that field themselves; their edit always wins.

Sync runs one way (school → Momentum). Neither system lets an outside app hand in work.

Moodle is later (each school runs its own server and must allow the Moodle mobile app). Blackboard is out (each school's IT must approve the app).

## User Stories

1. As a Pro student, I want "Connect Canvas" in Settings → Connections, where I enter my school's Canvas address and a personal access token, with short steps showing where Canvas makes the token.
2. As a Pro student, I want "Connect Google Classroom" to use Google sign-in, so that there's nothing to copy.
3. As a student, I want to pick which courses to bring in, all on by default, so that clubs and old courses stay out.
4. As a student, I want one list per course, named after the course, so that assignments are grouped as at school. If I already use course lists (Courses vocabulary), I want to link a course to an existing list instead.
5. As a student, I want each assignment as a task with its due date as the deadline and a link to open it in Canvas or Classroom.
6. As a student, I want new assignments to appear within about 30 minutes, and "Sync now" for straight away.
7. As a student, I want a changed due date or title to update the task, unless I changed that field myself.
8. As a student, I want handing in or being graded to tick the task, unless I already changed its status.
9. As a student, I want an assignment the teacher deleted to disappear if I never touched its task, and to stay if I did.
10. As a student, I want school tasks to work like any task: subtasks, durations, study mode, auto-plan.
11. As a student, I want the change log to show "From Canvas" on changes the sync made, so that I know who changed what.
12. As a student, I want Disconnect to stop syncing and keep every task as an ordinary task.
13. As a student whose token expired or was revoked, I want "Reconnect needed" in Connections, and nothing deleted.
14. As a student whose Pro ended, I want sync paused with "Paused: school sync needs Pro", and my tasks kept.
15. As a free user, I want the Connect buttons to explain they're part of Pro, with Upgrade.
16. As a phone user, I want the tasks to arrive through normal sync, and to see the connection status on the phone.
17. As the owner, I want the token sealed on the server, never sent back to any app.
18. As the owner, I want the Canvas address checked so the server can't be pointed at internal addresses.

## Implementation Decisions

**Pure domain (`src/domain/schoolSync.ts` + test), bundled into the function like `calendar/core.ts`:**
- `type SchoolProvider = "canvas" | "classroom"`.
- `type SchoolItem = { provider; courseId: string; courseName: string; itemId: string; title: string; dueAt: string | null; url: string; state: "open" | "submitted" | "graded" | "deleted" }`, with `parseCanvasAssignment(json)`, `parseClassroomWork(work, submission)`, validated at the boundary.
- `taskFieldsFor(item, timeZone)`: title, deadline as a local `YYYY-MM-DD` in the profile's `time_zone` (due dates never become instants, per CLAUDE.md), description "[Open in Canvas](url)", status done when submitted or graded.
- `diffForWrite(current, lastWritten, next)`: the fields to write, only those whose current value still equals what sync last wrote. A field the user changed is never written again for that assignment.
- `schoolTaskId(provider, host, itemId)` and `schoolListId(provider, host, courseId)`: deterministic UUID v5 from the external key, so repeats and two devices converge on the same rows without a new column.
- `checkCanvasHost(input)`: `https` only, a hostname (no IP literal, no `localhost`, no port), lower-cased, path dropped. The function also refuses after DNS if the address is private, loopback or link-local.

**Server:**
- Migration: `school_accounts(id, user_id, provider, host null, label, courses jsonb (id, name, on, list_id), connected_at, last_sync, error, unique (user_id, provider, host))`, `school_tokens(account_id, token)` sealed with `_shared/seal.ts` (its own key, `SCHOOL_TOKEN_KEY`), `school_items(account_id, item_key, task_id, written jsonb, primary key (account_id, item_key))`. RLS: users read their own `school_accounts` rows; nothing else is client-readable.
- Writes go through `server_write(p_account, 'tasks' | 'lists', id, fields, p_source => '{"kind":"school","provider":"canvas"}')` (latest in `supabase/migrations/20261202060000_agent_write_tables.sql`), so stamps, sync and the change log work as they do for agents. Add `school` to `ChangeSource` in the domain and its label ("From Canvas", "From Google Classroom").
- pg_cron `school-sync` every 30 minutes calls `run_school_sync()`, which POSTs the function's `/cron` with a secret from `server_secrets`, as `run_calendar_sync()` does. 25 accounts a run, oldest `last_sync` first, with a per-account lock like `calendar_try_lock`.

**Edge Function `supabase/functions/school/`** (`index.ts`, `app.ts`, `core.ts` bundle, `app_test.ts`, `verify_jwt = false`). Copy the shapes from `calendar` rather than inventing new ones:
- `POST /connect/canvas` (user JWT): `{host, token}`. Checks the plan (`school_sync`), checks the host, calls `GET /api/v1/users/self` to test the token, seals it, lists active courses (`GET /api/v1/courses?enrollment_state=active`), and saves the account.
- `POST /connect/classroom` (user JWT): returns a short-lived signed link starting Google OAuth, exactly like `calendar`'s connect flow (state, nonce cookie, PKCE, confirm page). Scopes: `classroom.courses.readonly` and `classroom.coursework.me.readonly`. It uses the same Google OAuth client as calendar sync, with its own callback `/callback/classroom`.
- `POST /courses` (user JWT): saves course choices and list links.
- `POST /sync` (user JWT, at most once a minute) and `POST /cron` (secret): for each chosen course, fetch assignments (Canvas `GET /api/v1/courses/:id/assignments?include[]=submission`, paged; Classroom `courses.courseWork.list` and `studentSubmissions.list` with `userId=me`), map them with the domain functions, create lists as needed, and write only `diffForWrite` fields. An item missing from the fetch is `deleted`: soft-delete its task only if `written` still matches the task and it isn't done.
- `POST /disconnect` (user JWT): deletes the token, the account and `school_items`. Tasks stay.
- Errors: 401 from the school → `error = 'reconnect'`. A plan without `school_sync` → `error = 'needs_plan'`, skipped, nothing deleted.
- Env: `SCHOOL_TOKEN_KEY`, `SCHOOL_STATE_SECRET`, `SCHOOL_CRON_SECRET`, and the existing `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`. Document in `docs/school-sync-setup.md`, including adding the Classroom API and scopes to the Google Cloud project and to its verification.

**Desktop:** a "School" panel in Settings → Connections (one component file per panel, as `SubscriptionsPanel.tsx`): Connect Canvas (address field, token field, the steps to make a token), Connect Google Classroom, then per connection the course list with toggles and a "Link to list" picker, Sync now, last sync time, error state and Disconnect. The token field is a password input and never shown again.

**Phone:** the connection list with status and Sync now. Connecting happens on the desktop (default) to keep the phone small.

**Feature registry:** "Bring in assignments from Canvas or Google Classroom", `requires: "signedIn"`.

**Privacy:** `site/privacy.html` lines: "to fetch your courses and assignments from Canvas or Google Classroom every 30 minutes, if you connect them", and a stored-data item: "Connected school accounts (optional): school address, encrypted token, chosen courses, assignment ids".

## Testing Decisions

- **Domain:** `schoolSync.test.ts`: parsing real-shaped Canvas and Classroom payloads (keep fixtures in the test file); due dates near midnight in other time zones land on the right local date; `diffForWrite` never overwrites a user-edited field; ids are stable; `checkCanvasHost` refuses `http://`, IPs, `localhost`, ports.
- **Function seam:** `school/app_test.ts` with a fake school HTTP server and a stub database: connect, first sync creates lists and tasks, a second sync with a moved date updates only untouched tasks, submission ticks, a deleted item is removed only when untouched, 401 sets reconnect, a Free plan pauses.
- **Server:** `supabase/tests/school.test.ts`: tasks written through `server_write` with the school source reach a second device through `sync_pull` and show in the change log.
- **Real check:** a Canvas free-for-teacher account (canvas.instructure.com) with a test course and a student login; a Google Workspace for Education test domain or a personal Classroom class. Record the steps in the PR.

## Out of Scope

- Moodle, Blackboard, Schoology, Brightspace.
- Handing in work, grades, announcements, course materials.
- Writing anything back to the school system.
- Canvas sign-in through a developer key (each school's IT would have to issue one).
- Connecting from the phone.

## Further Notes

- Depends on spec 01 for the plan gate. Google Classroom needs the Google app verification the calendar work already needs, plus the Classroom scopes; start that early, because review takes weeks. Some schools' Google admins block outside apps; the connect error should say so in plain words.
- Some schools turn off Canvas personal access tokens. The connect screen says so when the token test fails with 401.
- Open questions, with defaults:
  1. Poll interval. Default: 30 minutes.
  2. Assignments with no due date. Default: brought in with no deadline.
  3. Past assignments on first connect. Default: only those due in the last 14 days or later.
