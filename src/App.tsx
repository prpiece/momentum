import { useEffect } from "react";
import { ContextMenu } from "./components/ui/ContextMenu";
import { EmptyState } from "./components/ui/EmptyState";
import { Toaster } from "./components/ui/Toaster";
import { TipProvider } from "./components/ui/Tip";
import { UpdatePrompt } from "./features/shell/UpdatePrompt";
import { WhatsNew } from "./features/shell/WhatsNew";
import { onWriteError } from "./db/client";
import type { ViewId } from "./domain/types";
import { CalendarView } from "./features/calendar/CalendarView";
import { EventDialog } from "./features/calendar/EventDialog";
import { FocusView } from "./features/focus/FocusView";
import { FriendDialogs } from "./features/friends/FriendDialogs";
import { FriendsView } from "./features/friends/FriendsView";
import { HomeView } from "./features/home/HomeView";
import { HabitsView } from "./features/habits/HabitsView";
import { ProgressView } from "./features/progress/ProgressView";
import { SettingsView } from "./features/settings/SettingsView";
import { CommandPalette } from "./features/shell/CommandPalette";
import { ConfirmDialog, ScopeDialog, ShortcutSheet } from "./features/shell/Dialogs";
import { ApprovalDialog } from "./features/settings/ApprovalDialog";
import { ImportDialog } from "./features/tasks/ImportDialog";
import { SnoozeDialog } from "./features/tasks/SnoozeDialog";
import { ImportExternalDialog } from "./features/tasks/ImportExternalDialog";
import { navFor } from "./features/shell/nav";
import { NavBar } from "./features/shell/NavBar";
import { PhoneBar } from "./features/shell/PhoneBar";
import { Sidebar } from "./features/shell/Sidebar";
import { Tour } from "./features/shell/Tour";
import { BackgroundLayer } from "./features/shell/BackgroundLayer";
import { TrashView } from "./features/trash/TrashView";
import { ActivityView } from "./features/activity/ActivityView";
import { PlanDialog } from "./features/planning/PlanDialog";
import { ReviewView } from "./features/review/ReviewView";
import { LogbookView } from "./features/logbook/LogbookView";
import { WindowControls } from "./features/shell/WindowControls";
import { TaskDrawer } from "./features/tasks/TaskDrawer";
import { TaskView } from "./features/tasks/TaskView";
import { TodayView } from "./features/today/TodayView";
import { PlanStudyingSheet } from "./features/study/PlanStudying";
import { Onboarding } from "./features/onboarding/Onboarding";
import { OfflineBar } from "./features/shell/OfflineBar";
import { taskViewSpec, type TaskViewSpec } from "./features/tasks/viewSpec";
import { useApplySettings } from "./lib/applySettings";
import { DndRoot } from "./lib/dnd";
import { useGlobalShortcuts } from "./lib/shortcuts";
import { useData } from "./stores/data";
import { useSettings } from "./stores/settings";
import { toast, useUi } from "./stores/ui";


/** Views that are not task lists: the background image stays off them. */
const PAGE_VIEWS: readonly string[] = ["home", "settings", "calendar", "habits", "progress", "focus", "friends", "trash", "review", "logbook", "activity"];

function View({ view, spec }: { view: ViewId; spec: TaskViewSpec | null }) {
  if (view === "home") return <HomeView />;
  if (view === "settings") return <SettingsView />;
  if (view === "calendar") return <CalendarView />;
  if (view === "habits") return <HabitsView />;
  if (view === "progress") return <ProgressView />;
  if (view === "focus") return <FocusView />;
  if (view === "friends") return <FriendsView />;
  if (view === "trash") return <TrashView />;
  if (view === "activity") return <ActivityView />;
  if (view === "review") return <ReviewView />;
  if (view === "logbook") return <LogbookView />;
  if (view === "today" && spec) return <TodayView spec={spec} />;
  if (spec) return <TaskView spec={spec} />;
  const nav = navFor(view);
  return (
    <EmptyState icon={nav.icon} title={nav.label}>
      This list or tag no longer exists.
    </EmptyState>
  );
}

