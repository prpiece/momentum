import { keyLabel } from "../../lib/platform";
import {
  ListFilter,
  Pencil,
  PanelLeftClose,
  PanelRightClose,
  Check,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Tip } from "../../components/ui/Tip";
import { Logo } from "../../components/Logo";
import { Avatar } from "../../components/ui/Avatar";
import { Collapse } from "../../components/ui/Collapse";
import { addDaysLocal, moveToDate, todayLocal } from "../../domain/dates";
import { accountName } from "../../lib/sync/account";
import { useSync } from "../../lib/sync/engine";
import { scheduleForKey } from "../../domain/recurrence";
import type { SavedFilter } from "../../domain/types";
import { onDrop, type DropData } from "../../lib/dnd";
import { withUndo } from "../../stores/undo";
import { moveTasks, updateTask, useData } from "../../stores/data";
import { openSettingsPage, useSettings } from "../../stores/settings";
import { go, setPalette, useUi } from "../../stores/ui";
import { FocusBadge } from "../focus/FocusView";
import { editTask } from "../tasks/actions";
import { useCounts } from "../tasks/selectors";
import { RequestBadge } from "../friends/RequestBadge";
import { splitNav } from "./nav";
import { NavEditRow } from "./SidebarCustomise";
import { ListsSection } from "./SidebarLists";
import { dragged, iconBtn, InlineName, NavItem, SectionHeader, SmartNavRow, type Side } from "./SidebarParts";

onDrop("smart", (drag, drop) => {
  if (drag.type !== "task") return;
  const ids = dragged(drag.id);
  if (drop.id === "inbox") return withUndo("Moved to Inbox", () => moveTasks(ids, "inbox"));
  // Waiting needs a person or a task, so it is set in the task's details, not by a drop.
  if (drop.id === "waiting") return;
  if (drop.id === "someday") {
    // A repeating task keeps its series: one goes through the scope prompt, several skip them (UI-03).
    const one = ids.length === 1 && useData.getState().tasks[ids[0]]?.recurrence;
    if (one) return void editTask(ids[0], { schedule: { kind: "someday" } }, drag.key);
    const plain = ids.filter((id) => !useData.getState().tasks[id]?.recurrence);
    if (!plain.length) return;
    return withUndo(plain.length === 1 ? "Moved to Someday" : `Moved ${plain.length} tasks to Someday`, () => plain.forEach((id) => updateTask(id, { schedule: { kind: "someday" } })));
  }
  // Upcoming means tomorrow.
  const date = drop.id === "today" ? todayLocal() : addDaysLocal(todayLocal(), 1);
  if (ids.length === 1 && useData.getState().tasks[ids[0]]?.recurrence) {
    const t = useData.getState().tasks[ids[0]];
    return void editTask(t.id, { schedule: moveToDate(drag.key ? scheduleForKey(t.schedule, drag.key) : t.schedule, date) }, drag.key);
  }
  withUndo(`Scheduled for ${drop.id === "today" ? "today" : "tomorrow"}`, () =>
    ids.forEach((id) => {
      const t = useData.getState().tasks[id];
      if (t && !t.recurrence) updateTask(id, { schedule: moveToDate(t.schedule, date) });
    }),
  );
});

