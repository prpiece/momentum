import { useSortable } from "@dnd-kit/sortable";
import { ChevronRight, CornerDownRight, ListChecks, ListTree, Pin, Repeat, Bell, FileText, Hourglass, CalendarClock } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { TaskCheckbox } from "../../components/ui/TaskCheckbox";
import { formatMinutes, formatTime, relativeDayLabel, todayLocal } from "../../domain/dates";
import type { RowStatus } from "../../domain/courseStats";
import { dayOf, deadlinePassed, isOverdue } from "../../domain/taskViews";
import { blockingCount } from "../../domain/waiting";
import type { TreeRow } from "../../domain/taskViews";
import { DropLine, dropSide, SORT_TRANSITION } from "../../lib/dnd";
import { reducedMotion, withTransition } from "../../lib/motion";
import { nextBlock } from "../../domain/autoPlan";
import { plannedWhen } from "../../domain/planText";
import { useData } from "../../stores/data";
import { useAssigneeLabel } from "../../stores/members";
import { usePlan } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { openContextMenu, openTask, setFilter, toggleCollapsed, useUi } from "../../stores/ui";
import { toggleDone } from "./actions";
import { useTaskPeers } from "../together/ListPresence";
import { taskMenu } from "./taskMenu";

export type RowClick = (id: string, e: React.MouseEvent) => void;

