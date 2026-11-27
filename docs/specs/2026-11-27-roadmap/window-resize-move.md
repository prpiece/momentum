# Fix resizing and moving the app window

Momentum task: "fix resizing/moving the app" (General list).

## Problem Statement

The user reports that resizing or moving the Momentum window does not work properly, but has not yet said what happens. This spec is therefore diagnose-then-fix: reproduce first, name the cause, then fix. The main window is frameless (`decorations: false`), resizable with a 900 by 600 minimum, and is dragged by `data-tauri-drag-region` areas on the header, sidebar header and bar. Frameless windows are where the platform's own behaviour (resize borders, Snap layouts, double-click to maximise, drag between monitors with different scaling) is easiest to lose.

What exists today:

- The main window is created hidden, then fitted to the monitor's work area and shown. Size, position and the maximised flag are saved and restored by the window-state plugin (everything except quick-add and the reminder popup). A pure `fit_rect` clamps a restored window into the monitor's work area; a maximised window is left to the OS.
- Custom controls (minimise, maximise or restore, close, mini window) are in the header. Close goes through close-to-tray.
- The main window's capability list includes start-dragging, toggle-maximize and set-position, but not set-size or start-resize-dragging.
- The mini window and pop windows are frameless too; the mini window is not on the window-state denylist.

## Solution

Reproduce the failure on the user's machine with a fixed checklist, identify which of the likely causes below it is, fix that, and add checks so it cannot return. Alongside, close the known gaps in frameless windows that the same checklist would find (off-screen restore, mixed-DPI monitors, minimum size, Snap layouts, macOS and Linux borders and double-click), so the user does not hit the next one. The user's experience afterwards: the window drags from every header area, resizes from every edge and corner, opens fully on a monitor that exists, keeps its size when moved between monitors, and behaves like a normal window on Windows, macOS and Linux.

## User Stories

1. As the user, I want to drag the window by the header, so that I can move it anywhere.
2. As the user, I want to drag the window by the sidebar header and the bar, so that every top strip moves it.
3. As the user, I want buttons, tabs, inputs and menus inside a drag area not to start a drag, so that clicking them still works.
4. As the user, I want double-click on the header to maximise and restore, so that it behaves like other apps.
5. As the user, I want to resize from every edge and every corner, so that I can size the window precisely.
6. As the user, I want a visible resize cursor on edges and corners, so that I know I can resize.
7. As the user, I want the resize handles to work even when the window is maximised-then-restored, so that restore does not break them.
8. As the user, I want the window never to shrink below the minimum size (900 by 600), so that the layout does not break.
9. As the user on a small laptop screen (below 900 by 600 of work area), I want the window to fit the screen and still be usable, so that I am not left with a window larger than the display. (The Narrow layout covers small widths.)
10. As the user, I want the window to open fully inside a monitor that exists, so that I never have to find it.
11. As the user who unplugged a monitor, I want the window to reappear on a remaining monitor, so that a saved position on the missing one does not hide it.
12. As the user who plugged in a different monitor layout (rearranged, or a changed primary), I want the saved position to be clamped into a visible area, so that it is never off-screen.
13. As the user with two monitors at different scaling (for example 100 percent and 150 percent), I want the window to keep its apparent size when I drag it across, so that it does not jump or become tiny or huge.
14. As the user with mixed scaling, I want resizing and dragging to stay smooth and the cursor to stay on the grabbed point, so that dragging is predictable.
15. As the user, I want the saved size and position to be restored per monitor setup as best as possible, so that restarts open where I left it.
16. As the user, I want a maximised window to restore to its previous size and position, so that unmaximising is predictable.
17. As the user on Windows 11, I want Snap layouts (hover on the maximise button, Win+arrow keys, dragging to a screen edge) to work, so that tiling works like other apps.
18. As the user on Windows, I want Win+Up, Win+Down and Win+Left/Right to maximise, restore and snap the window, so that keyboard tiling works.
19. As the user on Windows, I want the maximised window not to cover the taskbar (D76) or hang off the screen, so that maximise is correct.
20. As the user on macOS, I want the window to resize from its edges, and double-click on the header to zoom, so that it matches other apps. (Open question: native traffic lights.)
21. As the user on Linux, I want the window to resize from its edges and drag from the header on both X11 and Wayland, so that it works on the common desktops.
22. As the user, I want the window controls (minimise, maximise or restore, close) to reflect the real state, so that the maximise icon is right after a Win+Up or a double-click.
23. As the user, I want dragging a maximised window by its header to restore it under the cursor, so that I can move it between monitors the usual way.
24. As the user, I want the window not to flicker or flash white when resized, so that resizing looks smooth.
25. As the user, I want the page content to reflow live while I resize, so that the layout (sidebar rail, phone layout below 720px) follows without lag.
26. As the user with a custom Scale setting, I want resizing and the minimum size to still make sense, so that a large Scale does not make the minimum unreachable.
27. As the user, I want the mini window to drag, to resize to its minimum (260 by 300) and to stay on a visible monitor, so that the small windows are as reliable as the main one.
28. As the user, I want the mini window's position remembered and clamped like the main window's, so that it does not open off-screen.
29. As the user, I want pop windows to be movable and resizable, so that they are not stuck.
30. As the user using a touchscreen or pen, I want to drag the header and resize the window by touch, so that it works without a mouse.
31. As the user, I want focus not to be lost when I drag or resize, so that typing continues afterwards.
32. As the maintainer, I want a documented manual checklist to reproduce window problems, so that "it doesn't resize" turns into a named cause.
33. As the maintainer, I want pure window-fit logic (clamping into the visible area) tested, so that off-screen restore cannot regress.
34. As the maintainer, I want the window capability list to be the minimum that works, so that I do not grant more than needed.
35. As the user, I want the app to open normally on first run, centred on the primary monitor, so that a fresh install has no saved state to break.
36. As the user, I want a way to reset the saved window state if it is corrupt, so that a bad file cannot trap me. (Default: if the state file fails to parse, ignore it and centre.)