export function Sidebar() {
  const { sidebarCollapsed, sidebarSide: side, navMain } = useSettings((s) => s.settings);
  const savedFilters = useSettings((s) => s.settings.savedFilters);
  const update = useSettings((s) => s.update);
  const counts = useCounts();
  const [moreOpenSec, setMoreOpenSec] = useState(false);
  const [customising, setCustomising] = useState(false);
  const [editingFilter, setEditingFilter] = useState<{ id: string; field: "name" | "query" } | null>(null);

  const view = useUi((s) => s.view);
  const { main: mainItems, more: moreItems } = splitNav(navMain);
  const moreOpen = customising || moreOpenSec || moreItems.some((n) => n.id === view) || view.startsWith("filter:");

  const Toggle = side === "left" ? PanelLeftClose : PanelRightClose;
  const pin = (id: string) => update({ navMain: navMain.includes(id as never) ? navMain.filter((x) => x !== id) : [...navMain, id as (typeof navMain)[number]] });
  const step = (id: string, dir: -1 | 1) => {
    const i = navMain.indexOf(id as never);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= navMain.length) return;
    const next = [...navMain];
    [next[i], next[j]] = [next[j], next[i]];
    update({ navMain: next });
  };
  const editRow = (n: (typeof mainItems)[number], pinned: boolean, i = 0) => (
    <NavEditRow key={n.id} n={n} pinned={pinned} first={i === 0} last={i === mainItems.length - 1} onMove={(d) => step(n.id, d)} onToggle={() => pin(n.id)} />
  );
  const smartDrop: Partial<Record<string, DropData>> = {
    inbox: { type: "smart", id: "inbox" },
    today: { type: "smart", id: "today" },
    upcoming: { type: "smart", id: "upcoming" },
    someday: { type: "smart", id: "someday" },
  };

  const patchFilter = (id: string, patch: Partial<SavedFilter>) => update({ savedFilters: savedFilters.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  const filterItem = (f: SavedFilter) =>
    editingFilter?.id === f.id ? (
      <InlineName key={f.id} initial={f[editingFilter.field]} onDone={(v) => (v && patchFilter(f.id, { [editingFilter.field]: v }), setEditingFilter(null))} />
    ) : (
      <NavItem
        key={f.id}
        id={`filter:${f.id}`}
        label={f.name}
        icon={<ListFilter size={15} className="text-muted" />}
        menu={() => [
          { label: "Rename", icon: <Pencil size={14} />, run: () => setEditingFilter({ id: f.id, field: "name" }) },
          { label: "Edit filter…", icon: <ListFilter size={14} />, run: () => setEditingFilter({ id: f.id, field: "query" }) },
          "sep",
          {
            label: "Remove filter",
            icon: <Trash2 size={14} />,
            danger: true,
            run: () => {
              if (useUi.getState().view === `filter:${f.id}`) go("today");
              update({ savedFilters: savedFilters.filter((x) => x.id !== f.id) });
            },
          },
        ]}
      />
    );

  // Hiding slides the sidebar shut to the 8px window margin, so the content panel keeps its inset (D394). The inner column keeps its width, so nothing reflows while it moves.
  return (
    <aside aria-label="Sidebar" inert={sidebarCollapsed} className={`shell-bg flex shrink-0 overflow-hidden transition-[width] duration-[var(--dur-slow)] ease-[var(--ease-move)] ${sidebarCollapsed ? "w-2" : "w-[var(--sidebar)]"} ${side === "right" ? "justify-end" : ""}`}>
    <div className={`flex w-[var(--sidebar)] shrink-0 flex-col px-3 pb-3 pt-4 transition-opacity duration-[var(--dur)] ${sidebarCollapsed ? "opacity-0" : ""}`}>
      {/* The mark and wordmark; the toggle hides the sidebar ([ also toggles it, and the title bar brings it back). */}
      <div data-tauri-drag-region className="flex select-none items-center justify-between pb-3.5 pl-1.5 pr-0.5">
        <div className="pointer-events-none flex items-center gap-2.5">
          <Logo size={24} />
          <span className="text-[0.9375rem] font-[650] tracking-[-0.01em] text-fg">Momentum</span>
        </div>
        <Tip label={`Hide sidebar (${keyLabel("[")})`} side={side === "left" ? "right" : "left"}>
          <button type="button" aria-label="Hide sidebar" onClick={() => update({ sidebarCollapsed: true })} className={`${iconBtn} size-7`}>
            <Toggle size={15} strokeWidth={1.75} />
          </button>
        </Tip>
      </div>
      <div data-tour="search" className="mb-3.5">
        <button type="button" onClick={() => setPalette(true)} className="flex h-8 w-full items-center gap-2 rounded-[9px] border border-border bg-surface px-2.5 text-[0.84375rem] text-fg-2 hover:border-border-strong">
          <Search size={15} strokeWidth={1.75} className="text-muted" />
          <span className="flex-1 text-left">Search</span>
          <span className="kbd">{keyLabel("Ctrl K")}</span>
        </button>
      </div>

      <nav aria-label="Views and lists" className="-mx-3 flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-3">
        <ul data-tour="nav" className="space-y-0.5">
          {mainItems.map((n, i) => (customising ? editRow(n, true, i) : <SmartNavRow key={n.id} n={n} counts={counts} drop={smartDrop[n.id]} badge={n.id === "friends" ? <RequestBadge /> : n.id === "focus" ? <FocusBadge /> : undefined} />))}
        </ul>

        <ListsSection counts={counts} />

        <div className="min-h-4 flex-1" />

        {/* More (D385): a section heading like Lists. Habits and the social views first, then the rest; the view you're in keeps it open. */}
            <SectionHeader
              label="More"
              open={moreOpen}
              onToggle={() => setMoreOpenSec(!moreOpenSec)}
              actions={
                <button type="button" aria-label={customising ? "Done customising" : "Customise sidebar"} title={customising ? "Done" : "Customise sidebar"} onClick={() => setCustomising(!customising)} className={iconBtn}>
                  {customising ? <Check size={14} /> : <Pencil size={13} />}
                </button>
              }
            />
            <Collapse open={moreOpen}>
              <ul className="space-y-0.5">
                {moreItems.map((n) => (customising ? editRow(n, false) : <SmartNavRow key={n.id} n={n} counts={counts} drop={smartDrop[n.id]} badge={n.id === "focus" ? <FocusBadge /> : n.id === "friends" ? <RequestBadge /> : undefined} />))}
                {savedFilters.map(filterItem)}
              </ul>
            </Collapse>
      </nav>

      <AccountRow side={side} />
    </div>
    </aside>
  );
}

/** The account and sync row at the bottom (D385): who is signed in, whether it synced, and Settings. */
function AccountRow({ side }: { side: Side }) {
  const account = useSync((s) => s.account);
  const status = useSync((s) => s.status);
  const pending = useSync((s) => s.health.pending);
  const view = useUi((s) => s.view);
  // `account` is the account id: show the person's name instead (display name, @handle or email).
  const [known, setKnown] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setKnown(null);
    if (account) void accountName(account, (n) => live && setKnown(n));
    return () => {
      live = false;
    };
  }, [account]);
  const name = account ? (known ?? "Signed in") : "Not signed in";
  const line =
    status.kind === "off" ? "On this device"
    : status.kind === "offline" ? (pending ? `Offline · ${pending} ${pending === 1 ? "change" : "changes"} waiting` : "Offline")
    : status.kind === "syncing" ? "Syncing…"
    : status.kind === "error" || status.kind === "updateRequired" ? "Not synced"
    : "Synced";
  const dot = status.kind === "idle" || status.kind === "syncing" ? "bg-[var(--l-green)]" : status.kind === "error" || status.kind === "updateRequired" ? "bg-danger" : "bg-[var(--control-border)]";
  const openAccount = () => (openSettingsPage("settings-account"), go("settings"));
  const settingsBtn = (
    <Tip label={`Settings (${keyLabel("Ctrl ,")})`} side={side === "left" ? "right" : "left"}>
      <button type="button" data-tour="settings" aria-label="Settings" onClick={() => go("settings")} aria-current={view === "settings" ? "page" : undefined} className={`${iconBtn} size-7`}>
        <SlidersHorizontal size={16} strokeWidth={1.75} />
      </button>
    </Tip>
  );
  return (
    <div className="mt-2 flex items-center gap-2.5 border-t border-border px-2 pt-2.5">
      <button type="button" onClick={openAccount} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-control text-left">
        <Avatar name={name} />
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-[0.84375rem] font-[550] text-fg">{name}</span>
          <span className="flex items-center gap-1 text-[0.71875rem] text-muted">
            <span className={`size-1.5 shrink-0 rounded-full ${dot}`} />
            <span className="truncate">{line}</span>
          </span>
        </span>
      </button>
      {settingsBtn}
    </div>
  );
}
