import { CalendarCheck, Plus } from "lucide-react";
import { addDaysLocal, formatMinutes, moveToDate, relativeDayLabel, todayLocal } from "../../domain/dates";
import { loadLine, type DayLoad } from "../../domain/dayPlan";
import { scheduleForKey } from "../../domain/recurrence";
import type { TaskVM } from "../../domain/taskViews";
import { useData } from "../../stores/data";
import { bulkEdit, editTask } from "../tasks/actions";
import { openPlanning } from "../../stores/ui";
import { focusQuickAdd } from "../tasks/QuickAdd";

/** Empty day (18-states): nothing planned, with Plan tomorrow and Add a deadline. */
export function EmptyDay() {
  return (
    <section aria-label="Nothing planned" className="flex flex-col items-center gap-2.5 py-14 text-center">
      <span className="grid size-11 place-items-center rounded-card border border-border text-muted">
        <CalendarCheck size={20} strokeWidth={1.75} />
      </span>
      <span className="text-[16px] font-[650] tracking-[-0.01em]">Nothing planned today.</span>
      <span className="max-w-[280px] leading-[1.45] text-fg-2">Add a deadline and Momentum plans around it, or take the day off.</span>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={() => openPlanning("plan")} className="btn btn-secondary">
          Plan tomorrow
        </button>
        <button type="button" onClick={focusQuickAdd} className="btn btn-primary">
          <Plus size={14} /> Add a deadline
        </button>
      </div>
    </section>
  );
}

/** Overloaded day (18-states): work against free time, and the latest-due items that, moved to tomorrow, fix it. */
export function OverloadedDay({ load, vms }: { load: DayLoad; vms: readonly TaskVM[] }) {
  const tasks = useData((s) => s.tasks);
  const lists = useData((s) => s.lists);
  const today = todayLocal();
  const moving = load.move.flatMap((id) => (tasks[id] ? [tasks[id]] : []));
  const tomorrow = addDaysLocal(today, 1);
  const moveAll = () => {
    const keyOf = (id: string) => vms.find((v) => v.task.id === id)?.key ?? null;
    const plain = moving.filter((t) => keyOf(t.id) === null);
    if (plain.length)
      bulkEdit(plain.map((t) => t.id), `Moved ${plain.length} to tomorrow`, (t) => ({ schedule: moveToDate(t.schedule.kind === "day" || t.schedule.kind === "timed" ? t.schedule : { kind: "day", date: today }, tomorrow) }));
    for (const t of moving.filter((x) => keyOf(x.id) !== null)) void editTask(t.id, { schedule: moveToDate(scheduleForKey(t.schedule, keyOf(t.id)!), tomorrow) }, keyOf(t.id));
  };
  const freeShare = load.workMin ? Math.min(100, Math.round((load.freeMin / load.workMin) * 100)) : 100;
  return (
    <section aria-label="Too much today" className="mb-4 flex flex-col gap-3.5 rounded-panel border border-border bg-surface p-[18px]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[16px] font-[650] tracking-[-0.01em] tabular-nums">{loadLine(load)}</span>
        <span className="inline-flex h-[22px] items-center rounded-full bg-danger-soft px-[9px] text-[length:var(--fs-xs)] font-semibold text-danger tabular-nums">Over by {formatMinutes(load.overMin)}</span>
      </div>
      <div aria-hidden className="grid grid-cols-[40px_minmax(0,1fr)] items-center gap-x-2.5 gap-y-1.5 text-[length:var(--fs-xs)] text-muted">
        <span>Work</span>
        <span className="h-1.5 rounded-[3px] bg-fg" />
        <span>Free</span>
        <span className="h-1.5 rounded-[3px] bg-border-strong" style={{ width: `${freeShare}%` }} />
      </div>
      {moving.length > 0 && (
        <>
          <span className="leading-[1.45] text-fg-2">
            Moving the {moving.length === 1 ? "thing" : `${moving.length} things`} due latest fixes it:
          </span>
          <div className="flex flex-col rounded-[10px] border border-border">
            {moving.map((t) => (
              <span key={t.id} className="flex items-center gap-2 border-t border-bg px-3 py-2 first:border-t-0">
                <span aria-hidden className={`size-[7px] shrink-0 rounded-[2px] ${lists[t.listId]?.color ? "" : "bg-muted"}`} style={lists[t.listId]?.color ? { background: lists[t.listId].color ?? undefined } : undefined} />
                <span className="min-w-0 flex-1 truncate">{t.title}</span>
                <span className="text-[length:var(--fs-xs)] text-muted">{t.deadline ? `due ${relativeDayLabel(t.deadline, today)}` : "no due date"}</span>
              </span>
            ))}
          </div>
        </>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => openPlanning("plan")} className="btn btn-secondary">
          Choose what moves
        </button>
        {moving.length > 0 && (
          <button type="button" onClick={moveAll} className="btn btn-primary">
            Move {moving.length} to tomorrow
          </button>
        )}
      </div>
    </section>
  );
}
