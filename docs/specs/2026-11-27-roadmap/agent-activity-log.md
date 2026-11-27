# Agent activity log

Momentum task: "Agent activity log: show diff, source, and one-click undo" (Connectors list).

## Problem Statement

Tasks now change without the user touching them: an MCP agent edits a title, a chat connection completes something, a friend on a **Share** moves a task, calendar sync rewrites an event, a webhook adds a task. The only trace is the per-task history in the task drawer, which records a kind ("renamed", "moved") and a short detail, with no before and after, no record of who or what did it, and no place to look across tasks. Many edits (a note, tags, deletes, restores, sections) aren't logged at all. A user who finds a task changed can't tell what it used to say or who changed it, and the only recovery is the in-memory undo list, which holds the last 20 changes of this session and forgets everything on restart.

## Solution

Every change to a task is recorded once, with what changed (each field before and after), who or what made it (you, a friend, a named agent, a chat connection, the webhook, calendar sync, or replanning), and when. An Activity view lists recent changes across all tasks, grouped when one agent action touched many tasks, filterable by source. The task drawer shows the same entries for one task. Each change, and each group, has an Undo button that puts the fields back, brings a deleted task back from the Trash, or removes a task that was only just added. If later changes depend on the one being undone, Momentum says so and offers to undo them together. The log syncs, so it looks the same on every device and shows what a friend or a server-side agent did while the app was closed.

## User Stories

1. As a user, I want every change to a task recorded with who or what made it, so that I can tell my edits from an agent's.
2. As a user, I want to see each changed field with its old and new value side by side, so that I know exactly what changed.
3. As a user, I want long notes shown as a short diff of the changed part, so that I'm not scrolling a whole note to find one edited line.
4. As a user, I want a named source such as "Claude (remote)" or "Telegram" rather than "agent", so that I can tell connections apart.
5. As a user, I want a friend's edits to a shared list shown with their handle, so that I know who moved my task.
6. As a user, I want changes made by calendar sync, the webhook, a **Sent task** arriving and replanning labelled as such, so that nothing looks like it came from me.
7. As a user, I want an app-wide Activity view with the newest changes first, so that I can answer "what changed since this morning?".
8. As a user, I want to filter Activity by source, by list and by task, so that I can look at just one agent or one project.
9. As a user, I want to open a connection's entry in Settings → Connections and jump to what that agent changed, so that I can judge whether to trust it.
10. As a user, I want the task drawer to show that task's changes with source and diff, replacing the current short history, so that there is one history, not two.
11. As a user, I want one click to undo a single change, so that a wrong edit takes seconds to fix.
12. As a user, I want a confirmation of what Undo did ("Title restored to 'Call mom'"), so that I trust it worked.
13. As a user, I want a bulk edit by an agent grouped as one entry ("Claude changed 12 tasks"), so that I can undo it in one click.
14. As a user, I want to expand a group to see each task changed, and undo just one of them, so that I keep the good parts of a bulk edit.
15. As a user, I want changes by the same source within two minutes grouped together in the list, so that a burst of calls reads as one action.
16. As a user, I want undoing a delete to bring the task back from the Trash with its subtasks, so that deletes are never final within 30 days.
17. As a user, I want Undo disabled with a reason ("emptied from Trash") when a deleted task is gone for good, so that I'm not offered something that can't work.
18. As a user, I want undoing an "added" entry to move the new task to the Trash, so that I can remove a task an agent made.
19. As a user, I want a warning when a later change touched the same field, with the choice to undo both, so that undo never silently overwrites newer work.
20. As a user, I want a warning when a task I'm undoing the creation of has since gained subtasks or other changes, with the choice to trash them together, so that nothing disappears by surprise.
21. As a user, I want an undo of an undo ("Redo") to work the same way, so that I can change my mind.
22. As a user, I want an entry marked "undone" on every device after I undo it, so that nobody undoes it twice.
23. As a user, I want undoing the same entry twice to do nothing the second time, so that a double click is safe.
24. As a user, I want my undo to count as my own change in the log, so that the history of the undo is visible.
25. As a viewer of a shared list, I want to see changes but have no Undo, so that I can't edit what I can't edit.
26. As an editor on a shared list, I want to undo a friend's edit to a task I can edit, so that I can fix a mistake in shared work.
27. As an owner of a share, I want to see what each member changed, so that I can sort out a mix-up.
28. As a user, I want each entry to show when the change was made, not when it reached my device, so that a late sync doesn't make an old change look new.
29. As a user, I want the log to keep 90 days and at most 5,000 entries, dropping the oldest, so that it doesn't grow without end.
30. As a user, I want removing a task for good to remove its entries, so that the log never keeps text I deleted.
31. As a user, I want entries from older app versions to still show their one-line text without Undo, so that the history isn't blank.
32. As a user, I want an agent's optional reason ("moved because the deadline is Friday") shown with the change, so that I understand what it was trying to do.
33. As a user, I want to see why a replanner moved tasks, summarised as "what moved and why", so that automatic rescheduling is not a mystery. (Used by spec `server-replanning`.)
34. As a user, I want the log to work with no account, with only this device's changes and local agents, so that it isn't an account feature.
35. As a user, I want the log to be keyboard-usable and visible in both layouts, including the narrow layout and the Phone app, so that it works wherever I review.
36. As a maintainer, I want one place that creates entries for every change path, so that a new feature can't forget to log.