/** One task line. Draggable everywhere (to lists, calendar, matrix); reorders only when `reorderable`. */
export const TaskRow = memo(function TaskRow(props: {
  row: TreeRow;
  /** Parent title, for a subtask shown without its parent (D196). */
  parent?: string;
  container: string;
  reorderable: boolean;
  /** Dropping onto this row moves the dragged task to its day (date-sorted views, D253). */
  movesByDate?: boolean;
  /** Today and Upcoming: a row of the same day takes the drop too, as a reorder (D331). */
  dayOrder?: boolean;
  showList: boolean;
  /** A course page's table row (v2): Due, Length, Progress and Status columns instead of the inline meta. Phones keep the inline row. */
  table?: { status: RowStatus; sub: string; last: boolean };
  /** Precomputed by parent list to avoid O(N^2) scans across 1,000+ rows. */
  blocking?: number;
  planned?: NonNullable<ReturnType<typeof nextBlock>> | null;
  onClick: RowClick;
}) {
  const { vm, depth, shownKids, childCount, doneChildCount } = props.row;
  const t = vm.task;
  const selected = useUi((s) => s.selection.includes(t.id));
  const open = useUi((s) => s.drawer?.id === t.id);
  const collapsed = useUi((s) => !!s.collapsed[t.id]);
  const list = useData((s) => (props.showList ? s.lists[t.listId] : undefined));
  const tags = useData((s) => s.tags);
  // "Blocked by X" (FEAT-21): the title of the open task this one waits on.
  const blocker = useData((s) => (vm.blocked && t.waiting?.kind === "task" ? s.tasks[t.waiting.taskId]?.title : undefined));
  const blocking = useData((s) => (props.blocking !== undefined ? props.blocking : blockingCount(t.id, s.tasks)));
  const assignee = useAssigneeLabel(t.assigneeId);
  // Someone else in this shared list has the task open (D401): their colour as a ring, their name as a tag.
  const peer = useTaskPeers(t.id);
  const timeFormat = useSettings((s) => s.settings.timeFormat);
  // Where auto-plan put it (D376): the first plan block still ahead, for a task without a time of its own.
  const blocks = usePlan((s) => (props.planned !== undefined ? null : s.blocks));
  const planned = useMemo(
    () => (props.planned !== undefined ? (props.planned ?? undefined) : t.status === "open" && vm.schedule.kind !== "timed" && blocks ? nextBlock(Object.values(blocks), t.id, vm.key, new Date().toISOString()) : undefined),
    [props.planned, blocks, t.id, t.status, vm.key, vm.schedule.kind],
  );

  const { setNodeRef, attributes, listeners, transform, transition, isDragging, isOver, index, activeIndex, active } = useSortable({
    id: `${props.container}:${t.id}`,
    transition: SORT_TRANSITION,
    data: { type: "task", id: t.id, key: vm.key, container: props.container, date: vm.date },
  });
  const style = props.reorderable && transform ? { transform: `translate3d(0, ${transform.y}px, 0)`, transition } : undefined;

  const today = todayLocal();
  const done = t.status !== "open";
  const day = dayOf(vm);
  const overdue = !done && isOverdue(vm, today);
  const time = vm.schedule.kind === "timed" ? formatTime(new Date(vm.schedule.start), timeFormat) : null;
  const checklistDone = t.checklist.filter((c) => c.done).length;
  // A just-added task rises in; a completed one stays struck through for a beat before it leaves the view.
  const fresh = Date.now() - Date.parse(t.createdAt) < 1500;
  const [leaving, setLeaving] = useState(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (leaveTimer.current) clearTimeout(leaveTimer.current); }, []);
  const complete = () => {
    if (leaving) return;
    if (t.status !== "open" || reducedMotion()) return toggleDone(t.id, vm.key);
    setLeaving(true);
    leaveTimer.current = setTimeout(() => {
      leaveTimer.current = null;
      withTransition(() => (toggleDone(t.id, vm.key), setLeaving(false)), "vt-rows");
    }, 300);
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      role="listitem"
      aria-current={selected ? "true" : undefined}
      data-task-id={t.id}
      data-occurrence-key={vm.key ?? undefined}
      data-peer={peer ? "" : undefined}
      onClick={(e) => props.onClick(t.id, e)}
      onContextMenu={(e) => openContextMenu(e, taskMenu(t.id, vm.key))}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return; // a focused child (checkbox, chevron, tag) handles its own key
        if (e.key === "Enter") return openTask(t.id, vm.key);
        if (e.key === " ") {
          e.preventDefault();
          return toggleDone(t.id, vm.key);
        }
        listeners?.onKeyDown?.(e);
      }}
      className={`group relative flex ${props.table ? `min-h-[52px] items-center border-x border-b border-border bg-surface py-1.5 pl-3 ${props.table.last ? "rounded-b-card" : ""} max-[719px]:rounded-none` : "h-[var(--row)] rounded-control pl-2"} cursor-default items-center gap-3 pr-2 text-[length:var(--fs-base)] max-[719px]:h-auto max-[719px]:min-h-[var(--row-touch)] max-[719px]:items-start max-[719px]:rounded-none max-[719px]:border-b max-[719px]:border-border max-[719px]:py-3 max-[719px]:[&>.check]:mt-0.5 outline-none transition-opacity duration-[var(--dur)] focus-visible:shadow-[inset_0_0_0_2px_var(--accent-text)] focus-visible:outline-none ${
        isDragging ? "bg-accent-soft opacity-40" : ""
      } ${selected || open ? "bg-accent-soft" : "hover:bg-surface-2"} ${fresh ? "anim-rise" : ""} ${leaving ? "opacity-50" : ""}`}
    >
      <DropLine
        side={
          props.reorderable || (props.movesByDate && isOver && (props.dayOrder || active?.data.current?.date !== vm.date) && active?.data.current?.container === props.container)
            ? dropSide({ isOver, isDragging, index, activeIndex })
            : null
        }
      />
      {peer && (
        <>
          <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit]" style={{ boxShadow: `inset 0 0 0 1.5px ${peer.color}` }} />
          <span className="pointer-events-none absolute -top-2 right-2 z-10 rounded-xs px-1.5 text-[11px] font-semibold leading-4 text-on-strong" style={{ background: peer.color }}>
            {peer.label}
          </span>
        </>
      )}
      {/* Top-level rows start at the page gutter; their toggle hangs in the margin. Subtasks indent by a 20px step. */}
      {depth > 0 && <div style={{ width: depth * 20 }} className="-mr-1.5 flex shrink-0 items-center justify-end self-stretch max-[719px]:mt-0.5 max-[719px]:h-[var(--checkbox)] max-[719px]:self-start" />}
      {shownKids > 0 && (
        <button
          type="button"
          aria-label={collapsed ? "Expand subtasks" : "Collapse subtasks"}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            toggleCollapsed(t.id);
          }}
          style={depth > 0 ? { left: depth * 20 + (props.table ? 12 : 8) - 14 } : undefined}
          className={`absolute top-1/2 z-10 grid size-4 -translate-y-1/2 place-items-center rounded-xs text-muted hover:bg-surface-2 hover:text-fg focus-visible:ring-2 focus-visible:ring-accent ${depth > 0 ? "" : "-left-4 max-[719px]:-left-2"}`}
        >
          <ChevronRight size={14} className={`transition-transform duration-[var(--dur)] ${collapsed ? "" : "rotate-90"}`} />
        </button>
      )}
      <TaskCheckbox status={leaving ? "done" : t.status} priority={t.priority} onToggle={complete} label={`Complete ${t.title}`} />
      {props.table && <TableCells row={props.row} table={props.table} today={today} time={time} overdue={overdue} done={done || leaving} />}
      {/* One line on desktop; below 720px the title, then a second line with the due date first (D200). */}
      <div className={`flex min-w-0 flex-1 items-center gap-3 max-[719px]:flex-col max-[719px]:items-stretch max-[719px]:gap-0.5 ${props.table ? "min-[720px]:hidden" : ""}`}>
      <div className={`min-w-0 flex-1 truncate ${done || leaving ? "font-normal text-muted line-through decoration-1" : "font-medium"}`}>
        {t.title || <span className="text-muted">Untitled</span>}
      </div>
      <div className="contents max-[719px]:flex max-[719px]:items-center max-[719px]:gap-2.5 max-[719px]:overflow-hidden">
      {/* Meta, right of the title (D198): markers, counts, tags, the parent and the list. */}
      <div className={`flex min-w-0 shrink items-center gap-2.5 overflow-hidden text-[length:var(--fs-sm)] text-muted ${done ? "opacity-70" : ""}`}>
        {t.pinned && <Pin size={14} className="shrink-0 text-accent-text" aria-label="Pinned" />}
        {t.reminders.length > 0 && <Bell size={16} strokeWidth={1.75} className="shrink-0" aria-label="Has reminders" />}
        {t.description && <FileText size={16} strokeWidth={1.75} className="shrink-0" aria-label="Has notes" />}
        {t.recurrence && <Repeat size={16} strokeWidth={1.75} className="shrink-0" aria-label="Repeats" />}
        {t.waiting && (
          <span className="inline-flex shrink-0 items-center gap-[3px]" title={t.waiting.kind === "person" ? `Waiting for ${t.waiting.who}` : blocker ? `Blocked by ${blocker}` : "Waiting on another task"}>
            <Hourglass size={14} strokeWidth={1.75} />
            {t.waiting.kind === "person" ? <span className="max-w-32 truncate">{t.waiting.who}</span> : blocker ? <span className="max-w-32 truncate">blocked by {blocker}</span> : null}
          </span>
        )}
        {blocking > 0 && (
          <span className="shrink-0 tabular-nums" aria-label={`Blocking ${blocking} ${blocking === 1 ? "task" : "tasks"}`} title={`Blocking ${blocking} ${blocking === 1 ? "task" : "tasks"}`}>
            blocking {blocking}
          </span>
        )}
        {planned && (
          <span className="inline-flex shrink-0 items-center gap-[3px] tabular-nums text-fg-2" title="Planned by auto-plan" aria-label={`Planned ${plannedWhen(planned, todayLocal(), timeFormat)}`}>
            <CalendarClock size={14} strokeWidth={1.75} />
            {plannedWhen(planned, todayLocal(), timeFormat)}
          </span>
        )}
        {t.schedule.kind !== "timed" && t.durationMin ? <span className="shrink-0 tabular-nums" aria-label={`Takes ${formatMinutes(t.durationMin)}`}>{formatMinutes(t.durationMin)}</span> : null}
        {t.deadline && (
          <span className={`shrink-0 tabular-nums ${deadlinePassed(t, today) ? "font-medium text-danger" : "text-fg-2"}`} aria-label={`Deadline ${relativeDayLabel(t.deadline, today)}`}>
            by {relativeDayLabel(t.deadline, today)}
          </span>
        )}
        {childCount > 0 && (
          <span className="inline-flex shrink-0 items-center gap-[3px] tabular-nums" aria-label={`Subtasks ${doneChildCount} of ${childCount} done`}>
            <ListTree size={16} strokeWidth={1.75} />
            {doneChildCount}/{childCount}
          </span>
        )}
        {t.checklist.length > 0 && (
          <span className="inline-flex shrink-0 items-center gap-[3px] tabular-nums" aria-label={`Checklist ${checklistDone} of ${t.checklist.length} done`}>
            <ListChecks size={16} strokeWidth={1.75} />
            {checklistDone}/{t.checklist.length}
          </span>
        )}
        {t.tags.map((id) =>
          tags[id] ? (
            <button
              key={id}
              type="button"
              title={`Filter by #${tags[id].name}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setFilter(useUi.getState().view, `#${tags[id].name}`);
              }}
              className="shrink-0 rounded-xs hover:text-fg"
            >
              #{tags[id].name}
            </button>
          ) : null,
        )}
        {assignee && (
          <span className={`shrink-0 ${assignee === "You" ? "text-fg-2" : ""}`} title={`Assigned to ${assignee === "You" ? "you" : `@${assignee}`}`}>
            {assignee === "You" ? "You" : `@${assignee}`}
          </span>
        )}
        {props.parent && (
          <span className="inline-flex min-w-0 max-w-40 items-center gap-1" title={`Subtask of ${props.parent}`}>
            <CornerDownRight size={14} className="shrink-0" />
            <span className="truncate">{props.parent}</span>
          </span>
        )}
        {list && (
          <span className="inline-flex min-w-0 max-w-36 items-center gap-1.5">
            <span aria-hidden className="size-[7px] shrink-0 rounded-[2px]" style={{ background: list.color ?? "var(--control-border)" }} />
            <span className="truncate">{list.name}</span>
          </span>
        )}
      </div>
      {/* Only dated rows get a date, so the meta sits against the row's right edge when there is none. */}
      {day && (
        <span className={`shrink-0 whitespace-nowrap text-right text-[length:var(--fs-sm)] tabular-nums max-[719px]:order-first max-[719px]:text-left ${overdue ? "text-danger" : "text-fg-2"} ${done ? "opacity-70" : ""}`}>
          {day === today ? (time ?? "Today") : `${relativeDayLabel(day, today)}${time ? ` ${time}` : ""}`}
        </span>
      )}
      </div>
      </div>
    </div>
  );
});

