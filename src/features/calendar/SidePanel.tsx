import { useDraggable, useDroppable } from "@dnd-kit/core";
import { addMonths, format, startOfMonth } from "date-fns";
import { ChevronLeft, ChevronRight, Inbox, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { viewDays } from "../../domain/calendar";
import { daysBetween, formatMinutes, fromLocalDate, toLocalDate, todayLocal } from "../../domain/dates";
import { sortVMs, type TaskVM } from "../../domain/taskViews";
import { PRIORITIES, PRIORITY_LABEL, type Priority, type TaskList, type WeekStart } from "../../domain/types";
import { justDragged } from "../../lib/dnd";
import { useData } from "../../stores/data";
import { useSettings } from "../../stores/settings";
import { openContextMenu, openTask, setCalAnchor, setCalSpan, useUi } from "../../stores/ui";
import { DoesntFit } from "../planning/DoesntFit";
import { taskMenu } from "../tasks/taskMenu";
import { useDerived } from "../tasks/selectors";

/** Longest range a drag shows as day columns; longer drags open the month. */
const MAX_SPAN = 14;

/** Mini month picker + "Arrange tasks": unscheduled tasks to drag onto the calendar. */
export function SidePanel({ weekStart, visible, overlay, onClose }: { weekStart: WeekStart; visible: string[]; overlay: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!overlay) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlay, onClose]);

  const body = (
    <>
      <div className="shrink-0 border-b border-border pt-3">
        <MiniMonth weekStart={weekStart} visible={visible} />
      </div>
      <ArrangeTasks />
      <div className="max-h-[30%] shrink-0 overflow-y-auto border-t border-border px-3 py-1 empty:hidden">
        <DoesntFit />
      </div>
    </>
  );

  if (overlay) {
    return (
      <>
        <div aria-hidden="true" onClick={onClose} className="absolute inset-0 z-30 bg-[var(--scrim)]" />
        <aside
          aria-label="Calendar panel"
          className="layer-raised absolute inset-y-0 right-0 z-40 flex w-[min(320px,100%)] flex-col overflow-hidden border-l border-border bg-raised shadow-float max-[719px]:inset-x-0 max-[719px]:top-auto max-[719px]:bottom-0 max-[719px]:max-h-[75%] max-[719px]:w-full max-[719px]:rounded-t-panel max-[719px]:border-l-0 max-[719px]:border-t"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-2">
            <span className="text-[length:var(--fs-sm)] font-semibold">Calendar panel</span>
            <button type="button" aria-label="Close calendar panel" onClick={onClose} className="btn btn-ghost btn-sm icon-btn text-muted">
              <X size={16} strokeWidth={1.75} />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto max-[719px]:pb-2">{body}</div>
        </aside>
      </>
    );
  }

  return (
    <aside aria-label="Calendar panel" className="flex w-[232px] shrink-0 flex-col border-l border-border">
      {body}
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
    endDrag.current?.();
    setDrag({ from: d, to: d });
    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-mini-day]")?.dataset.miniDay;
      if (hit && hit !== dragRef.current.to) setDrag({ ...dragRef.current, to: hit });
    };
    const finish = (commit: boolean) => {
      window.removeEventListener("pointermove", onMove);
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
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };
  return (
    <div className="px-3 pb-3">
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
              data-mini-day={d}
              onPointerDown={(e) => e.button === 0 && startDrag(d)}
              onPointerEnter={() => dragRef.current && setDrag({ ...dragRef.current, to: d })}
              onClick={(e) => e.detail === 0 && setCalAnchor(d)}
              aria-label={format(fromLocalDate(d), "EEEE, MMMM d")}
              className={`mx-auto grid size-6 touch-none select-none place-items-center rounded-full tabular-nums text-[length:var(--fs-xs)] ${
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
    <div ref={setNodeRef} className={`flex min-h-[160px] flex-1 flex-col gap-2.5 p-4 transition-colors ${isOver ? "bg-accent-soft" : ""}`}>
      <h2 className="flex items-baseline justify-between text-[length:var(--fs-base)] font-semibold">
        Not planned yet <span className="text-[length:var(--fs-sm)] font-normal tabular-nums text-muted">{tasks.length}</span>
      </h2>
      <p className="text-[length:var(--fs-sm)] leading-[1.45] text-fg-2" title="Drag a block here to unschedule it">
        Drag onto the week, or Re-plan to find a spot.
      </p>
      <div className="flex gap-1.5">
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
      <ul className="-mx-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1">
        {tasks.map((vm) => (
          <ArrangeItem key={vm.task.id} vm={vm} list={lists[vm.task.listId]} />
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

function ArrangeItem({ vm, list }: { vm: TaskVM; list: TaskList | undefined }) {
  const t = vm.task;
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: `arrange:${t.id}`, data: { type: "task", id: t.id, key: null } });
  const meta = [list?.name, t.durationMin ? formatMinutes(t.durationMin) : null].filter(Boolean).join(" · ");
  return (
    <li
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => !justDragged() && openTask(t.id)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && e.key === "Enter") return openTask(t.id);
        listeners?.onKeyDown?.(e);
      }}
      onContextMenu={(e) => openContextMenu(e, taskMenu(t.id, null))}
      className={`flex cursor-grab gap-2 rounded-[10px] border border-border bg-surface p-2.5 hover:border-border-strong ${isDragging ? "opacity-40" : ""}`}
    >
      <span aria-hidden="true" className="leading-[1.2] tracking-[-1px] text-border-strong">⋮⋮</span>
      <span className="flex min-w-0 flex-col gap-[3px]">
        <span className="text-[length:var(--fs-sm)] font-medium">{t.title}</span>
        <span className="flex items-center gap-[5px] text-[length:var(--fs-xs)] text-fg-2">
          <span className="size-1.5 shrink-0 rounded-[2px]" style={{ background: list?.color ?? "var(--border-strong)" }} />
          <span className="truncate">{meta}</span>
        </span>
      </span>
    </li>
  );
}