## Implementation Decisions

**Order of work.** Reproduce first. Run the manual checklist below on the user's Windows machine in a dev build and a release build; note the exact failure (cannot drag, cannot resize one edge, jumps when crossing monitors, off-screen at launch, snap does not work, content does not reflow, cursor wrong). Only then fix. If the failure is not one of the causes below, record it as a new cause in the plan.

**Likely root causes and the check that confirms each.**

1. **Resize borders missing or too thin on a frameless window.** Windows draws no resize frame when decorations are off unless the native hit-test still treats the edge as a border; on Linux and macOS the windowing layer may not provide any. Check: try dragging each edge and corner on each platform in a release build; compare dev and release; try with `shadow` toggled (a window without a shadow loses its border on Windows 11). Fix: enable the platform's native resize border for undecorated windows where the framework offers it (keep the window shadow on for the main window), or add thin invisible resize strips on all four edges and corners that call the framework's start-resize-dragging, which also needs that permission added to the main window's capability.
2. **Drag regions swallowed by child elements.** `data-tauri-drag-region` applies only to the element itself, not its children, so a full-width header with padding or child spans can have dead zones; inputs inside it block dragging. Check: click-drag from several points of the header, the sidebar header and the bar, including between buttons and on text. Fix: put the attribute on the child wrappers that cover empty space, or mark non-interactive children as drag regions too; keep buttons, inputs and menus out.
3. **Off-screen or invalid restored position.** The window-state plugin restores the last position; if that monitor is gone the window opens where nothing is. The existing fit step clamps using the current monitor, but the lookup of "current monitor" for an off-screen window may fall back to the wrong or no monitor. Check: save the window on a secondary monitor, unplug it (or change the arrangement), launch. Also test a negative-coordinate monitor to the left of the primary. Fix: choose the monitor that overlaps the saved rectangle most, falling back to the primary, then clamp; keep the clamp a pure function so it can be tested.
4. **Mixed-DPI mistakes.** Saved sizes are physical pixels; moving between monitors with different scaling changes the apparent size, and the window-state plugin and the fit step must agree on the unit. Check: drag the window from a 100 percent monitor to a 150 percent monitor and back; restart with the window on the second monitor. Fix: store and clamp consistently in physical pixels with the target monitor's scale factor, and re-run the clamp on the scale-factor-changed event.
5. **Minimum size versus Scale or a smaller screen.** A 900 by 600 minimum cannot be met on a work area below it, and a large Scale setting (webview zoom up to 175 percent) makes the 900-wide minimum feel much bigger. Check: a laptop with a 1366 by 768 display at 150 percent system scaling (about 910 by 512 logical work area), and Scale set to 150 percent. Fix: lower the minimum height, or cap the minimum to the work area, and test that the layout holds at the smallest allowed size.
6. **Snap layouts and maximise state mismatch.** Windows 11 shows Snap layouts only when the maximise button is a native caption button; a custom HTML button does not get them. Win+arrow and edge-snap still work on a resizable window. The maximised flag the buttons read can lag behind. Check: hover the maximise button; Win+Up, Win+Left; drag to the top edge. Fix: keep window controls in sync by listening to resize and window-state events, not only the resize listener; decide whether to accept no hover snap flyout (default) or use the native caption overlay (needs a framework or code change).
7. **macOS and Linux frameless behaviour.** macOS undecorated windows have no traffic lights, double-click-to-zoom depends on the drag region, and resizing needs a border; Linux Wayland and X11 differ on starting a drag and on window shadows. Check: a release build on each. Fix: on macOS, use the overlay title bar style so the native traffic lights return and native edges work (needs a decision, see open questions); on Linux, rely on the framework's resize edges and test on a Wayland and an X11 session.
8. **Mini window and pop windows not covered.** The mini window is not on the window-state denylist, so it persists a position that may be off-screen, and no fit step runs for it. Check: move the mini window to a secondary monitor, unplug, toggle. Fix: run the same clamp for every restored window, or deny state for it and centre.
9. **A listener or CSS issue.** A `pointer-events` or `user-select` rule, a full-screen overlay (dialog scrim, wallpaper layer, drag layer from the drag-and-drop library) sitting above the header or the window edges, or a stuck dnd-kit drag intercepting pointer events. Check: use the page inspector to see what element receives a press at the window's edge and header; check for a stale drag state after cancelling a drag. Fix: remove or lower the overlay, clear the drag state.