const STATUS_CLS = { grey: "bg-surface-2 text-fg-2", open: "border border-dashed border-border-strong text-fg", danger: "bg-danger-soft text-danger" } as const;

/** The v2 course table's cells (mock 08): title and a note, Due, Length, Progress, Status. Hidden below 720px, where the inline row shows. */
function TableCells({ row, table, today, time, overdue, done }: { row: TreeRow; table: NonNullable<Parameters<typeof TaskRow>[0]["table"]>; today: string; time: string | null; overdue: boolean; done: boolean }) {
  const t = row.vm.task;
  const due = t.deadline ?? dayOf(row.vm);
  const { status } = table;
  const pct = status.total ? Math.round((status.done / status.total) * 100) : 0;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3 max-[719px]:hidden">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`truncate ${done ? "font-normal text-muted line-through decoration-1" : "font-medium"}`}>{t.title || <span className="text-muted">Untitled</span>}</span>
        {table.sub && <span className="truncate text-[length:var(--fs-xs)] text-muted">{table.sub}</span>}
      </div>
      <span className={`w-[140px] shrink-0 tabular-nums ${overdue ? "text-danger" : "text-fg-2"}`}>{due ? `${relativeDayLabel(due, today)}${time && due === dayOf(row.vm) ? `, ${time}` : ""}` : ""}</span>
      <span className="w-16 shrink-0 tabular-nums text-fg-2">{t.durationMin ? formatMinutes(t.durationMin) : ""}</span>
      <span className="flex w-[170px] shrink-0 items-center gap-2">
        <span className="h-1 flex-1 overflow-hidden rounded-[2px] bg-surface-2">
          <span className="block h-1 bg-fg" style={{ width: `${pct}%` }} />
        </span>
        <span className="whitespace-nowrap text-[length:var(--fs-xs)] tabular-nums text-fg-2">{status.total ? `${status.done} / ${status.total}` : "—"}</span>
      </span>
      <span className="flex w-[110px] shrink-0 justify-end">
        <span className={`inline-flex h-[22px] items-center gap-[5px] rounded-full px-[9px] text-[length:var(--fs-xs)] font-medium ${STATUS_CLS[status.tone]}`}>
          {status.tone !== "danger" && <span className={`size-[5px] rounded-full ${status.tone === "open" ? "bg-border-strong" : "bg-muted"}`} />}
          {status.label}
        </span>
      </span>
    </div>
  );
}
