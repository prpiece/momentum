# Import from Todoist and Google Tasks by connecting the account

Momentum task: "Import from Todoist and Google Tasks" (New features list).

## Problem Statement

People who want to switch to Momentum have their plans in Todoist or Google Tasks. Today they must export a file from the other app (a per-project CSV in Todoist, a Takeout JSON in Google), find it, and import it. Todoist's CSV export is one project at a time, Google's is buried in Takeout, and neither is one click. Every extra step is a reason to stay where they are, and a student with a term of assignments in Google Tasks will not do it.

## Solution

In Settings → Data → Import from another app (and on the first-run screen), the user picks Todoist or Google Tasks, signs in to that service in the browser, and Momentum pulls everything: projects or task lists, sections, tasks, subtasks, labels, priorities, dates, repeats and completed items. The user sees a progress count, then the same preview and summary they see for a file import, then confirms. Nothing is created until they confirm. Running it again adds only what is new. Whatever could not be carried over is listed, not dropped silently.

## User Stories

1. As a Todoist user, I want to connect my account and import everything in one go, so that I don't export and upload files.
2. As a Google Tasks user, I want the same, so that my task lists come across without Takeout.
3. As a user, I want to see what will be created (lists, tasks, subtasks, tags, repeats, skipped) before anything is added, so that I can back out.
4. As a user, I want the preview to look the same as the file-import preview, so that I only learn one thing.
5. As a user, I want Undo for the whole import, so that a wrong import is one click to remove (as file import already is).
6. As a user, I want to pick which projects or lists to bring, so that I can leave out old ones.
7. As a user, I want completed tasks optionally included, with a clear count, so that history comes across if I want it and my Progress stays honest if I don't.
8. As a user, I want a progress bar with a count while a large account downloads, so that I know it is working.
9. As a user with thousands of tasks, I want the import to page through the service politely and to be cancellable, so that it neither fails nor hogs the app.
10. As a user, I want a rate-limit response from the service to make the import wait and continue, so that I don't have to start over.
11. As a user, I want a failed or cancelled import to leave my data unchanged, so that a half import never exists.
12. As a user, I want to run the import again later and get only new and changed tasks, so that I can keep using the old app while I move.
13. As a user, I want the second run not to duplicate tasks I have already imported, even if I renamed or moved them in Momentum, so that my edits are safe.
14. As a user, I want a task I deleted in Momentum not to come back on the next import unless I ask, so that deletion sticks.
15. As a user, I want Todoist repeats Momentum can express to become real repeats, so that "every Monday" stays "every Monday".
16. As a user, I want a repeat that does not map to a repeat rule (for example "every 3 days after completion", or "every weekday except Wednesday") to come in as one task with its next date, flagged in the list of things not carried over, so that nothing is lost silently.
17. As a user, I want subtasks nested deeper than Momentum allows flattened to the deepest allowed level, with a note in the summary, so that every task still arrives.
18. As a user, I want Todoist labels to become tags and projects to become lists, so that structure carries over.
19. As a user, I want a label that matches an existing tag to reuse that tag, so that I don't get duplicates differing only by case.
20. As a user, I want an imported list whose name clashes with one of mine to be named "Name (Todoist)", never merged by guess, so that nothing is mixed into my own lists.
21. As a user, I want Todoist parent projects to become folders where Momentum allows, so that nesting is kept.
22. As a user, I want Todoist priorities mapped sensibly (p1 high down to p4 none), so that urgency stays.
23. As a user, I want due dates, times and durations kept, with all-day dates staying all-day, so that nothing shifts by a time zone.
24. As a user, I want task descriptions to become Notes and Todoist comments to be left out (or appended once, see Further Notes), so that notes stay mine.
25. As a Google Tasks user, I want a task list to become a list and each task's notes, due date and subtasks to come across, so that nothing is lost.
26. As a user, I want to disconnect the service afterwards and have Momentum forget the access token at once, so that the link doesn't outlive the move.
27. As a user, I want Momentum to ask only for read access, so that it can't change my old account.
28. As a user, I want to see which account I connected (name or masked email), so that I import from the right one.
29. As a user without a Momentum account, I want to import without signing in to Momentum, so that local-first still holds. (See Implementation Decisions.)
30. As a user, I want a clear message if I denied access, the token expired, or the service is down, so that I know what to do.
31. As a user, I want the file import to keep working for people who can't or won't connect, so that the new path is an addition.
32. As a privacy-minded user, I want the privacy page to say which services Momentum talks to for import and that tokens are not kept after import, so that I can trust it.

## Implementation Decisions

