import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronRight, MoreHorizontal, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import { nextBlock, planInputs } from "../../domain/autoPlan";
import { droppedSchedule } from "../../domain/calendar";
import { rowStatus } from "../../domain/courseStats";
import { freeMinutes, loadOf, suggestMove, type LoadItem } from "../../domain/dayLoad";
import { formatMinutes, fromLocalDate, moveToDate, todayLocal } from "../../domain/dates";
import { rangeBetween } from "../../domain/focus";
import { idsMoveBy, idsMoveNear } from "../../domain/order";
import { dayOf, flattenTree, groupBySection, groupVMs, sortVMs, topLevelIn, type TaskVM, type TreeRow } from "../../domain/taskViews";
import type { ViewId, ViewOptions } from "../../domain/types";
import { onDrop } from "../../lib/dnd";
import { addSection, canEdit, mayEdit, removeSection, reorderTask, updateSection, useData } from "../../stores/data";
import { MenuItem, Popover, useMenu } from "../../components/ui/Popover";
import { withStructureUndo } from "../../stores/undo";
import { usePlan } from "../../stores/plan";
import { applySchedule, currentSchedule } from "../../stores/schedule";
import { useSettings } from "../../stores/settings";
import { confirm, openTask, setSelection, toggleCollapsed, useUi } from "../../stores/ui";
import type { Derived } from "../../domain/taskViews";
import { addField, InlineAdd } from "./InlineAdd";
import { TaskRow, type RowClick } from "./TaskRow";
import { isDayView, setManualOrder, setViewOptions, viewOptionsOf } from "./viewOptions";
import type { TaskViewSpec } from "./viewSpec";

/** An Upcoming day's load line (v2, mock 03): "6h of work, 5h free", and how far over. */
type DayLoadLine = { text: string; over: string | null };
type TableCtx = NonNullable<Parameters<typeof TaskRow>[0]["table"]>;

type Row =
  | { kind: "header"; key: string; label: string; count: number; collapsible?: string; expanded?: boolean; sectionId?: string; date?: string; tableHead?: boolean; load?: DayLoadLine }
  | { kind: "fix"; key: string; text: string; button: string; run: () => void }
  | { kind: "task"; key: string; row: TreeRow; parent?: string; table?: TableCtx }
  | { kind: "add"; key: string; sectionId: string; label: string }
  | { kind: "newSection"; key: string; listId: string };

/** Views ordered by date (Today, Upcoming, any list sorted or grouped by date) move tasks between days instead of reordering (D253). */
const movesByDate = (o: ViewOptions) => o.groupBy === "date" || o.sortBy === "date";

/** What each mounted Today/Upcoming shows: the top-level open task ids of every group, in display order (D331). */
const dayGroups = new Map<string, string[][]>();

/** Moves a task within its group of a day view and saves the whole view's order; the view switches to Manual. */
function reorderInDay(view: string, id: string, step: (ids: string[]) => string[]) {
  const groups = dayGroups.get(view);
  if (!groups?.some((g) => g.includes(id))) return;
  setManualOrder(view as ViewId, groups.map((g) => (g.includes(id) ? step(g) : g)).flat());
  if (viewOptionsOf(view as ViewId, useSettings.getState().settings.viewOptions).sortBy !== "manual") setViewOptions(view as ViewId, { sortBy: "manual" });
}

/** Moves a task next to `targetId`, or by `delta` places, among its siblings in its list (a list's own Manual order is `sortOrder`). */
function reorderSiblings(id: string, targetId?: string, delta?: -1 | 1) {
  const tasks = useData.getState().tasks;
  const a = tasks[id];
  if (!a) return;
  const sibs = Object.values(tasks)
    .filter((t) => !t.deletedAt && t.listId === a.listId && t.parentId === a.parentId)
    .sort((x, y) => x.sortOrder - y.sortOrder)
    .map((t) => t.id);
  const to = targetId ? sibs.indexOf(targetId) : sibs.indexOf(id) + (delta ?? 0);
  if (to >= 0 && to < sibs.length) reorderTask(id, to, sibs);
}

