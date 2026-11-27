# Onboarding and activation tracking

Momentum task: "Onboarding + PostHog activation tracking" (New features list).

## Problem Statement

A new user opens Momentum and sees an empty app. Today they get a ten-step Tour, a Getting started card that lists a dozen features, and an optional Sample data button. That is a feature tour, and it asks the user to read before they have anything of their own in the app. Students trying a planner for the first time leave when it feels empty or heavy, and the first-run path never gets them to put their own tasks in.

Separately, the maker has no way to see whether new users get anywhere. The app promises "no telemetry" (D268), so there is no data on how many installs add a task, connect a calendar, or ever plan a day.

## Solution

First run becomes one short screen, then the app. The screen has one job: get the user's own tasks in. It offers a single quick-add box ("What's on your plate this week?"), takes several lines at once (Bulk import), and links to "Import from another app" and "Connect your calendar". There is no feature list. The user lands in the app with their tasks in it, dated where they gave a date.

The Tour shrinks to the ideas the user needs after their first tasks exist, and stays reachable from Help and the palette. Getting started stays, but opens with the three activation steps (add a task, connect a calendar, plan a day) and hides the rest behind "More to try". Anyone can skip onboarding and reopen it later.

Momentum also adds PostHog to count activation: first task added, first calendar connected, first scheduled day. It is off until the user chooses, asked once, with a plain explanation, and it never sends task titles, notes, list names, tags, or calendar contents. Only event names and counts leave the device. Settings has an on/off switch, and turning it off stops everything at once.

## User Stories

1. As a new user, I want the first screen to be an add-tasks box, so that I get my own stuff into the app in under a minute.
2. As a new user, I want to paste several lines and have each become a task, so that I can dump my week at once.
3. As a new user, I want dates, priorities and lists I type ("essay !high fri") to be understood, so that I see the app work on my own words.
4. As a new user, I want to see my tasks land in Today or Upcoming right after I add them, so that the app feels used, not empty.
5. As a new user, I want no feature list on the first screen, so that I am not overwhelmed.
6. As a new user, I want a "Skip for now" that always works, so that I can look around first.
7. As a user who skipped, I want to reopen the first-run screen from Help and the command palette ("Set up Momentum"), so that I can do it when I'm ready.
8. As a user who skipped and still has no tasks, I want the empty Today and Inbox views to offer the same add box and the import link, so that the empty state leads somewhere.
9. As a student, I want "Import from another app" on the first screen, so that I can bring my Todoist or Google Tasks data without retyping.
10. As a student, I want "Connect your calendar" on the first screen when I'm signed in or can sign in, so that my classes show up next to my tasks.
11. As a user without an account, I want onboarding to work fully offline and without sign-in, so that local-first still holds (ADR 0001).
12. As a returning user signing in on a new device, I want no onboarding, so that I am not asked to start over.
13. As a user who signs in on a new device with an account that already has data, I want the app to detect that after the first pull and close any onboarding that opened, so that nothing lingers on screen.
14. As a user who was onboarded on one device, I want my other devices to know, so that onboarding appears at most once per account.
15. As a user who restores a backup or imports a JSON export, I want onboarding not to appear, so that existing data is not treated as a fresh start.
16. As a user who already has tasks when I update to this version, I want to see no onboarding, so that an update never interrupts me.
17. As a new user, I want to be told once and plainly that anonymous usage counts can be shared, and to choose Yes or No, so that I decide.
18. As a privacy-minded user, I want a dismissed question to count as No, so that silence is never consent.
19. As a user, I want to change my mind in Settings at any time, with the switch showing what is sent, so that I stay in control.
20. As a user who opts out, I want the app to send nothing to PostHog from then on, including queued events, so that opting out is real.
21. As a user who opts out, I want the anonymous id reset locally, so that a later opt-in does not link to earlier events.
22. As a user, I want task titles, notes, list, tag and folder names, calendar names and event titles never sent, so that my plans stay on my devices.
23. As a user, I want the list of events the app can send shown in Settings, so that I can check the claim.
24. As the maker, I want an event when a user adds their first task, with how (quick-add, bulk, import, share-in) and the days since install, so that I can measure activation.
25. As the maker, I want an event when a user connects their first calendar, with the provider only (google, outlook, subscription), so that I can see which matters.
26. As the maker, I want an event when a user first has a scheduled day (see Further Notes for the definition), with the number of tasks placed, so that I can measure the core loop.
27. As the maker, I want each activation event sent at most once per account, not per device, so that counts are not inflated by a second device.
28. As the maker, I want an anonymous random id that is not linked to the account email, so that I can follow one user's steps without knowing who they are.
29. As a user on a work or school network that blocks analytics, I want the app to work exactly the same, so that a blocked request is never an error.
30. As a user offline, I want events dropped or retried quietly, never shown as an error, so that analytics can never get in my way.
31. As a user of the phone app, I want the same consent question and the same events, so that activation is counted on both platforms.
32. As a user, I want the privacy page and Settings → About to say what PostHog receives and where it is hosted, so that the promise matches the code.
33. As a developer running a dev build, I want analytics off and never sending to the real project, so that tests and demos do not pollute the data.
34. As a screen-reader or keyboard user, I want the first screen fully usable by keyboard, with Skip reachable, so that onboarding does not lock me out.

