# Web app: the same account in a browser

Momentum task: "[FEAT-08] Web app (browser access to the same account)" (New features list).

## Problem Statement

A student on a library computer, a school Chromebook or a friend's laptop cannot reach their tasks. The only ways in are the desktop app (Windows, macOS, Linux) and the phone app. ADR 0001 deferred a web client until after mobile, and mobile has shipped. The UI already runs in a browser through `npm run dev`, but with no database it forgets everything on reload.

## Solution

A signed-in web app at one address, serving the same interface on the same account. After signing in, the browser holds a local copy of the account's data, keeps it in sync with the server like any other device, and works for the usual planning: Today, Inbox, Upcoming, lists, calendar, Matrix, habits, search, notes and note images. Desktop-only things (mini window, tray, global shortcuts, voice, popups, the agent API) are simply absent. It needs an account; there is no anonymous web mode. Signing out wipes the browser's local copy, so a shared computer is left clean.

## User Stories

1. As a user away from my devices, I want to open Momentum in a browser and sign in, so that I can see and edit my tasks anywhere.
2. As a user, I want to sign in with my email code as in the apps, so that I learn nothing new.
3. As a new visitor without an account, I want to see a sign-in or create-account screen and a link to download the apps, so that I understand the web app is for accounts.
4. As a user, I want my data to appear after sign-in without a long blank wait, with a progress message for a big account, so that I know it is loading.
5. As a user, I want changes I make on the web to appear on my phone and desktop, and theirs on the web, so that it is one account.
6. As a user, I want the web app to open instantly on later visits from the local copy, so that it does not reload everything each time.
7. As a user, I want to open Momentum in two tabs without conflicts or doubled syncing, so that tabs behave.
8. As a user, I want edits in one tab to show in the other within a moment, so that tabs agree.
9. As a user, I want the app to keep working in the other tab if the tab doing the syncing closes, so that sync never stalls.
10. As a user whose session expires while I am typing, I want my unsaved edit kept and a calm "sign in again" prompt, so that I never lose text.
11. As a user, I want the edit to save and sync after I sign back in, so that nothing is lost.
12. As a user on a shared or borrowed computer, I want signing out to delete the local copy of my data from that browser, so that the next person sees nothing.
13. As a user, I want a "this is a public computer" choice at sign-in that keeps nothing after the tab closes, so that I do not rely on remembering to sign out.
14. As a user, I want sign-out to warn me when unsynced changes exist, so that I do not wipe work that has not reached the server.
15. As a user, I want keyboard shortcuts that do not fight the browser (new tab, close tab, find, reload), so that both keep working.
16. As a user, I want shortcut hints in the web app to show the keys that actually work in the browser, so that help text is true.
17. As a user, I want the command palette to open with a key the browser does not use, so that I can always reach commands.
18. As a user, I want features the web cannot do hidden or marked "Desktop app only", not broken, so that nothing looks half-working.
19. As a user, I want reminders on the web limited to what web notifications can do, with a clear note that they only fire while a tab is open, so that I do not miss a reminder in silence.
20. As a user on a phone browser, I want the narrow layout, so that the web app is usable on a small screen (the phone app stays the better choice).
21. As a user, I want note images to load and upload on the web, so that notes look the same everywhere.
22. As a user, I want to import and export files on the web through the browser's file picker and download, so that data stays portable.
23. As a user, I want the web app to tell me when it is offline and that edits are held in this browser and sent when the connection returns, so that I know the state.
24. As a user who clears browser data, I want the app to simply fetch everything again at the next sign-in, so that no data lives only in the browser.
25. As a user whose browser blocks storage (private window, blocked site data), I want a clear message instead of a blank page, so that I know why.
26. As a user, I want the web app to follow the same version rules as sync (an out-of-date tab asks to reload), so that an old tab cannot damage data.
27. As the maker, I want the web app served as static files from a CDN, so that it costs nothing to run.
28. As the maker, I want the web app to share all code with desktop and phone, so that features do not fork.
29. As the maker, I want a web build that cannot start without the account configuration, so that no half-offline web mode exists by accident.

## Implementation Decisions

