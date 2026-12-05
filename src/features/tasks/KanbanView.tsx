import { useDndContext, useDraggable, useDroppable } from "@dnd-kit/core";
import { horizontalListSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CalendarDays, Clock, MoreHorizontal, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { MenuItem, Popover, useMenu } from "../../components/ui/Popover";
import { TaskCheckbox } from "../../components/ui/TaskCheckbox";
import { rowStatus, type RowStatus } from "../../domain/courseStats";
import { formatMinutes, relativeDayLabel, todayLocal } from "../../domain/dates";
import { dayOf, isOverdue, sortVMs, topLevelIn, type TaskVM } from "../../domain/taskViews";
import type { Section, TaskList } from "../../domain/types";
import { justDragged, onDrop, rowKeys } from "../../lib/dnd";
import { usePlan } from "../../stores/plan";
import { useSocial } from "../../stores/social";
import { confirmShareMove } from "../friends/moveGuard";
import { insertionIndex, placeAt } from "./kanbanDrop";
import { addSection, canEdit, mayEdit, moveSection, moveTasks, removeSection, updateSection, updateTask, useData } from "../../stores/data";
import { withStructureUndo, withUndo } from "../../stores/undo";
import { confirm, openContextMenu, openTask, useUi } from "../../stores/ui";
import { toggleDone } from "./actions";
import { addField, InlineAdd } from "./InlineAdd";
import { taskMenu } from "./taskMenu";

onDrop("kanban-column", (drag, drop, e) => {
  if (drag.type !== "task") return;
  if (!canEdit(drop.listId)) return;
  const sel = useUi.getState().selection;
  const picked = sel.includes(drag.id) ? sel : [drag.id];
  const tasks = useData.getState().tasks;
  // A subtask whose parent is also picked travels with it.
  const ids = picked.filter((id) => {
    for (let p = tasks[id]?.parentId, n = 0; p && n < 50; p = tasks[p]?.parentId, n++) if (picked.includes(p)) return false;
    return true;
  });
  // Where it lands among the column's cards: by the dragged card's centre against theirs.
  const col = document.querySelector(`[data-kanban-col="${drop.listId}:${drop.sectionId ?? "none"}"]`);
  const r = e.active.rect.current.translated;
  const others = [...(col?.querySelectorAll<HTMLElement>("[data-card-id]") ?? [])].filter((el) => !ids.includes(el.dataset.cardId ?? ""));
  const index = r ? insertionIndex(others.map((el) => el.getBoundingClientRect().top + el.offsetHeight / 2), r.top + r.height / 2) : others.length;
  const items = others.flatMap((el) => (tasks[el.dataset.cardId ?? ""] ? [tasks[el.dataset.cardId ?? ""]] : []));
  const orders = placeAt(items, ids, index);
    void confirmShareMove("list", drop.listId, ids.length > 1 ? "these tasks" : "this task", tasks[ids[0]]?.listId).then((ok) => {
    if (!ok) return;
    withUndo(ids.length === 1 ? "Moved task" : `Moved ${ids.length} tasks`, () => {
      moveTasks(ids, drop.listId, drop.sectionId);
      for (const [id, sortOrder] of orders) updateTask(id, { sortOrder });
    });
  });
});

onDrop("column", (drag, drop) => {
  if (drag.type !== "column" || drag.id === drop.id) return;
  const siblings = Object.values(useData.getState().sections).filter((x) => x.listId === drop.listId).sort((a, b) => a.sortOrder - b.sortOrder);
  const to = siblings.findIndex((x) => x.id === drop.id);
  if (to >= 0) moveSection(drag.id, to);
});

/** Board of the list's sections; the first column holds tasks without a section. */
export function KanbanView({ list, vms }: { list: TaskList; vms: TaskVM[] }) {
  useSocial((s) => s.shares);
  const editable = canEdit(list.id);
  const allSections = useData((s) => s.sections);
  const sections = useMemo(
    () => Object.values(allSections).filter((x) => x.listId === list.id).sort((a, b) => a.sortOrder - b.sortOrder),
    [allSections, list.id],
  );
  const roots = sortVMs(topLevelIn(vms.filter((v) => v.task.status === "open")), "manual");
  const tasks = useData((s) => s.tasks);
  const blocks = usePlan((s) => s.blocks);
  const statuses = useMemo(() => {
    const plan = Object.values(blocks);
    const now = new Date();
    return Object.fromEntries(vms.map((v) => [v.task.id, rowStatus(v.task, tasks, plan, now)]));
  }, [vms, tasks, blocks]);
  const [adding, setAdding] = useState(false);
  const unsectioned = roots.filter((v) => !v.task.sectionId || !sections.some((s) => s.id === v.task.sectionId));
  // Only when it holds tasks, or there are no sections to add to (D88). Never conjured by a drag.
  const showUnsectioned = unsectioned.length > 0 || sections.length === 0;
  const columns: { section: Section | null; items: TaskVM[] }[] = [
    ...(showUnsectioned ? [{ section: null, items: unsectioned }] : []),
    ...sections.map((section) => ({ section, items: roots.filter((v) => v.task.sectionId === section.id) })),
  ];

  return (
    <div className="flex min-h-0 flex-1 items-start gap-3.5 overflow-x-auto px-[var(--gutter)] pb-6">
      <SortableContext items={sections.map((s) => `col:${s.id}`)} strategy={horizontalListSortingStrategy}>
        {columns.map((c) => (
          <Column key={c.section?.id ?? "none"} list={list} section={c.section} items={c.items} statuses={statuses} index={c.section ? sections.indexOf(c.section) : -1} count={sections.length} editable={editable} />
        ))}
      </SortableContext>
      {editable && (
      <div className="w-40 shrink-0">
        {adding ? (
          <input
            autoFocus
            placeholder="Section name"
            className="input"
            onBlur={() => setAdding(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && e.currentTarget.value.trim()) {
                if (mayEdit(list.id)) addSection(list.id, e.currentTarget.value.trim());
                setAdding(false);
              }
              if (e.key === "Escape") setAdding(false);
            }}
          />
        ) : (
          <button type="button" onClick={() => setAdding(true)} className="btn btn-ghost w-full justify-start">
            <Plus size={16} strokeWidth={1.75} /> Add section
          </button>
        )}
      </div>
      )}
    </div>
  );
}

