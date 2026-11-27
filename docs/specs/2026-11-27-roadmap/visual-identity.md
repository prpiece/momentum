# Visual identity across desktop and phone

Momentum task: "Visual identity across desktop + mobile (incl. animations and polish)" (Ui list).

## Problem Statement

Momentum is clean but generic. A screenshot of it could be any well-made planner: warm off-white, indigo accent, Inter text, thin borders, one shadow. Nothing in it says "that's Momentum". Products like PostHog or Railcode are recognised from a cropped screenshot because they commit to a few strong choices: a signature colour, a mascot or illustration style, an unusual type pairing, one distinctive component treatment and a copy voice with opinions. Momentum has none of these, because the current rules (no gradients, no glows, one shadow, no decorative illustration, an accent "never for large areas") were written to avoid looking vibe-coded and ended up avoiding character too.

The phone app has a second problem. Its animations are described as "way too unpolished and unclean", and its UI needs work beyond motion. Its tokens already come from the desktop token file, so a restyle has to reach both or they drift apart.

## Solution

A deliberate restyle that gives Momentum a recognisable identity on desktop and phone from one set of tokens. It starts with a design step: three mocked directions, the user picks one (or mixes), and only then is it built. The chosen direction is applied in three layers: tokens (colour, type, radius, shadow, motion), a small set of signature component treatments (the task checkbox, the active nav item, the completion moment, empty states, the focus timer), and a short brand voice for empty states and toasts. The phone gets the same tokens and a cleaned-up animation pass that stays cheap on low-end hardware. Reduced motion, dark mode and WCAG AA keep working throughout.

What makes brands like these recognisable, which the directions borrow from:

- **A signature colour that is not the default.** One specific colour owns the brand and is used boldly in a few places (logo, primary button, one big surface) rather than sprinkled.
- **A mascot or an illustration style.** A recurring character or one drawn style in empty states, onboarding and the app icon. It makes screenshots instantly attributable.
- **A type pairing with a point of view.** A characterful display face for titles and numbers next to a plain workhorse for UI text. Momentum already has the slot (Bricolage Grotesque beside Inter) but uses it timidly.
- **One distinctive component treatment.** For example a hard offset shadow, a thick ink outline or a chunky pill, repeated everywhere.
- **A copy voice.** Short, dry labels and empty states, the same in the changelog and the site.

### Three directions to mock (the user picks one)

1. **Ink and Marigold (recommended default).** Dark ink-navy and a warm marigold-yellow signature. The light theme keeps a warm paper surface; the accent becomes marigold for primary buttons, the active nav item and the progress ring, with ink text on it (dark-on-yellow is already proven AA by the existing amber preset). The distinctive treatment is a hard, un-blurred offset shadow (a solid 2px ink "lift") on primary buttons, interactive cards and the focus timer, plus a heavier ink outline on the task checkbox. The mascot is a small abstract "momentum" mark (a rounded ball with a motion trail) used in empty states, the app icon and the completion moment. Titles use Bricolage Grotesque larger and bolder. Voice: dry and short ("Nothing here. Suspicious.").
2. **Paper and Pen.** Editorial and calm. Cream paper, one deep green or oxblood signature, a bundled variable serif for titles and big numbers, hand-drawn line illustrations in empty states. The distinctive treatment is drawn-on-paper motion: ticks, underlines and progress bars "draw". Lowest risk, least like PostHog.
3. **Signal.** Cooler, denser, tool-like. Near-black ink in both themes with a vivid signal colour (electric lime or violet), monospace micro-labels for counts, dates and keys, a grid-paper motif in empty states. Closest to developer-tool brands, furthest from today's "calm, warm".

The recommended default is direction 1: it changes the most recognisable things (colour, shadow, mascot) with the fewest new rules.

## User Stories

