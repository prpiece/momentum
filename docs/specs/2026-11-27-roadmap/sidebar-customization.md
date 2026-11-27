# Customisable sidebar

Momentum task: "clean the sidebar further" (Ui list).

## Problem Statement

The sidebar shows Home, Inbox, Today and Upcoming, then a Tools group, then a collapsed "More". That is too many items for most people, and what a person uses most is not always on top. "Progress" sits inside More, so a user who opens it daily must expand a group first. The user cannot change any of this. When More is open and the user is on a page inside it (say Someday) and collapses it, the page they are on disappears from view and nothing shows where they are.

## Solution

Settings gets a "Sidebar" section where the user chooses which destinations show in the sidebar, in what order, and which fold into More. The sidebar renders exactly that. Collapsing More while on a page inside it animates the More row into the page the user is on (More shows "Someday" with its icon), so the sidebar always shows where you are, and clicking that row expands the group. At least one destination always stays, Settings is always reachable, and the choice is saved per device.

## User Stories

1. As a user, I want to choose which destinations appear in the sidebar, so that it shows only what I use.
2. As a user, I want to move Progress (or any destination) out of More into the main list, so that I reach it in one click.
3. As a user, I want to move rarely used destinations into More, so that the main list is short.
4. As a user, I want to hide a destination from the sidebar entirely, so that it does not clutter it.
5. As a user, I want a hidden destination to stay reachable from the command palette, Home and keyboard shortcuts, so that hiding is never losing.
6. As a user, I want to reorder destinations by dragging, so that my order is the sidebar's order.
7. As a keyboard user, I want Alt+Up/Down to reorder a row in the settings list, so that reordering works without a mouse.
8. As a user, I want a "Reset to default" button, so that I can go back to the standard sidebar.
9. As a user, I want a live preview of the sidebar in the settings section, so that I see the result before leaving.
10. As a user, I want changes to take effect at once, so that I do not restart anything.
11. As a user, I want Settings always reachable from the sidebar, so that I can never lock myself out.
12. As a user who hides everything, I want the sidebar to keep Today (and Settings), so that it is never empty.
13. As a user trying to hide the last visible destination, I want the control to refuse with a short explanation, so that I know why.
14. As a user who removes the page I am on from the sidebar, I want that page to stay open and show as a temporary row under the list, so that I do not lose my place.
15. As a user who then navigates away from that page, I want the temporary row to disappear, so that the sidebar returns to my chosen layout.
16. As a user on a page inside More, I want to collapse More and see the More row turn into that page's row, so that the sidebar still shows where I am.
17. As a user, I want that change animated (label and icon cross-fade and slide a few pixels, chevron stays), so that I understand what happened.
18. As a user with reduced motion, I want the same change without movement (an instant swap or a quick fade), so that nothing slides.
19. As a user on Someday with More collapsed, I want the row to read "Someday" with the Someday icon and look selected, so that the active state is clear.
20. As a user, I want a chevron on that row, so that I know it still opens the group.
21. As a user, I want clicking that row to expand More and show all folded destinations, so that I can reach the others.
22. As a user with More open, I want the active page to appear as a normal selected row in the list and the header to read plain "More", so that nothing is duplicated.
23. As a user, I want More to remember whether I last collapsed or expanded it, so that it does not reset each launch.
24. As a user who navigates by shortcut to a page inside a collapsed More, I want the More row to show that page without expanding, so that the sidebar does not jump around.
25. As a user, I want counts and badges (Inbox count, Focus running, friend requests) to follow a destination wherever it is placed, so that moving it loses no information.
26. As a user, I want a pending-attention badge of a folded item to show on the collapsed More row, so that I do not miss a friend request.
27. As a user with the sidebar collapsed to the icon rail, I want my chosen destinations as icons in my order, so that the rail matches the full sidebar.
28. As a user in a narrow window where the rail is forced, I want the same, so that my choice holds at every width.
29. As a user of the Bar layout, I want the same destinations and order to drive the bar (and what folds into the bar's More), so that switching layout does not reset my choices.
30. As a user of the desktop at phone width or of the phone app, I want the bottom bar unchanged, so that the phone design is not disturbed.
31. As a user with two computers, I want the choice saved per device, so that a laptop and a desktop can differ.
32. As a user, I want lists, folders and saved filters to stay below the destinations as today, so that the change affects only the top part.
33. As a user, I want dropping a task on Today, Upcoming, Someday or Inbox to keep working wherever those rows are, so that moving them does not break dropping.
34. As a user dragging a task over a collapsed More, I want it not to auto-open, so that the sidebar does not move under the pointer.
35. As a screen-reader user, I want the settings list announced as a list with each row's state (shown, in More, hidden) and the sidebar's More row announced as a disclosure with its expanded state and current page, so that the controls are usable without sight.
36. As a keyboard user, I want every settings row focusable with a visible focus ring and a keyboard way to change its state, so that the section is fully operable.
37. As a user after an update, I want destinations added in future versions to appear in More by default, so that an upgrade neither hides new features nor clutters my main list.
38. As a user whose saved layout names a destination that no longer exists, I want it ignored, so that old data cannot break the sidebar.
39. As a user whose saved layout is corrupt or empty, I want the default layout, so that the app never starts with a broken sidebar.
40. As a user who removed Home from the sidebar, I want the logo to open Home, so that the start page is not lost.

## Implementation Decisions

**Model.** One device-level setting holds the sidebar's destinations as an ordered list, each with a placement. The whole state is:

```ts
type SidebarDestinations = { id: ViewId; place: "main" | "more" | "hidden" }[];
```

There is no separate More order and no scattered boolean flags; a single `moreOpen` boolean stays beside it. Settings (the page) is not in the list: it is always shown at the bottom. Home is in the list like any other destination. The default is built from today's constants (the always-shown set in `main`, the folded set in `more`), with Progress moved to `main`.

**Pure logic in the domain layer.** Parse (validates ids against the known set, drops unknown ids, appends missing known ids to `more`, falls back to the default when the result is empty or has no `main` item), move and toggle functions (reorder, change placement, refuse the last `main` item), and a `visible` function from (layout, active view, moreOpen) to: the main rows, the more rows, the temporary current-page row and the collapsed More row's label. Sidebar, rail and bar all call the same `visible` function, so there is one source of truth for what shows.

**Storage.** Per device: it goes in the device settings group, not the synced user group. Parsing is added to the settings parser at the boundary so the rest of the app trusts clean types. Record a new D-number.

**Minimum.** The parser and the toggle both enforce at least one `main` item; if none is left, Today is forced into `main`. Settings is always rendered.

**Collapsing More on an inner page.** When More is collapsed and the active view is one of its items, the More row renders as that item (icon, label, chevron, selected styling). A change of that row animates as a cross-fade plus a few pixels of slide using the existing motion tokens (normal duration, out easing), transform and opacity only. Reduced motion (OS or the Animations setting) removes the slide and keeps at most a short fade through the existing global rule. Clicking the row expands the group. When More is open the active item shows as a normal selected row and the header reads "More".

**Current page not in the sidebar.** If the active view is `hidden`, the sidebar shows a temporary row for it under the main list with selected styling; it disappears on navigation. It comes from the same `visible` function.

**Bar, rail and phone.** The bar, the icon rail and the sidebar read the same layout. Drop targets for smart-list rows stay attached to the rows wherever they render. The phone bar is unchanged this phase.

**Settings UI.** A "Sidebar" section under Appearance (next to Layout and Sidebar position): a reorderable list grouped as Sidebar, More and Hidden, each row with a drag handle and a state control (menu or three-way segment), a keyboard reorder path, a live preview and a Reset button. It reuses the existing reorder drag handling and component classes. Settings search finds it ("sidebar", "More", "hide"). The feature registry gets an entry.

**Amended decisions.** Record a new D-number that amends D50 ("More" module group), D195 (says the sidebar's More group goes, yet the code has one again), and D77/D203 where they describe fixed bar and sidebar contents.

## Testing Decisions

Tests check external behaviour: given a saved layout and an active view, what the sidebar shows (main rows, more rows, the temporary current-page row, the collapsed More label); what the parser does with bad input; the at-least-one rule; and that moving or reordering returns the expected list. Animations and drag visuals are not unit-tested.

**Seam (one): the pure sidebar-destinations module in the domain layer, with its tests beside it.** It exposes parse, `visible`, move and toggle. Prior art: `src/domain/settings.test.ts` (parse tests, and the check that every settings key is in exactly one of the user or device lists), `src/domain/dockFit.test.ts` (pure bar-fit logic) and `src/features/shell/sidebarMoves.test.ts`.

## Out of Scope

- Customising the phone's bottom bar or the phone app's More menu.
- Reordering or hiding lists, folders and saved filters.
- Custom labels or icons for destinations.
- Syncing the layout across devices.
- Hiding Settings or Search.
- Restyling the sidebar (see `visual-identity`).

## Further Notes

- Dependencies: none. If `visual-identity` changes motion tokens, this picks them up unchanged.
- Open question 1: per device or synced? Default: per device.
- Open question 2: defaults. Default: today's split, except Progress moves to `main` because the user named it. Confirm.
- Open question 3: should clicking the collapsed current-page row expand More (default) or do nothing?
- Conflict: D195 says the sidebar's More group goes, but the code and D50 still have it; the new decision settles this.
- Naming: GLOSSARY "Layout" means sidebar-or-bar, so never call this "layout" in UI or code; call it "sidebar destinations". Consider adding **Destination** to the glossary ("a page opened from the sidebar or bar: a smart list, a tool or Settings").
