# Study mode: exams and assignments become study blocks

Momentum task: "Study mode: exam and assignment deadlines become auto-placed study blocks" (Ai Features list).

## Problem Statement

A student has an exam in three weeks, an essay due Friday and another exam the week after. They know they should study, but "study chemistry" is not a task: they don't know how much, when, or what to drop. The week before exams they cram, miss a day, and have no way to catch up except redoing the sums in their head. Planners like Motion and Reclaim are built for meetings and work tasks and ignore this case.

## Solution

The user adds an **exam** or **assignment** with a date and (for exams) how many hours of study they want, or picks a default per subject. Momentum works back from the date, creates study sessions as ordinary subtasks of the exam, and the auto-plan places them in free time (see `auto-scheduler`).

- Sessions are real tasks: they can be ticked, moved, renamed or deleted.
- Several exams at once share time by weight. If there isn't enough time, the plan says how many hours are short.
- A daily study cap keeps exam week from becoming 10 hours a day.
- If the teacher moves the date, the remaining sessions are regenerated; finished ones stay.
- A missed session is never dropped: its hours roll into the sessions that remain.

## User Stories

1. As a student, I want to add an exam with a subject, a date and a target number of study hours, so that Momentum plans the studying.
2. As a student, I want to add an assignment with a due date and an estimated effort, so that I get work sessions before it's due.
3. As a student, I want exams and assignments to be tasks with a Deadline, so that they show in Upcoming and the Matrix like everything else.
4. As a student, I want the study sessions to be subtasks of the exam, so that I see the whole plan under one heading.
5. As a student, I want sessions to be 30-90 minutes long (a default I can change), so that I get realistic study blocks.
6. As a student, I want sessions spread across the days before the exam, so that I'm not cramming the night before.
7. As a student, I want a final "review" session or two kept for the last days, so that the end of the plan is lighter and ends before the exam day.
8. As a student, I want the plan to end the day before an exam (or on a different lead time I set), so that I'm not studying in the exam slot.
9. As a student, I want assignment sessions to finish a day before the due date by default, so that I have time to proof and submit.
10. As a student, I want to give each subject a weight (normal, important, critical) so that the harder exam gets more of the time.
11. As a student with two exams in one week, I want the study time shared by weight and by how close each exam is, so that neither is starved.
12. As a student, I want a clear warning when my free time can't cover the target hours, showing how many hours are short and for which subject, so that I can decide what to do.
13. As a student, I want the warning to offer "lower the target", "move the date" or "lift the daily cap", so that I know my options.
14. As a student, I want sessions that don't fit to be listed under "Doesn't fit" rather than silently shortened, so that nothing is hidden.
15. As a student, I want an open-ended "revision" with no fixed length to ask me for a target hours figure when I create it, so that the plan has something to work back from.
16. As a student, I want to set a default hours figure per subject (or per list), so that I'm not asked every time.
17. As a student, I want the default to be used silently once set, and editable from the exam, so that adding an exam is one line.
18. As a student, I want a daily cap on study hours (for example 4 h) that applies across all subjects, so that exam week stays humane.
19. As a student, I want the cap to count study sessions only, not my other tasks, so that homework doesn't eat the study allowance.
20. As a student, I want the cap shared across all exams, so that two exams don't each get 4 hours on the same day.
21. As a student, I want the teacher moving a deadline to regenerate only the remaining sessions, so that changing the date is one edit.
22. As a student, I want finished sessions kept, with their time counted toward the target, so that a date change doesn't erase my effort.
23. As a student, I want sessions I've hand-placed to a specific time kept, so that my own choices win.
24. As a student, I want a deadline moved earlier with too little time left to warn me immediately, so that I hear about it at the time and not on the day.
25. As a student, I want a deadline moved later to spread the remaining hours thinner, with no extra sessions added beyond the target, so that more time doesn't mean more work.
26. As a student, I want a missed session (its day passed, not done) to roll its minutes into the remaining sessions, so that the target is still met.
27. As a student, I want the roll-forward to be visible ("Chemistry: 1h 30 carried over from yesterday"), so that I see where the time went.
28. As a student, I want a session I mark "skip" to also roll forward, so that skipping isn't a way to lose time unnoticed.
29. As a student, I want to delete a whole study plan in one action (the sessions it generated and their link to the exam), so that cancelling an exam is clean.
30. As a student, I want a deleted or cancelled exam to remove only its open sessions and keep finished ones in my Logbook, so that history stays.
31. As a student, I want to edit target hours later, with the plan extended or trimmed to match, so that I can react to a mock result.
32. As a student, I want to turn a plan off temporarily (holiday week) and resume it, so that sessions stop and the target adjusts when I'm back.
33. As a student, I want the plan to avoid my classes and other calendar events, so that sessions land in genuinely free time.
34. As a student, I want sessions to be placed using my working hours, so that study isn't planned at 2 a.m.
35. As a student, I want to add an exam by typing in quick-add ("Chem exam 12 Dec 10h"), so that I don't open a form.
36. As a student, I want to attach a topic list to the exam as a checklist and have sessions named after topics (optional), so that each session has a purpose.
37. As a student, I want a summary on the exam ("14 of 20 hours done, on track" or "3 hours behind"), so that I can see progress at a glance.
38. As a student, I want a progress number that uses only my real focus time and finished sessions, so that it is honest.
39. As a user who isn't a student, I want to use the same feature for any "prepare for X by date" goal (a certification, a talk), so that it is not school-only in wording where it doesn't need to be.
40. As a user without Pro, I want study mode to work fully with the rule-based planner, so that it isn't paywalled.
41. As a Pro user, I want to say "I have a chemistry final on 14 December, I'm weak on organic" and get a proposed plan to review, so that setup is one sentence.
42. As a user, I want sessions generated while offline to work the same, so that nothing needs a network.
43. As a phone user, I want to see and tick study sessions on the phone, so that I can record work wherever I am.