// Dropping a task row onto another row in the same container reorders siblings, or in a date-ordered
// view moves the task to that row's day (keeping its time). Today and Upcoming reorder within a group
// (D331): always in Manual, and in the other sorts when the rows share a day.
onDrop("task", (drag, drop) => {
  if (drag.type !== "task" || drag.container !== drop.container || drag.id === drop.id) return;
  const opts = viewOptionsOf(drop.container as ViewId, useSettings.getState().settings.viewOptions);
  const group = isDayView(drop.container) ? dayGroups.get(drop.container)?.find((g) => g.includes(drag.id) && g.includes(drop.id)) : undefined;
  if (group && (opts.sortBy === "manual" || drop.date === drag.date)) return reorderInDay(drop.container, drag.id, (ids) => idsMoveNear(ids, drag.id, drop.id));
  if (movesByDate(opts)) {
    if (drop.date === undefined || drop.date === drag.date) return;
    const ref = { source: "task" as const, id: drag.id, key: drag.key };
    const current = currentSchedule(ref);
    void applySchedule(ref, drop.date ? droppedSchedule(current, drop.date, "keepTime", 0) : { kind: "none" });
    return;
  }
  const tasks = useData.getState().tasks;
  const a = tasks[drag.id];
  const b = tasks[drop.id];
  if (!a || !b || a.parentId !== b.parentId || a.listId !== b.listId) return;
  reorderSiblings(a.id, b.id);
});