## Implementation Decisions

- **One log, evolved from the existing per-task history.** The synced task-activity record gains: source, actor, a batch id, a field-level before and after, an optional reason, and an undone marker. The existing kinds stay for old entries and for labels; new kinds cover notes, tags, deleted, restored, completed-all, sections and other field edits. The drawer and the new Activity view read the same records. Tasks only in v1 (events are out of scope).
- **Entry shape.**

  ```ts
  type ChangeSource =
    | { kind: "you" }
    | { kind: "friend"; accountId: string; handle: string }
    | { kind: "agent"; grantId: string; name: string; via: "local" | "remote" }
    | { kind: "connection"; linkId: string; platform: "discord" | "slack" | "telegram" | "webhook" }
    | { kind: "calendar-sync"; provider: "google" | "outlook" }
    | { kind: "replan" }
    | { kind: "inbound" };            // a Sent task arriving
  type FieldChange = { field: string; before: unknown; after: unknown }; // only fields that differ
  ```

  The source's display name is stored with the entry so a revoked or renamed connection still reads right. `before`/`after` hold only changed fields; text fields are truncated at 2,000 characters in the log (the task itself is not truncated), and an entry whose text was truncated can't offer field Undo for that field.
- **A single choke point creates entries.** On the device, the task store's commit step compares each task before and after and writes the entry, using an ambient source set by whatever is acting (the existing undo-source context is extended; the localhost agent API, which today sets none, now sets agent and the grant). Sync-applied changes from other devices are not re-logged, because the originating device or server already wrote the entry, which syncs. On the server, the existing server write function writes the entry in the same transaction as the change, computing before and after from the stored row, taking source and batch as new arguments, so chat commands, the hosted MCP server, webhooks, calendar sync and replanning can't forget. Existing per-kind `log` calls are replaced.
- **Batches.** One agent call, one chat command or one import is one batch id, so "delete with subtasks" or "all occurrences" is one undo. In the view, adjacent batches from the same source within two minutes display as one group; undoing the group undoes every batch in it, newest first.
- **Undo is a normal write.** Undo computes the fields to put back and commits them as the user's change with source "you", reason "undo of …", and marks the original entry undone. It goes through the same stores (so validation, sync and the redo entry follow), never through SQL. Redo is undoing the undo.
- **Undo planning (pure).** For an entry and the task's current state plus newer entries: `ok` when every field in the entry still equals its recorded after-value; `conflict` when a later entry changed one of those fields (the answer lists the newer entries; offer "undo these N changes too", undoing newest to oldest); `restore` for a delete (undelete from the Trash, with subtasks deleted in the same batch); `trash` for a creation (with a warning if the task now has children or later entries); `gone` when the Trash has been emptied; `forbidden` when the user may not edit the task now (view-only member); `noop` when already undone. Undo of a "created" entry never purges.
- **Retention.** 90 days and 5,000 entries per account, whichever is smaller; the oldest are removed with the purge marker so every device drops them (D333). Entries of a task removed for good go with it. Undo availability doesn't depend on age, only on whether it still applies.
- **Sync.** The log syncs (it already does). Decision: keep syncing, because friends' and server-side changes must appear on devices that weren't there. Cost is bounded by the retention caps and counts toward the quota (D349). Entries created by older apps lack the new fields and show as read-only text.
- **Origin for agents.** The source on a task's "created" entry is how the agent tools label a task "you" or "outside" (spec `remote-mcp`). Tasks with no created entry and older than the upgrade count as "you".
- **Activity view.** A new view in the app's module list, reachable from the sidebar's More area, the command palette ("Show recent changes") and each connection's entry in Settings → Connections. It also replaces the in-memory undo history's display of agent and sync changes; Ctrl+Z and the toast-based Undo for the user's own edits keep working as they do. Register the feature in the feature registry. Record a new D-number; it amends D287's "createdBy marker skipped" (the source now is that marker), the per-task history in the data model, the undo history (FEAT-24) and D138's activity feed on shares.
- **Replanning hand-off.** Entries carry an optional short reason set by the actor. A pure summariser groups a time range of entries by source and reason into "what moved and why" lines. `server-replanning` writes replan entries with a reason and shows this summary.
- **Privacy.** No new network call. The log adds text from the user's own tasks to data already synced; `site/privacy.html` needs no change but the connector pages should say activity is logged.

