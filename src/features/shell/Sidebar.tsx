import { keyLabel } from "../../lib/platform";
import { useDndContext, useDraggable, useDroppable } from "@dnd-kit/core";
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  FolderPlus,
  LayoutGrid,
  ListPlus,
  ListFilter,
  type LucideIcon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  SlidersHorizontal,
  Archive,
  ArchiveRestore,
  Share2,
  Trash2,
} from "lucide-react";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { Tip } from "../../components/ui/Tip";
import { Logo } from "../../components/Logo";
import { Collapse } from "../../components/ui/Collapse";
import { addDaysLocal, moveToDate, todayLocal } from "../../domain/dates";
import { isViewId } from "../../domain/settings";
import { vocab } from "../../domain/weekFill";
import { accountName } from "../../lib/sync/account";
import { useSync } from "../../lib/sync/engine";
import { scheduleForKey } from "../../domain/recurrence";
import type { Folder, SavedFilter, SmartListId, TaskList } from "../../domain/types";
import { canAddChild, canNest, childFolders } from "../../domain/folders";
import { justDragged, onDrop, type DragData, type DropData } from "../../lib/dnd";
import { withStructureUndo, withUndo } from "../../stores/undo";
import { addFolder, moveFolder, moveTasks, removeFolder, removeList, updateFolder, updateList, updateTask, useData } from "../../stores/data";
import { openSettingsPage, useSettings } from "../../stores/settings";
import { confirm, go, openContextMenu, openMenuAt, setPalette, useUi, type MenuEntry } from "../../stores/ui";
import { FocusBadge } from "../focus/FocusView";
import { editTask } from "../tasks/actions";
import { focusQuickAdd } from "../tasks/QuickAdd";
import { ListDialog, ListDialogButton } from "../tasks/ListDialog";
import { useCounts } from "../tasks/selectors";
import { RequestBadge } from "../friends/RequestBadge";
import { confirmShareMove } from "../friends/moveGuard";
import { openShare } from "../friends/friendsUi";
import { SharedMark } from "../friends/SharedMark";
import { MAIN_NAV, MORE_NAV } from "./nav";
import { dropListOn, listSiblings, moveListToFolder, stepFolder, stepList } from "./sidebarMoves";

type Side = "left" | "right";

const dragged = (id: string) => {
  const sel = useUi.getState().selection;
  return sel.includes(id) ? sel : [id];
};

onDrop("list", (drag, drop) => {
  if (drag.type === "listrow") return void dropListOn(drag.id, drop.listId, drop.rail);
  if (drag.type !== "task") return;
  const ids = dragged(drag.id);
  const name = useData.getState().lists[drop.listId]?.name ?? "list";
  void confirmShareMove("list", drop.listId, ids.length > 1 ? "these tasks" : "this task", useData.getState().tasks[ids[0]]?.listId).then(
    (ok) => ok && withUndo(`Moved ${ids.length > 1 ? `${ids.length} tasks` : "task"} to ${name}`, () => moveTasks(ids, drop.listId)),
  );
});

onDrop("folder", (drag, drop) => {
  if (drag.type === "listrow") return void moveListToFolder(drag.id, drop.id);
  if (drag.type !== "folder") return;
  const { id: folderId } = drag;
  if (drop.id) void confirmShareMove("folder", drop.id, "this folder").then((ok) => ok && moveFolder(folderId, drop.id));
  else moveFolder(folderId, drop.id);
});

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

