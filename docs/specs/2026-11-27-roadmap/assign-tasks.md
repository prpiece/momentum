# Assign tasks to people on a shared list

Momentum task: "Assign tasks to people on a shared list" (New features list). Priority low, except the changelog fix, which ships first.

## Problem Statement

The v1.2.0 changelog says shared-list tasks "can be assigned". That isn't true: the server stores and checks an assignee on a task, but no app reads or sets it. People who share a list can't say who does what, so a shared grocery or project list becomes a pile where everyone assumes someone else has it.

## Solution

Make the claim true. A task in a shared list or folder gets an assignee: one member who is responsible for it. Task details (desktop and phone) show an "Assign to" picker listing the share's people, hidden for private lists. Rows show the assignee's handle or avatar. A filter, "Assigned to me", finds your own tasks. Agents can set and read the assignee. If the assignee leaves the share, the assignment clears and the owner is told. Until this ships, the changelog line is corrected.

## User Stories

1. As a maintainer, I want the v1.2.0 changelog line corrected now to say tasks in shared lists will be assignable in a later release, so that we don't promise what isn't there.
2. As a member of a shared list, I want to open a task and choose "Assign to", so that everyone sees who is responsible.
3. As a member, I want the picker to list only the people in this share (and me), so that I can't pick a stranger.
4. As a member, I want the picker to hide viewers, so that I can only pick someone who can change the task. (The server accepts only editors and the owner.)
5. As a member, I want "Unassigned" at the top of the picker, so that I can clear it.
6. As a user of a private list, I want no "Assign to" field at all, so that there's nothing to confuse me.
7. As a user, I want the field to appear the moment I share a list, and to disappear if the list stops being shared, so that it always matches the list's state.
8. As a user, I want each task row in a shared list to show the assignee's handle (desktop) or avatar initial (phone), so that I see who has what at a glance.
9. As a user, I want my own assignments to read "You", so that I spot them quickly.
10. As a user, I want a filter "Assigned to me" in a list, so that I see only what's mine.
11. As a user, I want to type `@me` in the search box to get the same filter, so that I can use the keyboard.
12. As a user, I want a filter value "Unassigned", so that I can find tasks nobody has taken.
13. As a user, I want the filter to be reachable from the phone's list screen too, so that I can use it on both apps.
14. As a user, I want a task assigned to me in a shared list to show in Today when it's planned for today, as the sharing spec already says. Tasks assigned to someone else stay out of my Today unless I opened that list. (Open question below.)
15. As a user, I want an editor to be able to reassign any task, so that work moves without waiting for the owner. (Default; see open questions.)
16. As a viewer, I want to see the assignee but not change it, so that my access matches my role.
17. As an owner, I want to reassign any task, so that I can unblock the list.
18. As a user, I want the assignment to be part of undo, so that a wrong tap isn't permanent.
19. As a user, I want an assignment to sync to the other members within seconds, like any other field.
20. As a user, I want an assignment made offline to sync later, and if the person left the share meanwhile, the server clears it, so that nobody holds a task they can no longer see.
21. As a list owner, I want to be told when a member who held assigned tasks leaves or is removed, naming how many tasks became unassigned, so that I can reassign them.
22. As an assignee who is removed from a share, I want my assigned tasks to disappear from my device with the rest of the share, so that nothing orphaned stays.
23. As a user, I want moving a task out of a shared list into a private one to clear its assignee, so that a private task never carries another person's name.
24. As a user, I want moving a task between two lists with the same members to keep its assignee, so that moves within a team don't undo assignments.
25. As a user, I want moving a task to a list where the assignee isn't a member to clear the assignee and say so in the toast, so that I'm not surprised.
26. As a user, I want a subtask to have its own assignee, independent of its parent, so that a big task can be split between people.
27. As a user, I want a recurring task's assignee to carry across occurrences, so that "water plants, every week" stays with its person.
28. As an assignee, I want auto-scheduling for a task assigned to me to use my calendar, so that it lands in my free time (see `auto-scheduler`).
29. As a member who isn't the assignee, I want that task not to be auto-scheduled on my calendar, so that other people's work doesn't fill my day.
30. As an agent user, I want `add` and `update` in the agent API to accept an `assignee` (a handle, or "me"), so that agents can assign.
31. As an agent user, I want a clear error when the handle isn't a member of the list or I can't edit it, so that the agent can correct itself.
32. As an agent user, I want `list`, `get` and `search` output to include the assignee's handle, so that agents see ownership.
33. As a user, I want the feature listed in Help ("Assign a task") with how to use it, so that it's discoverable.
34. As a user without an account, I want none of this to appear, so that local-only use stays simple.
35. As a user whose app is older than this feature, I want assignments made by others not to be lost when I edit a task, so that older apps don't clear the field. (Edits are field patches, so an older app that doesn't know the field leaves it alone.)

## Implementation Decisions