- **A third driver, nothing else new in shared code.** The shared code already talks to SQLite through one driver interface; the phone proves another driver plugs in. The web app adds a driver backed by SQLite compiled to WebAssembly and stored in the browser's origin-private file system (OPFS), run in a dedicated worker. Rejected: an IndexedDB driver, because the repos, migrations and sync triggers are SQL and would need rewriting; the SQLite-wasm choice keeps one schema and one set of migrations. A one-line reason for the new dependency goes in PLAN.md §4 (the wasm build of SQLite).
- **Migrations on the web.** The generated migrations module the phone uses (kept in step by its script and `src/shared.test.ts`) is reused by the web driver, so a schema change needs no third migration list.
- **Single sync owner across tabs.** Use the browser's Web Locks API: the tab that holds the "sync" lock runs the sync engine and the database worker; other tabs read through it. Tabs share one database connection through a shared worker or message channel. When the owner closes, another tab takes the lock and resumes. Writes from any tab go through the owner so the existing single write chain (one writer) is preserved. Cross-tab change notices use a broadcast channel, which triggers the existing hydrate.
- **Auth.** The Supabase client keeps its refresh token in the same single-slot secret store interface the desktop uses; on the web it is kept in the browser's origin storage in normal mode and in memory only in "public computer" mode. Sessions expire like on other devices.
- **Expiry mid-edit.** An edit in progress lives in local state and the local database before it is synced, so session loss never discards it. On a failed refresh the app shows a non-modal "Sign in again" banner; after sign-in the existing push sends the held edit. The sync engine's behaviour on auth failure is unchanged.
- **Sign-out wipes.** Web sign-out deletes the OPFS database and local storage keys for the origin after confirming there are no unsynced changes (or the user accepts discarding them). This matches the existing "remove local data on sign-out" option of the engine (`wipeLocal`) and makes it the default and non-optional on web. Public-computer mode never writes the database to OPFS: it uses an in-memory SQLite.
- **No account, no web data.** The web build has no anonymous mode. First screen is sign-in. This amends ADR 0001's "web client deferred", D268's "no account required" positioning (it stays true for the apps; the web needs an account) and D259's hosting (no paid hosting: static files on the existing free GitHub Pages or a free CDN; a custom domain waits on D192). CLAUDE.md's "`npm run dev`: UI only, no persistence" is amended: `npm run dev` stays driverless, and a new web build command is added.
- **Capability gating.** A small platform check (the `isTauri` flag generalised into "which shell": desktop, phone-sized web, web) decides what shows. Features needing the OS (mini window, tray, global shortcut, voice and its model download, popups, pop-out, the agent API and its panel, updater, auto-start, backups to disk) are hidden from palette, Settings and Help on web. The feature registry's entries gain a "needs desktop" marker so Help and Getting started skip them, as `requires` already does for `signedIn` and `ai`.
- **Shortcuts.** On web, the shortcut layer drops any binding the browser reserves and offers alternatives; `keyLabel()` renders what works. The palette opens with a non-reserved key (default `Ctrl`+`K` is kept only where it does not clash; otherwise `Alt`+`K`) and `/`. Single-letter shortcuts stay (they only act outside text fields).
- **Reminders.** Only while a tab is open, through the Notifications API after the user grants permission. No background web push in this version.
- **Files.** Import uses a file input; export uses a download. Note images use browser object URLs from the same storage the phone uses (D291). Backups to the user's disk are hidden; cloud backups stay.
- **Hosting.** A static build deployed by the existing Pages workflow (or a free static host), with a strict content-security policy limited to the Supabase project, fonts bundled. No server of its own.
- **Privacy page.** State that the web app stores a copy of the account's data in the browser, wiped on sign-out, and adds no new third party.
- **Records.** Record a new D-number amending ADR 0001, D259 (hosting), D268 (positioning) and CLAUDE.md's Commands and network list. Add **Web app** to the glossary ("The browser version of the app for signed-in accounts; it has no mini window, tray, voice or agent API").

## Testing Decisions

A good test uses the app's public functions against a real in-memory SQLite and checks resulting data and sync behaviour, never the worker or lock wiring.

- **Chosen seam: the shared `Driver` interface.** Run the existing sync round-trip and repo tests against the web driver's in-memory SQLite (Node-run wasm), so one contract suite proves the web driver behaves like the desktop and phone ones (migrations apply, `$N` params, write chain, triggers, `transact`). Prior art: `src/db/syncRoundtrip.test.ts`, `src/db/repo.test.ts`, `src/db/client.test.ts`, `src/lib/sync/engine.flow.test.ts`.
- The tab-ownership rule and the expiry rule are written as small pure state functions in `src/domain/`, each with a test beside it: who owns sync given a set of open tabs and a closing owner; whether sign-out may wipe given unsynced count and mode.
- `src/shared.test.ts` must still pass: no shared code imports a desktop-only or browser-only module.
- Locks, OPFS, worker messaging and real shortcuts are checked by hand in Chrome, Firefox and Safari once; no automated browser suite in this spec.

## Out of Scope

- Offline web (service worker caching of the app shell, working with no network at first load).
- Background web push or any notification beyond an open tab.
- Voice, mini window, tray, global shortcuts, popups, the agent API, MCP and the CLI.
- An anonymous or local-only web mode.
- A mobile-optimised web app that replaces the phone app.
- Installing as a PWA (a follow-up once the base works).
- Teams features.

## Further Notes

- `onboarding-posthog`: the first-run screen and consent card must work on web, with consent in the synced settings record.
- `import-connect`: its server flow works unchanged from the browser; file import works through the file picker.
- `quick-capture`: independent. A bookmarklet could reuse the webhook later.
- Safari and OPFS support are the main risk: Safari's storage limits and eviction policy are stricter, so a smaller support promise may be needed there.
- Open questions for the user:
  1. Hosting address: GitHub Pages subpath now, or wait for the domain (D192)? Default: Pages now.
  2. Is "public computer" mode (memory only) wanted in the first release? Default: yes.
  3. Which browsers are supported? Default: current Chrome, Edge, Firefox and Safari 17+.
  4. Should the web app be Pro-only? Default: no, free.
  5. Allow `Alt`+`K` as the web palette key? Default: yes.
