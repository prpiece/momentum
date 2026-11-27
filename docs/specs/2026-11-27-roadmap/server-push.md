# Push notifications from the server

Momentum task: "[FEAT-10] Push notifications from the server (reminders when the app is closed on all devices)" (New features list).

## Problem Statement

Reminders only fire where the app has scheduled them. The phone schedules them with the operating system (PLAN D230), so they arrive when the app is closed, but only for what that phone knew when it last ran. The desktop fires reminders only while the app or its tray icon is running. A reminder set on the desktop reaches a phone that has not synced yet only when the phone next opens. Friends' actions (a sent task, a share invite, a nudge) only wake apps that are open, through Realtime. Reviewers of competing planners complain about missed reminders when the app isn't open; Momentum has the same gap on every device that is closed or hasn't synced.

No device tells the server how to reach it: the `devices` table has no push address.

## Solution

Each phone registers a push address with the server. The server sends a push when:

- a reminder is due,
- a friend sends a task,
- someone invites the user to a share,
- a check-in buddy nudges the user.

The phone keeps its own local schedule as the first line (it works with no server). The server push is the backstop for a device that is closed, stale or unsynced, and the phone drops whichever copy arrives second. Dismissing a reminder on one device clears it on the others. Quiet hours are respected. When the scheduler or the user moves a task, the pending push for the old time is cancelled. Dead addresses are removed. No marketing pushes ever.

## User Stories

1. As a phone user, I want to be asked once, at a sensible moment, whether Momentum may send notifications, so that I stay in control.
2. As a user, I want my phone to register its push address with my account when I sign in and allow notifications, so that the server can reach it.
3. As a user, I want signing out to remove this phone's address from the server, so that a signed-out phone gets nothing.
4. As a user, I want to see which devices will receive pushes (in the device list), and turn each off, so that I can choose.
5. As a user, I want a reminder set on my desktop to reach my phone on time even if my phone has not opened Momentum since, so that I never miss it.
6. As a user, I want the reminder to fire at the right local time even if I changed time zones, so that "9:00" means 9:00 where I am.
7. As a user whose phone already scheduled the reminder locally, I want only one notification, not two, so that I'm not pinged twice.
8. As a user, I want the local notification to be the one shown when both exist, because it works offline, and the server push to be dropped, so that behaviour is predictable.
9. As a user, I want a push that arrives for a reminder the phone has already shown to be dropped quietly, so that duplicates never appear.
10. As a user with a phone and a tablet, I want both to ring for a reminder, so that I get it wherever I am.
11. As a user, I want dismissing or completing a reminder on one device to clear it from my other devices' notification trays, so that I don't clear it five times.
12. As a user, I want Snooze on one device to snooze it everywhere, so that it doesn't ring again elsewhere at the original time.
13. As a user, I want a reminder for a task that I completed before it fired not to be sent, so that done work doesn't nag.
14. As a user, I want a reminder for a task that was rescheduled (by me or by the scheduler) not to fire at the old time, so that stale pushes never reach me.
15. As a user, I want the pending push cancelled as soon as the server learns the new time, so that the cancel does not depend on my phone being awake.
16. As a user, I want a push already sent (not cancellable) to be cleared from the tray when the new time syncs, so that a stale ping disappears.
17. As a user, I want quiet hours (Do Not Disturb times I set) to hold back reminders and social pings, so that I'm not woken at night.
18. As a user, I want a reminder I set for a time inside quiet hours to still fire when I explicitly set it, with an option to respect quiet hours instead, so that an alarm I asked for isn't silenced by surprise.
19. As a user, I want held pings to arrive together as one summary when quiet hours end, so that I'm not flooded at 7am.
20. As a user, I want high-priority reminders to ring as full-screen alarms on Android as they do now (D271), also when started by a server push, so that important tasks are not missed.
21. As a user, I want a friend's sent task to notify me ("<name> sent you a task") without showing the task's text in the lock-screen preview unless I allow it, so that private content isn't exposed.
22. As a user, I want a share invite to notify me, and tapping it to open the invite, so that I can respond quickly.
23. As a user, I want a nudge from a check-in buddy to notify me at most once a day, matching the existing nudge limit, so that it stays gentle.
24. As a user, I want to turn each kind of push off separately (reminders, sent tasks, invites, nudges), so that I only get what I want.
25. As a user, I want notification settings to follow my account, so that a new phone starts with my choices.
26. As a user, I want push notices to carry only what is needed to show them (a title, a short body, a link target), so that content stays private.
27. As a user, I want a push to open the right screen when tapped, so that I land on the task or invite.
28. As a user, I want a push I tap on a phone that is offline to still open the app and show what it knows, so that a missing connection doesn't make it useless.
29. As a user, I want a phone that has not been used for 60 days to stop receiving pushes and have its address removed, so that dead devices don't pile up.
30. As a user, I want an expired or rejected push address to be removed automatically after the provider reports it, so that the server doesn't keep trying.
31. As a user, I want the app to register a fresh address when the old one is replaced (a reinstall, a restored phone), so that pushes keep working.
32. As a user, I want a restored or copied phone not to inherit another device's address, so that two devices never share one address (see SYNC-06, D335).
33. As a user, I want a recurring reminder to push only its next occurrence, then the next after that, so that the server never holds weeks of pushes.
34. As a user, I want the desktop app to keep firing its own reminders while it or its tray runs (existing), so that desktop works with no server.
35. As a desktop user, I want to hear about the limit clearly: the desktop gets no server push when the app is fully closed, so that I'm not surprised. (A fix is an open question below.)
36. As a desktop user, I want a push-delivered reminder missed while the desktop was closed to show in the app as "Missed" at launch, so that I at least see it then.
37. As a user without an account, I want everything to keep working exactly as now (local reminders only), so that accounts stay optional (ADR 0001).
38. As a user who is offline, I want local reminders to ring as normal, so that no network is needed.
39. As a user, I want a shared task's reminder (my personal layer) to push only to me and not to other members, so that the personal layer stays personal.
40. As a project owner, I want the server never to send marketing or product-news pushes, so that trust in notifications is kept.
41. As a project owner, I want a daily cap on pushes per account and per kind, so that a bug or abuse can't flood a phone.
42. As a project owner, I want the privacy page to state which provider (Apple, Google, or the push service) receives a notice and what it contains, so that D346's rule holds.
43. As a maintainer, I want push delivery separated from "should this be sent", so that the rules can be tested without any network.