- **What the server does already (do not rebuild):** the share rules accept `assignee_id` only when the account is an editor or the owner of the container, reject others with `bad_assignee`, and clear the assignee when that member leaves or is removed. Moving a task out of the share is covered by the existing moving rules. The server holds the field in the task's synced row.
- **Client model:** add `assigneeId` to `Task`: an account id or null. It is a plain optional field, mapped in the shared row mapping both ways (database column `assignee_id`). Not a discriminated union, because there are only two states and no payload.
- **Schema:** a new local migration adds the column, and the sync triggers for tasks are regenerated with the repo's trigger script (the test that checks them fails otherwise). The phone's migration bundle is regenerated with its script. The shared-code test that fails when a synced column isn't mapped must pass. No server migration.
- **Membership source:** the picker reads the members of the task's covering share through the existing audience call, which already returns every account that sees a list or folder. The pure rule "which of these may be assigned" (editor or owner) lives in `src/domain/` beside the share access code, and uses roles, not guesses. The list of people is cached while the picker is open and refreshed when the share changes. When offline, the picker shows the last list it had, and an edit made offline is checked by the server later.
- **Picker, desktop and phone:** one field in task details, shown only when the task's list is covered by an active share. Desktop gets a menu of people; phone gets the existing choose sheet. Both show handle and display name.
- **Who can reassign:** any editor or the owner (they can change everything inside a share, per the Glossary); viewers can't. The server already enforces it.
- **Row display:** a small handle on desktop rows and an avatar initial on phone rows, only in shared lists. Uses existing tokens; no new colours.
- **Filter:** "Assigned to me" and "Unassigned" are selectors over task records, never stored (architecture rule). Add them to the list filter and the search box (`@me`, `@unassigned`). Note that `@name` already has a meaning after the word "waiting" in quick-add; the new tokens only apply in search and filters, not quick-add.
- **Today:** the sharing spec says Today shows your own tasks plus shared tasks assigned to you or to nobody. Default here: keep today's behaviour (tasks in a shared list appear where they're planned) until the user decides; list it under open questions.
- **Agent API:** `add_task` and `update_task` accept `assignee` as a handle or "me", resolved through the share's members. List and get output include it. The existing rule that writes are refused where the user can't edit applies. Update the agent docs and the MCP tool descriptions.
- **Notification when the assignee leaves:** the server already clears the field. Add a server-side ping to the owner using the existing social ping channel, with the count of cleared tasks; the apps show it in the same place as other share notices. This needs a server migration, the only one in this feature, and is the last step so the first release can skip it (open question).
- **Auto-scheduler interaction (see `auto-scheduler`):** the scheduler considers a task only for its assignee, and for unassigned tasks only for the person who owns or is planning them. The rule is a pure function in `src/domain/` that takes a task and an account id and answers "is this mine to schedule?".
- **Feature registry:** add an entry (title, how-to line, token `@me`). A test already fails when a command has no help text.
- **Changelog:** change the v1.2.0 line now to remove the claim ("tasks can be assigned"), and put the real line in the release that ships this. Record the correction in a new D-number.
- **Decisions amended:** D262 (the sharing model carries over; assignees were part of it but never surfaced) gains its client half; D260 ("assigned tasks in a share") is fulfilled. ADR 0004 is unchanged. Record a new D-number.
- **Glossary:** use "Assignee", never "owner (of a task)" or "responsible".

## Testing Decisions

- A good test sets up tasks, lists and shares as data, calls the function, and checks the outcome (who is assignable, what a filter returns, what the agent API returns). No rendering.
- **Seam: domain functions in `src/domain/`**, tested beside the files: "assignable members of a share" (editors and owner only, viewers out, self included), "assigned to me" and "unassigned" selectors, and "is this task mine to schedule". Prior art: the share access tests and the task view selector tests.
- **Boundary seam, a second and last one:** the shared row mapping test (assigneeId round trips between database row and `Task`; unknown value types are rejected). Prior art: `rows.test.ts` and `shared.test.ts` (fails if a synced column isn't mapped).
- The agent API handler gets cases for handle, "me", a non-member, and a viewer, in its existing test file.
- Server behaviour (clearing on leave, `bad_assignee`) is covered by the existing server tests (`npm run test:server`, needs the local stack); add one case for the owner ping if it ships.

## Out of Scope

- Assignee notifications to the assignee ("X assigned you a task"); push doesn't exist yet.
- Several assignees per task.
- Due-date or workload views by person.
- Comments mentions.
- Roles other than owner, editor and viewer.
- Accepting or declining an assignment.
- Desktop-only or phone-only versions of the picker: both ship together.

## Further Notes

- Depends on `auto-scheduler` for the "mine to schedule" rule. The two ship in either order: until the scheduler lands, the rule is unused.
- The v1.4 spec says "must be an editor or the owner" and "a list filter offers Assigned to me"; this spec follows it. Its claim that Today shows tasks "assigned to you or to nobody" was never built.
- Open questions, with defaults chosen: (1) Any editor can reassign (alternative: owner only). (2) Today unchanged (alternative: hide tasks assigned to others). (3) The owner ping ships in a second step. (4) `@me` and `@unassigned` live in search and filter only. (5) Row display: handle on desktop, avatar initial on phone.
- The changelog correction is one line and has no dependencies; do it first.