- **Reuse the mapping, not the fetching.** The pure parsers in `src/domain/` (`importTodoist`, `importGoogle`, the `ImportPlan` shape and `finalize`) and the apply step in the import store stay the single path into the database. The new work produces the same `ImportPlan`: a fetch step turns the services' API responses into the same raw inputs the file parsers already accept (Todoist's API tasks and projects; Google Tasks' `tasklists` and `tasks`). Where the API and the export differ in shape, add a thin pure adapter in `src/domain/` that converts API data into the file parser's input, so the parsers are not forked.
- **Where tokens live: on the server, not the client.** Decision: a new import path in a Supabase Edge Function, modelled on the `calendar` function (D345): authorization code with PKCE, signed 10-minute state, HttpOnly nonce cookie, confirm page naming the account. The function fetches the pages and streams the result to the app; the app builds the plan locally. Reasons: Todoist's OAuth needs a client secret that must not ship in every install, Google's Tasks scope is a sensitive scope that needs the same verified app as D345, and one server path serves desktop, phone and the future web app. Tokens are held only for the length of the import: sealed in memory/database for at most 1 hour and deleted when the import ends or the user disconnects (a deliberate difference from calendar sync, which keeps refresh tokens). Never log tokens. Rejected: tokens in the client (the secret problem) and a user-pasted Todoist API token (lowest friction to build, but a student will not find it; keep as a fallback for desktop only if the OAuth app is not approved in time).
- **Needs an account?** Server-side OAuth needs the Momentum server, so the connect path requires a signed-in Momentum account. Users without an account use file import. This is stated in the dialog; it follows D346 (online features welcome, core stays offline). Amends D263's "Todoist and TickTick import" (v1.3, file only) and CLAUDE.md's network list; record a new D-number.
- **Scopes.** Todoist: `data:read`. Google: `tasks.readonly`. The Google client is the one from D345 with a second incremental scope; verification (D259, pre-launch) must include it.
- **Paging and progress.** The function pages through the service (Todoist cursor pagination; Google `pageToken`) and returns pages to the app in a loop, so no single call is long. The app shows a running count, supports cancel, and respects a `Retry-After` by waiting. Memory: the plan is built after all pages are in; a very large account is capped at an upper bound (default 50,000 tasks) with a clear message.
- **Dedupe by source id.** Add an optional source reference to tasks and lists (provider plus the service's id) as a new local column and a synced field, with a local migration and the matching server and phone steps (sync triggers regenerated, shared-code column list and phone migrations updated as CLAUDE.md requires). Applying a plan looks the id up first: found means skip or update only fields untouched since import, not found means create. A task the user deleted keeps a tombstone of its source id, so it does not return unless they choose "Restore deleted". This changes the existing rule that "every list is new, even when a list of the same name exists" (D280): imports from a connected account reuse the list that carries the same source id; file imports are unchanged.
- **Mapping rules (all in the pure layer).**
  - Repeats that parse to a valid RRULE are kept; others are imported as one task with the next date and listed under "not carried over" (`repeatsNotKept`, already counted).
  - Depth over `MAX_SUBTASK_DEPTH` is flattened by `finalize`; add a summary line saying how many were flattened.
  - Labels become tags by case-insensitive name and reuse existing tags.
  - A list whose name clashes with an existing list is renamed with the provider name in brackets; a folder reuses an existing folder of the same name only when it was itself created by import.
  - Priority, dates, times, durations and descriptions follow the file parsers.
  - Comments are not imported (Out of Scope).
- **Preview and apply.** The same preview dialog as file import, with counts and the skipped list. Nothing is written until Confirm. Apply is idempotent: a retry after a crash converges to the same state (principle #13). Undo works as it does now.
- **UI.** The import dialog gets a "Connect" tab beside "Choose a file". The first-run screen links to it. The registry entry `external-import` is updated, not duplicated.
- **Server API.** `POST /connect/{todoist|google}` (user token) returns a short signed link; `GET`/`POST` confirm and callback as in D345; `POST /pull` (user token) returns the next page for a cursor; `POST /disconnect` deletes the token. Rate limits per account through the existing helper.
- **Privacy page.** Add Todoist and Google as import destinations (only when the user connects), and say tokens are deleted after the import.
- **Records.** Record a new D-number amending D263, D280 and D345's token-keeping rule (new rule: import tokens are short-lived), and CLAUDE.md's network list.

## Testing Decisions

A good test gives the importer a service response and checks the plan or the resulting tasks, not how pages were fetched.

- **Chosen seam: one pure function, `API pages in, ImportPlan out`, in `src/domain/` per provider, driven by recorded fixture responses.** Cases: a multi-page account; a Todoist repeat that maps and one that does not; subtasks deeper than the limit; label and list name clashes; completed tasks included or not; a Google list with subtasks and notes; empty account; malformed items (skipped with a reason, never thrown).
- **Dedupe** is covered through the apply step's public function with the existing in-memory store: apply the same plan twice and get the same state; delete a task, re-apply, and it stays deleted.
- The Edge Function's OAuth flow is tested like `calendar/app_test.ts` for state and cookie checks only, with a fake service; paging and token deletion are asserted through the handler.
- Prior art: `src/domain/importTodoist.test.ts`, `importTickTick.test.ts`, `importGoogleVtodo.test.ts`, `src/stores` import-plan tests, and `supabase/functions/calendar/app_test.ts`.

## Out of Scope

- TickTick, Things, Microsoft To Do, Reminders and Outlook connect (file import stays for these).
- Two-way sync with Todoist or Google Tasks, or keeping them in step after import.
- Importing comments, attachments, activity history, filters, shared project members and reminders.
- Exporting to those services.
- Pro-only gating (the import is free).

## Further Notes

- Depends on the verified Google app from D345 and a Todoist OAuth app registration. Neither exists for this scope yet.
- `onboarding-posthog`: "Import from another app" on the first-run screen opens this dialog.
- `web-app`: the same server path works unchanged in the browser; file import needs only a file picker.
- Open questions for the user:
  1. Todoist comments: leave out (default) or append to the Note once?
  2. Should an account-free fallback exist (a pasted Todoist API token on desktop)? Default: no.
  3. Second-run behaviour for tasks edited in Momentum: skip (default) or overwrite?
  4. Cap at 50,000 tasks? Default: yes.
  5. Include completed tasks by default? Default: no, with a toggle.
