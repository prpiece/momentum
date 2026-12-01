Rebuild Momentum's UI, desktop and phone, to match the v2 high-fidelity design and its new audience: university students first, with everyone else still fully served. **Feature parity** is the bar: every feature the app has today still works and can still be found when you finish.

## Sources of truth

- **The screens:** `docs/design/momentum-hifi.html`. Open it in a browser. It shows 32 screens at real size, each with its exact colours, spacing, type and copy written as inline styles, so read values from it rather than estimating from a screenshot. It is a static copy: each screen shows its first state.
- **The why:** `docs/design/brief-students.md` covers the audience, the promise, the three marketed interactions, feature tiers, states and the onboarding question. PLAN.md D384 is the decision.
- **Where they disagree:** trust the screens on the look, and the brief on behaviour and scope.

## The look (replaces Night editorial, D382, inside the app)

- **Colour:**
  - Icon blue `#0157FE` is used only on the one main action per view. Ink is `#0E0F15`.
  - Greys are a cool 12-step scale: `#F8FAFE #F4F6F9 #EDEFF3 #E7E8EC #E0E2E5 #D7D9DC #CACCCF #B1B3B6 #8B8C8F #797A7D #626366 #3D3E42`. Link text is `#154FC3`.
  - Red (`#FFE9E5` / `#D33B36` / `#9E2D28`) is only for being behind. "On track" is neutral grey.
  - Courses and lists show their colour as a small dot only (CHEM `#9970C4`, HIST `#C16E2D`, MATH `#349D62`, café `#009BAB`, `#BF6291`, `#7C9128`), never as a fill.
- **Attention budget:** at most two things stand out on a screen, normally the current block (1px ink border) and the blue main action. When the user acts, the emphasis moves to the next thing. Today's NOW block shows this.
- **Shape and depth:**
  - Borders are 1px and corners are rounded, using the radii in the screens.
  - The window is grey (`#EDEFF3`), and content sits on a white panel inset 8px with a 16px radius.
  - The shadow is reserved for floating layers: drawers, the palette, the quick-add window and notes.
- **Type:**
  - Inter only, with tabular numbers for times and counts.
  - Headings use slight negative tracking.
  - This drops Instrument Serif, JetBrains Mono, `.t-em` and the yellow accent from the app.
- **Mark:** the M app icon (blue in light mode, near-black in dark mode). The ASCII rocket stays on the marketing site only.
- **Dark theme:** derive it from the same rules, with the icon's near-black as the base.
- **Accent setting:** keep it, with icon blue as the default preset. Saved accents must still resolve.
- **Times:** follow the user's existing 12/24-hour setting. The mock shows 24-hour.

## Structure and words

- **Sidebar:**
  - Today, Inbox, Upcoming and Calendar come first.
  - Then a "Courses" group, which reads "Lists" for people who aren't studying.
  - Then a collapsible **More** section for Habits, Focus, Progress and Friends.
  - The account and sync row sits at the bottom.
  - Search, quick add, the Matrix, Settings and the power features stay reachable through the palette and the More section.
- **Onboarding:** four steps.
  1. "What fills your week?" with the answers Studying, Working, Both and Mostly life.
  2. Calendars.
  3. The next deadline (studying) or this week (working).
  4. "Your plan is ready".

  The answer is a setting that can be changed later in Settings → General. It changes only names, default planning hours, sample data and onboarding step 3, never features or data.
- **The loop to polish first:** Plan studying → the "You're on track" result (or "Doesn't fit" with its ways to make room) → Today already planned.

## Steps

Commit once per phase and stage files by path (CLAUDE.md). Each phase is done when `npm test` and `npm run build` pass and the screens in that phase match the mock side by side in `npm run dev`.

1. **Inventory:** list every user-facing feature from `FEATURES` (`src/domain/features.ts`) and the routes. Map each one to the hi-fi screen that houses it, or to the nearest one in the new look if no screen shows it. This phase is done when every feature has a home.

   Some things in the mock may not exist in the app yet, such as capture from Discord or "Focusing now" with friends. Write those down as a list to raise with the user rather than building them.
2. **Tokens and type:** rewrite `src/styles/tokens.css`, the matching component classes in `src/styles/components.css`, `ACCENTS` in `src/domain/color.ts` and the font imports. Update `tokens.test.ts` so it still checks WCAG AA in both themes.
3. **Shell:** build the window frame, the sidebar with More, the toolbar and page heads.
4. **Screens, in loop order:**
   - Today (desktop and phone), Plan studying, Placed, Doesn't fit
   - then Inbox, Upcoming, Calendar week and month, Course list and board, Task detail
   - then Plan my day, Shut down, Weekly review, Focus, Habits, Progress, Friends, Matrix, Search, Quick add, Settings
   - then every state on the States board: empty, overloaded, re-planned, deadline passed, offline, conflict

   Use the mock's copy word for word, unless it describes data the app doesn't have.
5. **Onboarding and the "What fills your week" setting:** a migration if the setting needs storage, the label and planning-hour switch, the sample data, and a `FEATURES` entry.
6. **Phone (`mobile/`):** apply the same tokens and patterns, guided by the phone Today and onboarding screens.
7. **Wrap-up:**
   - Record the decision as the next D-number in PLAN.md (it amends D382 and D384).
   - Rewrite the "Design tokens" section of CLAUDE.md to describe the new system.
   - Run `npm run screenshots` and commit the images.
   - Write a parity report: each feature from step 1, where it lives now, and anything you changed or left out.

The work is done when every feature from step 1 appears in the parity report, every one of the 32 screens has a built counterpart, and nothing anywhere in the app uses the Night editorial tokens.
