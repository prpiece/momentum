import { useDraggable, useDroppable } from "@dnd-kit/core";
import { addMonths, format, startOfMonth } from "date-fns";
import { ChevronLeft, ChevronRight, Inbox } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { TaskCheckbox } from "../../components/ui/TaskCheckbox";
import { viewDays } from "../../domain/calendar";
import { daysBetween, fromLocalDate, toLocalDate, todayLocal } from "../../domain/dates";
import { sortVMs, type TaskVM } from "../../domain/taskViews";
import { PRIORITIES, PRIORITY_LABEL, type Priority, type WeekStart } from "../../domain/types";
import { useData } from "../../stores/data";
import { useSettings } from "../../stores/settings";
import { openContextMenu, openTask, setCalAnchor, setCalSpan, useUi } from "../../stores/ui";
import { DoesntFit } from "../planning/DoesntFit";
import { toggleDone } from "../tasks/actions";
import { taskMenu } from "../tasks/taskMenu";
import { useDerived } from "../tasks/selectors";

/** Longest range a drag shows as day columns; longer drags open the month. */
const MAX_SPAN = 14;

/** Mini month picker + "Arrange tasks": unscheduled tasks to drag onto the calendar. */
export function SidePanel({ weekStart, visible }: { weekStart: WeekStart; visible: string[] }) {
  return (
    <aside aria-label="Calendar panel" className="flex w-[var(--side-panel)] shrink-0 flex-col border-l border-border">
      <MiniMonth weekStart={weekStart} visible={visible} />
      <div className="max-h-[40%] shrink-0 overflow-y-auto border-b border-border px-1 empty:hidden">
        <DoesntFit />
      </div>
      <ArrangeTasks />
    </aside>
  );
}

function showRange(lo: string, hi: string) {
  const n = daysBetween(lo, hi) + 1;
  setCalAnchor(lo);
  if (n === 1) return;
  if (n <= MAX_SPAN) return setCalSpan(n);
  setCalSpan(null);
  const s = useSettings.getState();
  s.update({ calendar: { ...s.settings.calendar, view: "month" } });
}