## Implementation Decisions

- **Reuse, don't rebuild.** The existing pieces carry the work:
  - The **feature registry** (`FEATURES`) and its `done` detectors stay the single list of things to learn. Add two events to `DONE_EVENTS`: first calendar connected and first planned day. Add the matching feature entries (the registry test requires help text). Mark exactly three features `core` for activation: add a task, connect a calendar, plan a day. Today's six `core` flags are reviewed against that.
  - **Getting started** keeps its card; `gettingStartedItems` already splits core from more. Only which items are core changes.
  - **Sample data** stays as an opt-in button on the first-run screen ("Show me an example"), not the default. It already lives in one removable folder.
  - The **Tour** is cut to the post-first-task ideas (Today, dates, the calendar, Matrix) and no longer opens automatically. It stays reachable from the palette and Help. Amends D69, D112, D178, D269 (ten steps, shown once).
- **First-run screen.** A new full-window page shown when the app is not onboarded and has no tasks. It reuses the quick-add parser and the Bulk import path, so a pasted block becomes tasks with tokens applied. No new parsing logic. "Set up Momentum" in the palette and Help reopens it.
- **State.** The existing `onboarded` setting becomes the one flag: set when the user adds a task through the screen, skips it, or the app detects existing data. Settings already sync as one record, so the flag travels with the account. Detection rule, evaluated after hydrate and again after the first sync pull: if any non-sample task exists, or the pull brought data, treat as onboarded and close the screen. Migration: any existing database that has tasks is treated as onboarded.
- **Analytics module.** A platform-neutral module in shared code owns the consent state, the event allow-list and `track(name, props)`. It is the only place that talks to PostHog. `track` is a no-op unless consent is granted and a driver is plugged in. Desktop and phone each plug in their sender at boot, the way sync and toast are plugged today. The allow-list, property sanitiser and once-per-account bookkeeping are pure and live in `src/domain/` with tests beside them.
- **Event allow-list as a type.** Events are a closed union with closed property keys and values of enums or non-negative integers only. The sanitiser drops any string that is not an enum member, so "no titles or notes" is a property of the types, not a review habit. Initial events: `task_first_added {source, days_since_install}`, `calendar_first_connected {provider}`, `day_first_scheduled {tasks_placed}`, `onboarding_shown`, `onboarding_skipped`, `onboarding_completed {tasks_added}`, and `consent_granted`. Opting out sends nothing.
- **Once per account.** First-time events are recorded in the synced settings record (the names already sent). A second device sees them and does not resend. A race between two devices can send one twice; a stable event id lets PostHog de-duplicate, and the dashboard counts distinct people.
- **Identity.** A random id generated on first opt-in, kept in settings and synced. No email, handle or account id is sent. Opt-out clears it; opting in again makes a new one.
- **Consent.** A tri-state (`unset`, `granted`, `declined`) in settings. The question appears once, after the user's first task (never before), as a small non-blocking card. Dismissing without answering leaves `unset`, sends nothing, and the card returns at most once more after 14 days. Settings → About holds the switch and the list of events.
- **PostHog client.** Default: a plain `fetch` to PostHog's capture endpoint with the public project key, batching in memory, no autocapture, no session recording, no feature flags, no cookies or stored identifiers beyond the settings id. This keeps the privacy claim checkable in one file and adds no dependency. If the user prefers the SDK, add a one-line reason for the new dependency in PLAN.md §4.
- **Hosting.** PostHog Cloud EU, with IP capture turned off in the project settings.
- **Network and CSP.** Add the capture host to the desktop content-security policy `connect-src`, to `site/privacy.html`, and to the network list in Settings → About and CLAUDE.md. Rewrite "No telemetry" in `PRIVACY_PROMISE` and "run analytics" on the privacy page to "optional anonymous usage counts, off until you say yes". This amends D268, D112 ("No analytics") and D346's network list.
- **Dev and tests.** Analytics is off in dev builds and under test; the default driver is a null driver.
- **Activation hooks.** `task_first_added` fires from the one place a task is created, for the first non-sample task in the account. `calendar_first_connected` fires from the calendar connect and subscription add paths. `day_first_scheduled` fires from the end of Plan my day, and later from the auto-scheduler.
- **Phone.** The phone app shows the same first-run screen and consent card and plugs in the same module.
- **Records.** Record a new D-number amending D69, D112, D178, D268, D269 and D346, and ADR 0001's network list.