function NavItem(props: {
  /** A view to open, or the key of an action row that brings its own onClick. */
  id: string;
  label: string;
  icon: ReactNode;
  collapsed: boolean;
  side: Side;
  count?: number;
  onClick?: () => void;
  /** A shortcut shown in the count slot, as quiet text (D210). */
  hint?: string;
  /** Live content in the count slot (e.g. the running focus timer). */
  badge?: ReactNode;
  drop?: DropData;
  indent?: boolean;
  menu?: () => MenuEntry[];
  /** A list id: the row can be dragged to reorder it or move it into a folder. */
  dragList?: string;
}) {
  const active = useUi((s) => s.view === props.id);
  const drop = useDroppable({ id: `nav:${props.id}`, data: props.drop, disabled: !props.drop });
  const drag = useDraggable({ id: `listrow:${props.id}`, data: { type: "listrow", id: props.dragList ?? "" } satisfies DragData, disabled: !props.dragList });
  const isOver = drop.isOver && !drag.isDragging;
  const t = drag.transform;
  return (
    <li
      ref={(n) => (drop.setNodeRef(n), drag.setNodeRef(n))}
      style={t ? { transform: `translate3d(${t.x}px, ${t.y}px, 0)`, position: "relative", zIndex: 20 } : undefined}
      className={`group/nav relative rounded-control ${drag.isDragging ? "bg-raised opacity-90 shadow-float ring-1 ring-accent" : ""}`}
    >
      {/* The rail names each icon in a tooltip (D208). */}
      <Tip label={props.label} side={props.side === "left" ? "right" : "left"} disabled={!props.collapsed}>
      <button
        type="button"
        {...(props.dragList ? { ...drag.listeners, onKeyDown: undefined } : {})} /* pointer drag only: the keyboard path is the menu's Move up/down */
        onClick={props.onClick ?? (() => !justDragged() && isViewId(props.id) && go(props.id))}
        onContextMenu={(e) => props.menu && openContextMenu(e, props.menu())}
        aria-current={active ? "page" : undefined}
        aria-label={props.collapsed ? props.label : undefined}
        className={`nav-item w-full ${props.indent ? "pl-6" : ""} ${isOver ? "is-drop" : ""} ${props.collapsed ? "is-rail" : ""}`}
      >
        <span className="ni-icon">{props.icon}</span>
        <span className="ni-label">{props.label}</span>
        {!props.collapsed && props.badge}
        {!props.collapsed && props.hint && <span className="ni-n">{props.hint}</span>}
        {!props.collapsed && props.count ? (
          <span key={props.count} className={`ni-n anim-count ${props.menu ? "group-hover/nav:opacity-0" : ""}`}>
            {props.count}
          </span>
        ) : null}
      </button>
      </Tip>
      {props.menu && !props.collapsed && (
        <button
          type="button"
          aria-label={`${props.label} options`}
          onClick={(e) => props.menu && openMenuAt(e.currentTarget, props.menu())}
          className={`${iconBtn} absolute right-1 top-1/2 -translate-y-1/2 opacity-0 focus:opacity-100 group-hover/nav:opacity-100`}
        >
          <MoreHorizontal size={15} />
        </button>
      )}
    </li>
  );
}

const icon = (I: LucideIcon) => <I size={16} strokeWidth={1.75} />;
/** Lists and courses show their colour as a small dot only (D385). */
const listIcon = (l: TaskList) => <span aria-hidden className="size-2 rounded-[3px]" style={{ background: l.color ?? "var(--control-border)" }} />;

function SectionHeader({ label, open, onToggle, actions, tour }: { label: string; open: boolean; onToggle: () => void; actions?: ReactNode; tour?: string }) {
  return (
    <div data-tour={tour} className="group/sec flex items-center pb-1.5 pl-2.5 pr-1 pt-[18px]">
      <button type="button" onClick={onToggle} aria-expanded={open} className="t-label flex flex-1 items-center gap-1 text-left hover:text-fg">
        {label}
        <ChevronRight size={11} className={`opacity-0 transition-transform duration-[var(--dur)] group-hover/sec:opacity-100 ${open ? "rotate-90" : ""}`} />
      </button>
      <div className="flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover/sec:opacity-100">{actions}</div>
    </div>
  );
}

function InlineName({ initial, onDone }: { initial: string; onDone: (v: string | null) => void }) {
  return (
    <input
      autoFocus
      defaultValue={initial}
      onBlur={(e) => onDone(e.target.value.trim() || null)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") onDone(null);
      }}
      className="input my-0.5"
    />
  );
}

const narrowQuery = window.matchMedia("(max-width: 959px)");

