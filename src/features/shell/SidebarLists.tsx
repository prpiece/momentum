import { useDndContext, useDraggable, useDroppable } from "@dnd-kit/core";
import { ArrowDown, ArrowUp, Archive, ArchiveRestore, ChevronRight, Eye, EyeOff, FolderPlus, ListPlus, MoreHorizontal, Pencil, Pin, PinOff, Plus, Settings2, Share2, Trash2, UserCheck } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Collapse } from "../../components/ui/Collapse";
import { canAddChild, canNest, childFolders } from "../../domain/folders";
import { SHARED_TASKS_LABEL, SHARED_TASKS_MODES, type Folder, type SharedTasksMode, type TaskList } from "../../domain/types";
import { vocab } from "../../domain/weekFill";
import { justDragged, onDrop, type DragData, type DropData } from "../../lib/dnd";
import { withStructureUndo, withUndo } from "../../stores/undo";
import { addFolder, canEdit, moveFolder, moveTasks, removeFolder, removeList, updateFolder, updateList, useData } from "../../stores/data";
import { currentScope } from "../../stores/members";
import { useSettings } from "../../stores/settings";
import { confirm, go, openContextMenu, openMenuAt, useUi, type MenuEntry } from "../../stores/ui";
import { ListDialog, ListDialogButton } from "../tasks/ListDialog";
import type { useCounts } from "../tasks/selectors";
import { confirmShareMove } from "../friends/moveGuard";
import { openShare } from "../friends/friendsUi";
import { SharedMark } from "../friends/SharedMark";
import { useChat } from "../together/chat";
import { dropListOn, listSiblings, moveListToFolder, stepFolder, stepList } from "./sidebarMoves";
import { dragged, iconBtn, InlineName, listIcon, NavItem, SectionHeader } from "./SidebarParts";