## Implementation Decisions

**Delivery through the push service of the phone platform.** Phone push goes through Expo's push service (the phone app already uses Expo and `expo-notifications`), which forwards to Apple and Google. Tokens are Expo push tokens. This needs Apple and Google credentials (the Apple push key, the Firebase project) and therefore store accounts, which are deferred (the store-accounts decision recorded in memory). Until those exist, development builds can only test with Expo Go on Android and iOS limits. Build everything else, keep it off behind a server setting, and do not block other work on it.

**Where tokens live.** Add push address columns to the existing `devices` table: token, kind (the push service), notification kinds enabled, quiet-hours window, and the time the token was last confirmed. Not readable by clients except the owner's own rows (not the token itself). A device registers or refreshes its token through a small server function on sign-in, on app start and when the token changes. Signing out, or removing a device, clears it. One token belongs to exactly one device row (unique), so a restored copy cannot share one.

**What the server sends.** A new Edge Function, called by the server's own events, that sends via the push service in batches, with rate limits per account and kind. Triggers:
- **Reminders:** a scheduled job reads reminders due in the next minute from synced task records (reminders live in the task's reminders column), skips completed or rescheduled tasks, and sends. A server-side table of "armed reminders" keyed by (account, task, occurrence, fire time) is kept in step with synced tasks, so a reschedule updates or removes the armed entry within the same sync that carried the change. This is what makes cancel work without the phone awake.
- **Sent tasks, share invites, nudges:** sent by the existing server functions that create them, once per event, with the existing nudge limit of once a day.

**Reminder identity and de-duplication.** Every reminder fire has one id: task id, occurrence key, planned fire time. The local notification and the server push carry the same id as the notification identifier. The phone drops a server push whose id already exists as a pending, shown or dismissed local notification, and a local one whose id was already shown from a push. This reuses the same fire computation as the phone's local schedule (the pure reminders module), so there is exactly one definition of "a reminder fires at T".

**Cross-device dismiss.** Dismiss, complete and snooze write a small "handled" record (reminder id, handled at) that syncs like other records. When a device receives it, it clears the matching notification from its tray. The server also stops sending the pending push for a handled id. Snooze creates a new fire with a new time and id.

**Quiet hours.** The window is a synced user setting (per account), applied by the server before sending and by the phone before showing a local notification. A reminder the user explicitly timed inside the window fires regardless unless they chose "respect quiet hours" per reminder; held social pings are batched into one summary at the window end. This amends nothing existing; it adds a setting to the settings list.

**Cancelling stale pushes.** Because armed reminders are derived from synced task records, a reschedule (manual, or by the auto-scheduler) removes or moves the armed entry when its sync lands. A push already delivered is replaced: the server sends a data-only message "reminder X moved" that makes the phone clear the tray entry and reschedule locally.

**Token hygiene.** The push service's receipt calls report invalid tokens; the server deletes those. A device whose last confirmation is older than 60 days is removed. Tokens are never logged.

**Desktop.** Desktop has no server push in this spec: Tauri 2 has no push service on desktop, and Windows Notification Service needs a store identity. The desktop continues to fire reminders while the app or tray runs (D271 local alarms, the 30-second loop). A reminder that came due while the desktop was closed shows as missed at launch from the existing fire computation. Realtime pings still wake an open app. If the user decides to cover closed desktops, the options are in Further Notes.

**Privacy.** The payload to the push service is a title, a short body and an identifier, with the body empty on the lock screen unless the user allows previews. A new network call: add a line to the privacy page naming the push service and what it sees. Amends D230 (server push is now a backstop, not absent) and D346's "later... push" intent (record a new D-number). Phone local scheduling (D230) and local alarms (D271) are unchanged.

**Schema version.** Server migration with the usual version bump (D289); the client needs a matching minimum-schema change only if the new `handled` record is a synced table, which also needs the sync triggers regenerated and the phone migrations file regenerated (CLAUDE.md).

## Testing Decisions

A good test gives the server a set of synced task records and a clock, advances the clock, and asserts exactly which push messages were handed to the (fake) push service, with what content and to which tokens. It never asserts the shape of the internal queue.

**Seam: the new push function's entry point with a fake push service and a fake database**, in the same style as the existing Deno tests for the calendar function. All server rules (arming, cancel, quiet hours, caps, token pruning, once-a-day nudge) are tested here.

The one piece that must be shared with the client, the reminder identity and "has this been handled", goes into the pure reminders module under the domain folder, with its test beside it (as the CLAUDE.md rule requires); it is tested directly, since both the phone and the server use it.

Cases:
- A reminder due now is sent once to every enabled device and not twice on the next tick.
- A rescheduled or completed task's armed push is not sent.
- A handled id is not sent, and snooze produces a new id.
- Quiet hours hold social pings and batch them; an explicit reminder inside the window still fires.
- An invalid-token receipt removes the token; a 60-day-old device is pruned.
- Two devices registering the same token leaves only one.
- The per-account daily cap stops a flood.

Prior art: `domain/reminders.test.ts` and `domain/alarms.test.ts` for the fire computation; the calendar function tests for the fake-fetch and fake-database style.

Phone display (de-dupe against a local notification, tray clear on handled) is verified by hand on a real phone once store credentials exist; it is not automated.

## Out of Scope

- Marketing, product news or re-engagement pushes of any kind.
- Desktop server push when the app is fully closed (see open questions).
- Email or SMS reminders.
- Push for every sync change (Realtime keeps waking open apps).
- A web app.
- Rich notification content (images, inline reply).
- Per-friend or per-list notification rules beyond the four kinds.

## Further Notes

- Depends on `auto-scheduler` (a replan must update armed reminders) and `offline-merge` (a revived task must re-arm). Quiet-hours and device list settings sit in Settings → Account.
- Open questions, with defaults:
  1. Desktop when closed: default is none (limit stated in the UI). Options: run the tray at login by default (cheapest), or send an email for a reminder missed by every device. Which do you want?
  2. Push service: default is Expo's push service. A direct Firebase and Apple setup would remove a dependency but costs more.
  3. Lock-screen preview default: private (no task text). Default chosen.
  4. Credentials: the Apple push key and Firebase project need the store accounts. Default: ship the code disabled and test with Android first.