export function Sidebar() {
  const { sidebarCollapsed, sidebarSide: side } = useSettings((s) => s.settings);
  // Narrow windows get the icon rail, so the page and its toolbar keep their room (D203).
  const narrow = useSyncExternalStore(
    (cb) => (narrowQuery.addEventListener("change", cb), () => narrowQuery.removeEventListener("change", cb)),
    () => narrowQuery.matches,
  );
  const collapsed = sidebarCollapsed || narrow;
  const savedFilters = useSettings((s) => s.settings.savedFilters);
  const update = useSettings((s) => s.update);
  const lists = useData((s) => s.lists);
  const folders = useData((s) => s.folders);
  const counts = useCounts();
  const [openSec, setOpenSec] = useState({ lists: true, filters: true, archived: false, more: false });
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  /** Where the inline new-folder input shows: "" is the top level, an id is under that folder. */
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [editList, setEditList] = useState<TaskList | null>(null);
  const [editingFilter, setEditingFilter] = useState<{ id: string; field: "name" | "query" } | null>(null);

  const view = useUi((s) => s.view);
  const words = vocab(useSettings((s) => s.settings.weekFill));
  const moreItems = MORE_NAV;
  const moreOpen = openSec.more || moreItems.some((n) => n.id === view) || view.startsWith("filter:");

  const Toggle = side === "left" ? (collapsed ? PanelLeftOpen : PanelLeftClose) : collapsed ? PanelRightOpen : PanelRightClose;
  const userLists = Object.values(lists)
    .filter((l) => l.id !== "inbox")
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.sortOrder - b.sortOrder);
  const activeLists = userLists.filter((l) => !l.archived);
  const archived = userLists.filter((l) => l.archived);
  const folderKids = (parentId: string | null) => childFolders(folders, parentId).sort((a, b) => a.sortOrder - b.sortOrder);
  const topFolders = folderKids(null);
  const smartDrop: Partial<Record<string, DropData>> = {
    inbox: { type: "smart", id: "inbox" },
    today: { type: "smart", id: "today" },
    upcoming: { type: "smart", id: "upcoming" },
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
        collapsed={false}
        side={side}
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

  /** Keyboard path for what a drag does (D71): step through the siblings, or change folder. */
  const listMoveEntries = (l: TaskList): MenuEntry[] => {
    if (l.archived) return [];
    const sibs = listSiblings(l).sort((a, b) => a.sortOrder - b.sortOrder);
    const i = sibs.findIndex((x) => x.id === l.id);
    const home = l.folderId && folders[l.folderId] ? l.folderId : null;
    return [
      "sep",
      ...(i > 0 ? [{ label: "Move up", icon: <ArrowUp size={14} />, run: () => stepList(l, -1) }] : []),
      ...(i >= 0 && i < sibs.length - 1 ? [{ label: "Move down", icon: <ArrowDown size={14} />, run: () => stepList(l, 1) }] : []),
      ...(home ? [{ label: "Move out of folder", icon: <ChevronRight size={14} />, run: () => void moveListToFolder(l.id, null) }] : []),
      ...Object.values(folders)
        .filter((f) => f.id !== home)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((f): MenuEntry => ({ label: `Move into ${f.name}`, icon: <ChevronRight size={14} />, run: () => void moveListToFolder(l.id, f.id) })),
    ];
  };

  const listItem = (l: TaskList, indent = false) => (
    <NavItem
      key={l.id}
      id={`list:${l.id}`}
      label={l.name}
      icon={listIcon(l)}
      collapsed={collapsed}
      side={side}
      count={counts.lists[l.id]}
      drop={l.archived ? undefined : { type: "list", listId: l.id, rail: collapsed }}
      indent={indent}
      dragList={l.archived ? undefined : l.id}
      badge={<SharedMark kind="list" id={l.id} />}
      menu={() => [
        { label: "Edit list…", icon: <Pencil size={14} />, run: () => setEditList(l) },
        { label: "Share…", icon: <Share2 size={14} />, run: () => openShare("list", l.id) },
        { label: l.pinned ? "Unpin" : "Pin to top", icon: l.pinned ? <PinOff size={14} /> : <Pin size={14} />, run: () => updateList(l.id, { pinned: !l.pinned }) },
        { label: l.archived ? "Unarchive" : "Archive", icon: l.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />, run: () => updateList(l.id, { archived: !l.archived }) },
        ...listMoveEntries(l),
        "sep",
        {
          label: "Delete list",
          icon: <Trash2 size={14} />,
          danger: true,
          run: async () => {
            if (await confirm(`Delete “${l.name}”?`, "The list and all of its tasks are deleted. You can undo it right after.")) {
              if (useUi.getState().view === `list:${l.id}`) go("inbox");
              withStructureUndo(`Deleted “${l.name}”`, () => removeList(l.id));
            }
          },
        },
      ]}
    />
  );

  const folderCount = (f: Folder): number =>
    activeLists.filter((l) => l.folderId === f.id).reduce((n, l) => n + (counts.lists[l.id] ?? 0), 0) + folderKids(f.id).reduce((n, c) => n + folderCount(c), 0);
  const newFolderInput = (parentId: string | null) =>
    newFolder === (parentId ?? "") && (
      <InlineName initial="" onDone={(v) => (v && addFolder(v, parentId), setNewFolder(null))} />
    );

  const folderBlock = (f: Folder) => {
    const inside = activeLists.filter((l) => l.folderId === f.id);
    return (
      <li key={f.id}>
        {renamingFolder === f.id ? (
          <InlineName initial={f.name} onDone={(v) => (v && updateFolder(f.id, { name: v }), setRenamingFolder(null))} />
        ) : (
          <FolderRow
            folder={f}
            count={folderCount(f)}
            onRename={() => setRenamingFolder(f.id)}
            onAddSub={() => (updateFolder(f.id, { collapsed: false }), setNewFolder(f.id))}
          />
        )}
        <Collapse open={!f.collapsed}>
          <ul className="ml-3 space-y-px">
            {newFolderInput(f.id)}
            {folderKids(f.id).map(folderBlock)}
            {inside.map((l) => listItem(l, true))}
          </ul>
        </Collapse>
      </li>
    );
  };

  return (
    <aside aria-label="Sidebar" className={`shell-bg flex shrink-0 flex-col pb-3 pt-4 transition-[width] duration-[var(--dur)] ease-[var(--ease-out)] ${collapsed ? "w-14 px-2" : "w-[var(--sidebar)] px-3"}`}>
      {/* The mark, the wordmark and New task; the collapse toggle shows on hover ([ also toggles it). */}
      <div data-tauri-drag-region className={`group/head flex select-none items-center ${collapsed ? "flex-col gap-2 pb-3" : "justify-between pb-3.5 pl-1.5 pr-0.5"}`}>
        <div className="pointer-events-none flex items-center gap-2.5">
          <Logo size={24} />
          {!collapsed && <span className="text-[0.9375rem] font-[650] tracking-[-0.01em] text-fg">Momentum</span>}
        </div>
        <div className={`flex items-center ${collapsed ? "flex-col" : ""}`}>
          {!narrow && (
            <Tip label={`${collapsed ? "Expand" : "Collapse"} sidebar (${keyLabel("[")})`} side={side === "left" ? "right" : "left"}>
              <button type="button" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => update({ sidebarCollapsed: !collapsed })} className={`${iconBtn} size-7 ${collapsed ? "" : "opacity-0 focus:opacity-100 group-hover/head:opacity-100"}`}>
                <Toggle size={15} strokeWidth={1.75} />
              </button>
            </Tip>
          )}
          <Tip label={`New task (${keyLabel("N")})`} side={side === "left" ? "right" : "left"}>
            <button type="button" aria-label="New task" onClick={focusQuickAdd} className={`${iconBtn} size-7`}>
              <Plus size={16} strokeWidth={1.75} />
            </button>
          </Tip>
        </div>
      </div>
      <div data-tour="search" className="mb-3.5">
        {collapsed ? (
          <ul>
            <NavItem id="search" label="Search" icon={icon(Search)} collapsed side={side} onClick={() => setPalette(true)} />
          </ul>
        ) : (
          <button type="button" onClick={() => setPalette(true)} className="flex h-8 w-full items-center gap-2 rounded-[9px] border border-border bg-surface px-2.5 text-[0.84375rem] text-fg-2 hover:border-border-strong">
            <Search size={15} strokeWidth={1.75} className="text-muted" />
            <span className="flex-1 text-left">Search</span>
            <span className="kbd">{keyLabel("Ctrl K")}</span>
          </button>
        )}
      </div>

      <nav aria-label="Views and lists" className="-mx-3 flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-3">
        <ul data-tour="nav" className="space-y-0.5">
          {MAIN_NAV.map((n) => (
            <NavItem key={n.id} id={n.id} label={n.label} icon={icon(n.icon)} collapsed={collapsed} side={side} count={n.id === "calendar" ? undefined : counts.smart[n.id as SmartListId] || undefined} drop={smartDrop[n.id]} />
          ))}
        </ul>

        {/* The rail shows each list as its dot (tooltip, click, and drop target), folders flattened (UI-14). */}
        {collapsed && activeLists.length > 0 && (
          <ul className="mt-3 space-y-0.5 border-t border-border pt-3" aria-label={words.lists}>
            {activeLists.map((l) => listItem(l))}
          </ul>
        )}

        {!collapsed && (
          <>
            <SectionHeader
              tour="lists"
              label={words.lists}
              open={openSec.lists}
              onToggle={() => setOpenSec({ ...openSec, lists: !openSec.lists })}
              actions={
                <>
                  <button type="button" aria-label="New folder" title="New folder" onClick={() => setNewFolder("")} className={iconBtn}>
                    <FolderPlus size={14} />
                  </button>
                  <ListDialogButton className="size-6">
                    <Plus size={14} />
                  </ListDialogButton>
                </>
              }
            />
            <Collapse open={openSec.lists}>
              <ul className="space-y-0.5">
                {newFolderInput(null)}
                {topFolders.map(folderBlock)}
                <TopLevelDrop />
                {activeLists.filter((l) => !l.folderId || !folders[l.folderId]).map((l) => listItem(l))}
                {!activeLists.length && !topFolders.length && <li className="px-2.5 py-1 text-xs text-muted">Nothing here yet. Use + to add one.</li>}
                {archived.length > 0 && (
                  <li>
                    <button type="button" onClick={() => setOpenSec({ ...openSec, archived: !openSec.archived })} className="flex h-8 w-full items-center gap-2 px-2.5 text-xs text-muted hover:text-fg">
                      <ChevronRight size={12} className={`transition-transform duration-[var(--dur)] ${openSec.archived ? "rotate-90" : ""}`} /> Archived · {archived.length}
                    </button>
                    <Collapse open={openSec.archived}>
                      <ul className="space-y-0.5 opacity-70">{archived.map((l) => listItem(l, true))}</ul>
                    </Collapse>
                  </li>
                )}
              </ul>
            </Collapse>
          </>
        )}

        <div className="min-h-4 flex-1" />

        {/* More (D385): habits and the social views first, then everything else that is one level back. The view you're in keeps it open. */}
        <ul className="space-y-0.5">
          {collapsed ? (
            moreItems.map((n) => <NavItem key={n.id} id={n.id} label={n.label} icon={icon(n.icon)} collapsed side={side} />)
          ) : (
            <li>
              <button type="button" onClick={() => setOpenSec({ ...openSec, more: !openSec.more })} aria-expanded={moreOpen} className="nav-item w-full">
                <span className="ni-icon">{icon(LayoutGrid)}</span>
                <span className="ni-label">More</span>
                <ChevronRight size={14} className={`text-muted transition-transform duration-[var(--dur)] ${moreOpen ? "rotate-90" : ""}`} />
              </button>
              <Collapse open={moreOpen}>
                <ul className="space-y-0.5 pt-0.5">
                  {moreItems.map((n) => (
                    <NavItem key={n.id} id={n.id} label={n.label} icon={icon(n.icon)} collapsed={false} side={side} count={counts.smart[n.id as SmartListId] || undefined} badge={n.id === "focus" ? <FocusBadge /> : n.id === "friends" ? <RequestBadge /> : undefined} />
                  ))}
                  {savedFilters.map(filterItem)}
                </ul>
              </Collapse>
            </li>
          )}
        </ul>
      </nav>

      <AccountRow collapsed={collapsed} side={side} />
      {editList && <ListDialog list={editList} onClose={() => setEditList(null)} />}
    </aside>
  );
}

