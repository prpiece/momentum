# Location reminders on the phone

Momentum task: "[FEAT-20] Location-based reminders (phone)" (New features list). Priority low.

## Problem Statement

Some tasks matter at a place, not at a time: "pick up the prescription" only helps when I'm near the pharmacy. Today a reminder fires only before a planned time or on a day, so I either set a made-up time and get nagged in the wrong place, or I forget. Apple Reminders and Todoist's paid plan offer "when I arrive at…"; Momentum doesn't.

## Solution

On the phone, a task can have one place reminder: "When I arrive at <place>" or "When I leave <place>". The user saves a place once (a name, a spot on the map, a radius), then picks it from the task's Remind me list. The phone watches the place in the background and shows a notification with Done and Snooze when the user crosses the boundary. The place's exact position never leaves the phone. The desktop shows a place reminder read-only ("When I arrive at Pharmacy") and never fires it. If the user hasn't allowed background location, the reminder says so and falls back to a time reminder they choose.

## User Stories

1. As a phone user, I want to add "When I arrive at…" to a task, so that I'm reminded where it matters.
2. As a phone user, I want "When I leave…" too, so that I remember things as I walk out (keys, lunch).
3. As a phone user, I want to save a place by searching an address or dropping a pin, so that I don't type coordinates.
4. As a phone user, I want to use my current location as a place in one tap, so that saving Home is quick.
5. As a phone user, I want to name a place ("Pharmacy") and reuse it for many tasks, so that I set it up once.
6. As a phone user, I want to rename or delete a saved place in Settings, so that I keep the list tidy.
7. As a phone user, I want deleting a place that tasks use to ask first and say how many tasks it affects, so that I don't silently disarm reminders.
8. As a phone user, I want to choose a radius (100 m, 200 m, 500 m), defaulting to 200 m, so that the reminder fits a corner shop or a campus.
9. As a phone user, I want only one place reminder per task, so that the model stays simple. Other time reminders can sit beside it.
10. As a phone user, I want the place reminder to fire once, then re-arm only if the task is still open and I've left and re-entered the place, so that I'm not nagged at every visit.
11. As a phone user, I want a "Repeat each visit" switch that is off by default, so that "buy milk" fires once and "water plants at the office" can fire every day.
12. As a phone user, I want completing or deleting the task to stop watching its place, so that the phone does no work for finished tasks.
13. As a phone user, I want Snooze on the notification to remind me again in 30 minutes, here or not, so that I can deal with it after I've finished what I'm doing.
14. As a phone user who denies location permission, I want a clear message ("Location is off for Momentum") and a one-tap link to system settings, so that I can fix it.
15. As a phone user who allows location only "while using the app", I want to be told the place reminder can't fire in the background, with a choice to allow "Always" or set a time reminder instead, so that it never fails silently.
16. As a phone user, I want the fallback time reminder to be one I pick (suggested: the task's planned time, or 9:00 the next day if none), so that I'm reminded something.
17. As a phone user, I want to be asked for location permission only when I first add a place reminder, not at launch, so that the app doesn't ask for things before they matter.
18. As a phone user, I want the permission request to explain, in plain words, that the place stays on my phone, so that I trust it.
19. As a phone user, I want the reminder to survive a reboot or a force-quit, so that I don't have to reopen the app. (Where the operating system supports it; otherwise it re-arms the next time the app opens, and says so.)
20. As a phone user, I want the app to tell me when it can't watch another place, so that I'm not surprised: iOS allows 20 watched regions per app and Android 100. The app watches the nearest ones, ordered by the closest unfinished task, and shows "Not watching: too many places" on the rest.
21. As a phone user, I want the app to watch only places that open tasks need, so that the limit is rarely reached.
22. As a phone user, I want my battery to be barely touched, so that I keep the feature on. The app uses the OS's region monitoring (coarse, event-driven), never continuous GPS tracking.
23. As a phone user, I want GPS wobble at the boundary not to fire the reminder twice, so that I'm not buzzed repeatedly. A fire is ignored for 10 minutes after the last one for the same task.
24. As a phone user, I want a reminder set for "arrive" to fire only if I wasn't already inside the place when I armed it, or to fire at once if I'm inside and ask for it ("I'm here now"), so that setting it at the pharmacy door does what I expect. Default: if I'm already inside, tell me and ask.
25. As a desktop user, I want to see a task's place reminder as read-only text ("When I arrive at Pharmacy"), so that I know it exists and don't think it's lost.
26. As a desktop user, I want editing a task on desktop never to remove its place reminder, so that a desktop edit doesn't break the phone.
27. As a user with two phones, I want a place reminder to fire on the phone that knows the place, and on the other to show "Place not saved on this device" with a way to set it, so that I understand why it's quiet.
28. As a privacy-minded user, I want place coordinates stored only on the phone, never sent to the server or included in sync, cloud backups or exports, so that my movements stay mine.
29. As a privacy-minded user, I want the place's name to sync (so the desktop can show it), with an option to hide it ("Don't sync place names"), so that "Therapist" isn't uploaded if I don't want it.
30. As a privacy-minded user, I want the privacy page to say plainly what location is used for, so that the store listing and the app agree.
31. As a phone user, I want signing out or removing the phone's data to delete saved places too, so that nothing is left behind.
32. As a phone user with a screen reader, I want the place picker and radius to be usable without the map (a list of results and a number field), so that it's accessible.
33. As a phone user, I want tapping the notification to open the task, as other reminders do.
34. As a phone user, I want an Android device without location services (or with them turned off) to show a banner on the task rather than fail, so that I know it isn't armed.

## Implementation Decisions

- **Reminder type (extend the union, don't cast):** add a third variant to the `Reminder` discriminated union: `{ kind: "place"; placeId: string; name: string; on: "arrive" | "leave"; every: boolean }`. It carries the place's id and display name only. Every `switch` over `Reminder` must handle it (the time-based helpers return nothing for it; labels read "When I arrive at <name>"). The compiler enforces this; no casts.
- **Conflict with the data model, and its decision:** a task's reminders sync as a column, so coordinates inside the reminder would go to the server. That breaks the "location stays on device" promise. Decision: coordinates, radius and the arm state live in a new local-only table of saved places, which is not in the sync trigger list, the backup, the cloud backup or the JSON export. Only `placeId` and `name` sync. If the name must not sync, the setting replaces `name` with a neutral label ("A place") in the synced reminder. This amends nothing in ADR 0001 but is a rule the sync tests must protect (the shared-code test that fails when a synced column isn't mapped does not cover local-only tables, so add an explicit check).
- **Schema:** a new local migration for the places table (`id`, `name`, `latitude`, `longitude`, `radius_m`, `created_at`) and the phone's migration bundle regenerated with its script. No sync triggers for it. No server change.
- **Domain (pure, `src/domain/`):** functions that (a) decide which places to watch given open tasks, the platform's region limit and the user's last known position (closest first), (b) decide whether a region event should fire (not within the 10-minute debounce, task still open, `every` or first fire), (c) turn a fired reminder into a notification payload, and (d) the fallback: given a place reminder and the permission state, return the time reminder to suggest. No platform imports.
- **Phone layer (`mobile/`):** one module owns permission state, region registration and the background callback. It calls the domain functions, registers the chosen regions with the OS, and re-registers on app start, resume, task writes (debounced) and pulls, using the same schedule-then-prune idea as the existing reminder scheduling (cancel what is no longer wanted, idempotent). The region callback runs in the background and posts a local notification using the existing notification category with Done and Snooze.
- **New dependency:** `expo-location` (the OS's region monitoring and permission prompts; no pure-JS alternative exists for background geofencing). `expo-task-manager`, which the region callback needs, is already installed. Add the one-line reason to PLAN.md section 4, and the Android and iOS permission strings (including the background-location usage text) to the app config.
- **Permission flow:** foreground permission first, then background ("Always") with an explanation. The three outcomes are: granted (armed), foreground only (not armed, offer "Allow always" or fall back), denied (not armed, link to system settings). A reminder that isn't armed shows "Not armed" with the reason on the task. The fallback time reminder is created only when the user picks it.
- **Region limits:** iOS 20 and Android 100 regions per app; the domain function takes the limit as input so it is tested without a device.
- **Desktop:** reads the reminder from the synced task and renders a read-only chip and label. The desktop's reminder editor leaves an existing place reminder untouched when it saves other reminders. The desktop never schedules or fires it. The desktop's own reminder scheduling skips this variant.
- **Agents and imports:** the agent API and the importers ignore and preserve the variant; agents can't create one (no places exist on a computer). Add this to the agent docs.
- **Privacy page:** a new line on `site/privacy.html`: location is used on the device to detect arriving and leaving a saved place; coordinates are not sent anywhere. Store questionnaires (App Store privacy label, Play Data safety, the background-location declaration) must match and are checked in the store-updates checklist.
- **Store review:** Apple and Google both review background location. Google requires a declaration form and a short video of the feature; Apple wants the usage text to match what the app does. Store accounts are deferred, so this feature can be built and tested on the local Android build first and can't ship to the stores until the accounts exist. Do not enable the background-location permission in a store build until the declaration is ready.
- **Decisions amended:** the reminders design in D228/D229 (OS-scheduled notifications from `domain/reminders.ts`) gains a second kind that is armed by the OS but not scheduled by time; D346 (local-first) is respected. Record a new D-number, and add the feature registry entry (how-to line, phone-only).
- **Glossary:** use "Planned date" for the time side; "place" is a new term and needs a GLOSSARY entry ("Place: a named spot with a radius, saved on one phone, that a task reminder can watch"). Avoid "geofence" and "location trigger" in copy.

## Testing Decisions

- A good test gives the domain function tasks, places, a region limit and a permission state, and checks what is watched, what fires and what fallback is suggested. It never touches the operating system.
- **Seam: the new pure place-reminder module in `src/domain/`**, tested beside it (region selection under the limit; debounce around the boundary; fire once versus `every`; closed or deleted task is never watched; foreground-only permission yields the fallback; the synced reminder never contains coordinates).
- **Boundary check:** one test that the synced reminder shape and the backup/export contain no latitude or longitude (guards the privacy promise).
- Prior art: `reminders.test.ts` for reminder computation and de-duplication; `shared.test.ts` for the shared-code rules.
- Real arriving and leaving, the permission screens, reboot behaviour and battery use are verified by hand on an Android phone (and, later, an iPhone), by walking or by the emulator's location control.

## Out of Scope

- Desktop or web place reminders, or place-based Today views.
- More than one place per reminder, or "any pharmacy" brand searches.
- Time windows ("only on weekdays after 17:00").
- Travel-time reminders ("leave now to arrive at 9").
- Sharing places with other people.
- Continuous background tracking, location history or any server storage.
- Wi-Fi or Bluetooth based arrival.
- Android Wear or iOS watch notifications.

## Further Notes

- No dependency on the other specs in this folder. If `auto-scheduler` lands, it ignores place reminders.
- Open questions, with defaults chosen: (1) Fire once by default; "Repeat each visit" is an option. (2) Default radius 200 m. (3) The place name syncs, with an opt-out. (4) If already inside when armed, ask. (5) Place search uses the platform's own address lookup from `expo-location`; if that proves unreliable, a map picker comes later.
- User must decide: whether to spend store-review effort on background location now or hold the feature until after launch (the code can ship disabled behind a flag, per the usual default). Also whether an "arrive" reminder is worth the "Allow always" prompt at all; Apple Reminders asks for it too.
- Nothing here needs a server.