/** `flush`: the parent already pads by the gutter (Today's column), so the list adds none of its own. */
export function TaskListView(props: { spec: TaskViewSpec; vms: TaskVM[]; derived: Derived; options: ViewOptions; flush?: boolean }) {
  const { spec, vms, derived, options } = props;
  const lists = useData((s) => s.lists);
  const tags = useData((s) => s.tags);
  const allSections = useData((s) => s.sections);
  const collapsed = useUi((s) => s.collapsed);
  const today = todayLocal();
  const saved = useSettings((s) => s.settings.manualOrder[spec.id]);
  const dayView = isDayView(spec.id);
  const reorderable = (!!spec.list || dayView) && options.sortBy === "manual" && options.groupBy === "none";
  const container = spec.id;
  const byDate = !reorderable && movesByDate(options);
  // A single list (Inbox too) in its plain order shows its sections (D362); an explicit group-by wins.
  const sectionList = spec.list && options.groupBy === "none" ? spec.list : null;
  const editable = !!sectionList && canEdit(sectionList.id);
  const sections = useMemo(() => (sectionList ? Object.values(allSections).filter((x) => x.listId === sectionList.id) : []), [allSections, sectionList]);
  // A course (any list but Inbox) in its plain order reads as tables of sections (v2, mock 08).
  const table = !!spec.list && spec.list.id !== "inbox" && options.groupBy === "none";
  const tasks = useData((s) => s.tasks);
  const events = useData((s) => s.events);
  const planBlocks = usePlan((s) => s.blocks);
  const allDay = useSettings((s) => s.settings.calendar.allDay);
  const hours = useSettings((s) => s.settings.autoPlan.workingHours);
  // Upcoming's day load: untimed work dated to a day against the planning hours the calendar leaves free.
  const load = useMemo(() => {
    if (spec.id !== "upcoming") return null;
    const busy = planInputs({ tasks: Object.values(tasks), events: Object.values(events), now: new Date().toISOString(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone, horizonDays: 10, allDay }).busy;
    const items: LoadItem[] = vms.flatMap((v) => {
      const d = v.task.status === "open" && v.schedule.kind === "day" && !v.task.recurrence ? dayOf(v) : null;
      return d && v.task.durationMin ? [{ id: v.task.id, date: d, minutes: v.task.durationMin, due: v.task.deadline }] : [];
    });
    return { items, freeOf: (d: string) => freeMinutes(d, hours, busy), working: (d: string) => (hours[fromLocalDate(d).getDay()] ?? []).length > 0 };
  }, [spec.id, tasks, events, allDay, hours, vms]);

  const { rows, groups } = useMemo(() => {
    // Every view nests a subtask under its parent when both are in it; otherwise the subtask
    // stands alone, labelled with its parent (D196).
    const inView = new Set(vms.map((v) => v.task.id));
    const isOpen = (v: TaskVM) => v.task.status === "open";
    const all = (id: string) => derived.childrenOf(id);
    const childrenOf = (id: string) => sortVMs(all(id).filter((k) => inView.has(k.task.id)), "manual");
    const collapsedSet = new Set(Object.keys(collapsed));
    const parentOf = (r: TreeRow) => (r.depth === 0 && r.vm.task.parentId ? derived.byId.get(r.vm.task.parentId)?.task.title : undefined);
    const out: Row[] = [];
    const groups: string[][] = [];
    const now = new Date();
    const planList = Object.values(planBlocks);
    const tableCtx = (v: TaskVM, last: boolean): TableCtx | undefined =>
      table ? { status: rowStatus(v.task, tasks, planList, now), sub: v.task.description.split("\n").find((l) => l.trim())?.replace(/^[#>*\-\s]+/, "").slice(0, 80) ?? "", last } : undefined;
    const openOnes = spec.splitCompleted ? vms.filter(isOpen) : vms;
    const roots = topLevelIn(openOnes);
    const sorted = sortVMs(roots, options.sortBy, saved);
    const grouped = sections.length
      ? groupBySection(sorted, sections)
      : groupVMs(sorted, options.groupBy, { today, lists: new Map(Object.entries(lists)), tags: new Map(Object.entries(tags)) });
    for (const g of grouped) {
      // Day groups (Today, each of the next seven days) take drops too (D253).
      const date = options.groupBy !== "date" ? undefined : g.key === "1" ? today : g.key.startsWith("2:") ? g.key.slice(2) : undefined;
      // Sections start expanded: a key in the map means collapsed.
      const section = g.key.startsWith("section:");
      const shown = !section || !collapsed[g.key];
      const loadLine = load && date ? dayLoadLine(date, load, g.items) : undefined;
      if (section) out.push({ kind: "header", key: `h:${g.key}`, label: g.label, count: g.items.length, collapsible: g.key, expanded: shown, tableHead: table && shown, sectionId: editable ? g.key.slice("section:".length) : undefined });
      else if (g.label) out.push({ kind: "header", key: `h:${g.key}`, label: g.label, count: g.items.length, date, load: loadLine?.line });
      else if (table && !sections.length) out.push({ kind: "header", key: "h:table", label: "", count: 0, tableHead: true });
      const ids: string[] = [];
      if (shown)
        {
          const flat = flattenTree(g.items, childrenOf, collapsedSet, all);
          flat.forEach((r, i) => {
            out.push({ kind: "task", key: `${g.key}:${r.vm.task.id}`, row: r, parent: parentOf(r), table: tableCtx(r.vm, i === flat.length - 1) });
            if (r.depth === 0) ids.push(r.vm.task.id);
          });
        }
      if (loadLine?.fix) out.push({ kind: "fix", key: `fix:${g.key}`, ...loadLine.fix });
      if (section && shown && editable) out.push({ kind: "add", key: `add:${g.key}`, sectionId: g.key.slice("section:".length), label: g.label });
      groups.push(ids);
    }
    if (sectionList && editable) out.push({ kind: "newSection", key: "new-section", listId: sectionList.id });
    if (spec.splitCompleted) {
      // Finished subtasks of an open parent in the view stay nested under it.
      const done = vms.filter((v) => !isOpen(v) && !(v.task.parentId && inView.has(v.task.parentId) && derived.byId.get(v.task.parentId)?.task.status === "open"));
      if (done.length) {
        const ck = `completed:${spec.id}`;
        // Completed starts collapsed; toggling records "expanded" in the same map.
        const expanded = !!collapsed[ck];
        out.push({ kind: "header", key: "h:done", label: "Completed", count: done.length, collapsible: ck, expanded });
        if (expanded)
          for (const vm of sortVMs(done, "created").sort((a, b) => (b.task.completedAt ?? "").localeCompare(a.task.completedAt ?? ""))) {
            const row = flattenTree([vm], () => [], collapsedSet, all)[0];
            out.push({ kind: "task", key: `done:${vm.task.id}`, row, parent: parentOf(row), table: tableCtx(vm, false) });
          }
      }
    }
    return { rows: out, groups };
  }, [vms, derived, options, spec, collapsed, lists, tags, today, saved, sections, sectionList, editable, table, tasks, planBlocks, load]);

  useEffect(() => {
    if (!dayView) return;
    dayGroups.set(container, groups);
    return () => void dayGroups.delete(container);
  }, [dayView, container, groups]);

  // Alt+Up / Alt+Down moves the focused row one place (D331).
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || !(e.target instanceof HTMLElement)) return;
    const id = e.target.dataset.taskId;
    if (!id) return;
    const delta = e.key === "ArrowUp" ? -1 : 1;
    if (dayView) reorderInDay(container, id, (ids) => idsMoveBy(ids, id, delta));
    else if (reorderable) reorderSiblings(id, undefined, delta);
    else return;
    e.preventDefault();
    const root = e.currentTarget;
    requestAnimationFrame(() => root.querySelector(`[data-task-id="${id}"]`)?.scrollIntoView({ block: "nearest" }));
  };

  const taskIds = useMemo(() => rows.flatMap((r) => (r.kind === "task" ? [r.row.vm.task.id] : [])), [rows]);
  const sortableItems = useMemo(() => taskIds.map((id) => `${container}:${id}`), [taskIds, container]);

  // Precompute blocking counts and next planned block once per view render (avoids O(N^2) per TaskRow).
  const blockingById = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of Object.values(tasks)) {
      if (!t.deletedAt && t.status === "open" && t.waiting?.kind === "task") {
        map.set(t.waiting.taskId, (map.get(t.waiting.taskId) ?? 0) + 1);
      }
    }
    return map;
  }, [tasks]);
  const plannedByKey = useMemo(() => {
    const nowIso = new Date().toISOString();
    const map = new Map<string, NonNullable<ReturnType<typeof nextBlock>>>();
    for (const b of Object.values(planBlocks)) {
      if (b.end <= nowIso) continue;
      const k = `${b.taskId}|${b.occurrenceKey ?? ""}`;
      const prev = map.get(k);
      if (!prev || b.start < prev.start) map.set(k, b);
    }
    return map;
  }, [planBlocks]);

  const onClick: RowClick = useCallback(
    (id, e) => {
      const sel = useUi.getState().selection;
      if (e.ctrlKey || e.metaKey) return setSelection(sel.includes(id) ? sel.filter((s) => s !== id) : [...sel, id]);
      if (e.shiftKey && sel.length) {
        // An anchor that's no longer in this list (filtered or scrolled out of the view) starts the range at the clicked row.
        return setSelection(rangeBetween(taskIds, sel[sel.length - 1], id));
      }
      setSelection([id]);
      openTask(id, derived.byId.get(id)?.key ?? null);
    },
    [taskIds, derived],
  );

  const scroller = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => (rows[i].kind === "header" ? 48 : rows[i].kind === "newSection" ? 52 : rows[i].kind === "fix" ? 44 : table ? 54 : 36),
    overscan: 12,
    getItemKey: (i) => rows[i].key,
  });

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto pb-24" role="list" onKeyDown={onKeyDown} aria-label={spec.title}>
      <SortableContext items={sortableItems} strategy={verticalListSortingStrategy}>
        {/* Centred page column; the scrollbar stays at the window edge. */}
        <div className={props.flush ? "" : "mx-auto max-w-[var(--content-max)] px-[calc(var(--gutter)-8px)]"}>
        <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
          {virtual.getVirtualItems().map((vi) => {
            const r = rows[vi.index];
            return (
              <div key={vi.key} data-index={vi.index} ref={virtual.measureElement} className="absolute inset-x-0" style={{ top: vi.start }}>
                {r.kind === "header" ? (
                  <GroupHeader id={r.key} label={r.label} count={r.count} toggleKey={r.collapsible} expanded={r.expanded ?? true} date={byDate ? r.date : undefined} tableHead={r.tableHead} load={r.load} sectionId={r.sectionId} />
                ) : r.kind === "fix" ? (
                  <div className="my-1.5 flex items-center gap-3 rounded-control bg-surface-2 px-3 py-2 text-[length:var(--fs-sm)] text-fg-2">
                    <span className="min-w-0 flex-1">{r.text}</span>
                    <button type="button" onClick={r.run} className="btn btn-secondary btn-sm shrink-0">
                      {r.button}
                    </button>
                  </div>
                ) : r.kind === "add" ? (
                  <div className="pb-1 pt-0.5">
                    <InlineAdd
                      defaults={{ ...spec.defaults(today), listId: sectionList?.id, sectionId: r.sectionId }}
                      position="bottom"
                      placeholder="+ Add task"
                      label={`Add task to ${r.label}`}
                      className={`${addField} !mt-0 !pl-9`}
                    />
                  </div>
                ) : r.kind === "newSection" ? (
                  <NewSection listId={r.listId} />
                ) : (
                  <TaskRow
                    row={r.row}
                    parent={r.parent}
                    container={container}
                    reorderable={reorderable}
                    movesByDate={byDate}
                    dayOrder={dayView}
                    showList={!spec.list}
                    table={r.table}
                    blocking={blockingById.get(r.row.vm.task.id) ?? 0}
                    planned={r.row.vm.task.status === "open" && r.row.vm.schedule.kind !== "timed" ? (plannedByKey.get(`${r.row.vm.task.id}|${r.row.vm.key ?? ""}`) ?? null) : null}
                    onClick={onClick}
                  />
                )}
              </div>
            );
          })}
        </div>
        </div>
      </SortableContext>
    </div>
  );
}

