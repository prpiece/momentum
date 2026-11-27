# Order of work (27 Nov board)

None of these have due dates, so they're ranked by value for the time they take. Value comes first from not losing data, then from keeping what the release notes promise, then from money and from features that unblock other specs. Effort is a rough guess: S is under half a day, M is a day or two, L is several days.

## Do now: high value, small, code only

| Spec | Why now | Effort |
|---|---|---|
| assign-tasks, changelog line | The v1.2.0 notes claimed something that isn't true. Done (D364). | S |
| offline-merge | Fixes silent data loss: a delete beats a later edit, and a wrong device clock picks the wrong winner. | M |
| assign-tasks, client half | The server half is already built, so this is mostly a picker and a row label. | M |
| mobile-sign-in, code-only parts | Autofill the code, don't block on the first sync, remember the email. Sign-in is where people give up. | M |

## Plan next: high value, large, code only

| Spec | Why | Effort |
|---|---|---|
| auto-scheduler, local planner | Six other specs build on it. The hosted AI part waits for payments. | L |
| agent-permissions, then agent-activity-log | Both have to land before remote-mcp. | L + L |
| remote-mcp | Lets web and phone agents use Momentum without the CLI. | L |

## Fill-ins: small, lower value

sidebar-customization, split-calendar-block, mobile-reschedule (core only), learn-durations (suggestions only). Each is M with no blockers.

## Waiting on you

| Spec | What it needs from you |
|---|---|
| payments-lemon-squeezy | The only spec that brings in money. Needs a Lemon Squeezy store, API and webhook secrets, products, and business details that match the entity after the repo move. |
| window-resize-move | A description of what fails when you resize or move the window, or a run through the spec's checklist. |
| visual-identity | A choice between the three mocked directions. |
| onboarding-posthog | Approval for opt-in analytics, which goes against the current "no telemetry" promise (D268), a PostHog key, and EU or US hosting. |
| calendar-sync-hardening | Google and Microsoft OAuth apps and real test accounts. |
| import-connect | A Todoist OAuth app, plus the Google app from calendar sync. |
| quick-capture | The domain (D192) and an inbound mail provider. |
| server-push, location-reminders | Store accounts, which are on hold until listing. |

## Later

web-app, study-mode (after auto-scheduler), server-replanning (needs auto-scheduler, calendar sync, the activity log and payments).