## Testing Decisions

- A good test hands the module entries and task states and checks what the user would be shown or what Undo would do, without inspecting storage.
- **Primary seam: a pure change-log module in the domain layer with its test beside it** (CLAUDE.md rule; prior art: `popout.test.ts` for the undo list and grouping, `agentOps.test.ts`, `sync.test.ts`). Cases: diffing two tasks gives only changed fields; grouping by source and two-minute gap; undo planning for ok, conflict (and the chain it returns), delete restore, create trash, gone after purge, view-only, already undone; truncation blocks field undo; retention picks the oldest to drop; the "what moved and why" summary; origin from creation source.
- **One integration check through the task store** (prior art: `data.test.ts`, `dataDb.test.ts`): an edit under an agent source writes one entry with that source and the right fields, and undoing it restores the task and logs a "you" entry. The server write path is covered once through the existing server tests (prior art: `inbound.test.ts`) in the `remote-mcp` suite, asserting an entry with source and diff appears for a chat command.
- No separate component tests; the Activity view is checked by the existing screenshot and feature-registry tests.

## Out of Scope

- Events, habits, lists, folders and settings changes (tasks only; calendar sync's changes to events are not logged in v1).
- Per-field permission to undo, or an agent that can undo (no MCP undo tool).
- Export of the log, notifications for each agent change, or alerting on suspicious activity.
- Encrypting the log separately from the tasks.
- Time-travel restore of the whole workspace.

## Further Notes

- `agent-permissions` supplies the grant id and name used as the source; `remote-mcp` and chat commands pass source and batch to the server write function; `server-replanning` writes entries with reasons and shows the summary.
- Open questions for the user:
  1. Should calendar-sync changes to events be logged and undoable too? Default: no, tasks first.
  2. Retention of 90 days and 5,000 entries: right sizes? Default as given.
  3. Should an agent be able to pass its own reason on update and delete? Default: yes, an optional short text on write tools, shown as the agent's own words and labelled so.
  4. Show a small unseen-changes dot on Activity when an agent or friend changed something? Default: no.
  5. Should old tasks with no creation entry count as "you" for the origin label? Default: yes, with the risk that a pre-upgrade sent task is labelled "you".