/** "+ Section" with a hairline under it, between the list's sections and Completed (D362). Enter adds, Escape or an empty name cancels. */
function NewSection({ listId }: { listId: string }) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="border-b border-border pt-3 pb-2">
      {adding ? (
        <input
          autoFocus
          placeholder="Section name"
          aria-label="New section name"
          className="input"
          onBlur={() => setAdding(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setAdding(false);
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            const name = e.currentTarget.value.trim();
            if (name && mayEdit(listId)) addSection(listId, name);
            setAdding(false);
          }}
        />
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="btn btn-ghost btn-sm text-muted">
          <Plus size={16} strokeWidth={1.75} /> Section
        </button>
      )}
    </div>
  );
}

function GroupHeader(props: { id: string; label: string; count: number; toggleKey?: string; expanded: boolean; date?: string; tableHead?: boolean; load?: DayLoadLine; sectionId?: string }) {
  const menu = useMenu();
  const [renaming, setRenaming] = useState(false);
  const section = useData((s) => (props.sectionId ? s.sections[props.sectionId] : undefined));
  // A day's header is a drop target for that day (the calendar's keep-time slot).
  const { setNodeRef, isOver } = useDroppable({ id: `group:${props.date ?? props.id}`, data: { type: "slot", date: props.date, mode: "keepTime" }, disabled: !props.date });
  const content = (
    <>
      {props.toggleKey && <ChevronRight size={16} strokeWidth={1.75} className={`transition-transform duration-[var(--dur)] ${props.expanded ? "rotate-90" : ""}`} />}
      <span className={props.tableHead ? "text-[length:var(--fs-base)] font-semibold text-fg" : "t-label"}>{props.label}</span>
      {props.label && <span className="text-[length:var(--fs-xs)] tabular-nums">{props.count}</span>}
    </>
  );
  // A ruled 28px header (the mock's .sec-sys); padding, not margin, so the virtualizer measures the gap.
  const cls = "flex h-7 items-center gap-1.5 rounded-xs text-muted";
  return (
    <div className="pt-4 pb-1">
      <div ref={setNodeRef} className={`flex items-center rounded-xs px-2 transition-colors ${props.tableHead ? "pb-2" : "border-b"} ${isOver ? "border-accent-text bg-accent-soft text-fg" : "border-border"}`}>
        {renaming && section ? (
          <input
            autoFocus
            defaultValue={section.name}
            aria-label="Section name"
            className="input my-0.5 h-7 min-w-0 flex-1"
            onBlur={(e) => {
              if (e.target.value.trim()) updateSection(section.id, { name: e.target.value.trim() });
              setRenaming(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
              if (e.key === "Escape") setRenaming(false);
            }}
          />
        ) : props.toggleKey ? (
          <button type="button" aria-expanded={props.expanded} onClick={() => toggleCollapsed(props.toggleKey ?? "")} className={`${cls} hover:text-fg`}>
            {content}
          </button>
        ) : (
          <div className={cls}>{content}</div>
        )}
        {section && !renaming && (
          <>
            <button ref={menu.anchor} type="button" aria-label="Section options" onClick={menu.toggle} className="btn btn-ghost btn-sm icon-btn ml-auto text-muted">
              <MoreHorizontal size={16} strokeWidth={1.75} />
            </button>
            {menu.open && (
              <Popover anchor={menu.anchor} onClose={menu.close} align="end">
                <MenuItem onSelect={() => (menu.close(), setRenaming(true))}>Rename section</MenuItem>
                <MenuItem
                  danger
                  onSelect={async () => {
                    menu.close();
                    if (await confirm(`Delete section “${section.name}”?`, "Its tasks move out of the section.")) withStructureUndo(`Deleted section “${section.name}”`, () => removeSection(section.id));
                  }}
                >
                  Delete section
                </MenuItem>
              </Popover>
            )}
          </>
        )}
        {props.load && (
          <span className="ml-auto flex items-center gap-2 text-[length:var(--fs-sm)] tabular-nums text-muted">
            {props.load.text}
            {props.load.over && <span className="font-medium text-danger">{props.load.over}</span>}
          </span>
        )}
      </div>
      {props.tableHead && (
        <div className="flex items-center gap-3 rounded-t-card border border-border bg-surface-2 py-2 pl-[44px] pr-2 text-[length:var(--fs-xs)] font-medium text-muted max-[719px]:hidden">
          <span className="flex-1">Task</span>
          <span className="w-[140px] shrink-0">Due</span>
          <span className="w-16 shrink-0">Length</span>
          <span className="w-[170px] shrink-0">Progress</span>
          <span className="w-[110px] shrink-0 text-right">Status</span>
        </div>
      )}
    </div>
  );
}

/** The header line for one Upcoming day, and (over a full day) the one-line fix: move the latest-due item to the next day with room. */
function dayLoadLine(date: string, load: { items: LoadItem[]; freeOf: (d: string) => number; working: (d: string) => boolean }, items: TaskVM[]): { line: DayLoadLine; fix?: { text: string; button: string; run: () => void } } | undefined {
  if (!load.working(date)) return undefined;
  const work = load.items.filter((i) => i.date === date).reduce((n, i) => n + i.minutes, 0);
  if (!work) return undefined;
  const l = loadOf(work, load.freeOf(date));
  const line = { text: `${formatMinutes(l.workMin)} of work, ${formatMinutes(l.freeMin)} free`, over: l.overMin ? `Over by ${formatMinutes(l.overMin)}` : null };
  const move = l.overMin ? suggestMove(date, load.items, load.freeOf) : null;
  const task = move && items.find((v) => v.task.id === move.id)?.task;
  if (!move || !task) return { line };
  const fixes = l.overMin <= (task.durationMin ?? 0);
  return {
    line,
    fix: {
      text: `More work than free time. Moving “${task.title}” to ${format(fromLocalDate(move.to), "EEEE")} ${fixes ? "fixes it" : "helps"}.`,
      button: `Move to ${format(fromLocalDate(move.to), "EEE")}`,
      run: () => void applySchedule({ source: "task", id: task.id, key: null }, moveToDate(task.schedule, move.to)),
    },
  };
}