onDrop("list", (drag, drop) => {
  if (drag.type === "listrow") return void dropListOn(drag.id, drop.listId);
  if (drag.type !== "task") return;
  if (!canEdit(drop.listId)) return;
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

type Open = { lists: boolean; archived: boolean };

function ListChatBadge({ listId }: { listId: string }) {
  const info = useChat((s) => s.unread[listId]);
  if (!info || info.count <= 0) return null;
  const text = info.mentions > 0 ? (info.count > 1 ? `@${info.count}` : "@") : info.count > 99 ? "99+" : String(info.count);
  const label = info.mentions > 0 ? `${info.count} unread, ${info.mentions} mention${info.mentions === 1 ? "" : "s"}` : `${info.count} unread message${info.count === 1 ? "" : "s"}`;
  return (
    <span className="badge bg-accent text-accent-fg" aria-label={label} title={label}>
      {text}
    </span>
  );
}

/** The Lists section: folders, lists and the archive. */
const MODE_ICON: Record<SharedTasksMode, ReactNode> = { assigned: <UserCheck size={14} />, all: <Eye size={14} />, none: <EyeOff size={14} /> };

/** For a list someone else shared with me: which of its tasks reach my own views (D411). Picking the default clears the override. */
function sharedTasksEntry(listId: string): MenuEntry[] {
  const mode = currentScope().foreign.get(listId);
  if (!mode) return [];
  const { settings, update } = useSettings.getState();
  const pick = (m: SharedTasksMode) => {
    const lists = Object.fromEntries(Object.entries(settings.sharedTasks.lists).filter(([id]) => id !== listId));
    update({ sharedTasks: { ...settings.sharedTasks, lists: m === settings.sharedTasks.mode ? lists : { ...lists, [listId]: m } } });
  };
  return [{ label: "In my views", choices: SHARED_TASKS_MODES.map((m) => ({ title: SHARED_TASKS_LABEL[m], icon: MODE_ICON[m], run: () => pick(m), active: m === mode })) }];
}

export function ListsSection({ counts }: { counts: ReturnType<typeof useCounts> }) {
  const lists = useData((s) => s.lists);
  const folders = useData((s) => s.folders);
  const words = vocab(useSettings((s) => s.settings.weekFill));
  const custom = useSettings((s) => s.settings.listsLabel);
  const heading = custom || words.lists;
  const [renamingHeading, setRenamingHeading] = useState(false);
  const [openSec, setOpenSec] = useState<Open>({ lists: true, archived: false });
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  /** Where the inline new-folder input shows: "" is the top level, an id is under that folder. */
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [editList, setEditList] = useState<TaskList | null>(null);

  const userLists = Object.values(lists)
    .filter((l) => l.id !== "inbox")
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.sortOrder - b.sortOrder);
  const activeLists = userLists.filter((l) => !l.archived);
  const archived = userLists.filter((l) => l.archived);
  const folderKids = (parentId: string | null) => childFolders(folders, parentId).sort((a, b) => a.sortOrder - b.sortOrder);
  const topFolders = folderKids(null);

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
      count={counts.lists[l.id]}
      drop={l.archived ? undefined : { type: "list", listId: l.id }}
      indent={indent}
      dragList={l.archived ? undefined : l.id}
      badge={
        <>
          <SharedMark kind="list" id={l.id} />
          <ListChatBadge listId={l.id} />
        </>
      }
      menu={() => [
        { label: "List settings…", icon: <Settings2 size={14} />, run: () => setEditList(l) },
        { label: "Share…", icon: <Share2 size={14} />, run: () => openShare("list", l.id) },
        { label: l.pinned ? "Unpin" : "Pin to top", icon: l.pinned ? <PinOff size={14} /> : <Pin size={14} />, run: () => updateList(l.id, { pinned: !l.pinned }) },
        { label: l.archived ? "Unarchive" : "Archive", icon: l.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />, run: () => updateList(l.id, { archived: !l.archived }) },
        ...listMoveEntries(l),
        ...sharedTasksEntry(l.id),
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
    <>
          <SectionHeader
            tour="lists"
            label={heading}
            open={openSec.lists}
            onToggle={() => setOpenSec({ ...openSec, lists: !openSec.lists })}
            actions={
              <>
                <button type="button" aria-label={`Rename “${heading}”`} title="Rename this heading" onClick={() => setRenamingHeading(true)} className={iconBtn}>
                  <Pencil size={14} />
                </button>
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
              {renamingHeading && (
                <li>
                  <InlineName initial={heading} onDone={(v) => (v !== null && useSettings.getState().update({ listsLabel: v === words.lists ? "" : v }), setRenamingHeading(false))} />
                </li>
              )}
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
      {editList && <ListDialog list={editList} onClose={() => setEditList(null)} />}
    </>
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
        className="nav-item w-full font-medium text-fg-2 group-hover/nav:pr-14 group-focus-within/nav:pr-14 [@media(hover:none)]:pr-14"
      >
        <span className="ni-icon">
          <ChevronRight size={14} className={`size-3.5 text-muted transition-transform duration-[var(--dur)] ${folder.collapsed ? "" : "rotate-90"}`} />
        </span>
        <span className="ni-label">{folder.name}</span>
        {/* Shared mark and count give way to the hover actions, so nothing overlaps (UI folder row). */}
        <span className="flex items-center gap-1.5 group-focus-within/nav:opacity-0 group-hover/nav:opacity-0 [@media(hover:none)]:hidden"><SharedMark kind="folder" id={folder.id} /></span>
        {count > 0 && <span key={count} className="ni-n anim-count group-focus-within/nav:opacity-0 group-hover/nav:opacity-0 [@media(hover:none)]:hidden">{count}</span>}
      </button>
      <div className="pointer-events-none absolute right-1 top-1/2 flex -translate-y-1/2 items-center opacity-0 focus-within:pointer-events-auto focus-within:opacity-100 group-hover/nav:pointer-events-auto group-hover/nav:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">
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