**Fix scope.** Fix the confirmed cause first, then the others the checklist shows to be broken. Keep clamping logic as one pure function (the existing `fit_rect` is the seam) extended with the multi-monitor choice. Add only the capabilities the fix needs. Record a new D-number amending D43 (custom title bar) and D76 (the window respects the taskbar) with the findings.

**Manual checklist (written into the plan as a reusable doc).** Per platform and per build type: drag from each header area and from the sidebar and the bar; double-click header; resize from all 8 handles; minimum size; maximise, restore and Win+arrows; drag a maximised window; move between monitors of different scaling; restart on each monitor; unplug a monitor then launch; first-run launch with no saved state; mini window and a pop window through the same steps.

## Testing Decisions

A good test checks external behaviour: given a saved window rectangle, a set of monitors (position, size, scale factor) and a minimum size, where does the window end up, and is it fully visible? It does not test the windowing framework or the pixel behaviour of drags; those go on the manual checklist, which is the real verification.

**Seam (one): the pure window-fit function in the Rust backend** (the existing `fit_rect`, extended to take a list of monitors and choose one), tested in the same module. Prior art: the existing `fit_rect` unit tests in `src-tauri/src/lib.rs` (restored window inside, too large, off-screen, first-run centring). Everything else is the manual checklist above, run on Windows (user's machine), plus macOS and Linux builds from the release workflow.

## Out of Scope

- Native window decorations for Windows (the frameless custom title bar stays, D43).
- Redesigning the header or window controls (see `visual-identity` for look).
- Per-monitor saved layouts (one saved rectangle, clamped).
- Moving or resizing the system tray, the reminder popup or quick-add popup (fixed-size by design).
- Multi-window support beyond the existing mini and pop windows.

## Further Notes

- Dependencies: none. `visual-identity` may restyle the header; the drag regions must be re-checked after it lands.
- Open question 1: what exactly fails? The user must describe it or run the checklist; this spec cannot be completed without that.
- Open question 2: macOS native traffic lights (overlay title bar) versus the custom controls. Default: keep custom controls until a macOS failure is confirmed.
- Open question 3: lower the minimum height (default: 600 stays unless cause 5 is confirmed).
- Possible conflict: D76 says "Maximize is verified not to cover the taskbar"; if a fix switches to a native resize border or caption style on Windows, that verification must be repeated.
- Possible conflict: the capability file lists start-dragging but not start-resize-dragging or set-size; if the fix needs either, the capability must be added deliberately.
