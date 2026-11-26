# Sections in the list view (Inbox and every list)

Momentum task: "Feed back from zeus" (General list).

## Problem Statement

A student keeps one Inbox for every subject and types the subject into each title ("Biology Worksheet", "Do Biology Flashcards", "Chemistry worksheet", "Chemistry flashcards (Term 4)"). They want to group tasks under a subject heading once, not repeat it in every task.

Momentum already has **Sections** (named, ordered groups inside one list, stored and synced), but only the board view shows them or lets you create them. The list view, which is how Inbox and most lists are shown, ignores sections completely, and outside the board there's no way to put a task in a section.

## Solution

In the list view of any list, including Inbox, sections show as headers with their tasks under them:

- Tasks with no section (**Unsectioned**) come first, without a header.
- Each section follows in its saved order, with a header showing its name and open-task count.
- Each header collapses and expands with a chevron, like the existing "Completed" group.
- A "**+ Section**" button sits after the last section and before "Completed", with a thin light-grey line under it. Clicking it opens an inline name field; Enter creates the section, Escape cancels.
- Each section ends with an inline "Add task" row that creates the task inside that section.
- The task context menu gets a "Move to section" submenu: the list's sections plus "No section".

Sections created in the list view are the same sections the board shows, so switching layouts keeps them.

## User Stories

1. As a student, I want to add a section called "Biology" to my Inbox, so that I don't type "Biology" in every task title.
2. As a user, I want a "+ Section" button at the end of my list's tasks, so that I can find section creation where the tasks are.
3. As a user, I want a thin light-grey line under the "+ Section" button, so that it reads as a divider between my tasks and the Completed group.
4. As a user, I want to name a new section inline and confirm with Enter, so that creating one is as quick as adding a task.
5. As a user, I want Escape or an empty name to cancel, so that I don't create blank sections by accident.
6. As a user, I want tasks without a section to stay at the top with no header, so that a list with no sections looks exactly as it does today.
7. As a user, I want each section to show as a header with its name and open-task count, so that I can see how much is left per subject.
8. As a user, I want to collapse a section by clicking its header, so that I can hide subjects I'm not working on.
9. As a user, I want the chevron to rotate the same way as the Completed group's, so that the two behave the same.
10. As a keyboard user, I want section headers to be buttons with `aria-expanded`, so that I can collapse them with Enter or Space and screen readers announce the state.
11. As a user, I want collapsed sections to stay collapsed while I move around the app, so that my view doesn't reset every time I come back to the list.
12. As a user, I want sections in their saved order, so that the list matches the board.
13. As a user, I want an empty section to still show its header, so that I can add tasks to it.
14. As a user, I want an "Add task" row at the end of each section, so that new tasks land in the right subject.
15. As a user, I want quick-add tokens (dates, priority, tags) to work in a section's add row, so that it behaves like the normal add row.
16. As a user, I want "Move to section" in a task's right-click menu, so that I can file existing tasks.
17. As a user, I want "No section" in that submenu, so that I can take a task out of a section.
18. As a user with several tasks selected, I want "Move to section" to move them all, so that I can file a batch at once.
19. As a user, I want subtasks to stay nested under their parent inside a section, so that sections don't break task trees (D196).
20. As a user, I want completed tasks to stay in the shared "Completed" group at the bottom, so that sections only hold open work.
21. As a user, I want a section I create in the list view to appear on the board, and the other way round, so that the two layouts are one model.
22. As a user who groups a list by date, priority, list or tag, I want that grouping to win over sections, so that my explicit choice isn't overridden.
23. As a user on a shared list with view-only access, I want no "+ Section" button, add rows or "Move to section", so that I'm not offered edits I can't make.
24. As a user, I want renaming and deleting a section to stay where they are now (the board), so that this change stays small.
25. As a user, I want sections in Inbox to sync to my other devices, so that my phone shows the same tasks (sections already sync).
26. As a user of the smart lists (Today, Upcoming…), I want them unchanged, so that cross-list views don't show one list's sections.
27. As a phone user, I want the desktop's narrow layout to show the same headers, so that it works below 720px.
28. As an agent using the API, I want task output unchanged, so that existing integrations don't break.

## Implementation Decisions

- **Grouping is pure domain logic.** Extend task grouping in the task-views domain module with a section grouping: given the list's open root tasks (already sorted) and its sections, return Unsectioned first (empty label, so no header), then one group per section in `sortOrder`, **including empty sections**. A task whose `sectionId` points to a missing section counts as Unsectioned. Groups keep the incoming task order, like the other groupings.
- **When it applies.** The list view uses section grouping when the view is a single list (including Inbox), the list layout is "list", the view's group-by is "none", and the list has at least one section. Otherwise grouping is unchanged. Smart lists never use it.
- **Headers.** Reuse the existing group header and its collapse mechanism (the UI store's collapsed map, toggled by key). Section keys are `section:<id>`. Unlike Completed, a key that is present means *collapsed*, so sections start expanded. Header count is open tasks in the section.
- **"+ Section" control.** Rendered after the last section and before Completed, only when the user may edit the list. It's a ghost button with a plus icon and the label "Section", with a `border-border` hairline under it (the light-grey line in the request). It creates through the existing `addSection` store action. Use existing component classes (`.btn`, `.input`), not new class strings.
- **Section add row.** Reuse the existing inline-add component, passing a `sectionId` so the new task is created in this list and section. Extend the task-creation path to accept `sectionId`.
- **Move to section.** Add a submenu to the task context menu that calls the existing `moveTasks(ids, listId, sectionId)` store action with the current selection. Show it only when the task's list has sections and the user may edit it.
- **Data model:** no schema change. `Section`, `Task.sectionId` and section sync already exist.
- **Glossary:** amend **Section** in GLOSSARY.md from "shown as a column on the board" to "shown as a column on the board and as a group in the list view". Record a D-number in PLAN.md.
- **Feature registry:** add or extend the sections entry in `FEATURES` with the how-to line ("+ Section at the end of a list; right-click a task → Move to section").

## Testing Decisions

- Test behaviour through public functions. Don't test React internals.
- **Main seam: the domain grouping function** (pure, beside the existing grouping tests in the task-views test file). Cases:
  - no sections → one group with no label (unchanged)
  - unsectioned first
  - sections in `sortOrder`
  - empty sections included
  - a dangling `sectionId` counts as unsectioned
  - incoming task order kept
- **Store:** creating a task with a `sectionId` sets it; `moveTasks` into and out of a section. Prior art: the existing section tests in the data store test file.
- Prior art for grouping tests: the "date" and "tag" `groupVMs` tests.
- Verify in the running app (browser preview is enough; it keeps data in memory):
  - Add two sections to Inbox, add a task to each, and move one task from Unsectioned.
  - Collapse a section, switch view, come back: still collapsed.
  - Switch the list to board: the same columns.
  - Take a screenshot as proof.

## Out of Scope

- Dragging tasks between sections in the list view, and dragging to reorder sections (the board keeps both).
- Renaming and deleting sections in the list view (the board keeps both).
- Sections on the phone app.
- A quick-add token for sections.
- Sections in smart lists or a "group by section" option for cross-list views.
- Agent API support for sections.

## Further Notes

- The user's sketch puts the "+ Section" control below the tasks, with the request "add a thin line underneath the add section icon (light grey)" and "make the section togglable like you did for the completed thing".
- Without "Move to section" and the per-section add row, the list view would have no way to put tasks into sections, so both are in scope even though dragging isn't.