## Testing Decisions

A good test checks what leaves the device and what the user sees, never how the module is wired.

- **Chosen seam: the pure analytics module's `track` plus its sanitiser, called with a fake sender.** Tests assert: nothing is sent unless consent is granted; every allowed event goes out with only allowed keys; an unknown event is dropped; a string property that is not a known enum value is dropped (a task title passed by mistake never reaches the sender); first-time events send once even when called twice; opt-out clears the id and the queue; a sender that throws or hangs never throws to the caller.
- The onboarding decision is one more pure function in the same module family, `shouldShowOnboarding(settings, taskCount, pulledAnything)`: false for returning users, restored data, existing tasks and skipped users; true only for a fresh empty install.
- Prior art: `src/domain/features.test.ts` (every command has help text), `src/lib/sampleData.test.ts`, `src/stores` settings tests, and `src/shared.test.ts` (shared code imports nothing desktop-only; the new module must pass it).
- No UI test of the first-run screen; check it once by hand in the running app.

## Out of Scope

- Session recording, autocapture, heatmaps, feature flags, A/B tests, or any funnel beyond the three activation events.
- Crash reporting (the problem report dialog stays the only path).
- Tracking inside shares or friends features.
- Email onboarding or drip campaigns.
- A server-side analytics table in Supabase.
- Teams onboarding (later).

## Further Notes

- Depends on `import-connect`: the "Import from another app" link opens file import today and the connect-your-account import when it ships. Not a blocker.
- Related to `quick-capture`: the first-run screen can later advertise email and share-sheet capture. No dependency.
- `web-app`: the first-run screen and consent card must work in the browser client too, with consent stored in the synced settings record.
- Conflict: D268 positions the app as "no telemetry". This spec makes analytics opt-in, so the README, Settings → About, the site and any store listing change in the same release.
- Open questions for the user:
  1. What is "first scheduled day"? Default: the first completed Plan my day, or the first day with at least three tasks that have a planned time. Switch to the auto-scheduler's first run when it exists.
  2. EU or US PostHog Cloud? Default: EU.
  3. Plain `fetch` or the SDK? Default: `fetch`.
  4. Ask for consent after the first task (default) or on first launch?
  5. Should sample data count toward activation? Default: no.