/** The account and sync row at the bottom (D385): who is signed in, whether it synced, and Settings. */
function AccountRow({ collapsed, side }: { collapsed: boolean; side: Side }) {
  const account = useSync((s) => s.account);
  const status = useSync((s) => s.status);
  const pending = useSync((s) => s.health.pending);
  // `account` is the account id: show the person's name instead (display name, @handle or email).
  const [known, setKnown] = useState<string | null>(null);
  useEffect(() => {
    setKnown(null);
    if (account) void accountName(account, setKnown);
  }, [account]);
  const name = account ? (known ?? "Signed in") : "Not signed in";
  const words = name.replace(/^@/, "").split(/[\s._-]+/).filter(Boolean);
  const initials = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "M").slice(0, 2)).toUpperCase();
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
      <button type="button" data-tour="settings" aria-label="Settings" onClick={() => go("settings")} aria-current={useUi.getState().view === "settings" ? "page" : undefined} className={`${iconBtn} size-7`}>
        <SlidersHorizontal size={16} strokeWidth={1.75} />
      </button>
    </Tip>
  );
  if (collapsed) return <div className="mt-2 flex flex-col items-center gap-1 border-t border-border pt-2.5">{settingsBtn}</div>;
  return (
    <div className="mt-2 flex items-center gap-2.5 border-t border-border px-2 pt-2.5">
      <button type="button" onClick={openAccount} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-control text-left">
        <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-fg text-[0.71875rem] font-semibold text-surface">{initials}</span>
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

/** Only while a folder is dragged: dropping here moves it to the top level. */
function TopLevelDrop() {
  const type = useDndContext().active?.data.current?.type;
  const dragging = type === "folder" || type === "listrow";
  const { setNodeRef, isOver } = useDroppable({ id: "folder-drop:top", data: { type: "folder", id: null } satisfies DropData, disabled: !dragging });
  if (!dragging) return null;
  return (
    <li ref={setNodeRef} className={`mx-1 rounded-control border border-dashed px-3 py-1.5 text-xs ${isOver ? "border-accent bg-accent-soft text-fg" : "border-border text-muted"}`}>
      Move to top level
    </li>
  );
}

const iconBtn = "btn btn-ghost icon-btn size-6 text-muted";

function FolderRow({ folder, count, onRename, onAddSub }: { folder: Folder; count: number; onRename: () => void; onAddSub: () => void }) {
  const sibs = Object.values(useData((s) => s.folders))
    .filter((f) => f.parentId === folder.parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const at = sibs.findIndex((f) => f.id === folder.id);
  const [newList, setNewList] = useState(false);
  const folders = useData((s) => s.folders);
  const canSub = canAddChild(folders, folder.id);
  const drag = useDraggable({ id: `folder:${folder.id}`, data: { type: "folder", id: folder.id } satisfies DragData });
  const drop = useDroppable({ id: `folder-drop:${folder.id}`, data: { type: "folder", id: folder.id } satisfies DropData });
  const dragId = useDndContext().active?.data.current;
  const target = drop.isOver && typeof dragId === "object" && (dragId?.type === "listrow" || (dragId?.type === "folder" && canNest(folders, dragId.id, folder.id) && dragId.id !== folder.id));
  const items = (): MenuEntry[] => [
    { label: "New list in folder…", icon: <Plus size={14} />, run: () => setNewList(true) },
    ...(canSub ? [{ label: "New subfolder…", icon: <FolderPlus size={14} />, run: onAddSub }] : []),
    { label: "Rename", icon: <Pencil size={14} />, run: onRename },
    { label: "Share…", icon: <Share2 size={14} />, run: () => openShare("folder", folder.id) },
    ...(at > 0 ? [{ label: "Move up", icon: <ArrowUp size={14} />, run: () => stepFolder(folder.id, -1) }] : []),
    ...(at >= 0 && at < sibs.length - 1 ? [{ label: "Move down", icon: <ArrowDown size={14} />, run: () => stepFolder(folder.id, 1) }] : []),
    ...(folder.parentId ? [{ label: "Move to top level", icon: <ChevronRight size={14} />, run: () => void moveFolder(folder.id, null) }] : []),
    // Keyboard path for nesting (D71): the same targets a drag accepts.
    ...Object.values(folders)
      .filter((f) => f.id !== folder.parentId && canNest(folders, folder.id, f.id))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((f) => ({ label: `Move into ${f.name}`, icon: <ChevronRight size={14} />, run: () => void confirmShareMove("folder", f.id, "this folder").then((ok) => ok && moveFolder(folder.id, f.id)) })),
    "sep",
    {
      label: "Delete folder",
      icon: <Trash2 size={14} />,
      danger: true,
      run: async () => {
        if (await confirm(`Delete folder “${folder.name}”?`, "Its lists and subfolders move up one level; no tasks are deleted.")) withStructureUndo(`Deleted folder “${folder.name}”`, () => removeFolder(folder.id));
      },
    },
  ];
  const t = drag.transform;
  return (
    <div
      ref={(n) => (drag.setNodeRef(n), drop.setNodeRef(n))}
      style={t ? { transform: `translate3d(${t.x}px, ${t.y}px, 0)`, position: "relative", zIndex: 20 } : undefined}
      className={`group/nav relative rounded-control ${target ? "bg-accent-soft ring-2 ring-accent-text" : ""} ${drag.isDragging ? "bg-raised opacity-90 shadow-float ring-1 ring-accent" : ""}`}
    >
      <button
        type="button"
        {...drag.listeners}
        onKeyDown={undefined} /* pointer drag only: Enter/Space must keep toggling the folder */
        onClick={() => !justDragged() && updateFolder(folder.id, { collapsed: !folder.collapsed })}
        onContextMenu={(e) => openContextMenu(e, items())}
        aria-expanded={!folder.collapsed}
        className="nav-item w-full font-medium text-fg-2 group-hover/nav:pr-14 group-focus-within/nav:pr-14"
      >
        <span className="ni-icon">
          <ChevronRight size={14} className={`size-3.5 text-muted transition-transform duration-[var(--dur)] ${folder.collapsed ? "" : "rotate-90"}`} />
        </span>
        <span className="ni-label">{folder.name}</span>
        {/* Shared mark and count give way to the hover actions, so nothing overlaps (UI folder row). */}
        <span className="flex items-center gap-1.5 group-focus-within/nav:opacity-0 group-hover/nav:opacity-0"><SharedMark kind="folder" id={folder.id} /></span>
        {count > 0 && <span key={count} className="ni-n anim-count group-focus-within/nav:opacity-0 group-hover/nav:opacity-0">{count}</span>}
      </button>
      <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center opacity-0 focus-within:opacity-100 group-hover/nav:opacity-100">
        <button type="button" aria-label={`New list in ${folder.name}`} title="New list" onClick={() => setNewList(true)} className={iconBtn}>
          <ListPlus size={14} />
        </button>
        <button type="button" aria-label={`${folder.name} options`} onClick={(e) => openMenuAt(e.currentTarget, items())} className={iconBtn}>
          <MoreHorizontal size={15} />
        </button>
      </div>
      {newList && <ListDialog folderId={folder.id} onClose={() => setNewList(false)} />}
    </div>
  );
}