## Implementation Decisions

**Model.** An exam or assignment is an ordinary task. It carries an optional study setting (a discriminated union: not a study task, or a study task with kind `exam` or `assignment`, target minutes or null, weight, lead days, paused). Generated sessions are subtasks of that task and carry a reference to the task that generated them, so they can be regenerated without touching sessions the user wrote themselves. Sessions have a Duration and a Deadline (the last study day), and no Planned date, so the auto-planner places them (`auto-scheduler`). No separate study table. Both new task columns are synced and must be mapped in shared code (the shared-columns test) and the phone migration regenerated.

**Pure generator in the domain layer.** One function turns (exam task, today, finished session minutes, settings, the day availability the planner reports) into the desired list of open sessions. It never talks to the store. A second step reconciles desired against existing generated sessions: keep done and hand-placed ones, update the minutes and deadline of open ones, create missing ones, remove surplus open ones (soft delete, undoable). Reconciliation is idempotent: running it twice gives no change (#13).

**Allocation.** Demand is `target minutes - done minutes` per study task. Sessions are sized by default 45 minutes (min 25, max 90), with the last 10-15% of minutes held for review sessions in the final days. Spread: a gentle ramp, so earlier days carry a little less. Weights (1, 2, 3) become the priority passed to the planner and the share used when demands compete. The daily study cap becomes a group cap passed to the planner (`auto-scheduler` item `group` and group caps), shared by every study task. Whether total demand fits is decided by the planner; the generator reports shortage from the planner's "doesn't fit" output, not by guessing.

**Triggers.** Regenerate on: study task created or edited (date, target, weight, paused), a session completed, a session's day passing unfinished (roll forward), app open (to catch missed days), and a deadline change. A missed session is not deleted: its minutes return to the demand pool and the open sessions are resized or added within the cap.

**Open-ended revision.** A study task with no target and no default for its subject cannot be saved as a study plan: creation asks for hours (a single number field, with the per-subject default offered as "remember for this subject"). The per-subject default lives in settings keyed by list (the subject), so no new concept.

**Surfaces.** Create from the task details panel ("Plan studying") and by a quick-add form handled by the existing parser; a new quick-add token or phrase is added to the Feature registry (FEATURES entry, help text, test). A progress line on the exam; the warning and "Doesn't fit" list reuse the auto-scheduler panels. Settings: daily study cap, session length, lead days, per-subject defaults.

**Amendments.** Needs a new D-number for the study task model; extends the quick-add grammar (D51 filters share the grammar, so check the filter parser doesn't misread the new token); uses D196's subtask view rules unchanged. No ADR is amended.

## Testing Decisions

A good test builds tasks and finished sessions, runs the generator and reconcile step, and asserts which sessions exist, their minutes and deadlines, and the warnings. It never inspects internals.

- **Seam: the study generator plus reconcile function in the domain layer**, with the planner stubbed to a fixed availability, so the tests are about study rules only. Cases: one exam spread over days, two exams sharing time by weight, shortage warning with hours missing, daily cap shared across subjects, date moved earlier and later, finished sessions kept and counted, hand-placed session kept, missed session rolls forward, open-ended revision without target rejected, per-subject default applied, paused plan, deleted exam keeps finished sessions, idempotence (second run no-ops).
- One extra end-to-end check, using the planner for real, that generated sessions land before the deadline and within the cap.
- Prior art: `planDay`, `habits.test.ts`, `recurrence.test.ts`, `templates.test.ts`, and the feature registry test that fails when a command has no help text.

## Out of Scope

- Spaced repetition scheduling of individual topics or flashcards.
- Grade tracking, GPA, or syncing with school systems (Canvas, Google Classroom).
- Studying with other people (shared sessions).
- Auto-detecting exams from the calendar.
- AI deciding topics from a syllabus.

## Further Notes

- Depends on `auto-scheduler` (placement, group caps, "doesn't fit", Pro AI sentence input) and uses `learn-durations` only indirectly (session minutes are estimates; adjusted minutes don't change the target). `server-replanning` replans sessions like any other item.
- Open questions for the user:
  1. Defaults: session 45 min, daily cap 4 h, plan ends the day before an exam and a day before an assignment, review share 15%. Change?
  2. Weights: three levels (default) or free-form 1-5?
  3. Should a missed session notify, or only roll forward silently with a note on the exam (default)?
  4. Wording: "Study" in the UI for everyone (default), or "Prepare" for non-students?