function Column({ list, section, items, statuses, index, count, editable }: { list: TaskList; section: Section | null; items: TaskVM[]; statuses: Record<string, RowStatus>; index: number; count: number; editable: boolean }) {
  const dragType = useDndContext().active?.data.current?.type;
  // Task drops and column reorder use separate droppables on the same node, enabled one at a time.
  const drop = useDroppable({
    id: `kanban:${list.id}:${section?.id ?? "none"}`,
    data: { type: "kanban-column", listId: list.id, sectionId: section?.id ?? null },
    disabled: !editable || dragType === "column",
  });
  const sort = useSortable({
    id: `col:${section?.id ?? "none"}`,
    data: { type: "column", id: section?.id ?? "", listId: list.id },
    disabled: !editable || !section || dragType === "task",
  });
  const { isOver } = drop;
  const setNodeRef = (el: HTMLElement | null) => (drop.setNodeRef(el), sort.setNodeRef(el));
  const menu = useMenu();
  const [renaming, setRenaming] = useState(false);

  return (
    <section
      ref={setNodeRef}
      style={{ transform: sort.transform ? `translate3d(${sort.transform.x}px, 0, 0)` : undefined, transition: sort.transition }}
      aria-label={section?.name ?? "Unsectioned"}
      data-kanban-col={`${list.id}:${section?.id ?? "none"}`}
      className={`flex max-h-full w-[280px] shrink-0 flex-col rounded-card border px-2 pb-2 ${
        sort.isDragging ? "z-10 bg-raised opacity-90 shadow-float ring-1 ring-accent " : ""
      }${
        isOver ? "border-accent-text bg-accent-soft" : "border-border bg-surface-2"
      }`}
    >
      <header
        ref={editable && section ? sort.setActivatorNodeRef : undefined}
        {...(editable && section && !renaming ? { ...sort.attributes, ...sort.listeners } : {})}
        className={`flex h-10 shrink-0 items-center gap-2 px-1 ${editable && section ? "cursor-grab" : ""}`}
      >
        {renaming && section ? (
          <input
            autoFocus
            defaultValue={section.name}
            className="input h-7 min-w-0 flex-1"
            onBlur={(e) => {
              if (e.target.value.trim()) updateSection(section.id, { name: e.target.value.trim() });
              setRenaming(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
              if (e.key === "Escape") setRenaming(false);
            }}
          />
        ) : (
          <h3 className="min-w-0 truncate text-[length:var(--fs-sm)] font-semibold">{section?.name ?? "Unsectioned"}</h3>
        )}
        <span className="mr-auto text-[length:var(--fs-sm)] tabular-nums text-muted">{items.length}</span>
        {editable && section && (
          <button ref={menu.anchor} type="button" aria-label="Section options" onClick={menu.toggle} className="btn btn-ghost btn-sm icon-btn text-muted">
            <MoreHorizontal size={16} strokeWidth={1.75} />
          </button>
        )}
        {menu.open && section && (
          <Popover anchor={menu.anchor} onClose={menu.close} align="end">
            <MenuItem onSelect={() => (menu.close(), setRenaming(true))}>Rename</MenuItem>
            <MenuItem disabled={index <= 0} onSelect={() => (menu.close(), moveSection(section.id, index - 1))}>Move left</MenuItem>
            <MenuItem disabled={index >= count - 1} onSelect={() => (menu.close(), moveSection(section.id, index + 1))}>Move right</MenuItem>
            <MenuItem
              danger
              onSelect={async () => {
                menu.close();
                if (await confirm(`Delete section “${section.name}”?`, "Its tasks move to “Unsectioned”.")) withStructureUndo(`Deleted section “${section.name}”`, () => removeSection(section.id));
              }}
            >
              Delete section
            </MenuItem>
          </Popover>
        )}
      </header>
      <div className="flex min-h-16 flex-1 flex-col gap-2 overflow-y-auto">
        {items.map((vm) => (
          <Card key={vm.task.id} vm={vm} status={statuses[vm.task.id]} />
        ))}
      </div>
      {editable && (
        <InlineAdd
          defaults={{ listId: list.id, sectionId: section?.id ?? null }}
          position="bottom"
          placeholder="+ Add task"
          label={`Add task to ${section?.name ?? "Unsectioned"}`}
          className={`${addField} shrink-0`}
        />
      )}
    </section>
  );
}

/** A card (mock 09): kind chip and status on top, the title, then due, length and progress. Colour stays on the status only when behind. */
function Card({ vm, status }: { vm: TaskVM; status?: RowStatus }) {
  const t = vm.task;
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: `card:${t.id}`, data: { type: "task", id: t.id, key: vm.key } });
  const tagName = useData((s) => (t.tags[0] ? s.tags[t.tags[0]]?.name : undefined));
  const today = todayLocal();
  const kind = t.study.kind === "plan" ? (t.study.mode === "exam" ? "Exam" : "Assignment") : tagName;
  const due = t.deadline ?? dayOf(vm);
  const pct = status?.total ? Math.round((status.done / status.total) * 100) : 0;
  return (
    <div
      ref={setNodeRef}
      data-card-id={t.id}
      {...attributes}
      {...listeners}
      onClick={() => !justDragged() && openTask(t.id, vm.key)}
      onContextMenu={(e) => openContextMenu(e, taskMenu(t.id, vm.key))}
      onKeyDown={rowKeys(() => openTask(t.id, vm.key), listeners?.onKeyDown)}
      className={`flex cursor-grab flex-col gap-2.5 rounded-card border border-border bg-surface px-3.5 py-3 hover:border-border-strong ${isDragging ? "opacity-40" : ""}`}
    >
      <div className="flex min-h-5 items-center justify-between gap-2">
        {kind ? <span className="inline-flex h-5 items-center rounded-[6px] bg-surface-2 px-[7px] text-[length:var(--fs-xs)] font-semibold text-fg-2">{kind}</span> : <span />}
        {status && t.status === "open" && (
          <span className={`inline-flex items-center gap-[5px] text-[length:var(--fs-xs)] font-medium ${status.tone === "danger" ? "text-danger" : "text-fg-2"}`}>
            {status.tone !== "danger" && <span className="size-[5px] rounded-full bg-muted" />}
            {status.label}
          </span>
        )}
      </div>
      <div className="flex items-start gap-2.5">
        <span className="mt-px">
          <TaskCheckbox status={t.status} priority={t.priority} onToggle={() => toggleDone(t.id, vm.key)} label={`Complete ${t.title}`} size={16} />
        </span>
        <span className={`min-w-0 flex-1 break-words [overflow-wrap:anywhere] text-[length:var(--fs-base)] font-semibold ${t.status !== "open" ? "font-normal text-muted line-through" : ""}`}>{t.title}</span>
      </div>
      {(due || t.durationMin) && (
        <div className="flex gap-3.5 text-[length:var(--fs-xs)] text-fg-2">
          {due && (
            <span className={`inline-flex items-center gap-[5px] tabular-nums ${isOverdue(vm, today) ? "text-danger" : ""}`}>
              <CalendarDays size={13} strokeWidth={1.75} aria-hidden /> {relativeDayLabel(due, today)}
            </span>
          )}
          {t.durationMin ? (
            <span className="inline-flex items-center gap-[5px] tabular-nums">
              <Clock size={13} strokeWidth={1.75} aria-hidden /> {formatMinutes(t.durationMin)}
            </span>
          ) : null}
        </div>
      )}
      {status && status.total > 0 && (
        <div className="flex items-center gap-2">
          <span className="h-1 flex-1 overflow-hidden rounded-[2px] bg-surface-2">
            <span className="block h-1 bg-fg" style={{ width: `${pct}%` }} />
          </span>
          <span className="text-[length:var(--fs-xs)] tabular-nums text-fg-2">{status.done} of {status.total}</span>
        </div>
      )}
    </div>
  );
}
