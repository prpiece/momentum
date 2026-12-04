# Momentum

Local-first desktop and phone planner with optional accounts and online features: Tauri 2 (Rust) + React/TS/Vite + Tailwind + Zustand + SQLite (`@tauri-apps/plugin-sql`). The plan, phases and decision log are in `PLAN.md`. Record each new decision there as `D<n>`.

## Commands
- `npm run tauri dev`: run the app. The first run compiles Rust and takes a few minutes.
- `npm run dev`: UI only, in a browser. No persistence (see `isTauri` in `src/db/client.ts`).
- `npm test`: selector lint + Vitest (domain, row mapping, store logic). Tests run in TZ=America/New_York.
- `npm run build`: typecheck and build the frontend
- `npm run tauri build`: produce the installers (`src-tauri/target/release/bundle/`). Updater bundles are signed, so set `TAURI_SIGNING_PRIVATE_KEY` (the key file `~/.tauri/momentum.key` or its contents) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` first, or the build fails at the signing step.
- `npm run screenshots`: regenerate the README images in `docs/screenshots/`. Run it and commit the images after any visible UI change (PLAN D61).
- DB location: `%APPDATA%\com.momentum.planner\momentum.db`, with pre-migration copies in `backups\` alongside it.
- Schema changes: add `src-tauri/migrations/NNNN_name.sql` and register it in `migrations()` in `src-tauri/src/lib.rs`. Never edit a migration that has already been applied, because sqlx checksums them.

## Releases
Desktop and phone share one version and release together (PLAN D257). Bump it in all four files, `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `mobile/app.json` (`src/shared.test.ts` fails when they differ, and fails when a synced column isn't mapped in shared code, so the phone would drop it). Then add a `## vX.Y.Z` section to `CHANGELOG.md` (it becomes the release notes and the in-app "What's new", PLAN D66), then push a `vX.Y.Z` tag. `.github/workflows/release.yml` builds a draft release (Windows first, then macOS and Linux), signed for the updater with the `TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)` secrets. Installed apps only see it once the draft is published (PLAN D59).

## Gotchas
- **Restart race in `tauri dev`:** editing `src-tauri/` (Rust, migrations, icons) makes `tauri dev` restart the app. The new process can fail with WebView2 `0x800700AA` ("resource in use") while the old one still holds the profile. Just run it again. Release builds are unaffected.
- **Windows and data access:** only the main window may write. The popups (`quickadd`, `reminder`) have no SQL permission and talk to the main window through events (PLAN D33).
- **macOS builds are ad-hoc signed, not notarized** (`bundle.macOS.signingIdentity: "-"`, PLAN D201). Without a signature the downloaded app shows "damaged"; with one, the first launch needs System Settings → Privacy & Security → Open Anyway (right-click → Open stopped working in macOS 15) or `xattr -dr com.apple.quarantine /Applications/Momentum.app`. `src-tauri/Info.plist` carries `NSMicrophoneUsageDescription` and `Entitlements.plist` the audio-input entitlement: without them macOS kills the app when voice opens the mic.
- **Linux:** the app sets `WEBKIT_DISABLE_DMABUF_RENDERER=1` at startup (blank windows on newer GPU stacks). The tray needs libappindicator / libayatana-appindicator and voice needs ALSA; the `.deb`/`.rpm` declare ALSA, but the bundler hard-codes `libappindicator3-1`, which newer Ubuntu lacks.
- **Platform text:** shortcuts are written Windows-style ("Ctrl K"); render them through `<Keys>` or `keyLabel()` (`src/lib/platform.ts`) so macOS shows ⌘ ⌥ ⇧. Paths shown to the user come from `dataDirLabel`, never a hard-coded `%APPDATA%`.
- **Port 1420:** `npm run tauri dev` fails if the browser preview (`npm run dev`) still holds the port. Stop it first.
- **Sync (v1.1, PLAN D225/D226):** a migration that changes a synced table's columns must regenerate that table's triggers with `node scripts/sync-triggers.mjs` (a test fails otherwise). `npm run test:server` needs `supabase start` (Docker). To test sync without touching your own data, run the app with `--config '{"identifier":"com.momentum.planner.synctest"}'`; `.env.development.local` points dev builds at the local server, whose emails land in Mailpit (http://127.0.0.1:54324).
- **Testing the real app:** set `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<port>` before `npm run tauri dev`, then drive it over the DevTools protocol. Port 9222 may already be taken by other WebView2 apps on the machine, so pick another. After a hot reload, Vite serves edited modules as `…?t=…`, so `import("/src/…")` from a test script gets a separate copy of the store: restart the dev server before driving stores directly.

## Phone app (`mobile/`, Expo, PLAN D229)
- Shares `src/domain`, `src/db`, `src/stores` and `src/lib/sync` through `@core/*`. The phone plugs in its SQLite driver, secure store, toast and sync host in `mobile/src/boot.ts`, as desktop does in `src/main.tsx`. `src/shared.test.ts` fails if shared code imports desktop-only modules or if `mobile/src/db/migrations.ts` is stale (regenerate with `node scripts/mobile-migrations.mjs` after adding a migration).
- Build and run on Android from Windows: set `JAVA_HOME` to Android Studio's `jbr` and `ANDROID_HOME` to `%LOCALAPPDATA%\Android\Sdk` (prebuild drops `local.properties`), then `npx expo run:android --device <serial>` in `mobile/`; afterwards `npx expo start` (not with `CI=1`, which turns off file watching). Over USB, run `adb reverse tcp:8081 tcp:8081` and `adb reverse tcp:54321 tcp:54321` (the local Supabase stack from `mobile/.env.development.local`); restarting adb drops them. iPhone: Expo Go, or a Mac/EAS build later.
- Gotchas: `plugins/with-cmake-version.js` pins CMake 4.1.2 (3.22's ninja fails on Windows paths over 260 chars); `metro.config.js` pins `react` to the app's copy (shared code finds the desktop's otherwise); `boot.ts` polyfills `crypto.randomUUID` and `getRandomValues` for Hermes; the driver rewrites `$N` to `?N`.

## Architecture rules
- **One source of truth:** Zustand stores hydrate from SQLite, and each action writes through to a `db/` repo. Smart Lists, Matrix quadrants, calendar blocks and search are *selectors* over task records. They are never stored.
- **`src/domain/` is pure:** no React, no Tauri imports and no DOM APIs. The Expo phone app (`mobile/`, PLAN D229, ADR 0006) runs it too. All recurrence, date, matrix, streak, NL-parse and layout logic goes there, with a `*.test.ts` beside each file. Test that logic before wiring up any UI.
- **Time:**
  - Timed instants are UTC ISO strings.
  - All-day items and due dates are local `YYYY-MM-DD` strings and never become instants.
  - Recurrence uses floating local wall-clock time.
  - Occurrences are virtual (`src/domain/recurrence.ts`). Exceptions are `exdates` keys plus detached standalone copies (PLAN D13).
- **Domain types are discriminated unions** (`status`, habit `frequency`, `goal`). Narrow them; never cast them.
- **Validate at boundaries** (JSON import, .ics import, DB rows). Code inside the boundary trusts those types.
- **Drag and drop:** dnd-kit pointer sensors only. `dragDropEnabled: false` is set in `tauri.conf.json` because Tauri's native file-drop handler would otherwise swallow drag events on Windows.
- **Local-first, online where it helps (changed 2026-11-15):** the core planner still works offline from local SQLite, but online-only features are allowed. Network calls today: the update check (D59), Supabase sync and Realtime (D225), note-image upload/download (D291), cloud backups (FEAT-06), calendar subscriptions (.ics), Google/Outlook calendar sync through the `calendar` Edge Function (D345), the hosted MCP server for agents (`mcp` Edge Function, D372), chat connectors, the voice model download, and opt-in PostHog usage counts (`src/stores/analytics.ts`, D400). A new network call needs a line on the privacy page (`site/privacy.html`). Fonts still come from `@fontsource`.
- **Subtasks:** a view shows a subtask inside its parent when both are in it, otherwise on its own with the parent's name: lists via `flattenTree`, cards via `topLevelIn` (PLAN D196). Date grids show dated subtasks; only the Arrange panel and focus picker read `Derived.roots`.
- **New dependencies** need a one-line reason in PLAN.md §4.

## Design tokens (`src/styles/tokens.css`, PLAN D198, D385)
The look is the v2 system (D385), drawn from the M app icon: a cool grey window, white content panels, ink text, icon blue on the one main action, 1px borders, Inter only. Its source is `docs/design/momentum-hifi.html` (32 screens at real size, values in inline styles: read them, don't estimate from screenshots); the brief is `docs/design/brief-students.md`, the feature map `docs/design/v2-inventory.md`. Night editorial (`docs/design/night-editorial/`) is the launch site's look only. Tailwind v4 is configured in CSS: `@theme inline` maps the tokens to utilities, and there's no `tailwind.config.ts`. `tokens.test.ts` checks WCAG AA in both themes and that `ACCENTS` matches the CSS.
- **Colors:** every color is a CSS variable, consumed through utilities.
  - Surfaces: `--bg` #EDEFF3 (window, sidebar), `--surface` white (the content panel), `--surface-2` #F4F6F9 (hover, chips, events, input tracks) and `--raised` (menus, dialogs, popovers, toasts) → `bg-bg`, `bg-surface`, `bg-surface-2`, `bg-raised`. Borders: `border-border` #E0E2E5, `border-border-strong` #CACCCF, `border-control-border` (checkbox ring, toggle off).
  - Text: `text-fg` (ink #0E0F15), `text-fg-2` (#626366, meta lines), `text-muted` (#6B6C6F: the mock's #797A7D fails AA, D385). Weight does the hierarchy, not colour.
  - Accent: `bg-accent`/`text-accent-fg` for the one main action per view, `bg-accent-hover`/`-press`, `bg-accent-soft` for selection (text on it stays `fg`), `text-accent-text` (#154FC3) for links, the NOW label and the focus ring.
  - Attention budget: at most two things stand out on a screen, normally the current block (1px `border-fg`) and the blue action; when the user acts, the emphasis moves on.
  - Status: `danger` (with `-hover`, `-press`, `-soft`, `-fg`) means behind or overdue only; "On track" is neutral grey. `success`, `success-soft`. Fixed marks: `prio-high/med/low` and `prio-high-tint` (`PRIORITY_VAR` in `domain/types.ts`), `q-do/schedule/delegate/drop` (`QUADRANT_VAR` in `domain/matrix.ts`), `streak`, `on-strong` (text on those fills), list colours `l-*`, habit colours `h-*`, `--mark` (the icon tile).
  - Courses and lists show their colour as a small dot only (7–8px, radius 2–3px), never as a fill.
  - The accent is a preset id on `html[data-accent]`, set by `src/lib/applySettings.ts`, and each preset is hand-tuned per theme in `tokens.css`. Never set `--accent` inline. `ACCENTS` in `src/domain/color.ts` repeats the values for swatches (`.swatch` with `--sw`/`--sw-d`) and the app icon. Blue is the default (`:root`); Marigold (the old default) and the rest are presets.
  - Dark mode (`html[data-theme=dark]`) follows the same rules on the icon's near-black, layered (`#0E0F15` → `#16171E` → `#1F2029`), never pure black. Inside a raised layer in dark, `.layer-raised` steps the fills up one level.
- **Radii:** `rounded-xs` 5px (keycaps, tokens, dots), `rounded-control` 8px (buttons, inputs, rows, menu items, segments), `rounded-card` 12px (cards, timeline blocks, menus), `rounded-panel` 16px (the content panel, dialogs, palette, drawers), `rounded-full` (checkboxes, toggles, avatars). The primary button is 10px.
- **Shape and depth:** the window is grey and content sits on a white panel inset 8px with a 16px radius (`App.tsx`). One shadow, `shadow-float`, for floating layers only (drawers, palette, quick add, menus, dialogs); cards sit on 1px borders.
- **Spacing and sizes:** a 4px grid (`--space-*`). `--row` is 36px (32px compact), `--control` 32px, `--touch` 44px below 720px. Panel widths are in the Sizes block. Pages pad with `px-[var(--gutter)]`.
- **Phone layout (below 720px, PLAN D200):** use `max-[719px]:` / `min-[720px]:` variants. The sidebar or bar hides for `PhoneBar`; rows go two-line; Tailwind `text-xs/sm/base` follow `--fs-xs/base/lg`, so they step up with the tokens.
- **Motion:** `--dur-fast` 150ms (fades, menus), `--dur` 180ms, `--dur-slow` 220ms (panels); `--ease-out` entering, `--ease-in` leaving, `--ease-move` moving. Hover and press are instant. Nothing moves under reduced motion.
- **Type:**
  - Inter Variable only, with `cv05`, `cv08`. Scale: `--fs-xs` 12, `--fs-sm` 13, `--fs-base` 14, `--fs-lg` 15, `--fs-xl` 22, `--fs-title` 26, `--fs-display` 32 (rem at a 16px root, larger below 720px).
  - Headings are 650 with slight negative tracking: `.t-title` (page titles, in `PageHead`), `.t-heading` (dialog and panel headings), `.t-display` (onboarding and proof headlines), `.t-stat` (stat numbers). `.t-label` is an 11.5px 600 sentence-case group label. `.t-timer` is the focus timer. Every count, date, time or stat uses `tabular-nums` (`.t-count`).
  - The mark is `<Logo>` (the M app icon, `assets/app-icon.svg`), blue in light mode, near-black in dark.
  - Density: `html[data-density=compact]` sets `--row` to `--row-compact`. The Scale setting is the webview zoom (PLAN D202), so every size scales and the breakpoints reflow.
- **Structure (D385):** no toolbar row: a view's title and controls are its `<PageHead>` (whose right side is the `<ToolbarActions>` slot). The sidebar is Today, Inbox, Upcoming, Calendar; then Courses or Lists (`vocab(settings.weekFill)` in `src/domain/weekFill.ts`); then a collapsible More; then the account and sync row.

## Conventions
- **Zustand selectors return stable references.** Select the raw map (`useData((s) => s.lists)`) and derive arrays with `useMemo`. A selector that builds a new array/object on every call loops React ("getSnapshot should be cached"). `npm run lint:selectors` greps for it.
- Small components, one per file, under `src/features/<area>/`. Shared primitives go in `src/components/ui/`.
- Every interactive element gets a visible focus ring (`--accent-text`) and a keyboard path.
- **Visual rules (PLAN D172, D198):** no glass or blur (except the 6px blur on the Dialog scrim, D202, the 2–3px blur inside short entry animations, D208, and the user's wallpaper blur setting, D240/D340), no gradients, no glows, no emoji in the chrome (only in names the user typed), one shadow (`shadow-float`) for floating layers. Reuse the component classes in `src/styles/components.css` (`.btn`, `.input`, `.seg`, `.check`, `.layer`, `.menu-item`, `.nav-item`, `.card`, `.kbd`, `.token`…) before writing new class strings; a page title and its controls go in `<PageHead>` (controls rendered elsewhere use `<ToolbarActions>`, which portals into it).
- **Feature registry:** every user-facing feature has an entry in `FEATURES` (`src/domain/features.ts`: title, how-to line, commands/shortcuts/tokens, done-detector). The palette, the `?` sheet, Settings → Help, Getting started and the tour all read it, and a test fails when a command has no help text. Add the entry with the feature.
- Commit once per phase. Stage files by explicit path.

## ui-sdk (`@ui-sdk/*`)
A behaviour library for letting agents control the app (`createAgent`, agent tools, WebMCP). Reading pointers are in `AGENTS.md`.
- Use it and its skill as a guide for patterns; existing components keep their own code.
- Agent-control work starts only on request, e.g. "audit AI usability and improve it using the ui-sdk".
- Testing: skip the skill's per-step keyboard/focus/ARIA/SSR/RTL suites while working; run the checks once the current process is done.
