# Selection highlight is too faint

Momentum task: "hard to see what is being highlighted" (Ui list).

> **Amended during implementation (D361):** the user meant *selected text*, not selected rows. The row/sidebar retune below was built and then reverted at their request. What shipped: `::selection` gets its own fill (the accent at 40% in light, 30% in dark, `fg` text) with a contrast test, and drag-selecting in a saved note no longer switches it to edit mode and drops the selection. `--accent-soft` is unchanged.

## Problem Statement

In the light theme you can't tell which task row, sidebar item or toggle is selected. The selection fill (`--accent-soft`) is almost the same colour as the hover fill and the page behind it. Measured for the default Indigo preset: 1.12:1 against the content surface, 1.06:1 against the window/sidebar background, and **1.01:1 against the hover fill**. So a selected row looks the same as a hovered one, and the active sidebar item barely shows. Ocean, Amber and the other presets have the same problem (Amber is 1.00:1 against the sidebar). Dark theme is better (Indigo 1.38 / 1.49 / 1.24) but uses the same token, so it should meet the same rule.

## Solution

Darken `--accent-soft` (lighten it in dark) for every accent preset until selection is clearly visible against each surface it sits on and clearly different from hover. Text on the selection fill must stay readable. A test enforces the rule so later palette changes can't bring the problem back. Nothing else about the selection look changes: same token, same components, no new borders or bars.

## User Stories

1. As a user, I want the selected task row to look different from a hovered row, so that I know which task the drawer and keyboard commands act on.
2. As a user, I want the active sidebar item to stand out from the sidebar background, so that I can see where I am at a glance.
3. As a user, I want the active item in the navigation bar layout to be just as visible, so that the bar and sidebar layouts behave the same.
4. As a user who multi-selects with Ctrl/Shift-click, I want every selected row to be obvious, so that I don't bulk-edit the wrong tasks.
5. As a user, I want pressed toggle buttons (`aria-pressed`, `.icon-btn.is-on`, `.pchip.is-on`) to read as "on", so that I can tell a filter or option is active.
6. As a user, I want the checked item in a menu (`.menu-item.is-on`) to be visible, so that I can see the current choice.
7. As a user, I want the Settings search hit highlight to be visible, so that I can find the setting I searched for.
8. As a user, I want token chips in quick-add to stand out from the input, so that I can see what was parsed.
9. As a user who picked a non-default accent (Ocean, Teal, Fern, Amber, Coral, Rose, Violet, Slate, Graphite), I want the same visibility, so that my choice of colour doesn't make the app harder to use.
10. As a dark-theme user, I want selection to meet the same rule, so that both themes behave the same.
11. As a user, I want text on a selected row to stay readable, so that the stronger highlight doesn't cost legibility.
12. As a user dragging a task, I want the drop-target highlight (group headers, sidebar drop targets) to be visible, so that I know where the task will land.
13. As a maintainer, I want a test that fails when a preset's selection fill becomes too faint, so that the bug can't come back silently.

## Implementation Decisions

- Change only token values, in the design-token source and the app's token sheet, keeping them in sync (D198). Every block that sets `--accent-soft` gets a value: `:root`, the dark block, the dark `.layer-raised` override, and each `[data-accent=…]` preset in light and dark. The high-contrast blocks are checked against the same rule and left alone if they already pass.
- The rule, for each theme and preset:
  - `accent-soft` against `surface` and `raised`: at least **1.25:1**.
  - `accent-soft` against `bg` (sidebar, window): at least **1.2:1**.
  - `accent-soft` against `surface-2` (hover): at least **1.12:1**, so selected and hovered rows differ.
  - `fg` and `fg-2` on `accent-soft`: at least **4.5:1**. If `muted` text drops below 4.5:1 on the new fill for some preset, list it as a known shortfall in D198, the same way the existing `SHORT` set does.
- Keep each preset's hue: move lightness only, so the tint still matches the accent.
- `ACCENTS` in the colour domain module holds only `--accent`, so it doesn't change.
- Record the change as a new D-number in PLAN.md that amends D198's selection value.
- Regenerate the README screenshots (D61), since the change is visible.

## Testing Decisions

- A good test reads the real token sheet and checks contrast ratios. It doesn't check particular hex values, so any palette that meets the rule passes.
- The seam is the existing token test, which already parses `tokens.css` into light, dark and per-preset blocks and asserts WCAG ratios with the shared `contrast` helper. Add one `it` per theme for the default accent and one per preset in the existing `describe.each(ACCENTS…)` block, asserting the ratios above.
- Prior art: the "accent preset $id is AA as a button and as text" test in the same file.
- Check by eye in the running app: a selected row next to a hovered row, the active sidebar item, and Settings search, in light and dark, with Indigo and Amber. Then take the screenshots.

## Out of Scope

- New selection treatments (left accent bar, outline, bold text).
- Changing `surface-2` or the hover style.
- The keyboard focus ring (`--accent-text`), which is already strong.
- Phone tokens (`mobile/src/theme/tokens.ts`). Follow up only if the phone shows the same problem.

## Further Notes

- About 49 uses of `accent-soft` across the app all improve at once, because they read the token.
- The user didn't say which highlight they meant. This covers every selection state that uses the token, which includes all likely candidates.