/**
 * The title bar (D385): no visible toolbar. A thin strip over the top of the content panel moves the window
 * (double-click maximizes), with the window controls at its right. A view's controls sit in its PageHead; this
 * strip's slot only catches them for a view that has none.
 */
function Header({ controls }: { controls: "always" | "phone" }) {
  return (
    <header data-tauri-drag-region className="absolute inset-x-0 top-0 z-20 flex h-6 select-none items-start justify-end gap-1.5 pr-1.5 pt-1">
      <div data-toolbar-slot className="@container/tb flex min-w-0 items-center gap-1.5 empty:hidden" />
      {/* With the bar at the top, the controls are in the bar, except below 720px where the bar hides. */}
      {controls === "always" ? <WindowControls /> : <span className="contents min-[720px]:hidden"><WindowControls /></span>}
    </header>
  );
}

export default function App() {
  useApplySettings();
  useGlobalShortcuts();
  useEffect(() => onWriteError(() => toast("Couldn't save a change. It will be lost if you close the app.")), []);
  const side = useSettings((s) => s.settings.sidebarSide);
  const layout = useSettings((s) => s.settings.layout);
  const barPosition = useSettings((s) => s.settings.barPosition);
  const barStyle = useSettings((s) => s.settings.barStyle);
  const topBar = layout === "bar" && barPosition === "top";
  // A floating bar leaves the window controls to the page header (D210).
  const controlsInBar = topBar && barStyle === "flat";
  const view = useUi((s) => s.view);
  const lists = useData((s) => s.lists);
  const tags = useData((s) => s.tags);
  const savedFilters = useSettings((s) => s.settings.savedFilters);
  const spec = taskViewSpec(view, lists, tags, savedFilters);
  const panelInset =
    layout === "sidebar" ? (side === "left" ? "my-2 mr-2" : "my-2 ml-2")
    : barStyle === "floating" ? "m-2"
    : topBar ? "mx-2 mb-2" : "mx-2 mt-2";

  return (
    <TipProvider delayDuration={400} skipDelayDuration={300} disableHoverableContent>
    <DndRoot>
      {/* Below 720px the sidebar or bar hides and the phone bar sits under the content (D200). */}
      <div className="flex h-full flex-col">
      <div className={`relative isolate flex min-h-0 flex-1 ${layout === "bar" ? "flex-col" : side === "right" ? "flex-row-reverse" : ""}`}>
        <div className="contents max-[719px]:hidden">{layout === "sidebar" ? <Sidebar /> : topBar && <NavBar position="top" style={barStyle} />}</div>
        {/* The content sits on a white panel inset 8px into the grey window, with a 16px radius (D385). */}
        <main className={`relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-panel border border-border shell-surface max-[719px]:m-0 max-[719px]:rounded-none max-[719px]:border-0 ${panelInset}`}>
          <Header controls={controlsInBar ? "phone" : "always"} />
          <OfflineBar />
          <div className="relative flex min-h-0 flex-1 flex-col">
            {spec && !PAGE_VIEWS.includes(view) && <BackgroundLayer />}
            <div key={view} data-scroller className="anim-view relative flex min-h-0 flex-1 flex-col overflow-auto">
              <View view={view} spec={spec} />
            </div>
          </div>
          {/* Below the toolbar, so the window controls stay reachable while a task is open. */}
          <TaskDrawer />
        </main>
        <div className="contents max-[719px]:hidden">{layout === "bar" && !topBar && <NavBar position="bottom" style={barStyle} />}</div>
      </div>
      <div className="min-[720px]:hidden">
        <PhoneBar />
      </div>
      </div>
      <CommandPalette />
      <PlanDialog />
      <PlanStudyingSheet />
      <ShortcutSheet />
      <ImportDialog />
      <SnoozeDialog />
      <ImportExternalDialog />
      <ScopeDialog />
      <ConfirmDialog />
      <ApprovalDialog />
      <EventDialog />
      <FriendDialogs />
      <ContextMenu />
      <Tour />
      <Onboarding />
      <Toaster />
      <WhatsNew />
      <UpdatePrompt />
    </DndRoot>
    </TipProvider>
  );
}