1. As a visitor to the Momentum site or README, I want screenshots that are recognisably Momentum, so that I remember the product.
2. As a user, I want the app to feel like it has one personality across every screen, so that it feels designed, not assembled.
3. As the owner deciding the look, I want three mocked directions before anything is built, so that I choose with my eyes, not from a description.
4. As the owner, I want each direction mocked on the same four screens (Today list, Calendar week, Focus, an empty state) in light and dark, so that the directions are comparable.
5. As the owner, I want the phone's Today, task sheet and tab bar mocked in each direction, so that I see the phone in the same look.
6. As a user, I want a signature accent colour used boldly in a few places, so that the brand has a clear colour.
7. As a user who picked another accent preset, I want my choice to keep working, so that the restyle does not take away personalisation.
8. As a new user, I want the default accent to be the signature colour, so that the first launch shows the brand.
9. As a user who already chose an accent, I want my saved accent id to stay valid after the restyle, so that my setting is not reset.
10. As a user, I want the task checkbox, the active nav item and the completion moment to carry the distinctive treatment, so that the most-seen elements carry the identity.
11. As a user completing a task, I want a short, satisfying completion moment in the brand style, so that finishing feels good without a long celebration.
12. As a user on an empty list, I want an illustration with a short line of copy in the brand voice, so that empty states are friendly, not blank.
13. As a user, I want empty states, toasts and the changelog to share one voice, so that the product sounds like one person.
14. As a user with low vision, I want every text and control colour in the new palette to pass WCAG AA in both themes, so that the restyle does not cost readability.
15. As a user who set High contrast, I want the new treatments (offset shadow, outlines) to follow that setting, so that I am not left with weaker contrast.
16. As a user on dark theme, I want the dark theme designed in the same direction, not inverted as an afterthought, so that both themes look intentional.
17. As a user on dark theme, I want the hard-shadow treatment to stay visible, so that the signature does not vanish in dark mode.
18. As a user who set reduced motion in the OS, I want all new animations to switch off, so that the restyle does not make me ill.
19. As a user who set Animations to On or Off in Settings, I want that setting to keep overriding the OS value as it does today, so that the existing control still works.
20. As a user under reduced motion, I want state changes still visible (a colour or shape change without movement), so that I can see what happened.
21. As a user on a low-end phone, I want animations that use only transform and opacity on the UI thread, so that scrolling and taps stay smooth.
22. As a user on a low-end phone, I want no blur, no large shadows and no per-frame layout work in animations, so that nothing janks.
23. As a user on a low-end phone, I want decorative animations skipped when the device asks for reduced motion, so that battery and smoothness win.
24. As a phone user, I want sheets, tab changes, row entry and task completion to animate with the same timing and easing as the desktop, so that the two apps feel like one product.
25. As a phone user, I want one animation vocabulary (one enter, one exit, one move, one press), so that nothing feels improvised.
26. As a phone user, I want press feedback on every tappable row within one frame, so that taps feel responsive.
27. As a phone user, I want sheets to follow my finger and settle with a spring, so that gestures feel direct.
28. As a phone user, I want a completed row leaving or a new row arriving to animate without the list jumping, so that I can follow what moved.
29. As a phone user, I want no animation to delay a tap's result, so that polish never costs speed.
30. As a user with both apps, I want the same colours, radii, type scale and motion durations on desktop and phone, so that nothing looks different between devices.
31. As the maintainer, I want the phone tokens to stay generated from the desktop token file, so that the two cannot drift.
32. As the maintainer, I want a failing test if the phone tokens are stale or a colour fails AA, so that mistakes are caught.
33. As a user, I want the display face used more freely (page titles, big numbers, empty states), so that the type pairing is visible.
34. As a user, I want body text to stay a plain, highly legible face at small sizes, so that dense lists stay readable.
35. As a user, I want the focus timer to look special in the brand style, so that the one screen with a big number carries the identity.
36. As a user, I want list, habit, priority and quadrant colours to stay distinguishable from the new accent, so that meaning does not get lost.
37. As a user, I want the app icon, the tray icon and the phone splash to match the identity, so that the brand starts before the first screen.
38. As a user on Windows, macOS and Linux, I want the restyle to look the same on all three, so that no platform is second-class.
39. As a user of the Bar layout, I want the bar to carry the identity as well as the sidebar, so that the layout choice does not change the brand.
40. As a user who set a wallpaper, I want the new shadow and outlines to stay legible over a picture, so that the identity does not break on it.
41. As a user in compact density, I want the new treatments to scale down, so that dense mode stays dense.
42. As a user with a large Scale setting, I want offsets and outlines to scale with it, so that proportions hold.
43. As the maintainer, I want no hard-coded colour in components, so that a later change is a token edit, not a hunt.
44. As the maintainer, I want the README screenshots regenerated after the restyle (PLAN D61), so that public images match the app.
45. As a user, I want the changelog to say the look changed, so that I am not surprised.
46. As a user who dislikes the new look, I want a Classic accent that restores the previous palette, so that I am not forced into it.
47. As a user, I want the mini window and the popups (quick-add, reminder) in the same identity, so that every window matches.
48. As a user, I want the Progress page's charts in the new palette with AA-contrast marks, so that data pages match.
49. As a user with colour-vision deficiency, I want no state to depend on the signature colour alone, so that the brand colour is never the only cue.
50. As a user, I want page and panel transitions quick and consistent, so that polish does not feel slow.

## Implementation Decisions

**Phase order.** The phase starts with design: produce three mocked directions (one `<section>` per screen in the local mocks file, light and dark, desktop and phone), the user chooses, then tokens, then components, then phone, then screenshots. Nothing is built before the choice.

