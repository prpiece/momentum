# Momentum v2 brief: built for university students

Status: **draft, waiting on approval.** This brief comes first. Wireframes, tokens and code follow only once it's approved. It replaces the direction of `brief.md` (v1.0) and the in-app use of Night editorial (D382). Night editorial stays the launch site's look.

Labels: **Observed** means seen in the app or research today, **Proposed** means new, and **Assumed** means a guess that needs checking.

## Why we're starting again

- **Observed:** the Night editorial look was built for a launch page that people see once. In the app, its big serif titles, yellow, pills, coloured icons and rocket all compete with the tasks.
- **Observed:** on Today (`docs/screenshots/today.png`), the first real task sits below the fold. Above it are a getting-started card, countdown pills, the add box and a row of habit pills, and two toasts sit on top of the list. The calendar puts a yellow wash over today's column and cuts event titles short ("P..", "De...").
- **Observed:** v1.0 heard the same feedback ("too much, it looks vibecoded"). Restyling didn't fix it, because the problem is that the app has 84 features and no lead.
- **Proposed:** pick one user and one promise, build Today around them, and step every other feature one level back. **Every current feature stays.**

## User

- **Who:** university students juggling lectures, assignments, readings, exams, often a part-time job, and a social life. They plan on a laptop at the start of the week and check their phone during the day.
- **Pain:** deadlines pile up out of sight until the week they're due, then everything gets crammed. They know *what* is due. They don't know *when* to do it, or whether it all fits.
- **Today's options:** paper planners, Notion templates, Google Calendar, MyStudyLife, Power Planner, Shovel, and the LMS's own to-do list. Most of these are forms and lists. Few actually plan the time.
- **Assumed:** undergraduates first. Graduate students and final-year high-school students are close neighbours, and can come later.
- **Everyone else still fits (Proposed, Dec 2026):** onboarding's first question is "What fills your week?" (Studying, Working, Both, Mostly life), and Settings → General can change the answer later. The answer changes only words, default planning hours, sample data and onboarding step 3: it renames Courses or Lists, Deadlines or Due soon, and Plan studying or Plan the work. Features, layout and data are the same for everyone. Students stay the group we design and market for first.

## Promise

> **Momentum turns your deadlines into a week that fits, so you always know what to do today and that you're on track.**

- **The one action:** add the deadline, then Plan.
- **The feeling:** calm and in control, not guilty.
- **Why Momentum instead of the alternatives:** the other student apps list what's due, while Momentum places the study time and shows you're on track. The professional auto-planners cost $10–34 a month and are built for meetings, not exams.

## The three interactions we market

1. **The value action: Plan studying.**
   - Add "Chem final Dec 22", choose Plan studying, and the sessions land on your week around lectures and shifts.
   - **Observed:** this already exists in 1.4.0 (Plan studying, auto-plan, learned estimates). It's hidden inside a task's details.
2. **The proof moment: "On track".**
   - After planning, show a plain result, for example: *"12 sessions placed before Dec 22. Busiest day Thursday, 3h. On track."*
   - When it can't all fit, say so plainly and offer choices: *"2 sessions don't fit before Dec 22: start earlier, shorten sessions, or study on Sunday?"*
   - **Proposed:** a visible on-track state per exam or assignment, counting finished sessions against sessions planned and time left.
3. **The return loop: Today is already planned.**
   - Open the app and today's plan is waiting.
   - Plan my day handles yesterday's leftovers, and Shut down shows what got done and what moved.
   - Per exam, the progress reads like *"7 of 12 sessions, on track."*
   - Streaks, habits and Focus together give friends a reason to come back.

**The 5-second clip (Proposed):** a messy list of deadlines, one tap, the week fills with study blocks, then *"On track for all 3 exams."*

## Feature tiers (all features stay)

