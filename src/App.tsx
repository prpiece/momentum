import { lazy, Suspense, useEffect, type ComponentType } from "react";
import { ContextMenu } from "./components/ui/ContextMenu";
import { EmptyState } from "./components/ui/EmptyState";
import { Toaster } from "./components/ui/Toaster";
import { TipProvider } from "./components/ui/Tip";
import { onWriteError } from "./db/client";
import type { ViewId } from "./domain/types";
import { HomeView } from "./features/home/HomeView";
import { CommandPalette } from "./features/shell/CommandPalette";
import { ConfirmDialog, ScopeDialog, ShortcutSheet } from "./features/shell/Dialogs";
import { navFor } from "./features/shell/nav";
import { NavBar } from "./features/shell/NavBar";
import { PhoneBar } from "./features/shell/PhoneBar";
import { Sidebar } from "./features/shell/Sidebar";
import { BackgroundLayer } from "./features/shell/BackgroundLayer";
import { SidebarReveal } from "./features/shell/SidebarReveal";
import { WindowControls } from "./features/shell/WindowControls";
import { TaskView } from "./features/tasks/TaskView";
import { TodayView } from "./features/today/TodayView";
import { OfflineBar } from "./features/shell/OfflineBar";
import { taskViewSpec, type TaskViewSpec } from "./features/tasks/viewSpec";
import { useApplySettings } from "./lib/applySettings";
import { DndRoot } from "./lib/dnd";
import { useGlobalShortcuts } from "./lib/shortcuts";
import { useData } from "./stores/data";
import { useSettings } from "./stores/settings";
import { toast, useUi } from "./stores/ui";

/** What the first screen doesn't need loads after the first paint (D386): views when opened, dialogs right after. */
const later = <P extends object>(load: () => Promise<ComponentType<P>>) => lazy(async () => ({ default: await load() }));
const UpdatePrompt = later(() => import("./features/shell/UpdatePrompt").then((m) => m.UpdatePrompt));
const WhatsNew = later(() => import("./features/shell/WhatsNew").then((m) => m.WhatsNew));
const CalendarView = later(() => import("./features/calendar/CalendarView").then((m) => m.CalendarView));
const EventDialog = later(() => import("./features/calendar/EventDialog").then((m) => m.EventDialog));
const FocusView = later(() => import("./features/focus/FocusView").then((m) => m.FocusView));
const FriendDialogs = later(() => import("./features/friends/FriendDialogs").then((m) => m.FriendDialogs));
const FriendsView = later(() => import("./features/friends/FriendsView").then((m) => m.FriendsView));
const HabitsView = later(() => import("./features/habits/HabitsView").then((m) => m.HabitsView));
const ProgressView = later(() => import("./features/progress/ProgressView").then((m) => m.ProgressView));
const SettingsView = later(() => import("./features/settings/SettingsView").then((m) => m.SettingsView));
const ApprovalDialog = later(() => import("./features/settings/ApprovalDialog").then((m) => m.ApprovalDialog));
const ImportDialog = later(() => import("./features/tasks/ImportDialog").then((m) => m.ImportDialog));
const SnoozeDialog = later(() => import("./features/tasks/SnoozeDialog").then((m) => m.SnoozeDialog));
const ImportExternalDialog = later(() => import("./features/tasks/ImportExternalDialog").then((m) => m.ImportExternalDialog));
const Tour = later(() => import("./features/shell/Tour").then((m) => m.Tour));
const TrashView = later(() => import("./features/trash/TrashView").then((m) => m.TrashView));
const ActivityView = later(() => import("./features/activity/ActivityView").then((m) => m.ActivityView));
const PlanDialog = later(() => import("./features/planning/PlanDialog").then((m) => m.PlanDialog));
const ReviewView = later(() => import("./features/review/ReviewView").then((m) => m.ReviewView));
const LogbookView = later(() => import("./features/logbook/LogbookView").then((m) => m.LogbookView));
const PlanStudyingSheet = later(() => import("./features/study/PlanStudying").then((m) => m.PlanStudyingSheet));
const Onboarding = later(() => import("./features/onboarding/Onboarding").then((m) => m.Onboarding));
const TaskDrawer = later(() => import("./features/tasks/TaskDrawer").then((m) => m.TaskDrawer));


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
 * The title bar (D385, D394): no visible toolbar. A strip at the top of the content panel, in flow so no view renders under the controls, moves the window
 * (double-click maximizes), with the window controls at its right. A view's controls sit in its PageHead; this
 * strip's slot only catches them for a view that has none.
 */
function Header({ controls, layout }: { controls: "always" | "phone"; layout: string }) {
  const hiddenSidebar = useSettings((s) => s.settings.sidebarCollapsed);
  return (
    <header data-tauri-drag-region className="relative z-20 flex h-9 shrink-0 select-none items-center justify-end gap-1.5 px-1.5">
      {layout === "sidebar" && hiddenSidebar && <SidebarReveal />}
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
          <Header controls={controlsInBar ? "phone" : "always"} layout={layout} />
          <OfflineBar />
          <div className="relative flex min-h-0 flex-1 flex-col">
            {spec && !PAGE_VIEWS.includes(view) && <BackgroundLayer />}
            <div key={view} data-scroller className="anim-view relative flex min-h-0 flex-1 flex-col overflow-auto">
              <Suspense fallback={null}><View view={view} spec={spec} /></Suspense>
            </div>
          </div>
          {/* Below the toolbar, so the window controls stay reachable while a task is open. */}
          <Suspense fallback={null}><TaskDrawer /></Suspense>
        </main>
        <div className="contents max-[719px]:hidden">{layout === "bar" && !topBar && <NavBar position="bottom" style={barStyle} />}</div>
      </div>
      <div className="min-[720px]:hidden">
        <PhoneBar />
      </div>
      </div>
      <CommandPalette />
      <Suspense fallback={null}>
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
      </Suspense>
    </DndRoot>
    </TipProvider>
  );
}