**Amended decisions.** Record a new D-number that amends D172 (visual brief: "no gradients, no glows, one shadow level, no decorative illustration"), D198 (v1.0 design tokens: the accent "never for large areas" rule, the type rules and the "at most two Bricolage titles per screen" rule) and the CLAUDE.md "Design tokens" and "Visual rules" sections. D202, D208, D240 and D340 (the blur exceptions) stand: this adds no blur. The new decision must say which old rules survive: AA contrast, no emoji in chrome, 4px grid, 44px touch targets, one breakpoint, no blur beyond the listed exceptions, motion only on state change. `docs/design/brief.md` is a v1.0 document; mark it superseded rather than rewriting it.

**Token model.** A token change first. Add a hard-offset "lift" shadow token (so the rule becomes one floating shadow plus one lift), an outline-weight token for the checkbox and interactive cards, a raised Bricolage usage cap and any new radius the direction needs. Accent preset ids stay (values retuned per theme); the signature colour becomes the default preset. A "Classic" preset keeps today's indigo and neutral look. The AA test keeps asserting every text-on-fill pair, including the new lift and outline colours.

**Component treatments.** An explicit short list, not a rewrite of every component: task checkbox, primary button and interactive card (the lift), active nav and bar item, page title style, completion moment, one shared empty-state component (illustration, headline, line), focus timer face, toast, app icon. Everything else inherits tokens. Existing component classes are edited in place; no parallel class set.

**Illustration.** One small bundled set of SVGs (empty list, empty Today, no results, focus done, offline), coloured only with token variables so they follow theme and accent. No raster images. Desktop and phone share the SVG source; the phone renders it through an SVG library (name it in a new-dependency line in the plan if one must be added).

**Copy voice.** A one-page voice guide (five rules, before/after table) next to the design brief. Copy changes touch empty states, toasts and the changelog only; command names and settings labels stay literal for search and accessibility.

**Motion.** Keep the existing duration and easing tokens and add at most two: an overshoot for the completion moment and a press-scale value. Reduced-motion handling stays as is (OS preference unless Settings forces On or Off) and covers the new animations through the same global rule. New animations use transform and opacity only.

**Phone.** The phone token file stays generated from the desktop file by the existing script. One shared motion module (durations, easings, a press hook, row enter/exit presets, a sheet spring) built on the animation library already in the app, with animations on the UI thread. Low-end handling: honour the OS reduced-motion flag and cap simultaneous row-entry animations to the first screenful. Components that animate ad hoc today move onto the shared module in this phase, with no adapter layer.

**Dark mode.** Surfaces stay layered, never pure black. The lift is a visible lighter-ink or accent-tinted solid in dark. Illustrations get dark variants through tokens.

**Verification.** Regenerate and commit screenshots with the existing script (D61), update the site images, run the token and shared-code tests, and do a manual pass on a low-end Android profile.

## Testing Decisions

A good test checks observable output: every foreground/background pair in every theme and accent meets AA, the generated phone tokens equal the desktop tokens, and the accent ids in settings parsing match the token file. It does not snapshot CSS or check how a component is styled.

**Seam (one): the token file and its generated phone mirror.** Extend the existing token test (AA for every text pair in light and dark; accent ids match `ACCENTS`) to cover the new tokens and presets, and keep the shared-code test that fails when the phone tokens are stale. Prior art: `src/styles/tokens.test.ts` and `src/shared.test.ts`. Visual quality, animation smoothness and low-end behaviour are verified by the screenshot step and a manual device pass; the plan says so instead of inventing brittle tests.

## Out of Scope

- A new logo, wordmark, name or domain beyond the app and tray icon refresh needed to match.
- New features, screens or layout changes (the sidebar is `sidebar-customization`).
- Redesigning the marketing site beyond swapping screenshots and colour tokens.
- User-made themes or a free colour picker for the accent (accent stays preset-only, D198).
- Sound and haptic redesign.
- Commissioned illustration; the first set is drawn in-house.

## Further Notes

- Dependencies: none hard. `sidebar-customization` animates in the sidebar and picks up new motion tokens for free; build it against current tokens. `split-calendar-block` and `window-resize-move` are independent.
- Open question 1: which direction. Default: 1, Ink and Marigold.
- Open question 2: keep a Classic accent. Default: yes, as a preset.
- Open question 3: does a full mascot character ship now? Default: only the abstract mark ships; a character is deferred.
- Open question 4: Bricolage cap. Default: three titles per screen, none below 20px.
- Conflict: D172 and D198 say "no decorative illustration", "no gradients, no glows" and "accent never for large areas". This spec amends them on purpose, and CLAUDE.md must change in the same commit.
- The mocks file is local-only (CLAUDE.md); the committed record of the choice is `docs/design/momentum-tokens.css`.