| Tier | Where | Features |
|---|---|---|
| **1. The loop** | Always visible | Today (as the day's plan), Inbox, Upcoming, Calendar, courses (lists and folders), quick add with typed details, Plan studying, Plan my day, Shut down, the on-track state, exam countdowns, the focus timer |
| **2. Habit and social** | One click away: nav or Home | Habits, Progress, Review your week, Friends, Focus together, Check-in buddies, shared lists |
| **3. Power and setup** | The command palette, More, Settings, and the right moment | Matrix, Board, Timeline, sections, templates, filters, One thing, Someday/Waiting, the dependency graph, import and export, print, calendar sync and following, Discord/Slack/webhooks, agents and approvals, comments, assigning, Activity, Trash, the logbook, high contrast, backgrounds, pop-out windows, voice |

- **Rule:** a tier-3 feature never takes space on a tier-1 screen until the user has turned it on.
- **Rule:** the `FEATURES` registry, the palette and help keep listing everything, so nothing becomes unfindable.

## Look and feel

- **Genre:** *Quiet*, with a little *Character* at the proof moments. The planner gets out of the way, and the brand shows up when something good happens.
- **Kept from Night editorial:** the rocket (for the app icon, the proof moment and empty states, never in the chrome), the yellow as the one accent, and the ink dark theme.
- **Dropped from the app chrome:** serif page titles at every level, the mono uppercase labels everywhere, coloured list icons (lists become small colour dots), the yellow washes, and pills as the default shape.
- **Proposed, to confirm at the token stage:**
  - one typeface, Inter, everywhere, including the proof moment and empty-state headlines (they're bigger, not a different font);
  - mono only for the timer and keyboard keys;
  - the accent on one thing per screen;
  - priority shown one way only.
- **Colour plan (Proposed, Dec 2026; scales generated in OKLCH so each step looks evenly spaced):**
  - Colours come from the app icon (the blue and black "M" tiles): icon blue `#0157FE` marks the one main action, icon black `#0E0F15` is the ink.
  - 60 / 30 / 10: a 12-step cool grey scale carries the screen, ink carries text, icon blue marks the one main action.
  - Attention budget: at most 2 things stand out at once (the current task and its action). When the user acts, the highlight moves to the next most important thing.
  - Each grey step has one job (Radix roles): 1–2 backgrounds, 3–5 fills and hover, 5–7 borders, 9 checkboxes, 11 secondary text, 12 text.
  - Course colours are data: equal OKLCH lightness and chroma with hues rotated away from red and cobalt, shown as dots (and study blocks on the calendar).
  - Red means behind or overdue only. On track stays neutral.
  - Text is at least 4.5:1; dots, checkboxes and borders that carry meaning at least 3:1.
- **Still in force** from `brief.md` and CLAUDE.md: no gradients, glass or glows; one shadow, for floating layers; a 4px grid; the WCAG AA test in `tokens.test.ts`; nothing moves under reduced motion; everything works from the keyboard.

## States to design (not only the happy path)

- **First run:**
  - no tasks yet;
  - sample data for a student, with a course and an exam;
  - asking for working hours or a timetable only when Plan first needs them.
- **Planning:**
  - working (say what it's doing, for example "Fitting 12 sessions around 9 lectures");
  - doesn't fit;
  - nothing to plan;
  - a re-plan moved things (say what moved, with Undo).
- **On track:** on track, behind (with a one-tap catch-up), finished, deadline passed.
- **Days:** an empty day, an overloaded day, the end of the day (Shut down).
- **Sync and other failures:** offline, a sync conflict, a failed calendar feed, a missing permission.

## Platform and constraints

- **Desktop:** Tauri on Windows, macOS and Linux.
- **Phone:** the Expo app shares `src/domain` and the stores.
- **Shared design:** below 720px is the phone layout (D200). One design covers both.
- **Domain logic:** new logic, such as the on-track calculation, goes in `src/domain` with tests, as usual.
- **Privacy and offline:** local-first and offline still hold. Any new network call needs a line on the privacy page.

## How we'll know it worked

- **Concept test:** 5 students see the new Today and Plan studying.
  - At least 4 can say in their own words what the app does.
  - At least 4 plan an exam without help in under 2 minutes.
- **After launch:**
  - the share of new users who plan their first deadline in the first session;
  - weekly use of Plan my day;
  - day-7 and day-30 retention, compared with today's numbers.
- **Plain test:** the new Today still makes sense with all colour and styling removed.

## Open questions

1. **Paid tier.** What's free and what's paid? The research suggests a free core plus a cheap annual plan (about $30–50 a year), and possibly a student price. Leaving it open doesn't block the design.
2. **Timetables and the LMS.**
   - **Assumed:** Canvas and most LMSs publish an iCal feed, so Follow a calendar may already cover "bring in my deadlines". This needs checking.
   - Is a real Canvas integration in scope, or later?
3. **Phone or laptop first.** Students check their phones all day. Should the phone get the same priority in this pass, or follow the desktop?
4. **Which feature is the default view.** Does Home survive as a separate screen, or does Today become the place the app opens? The brief leans towards Today.

## Next steps once this is approved

1. Add a PLAN decision (D384) for the student focus and the Quiet app style, with Night editorial staying on the site.
2. Low-fidelity wireframes: Today, the Plan studying result (fits and doesn't fit), Shut down, and the first run. Desktop and phone, with messy realistic data.
3. A small token set, tried in a mock before the app.
4. Rebuild Today in the app, then the Calendar, then the rest. Regenerate the screenshots.