function MiniMonth({ weekStart, visible }: { weekStart: WeekStart; visible: string[] }) {
  const anchor = useUi((s) => s.calAnchor);
  const [month, setMonth] = useState(() => toLocalDate(startOfMonth(fromLocalDate(anchor))));
  // Follows the main calendar when its anchor moves to another month; browsing the mini month alone sticks until then.
  const anchorMonth = toLocalDate(startOfMonth(fromLocalDate(anchor)));
  useEffect(() => setMonth(anchorMonth), [anchorMonth]);
  const days = viewDays("month", month, weekStart);
  const today = todayLocal();
  const m = fromLocalDate(month).getMonth();
  const shift = (n: number) => setMonth(toLocalDate(addMonths(fromLocalDate(month), n)));
  // Click a day to jump there; press and drag across days to show exactly that range.
  const [drag, setDragState] = useState<{ from: string; to: string } | null>(null);
  const dragRef = useRef(drag);
  const setDrag = (d: typeof drag) => setDragState((dragRef.current = d));
  const lo = drag && (drag.from < drag.to ? drag.from : drag.to);
  const hi = drag && (drag.from < drag.to ? drag.to : drag.from);
  // Removes the window listeners of a drag in progress (set by startDrag).
  const endDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => endDrag.current?.(), []);
  const startDrag = (d: string) => {
    setDrag({ from: d, to: d });
    const finish = (commit: boolean) => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      endDrag.current = null;
      const r = dragRef.current;
      setDrag(null);
      if (commit && r) showRange(r.from < r.to ? r.from : r.to, r.from < r.to ? r.to : r.from);
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    endDrag.current = () => finish(false);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };
  return (
    <div className="border-b border-border p-3">
      <div className="mb-2 flex items-center">
        <span className="flex-1 text-[length:var(--fs-sm)] font-semibold">{format(fromLocalDate(month), "MMMM yyyy")}</span>
        <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="btn btn-ghost btn-sm icon-btn text-muted">
          <ChevronLeft size={15} />
        </button>
        <button type="button" aria-label="Next month" onClick={() => shift(1)} className="btn btn-ghost btn-sm icon-btn text-muted">
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="grid grid-cols-7 text-center">
        {days.slice(0, 7).map((d) => (
          <span key={d} className="pb-1 text-[length:var(--fs-xs)] font-medium text-muted">
            {format(fromLocalDate(d), "EEEEE")}
          </span>
        ))}
        {days.map((d) => {
          const dragging = !!lo && !!hi && d >= lo && d <= hi;
          const inRange = drag ? dragging : visible.includes(d);
          return (
            <button
              key={d}
              type="button"
              onPointerDown={(e) => e.button === 0 && startDrag(d)}
              onPointerEnter={() => dragRef.current && setDrag({ ...dragRef.current, to: d })}
              onClick={(e) => e.detail === 0 && setCalAnchor(d)}
              aria-label={format(fromLocalDate(d), "EEEE, MMMM d")}
              className={`mx-auto grid size-6 select-none place-items-center rounded-full tabular-nums text-[length:var(--fs-xs)] ${
                d === today && !dragging ? "bg-accent font-semibold text-accent-fg" : dragging ? "bg-accent/70 text-accent-fg" : inRange ? "bg-accent-soft text-fg" : fromLocalDate(d).getMonth() === m ? "text-fg hover:bg-surface-2" : "text-muted hover:bg-surface-2"
              }`}
            >
              {format(fromLocalDate(d), "d")}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ArrangeTasks() {
  const derived = useDerived();
  const lists = useData((s) => s.lists);
  const [listId, setListId] = useState("");
  const [minPriority, setMinPriority] = useState<Priority>(0);
  const { setNodeRef, isOver } = useDroppable({ id: "arrange", data: { type: "arrange" } });
  const tasks = useMemo(
    () =>
      sortVMs(
        derived.roots.filter((v) => v.task.status === "open" && v.schedule.kind === "none" && (!listId || v.task.listId === listId) && v.task.priority >= minPriority),
        "priority",
      ),
    [derived, listId, minPriority],
  );
  return (
    <div ref={setNodeRef} className={`flex min-h-0 flex-1 flex-col transition-colors ${isOver ? "bg-accent-soft" : ""}`}>
      <div className="px-3 pt-3">
        <h3 className="flex items-center gap-2"><span className="t-label text-muted">Arrange tasks</span><span className="t-count inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-surface-2 px-1.5 text-[length:var(--fs-xs)] font-semibold tabular-nums text-fg-2">{tasks.length}</span></h3>
        <p className="mt-0.5 text-[length:var(--fs-xs)] text-muted">Drag onto the calendar to schedule; drag a block here to unschedule.</p>
        <div className="mt-2 flex gap-1.5">
          <select value={listId} onChange={(e) => setListId(e.target.value)} aria-label="Filter by list" className="input h-7 min-w-0 flex-1 px-1.5 text-xs">
            <option value="">All lists</option>
            {Object.values(lists)
              .filter((l) => !l.archived)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
          </select>
          <select value={minPriority} onChange={(e) => setMinPriority(PRIORITIES.find((x) => x === Number(e.target.value)) ?? 0)} aria-label="Minimum priority" className="input h-7 w-auto px-1.5 text-xs">
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p === 0 ? "Any priority" : `${PRIORITY_LABEL[p]}+`}
              </option>
            ))}
          </select>
        </div>
      </div>
      <ul className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-3">
        {tasks.map((vm) => (
          <ArrangeItem key={vm.task.id} vm={vm} />
        ))}
        {!tasks.length && (
          <li className="flex flex-col items-center gap-2 px-3 py-8 text-center text-[length:var(--fs-sm)] text-muted">
            <Inbox size={22} />
            Every task has a date.
          </li>
        )}
      </ul>
    </div>
  );
}

function ArrangeItem({ vm }: { vm: TaskVM }) {
  const t = vm.task;
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: `arrange:${t.id}`, data: { type: "task", id: t.id, key: null } });
  return (
    <li
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => openTask(t.id)}
      onContextMenu={(e) => openContextMenu(e, taskMenu(t.id, null))}
      className={`flex h-[var(--row)] cursor-grab items-center gap-2 rounded-control border border-border bg-surface px-2 text-[length:var(--fs-sm)] hover:border-border-strong ${isDragging ? "opacity-40" : ""}`}
    >
      <TaskCheckbox status={t.status} priority={t.priority} onToggle={() => toggleDone(t.id)} label={`Complete ${t.title}`} size={15} />
      <span className="truncate">{t.title}</span>
    </li>
  );
}
