import { format } from "date-fns";
import { useMemo, useState } from "react";
import { currentBlocks } from "../../domain/autoPlan";
import { calendarItems } from "../../domain/calendar";
import { addDaysLocal, formatMinutes, formatTime, fromLocalDate, todayLocal, toLocalDate } from "../../domain/dates";
import type { FitChoice } from "../../domain/fitChoices";
import { deadlineOf } from "../../domain/onTrack";
import type { Study } from "../../domain/study";
import type { Task } from "../../domain/types";
import { useData } from "../../stores/data";
import { usePlan } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { chooseFit, studyFitChoices, undoStudyPlan, usePlanStudying } from "../../stores/study";
import { dayLabel } from "./format";
import { SheetHead } from "./PlanStudying";

/** Doesn't fit (mock 14): how much fits, what fills the week, and the ways to make room, each already re-planned. */
export function DoesntFitStep({ task, shortMin, before }: { task: Task; shortMin: number; before: Study }) {
  const timeFormat = useSettings((s) => s.settings.timeFormat);
  const tasks = useData((s) => s.tasks);
  const events = useData((s) => s.events);
  const lists = useData((s) => s.lists);
  const blocks = usePlan((s) => s.blocks);
  const choices = useMemo(() => studyFitChoices(task.id), [task.id]);
  const shown = choices.filter((c) => c.kind === "whatFits" || c.fits);
  const [pick, setPick] = useState(0);
  const [busy, setBusy] = useState(false);
  const chosen = shown[Math.min(pick, shown.length - 1)];
  const day = deadlineOf(task) ?? todayLocal();
  const mine = Object.values(tasks).filter((t) => t.generatedFrom === task.id && !t.deletedAt);
  const sessions = mine.filter((t) => t.status === "open");
  const doneMin = mine.filter((t) => t.status === "done").reduce((n, t) => n + (t.durationMin ?? 0), 0);
  const target = task.study.kind === "plan" && task.study.targetMin ? task.study.targetMin - doneMin : 0;
  const totalMin = Math.max(sessions.reduce((n, t) => n + (t.durationMin ?? 0), 0), target);
  const fitMin = Math.max(0, totalMin - shortMin);
  const whatFits = choices.find((c) => c.kind === "whatFits");
  const time = (iso: string) => formatTime(new Date(iso), timeFormat);

  // What fills the time before the deadline: events by title, and other work by its exam or task.
  const fillers = useMemo(() => {
    const today = todayLocal();
    const last = addDaysLocal(day, -1) < today ? today : addDaysLocal(day, -1);
    const counts = new Map<string, { n: number; color: string | null }>();
    const bump = (label: string, color: string | null) => counts.set(label, { n: (counts.get(label)?.n ?? 0) + 1, color });
    for (const i of calendarItems({ tasks: [], events: Object.values(events), colorOf: () => "", showCompleted: false }, today, last)) if (!i.allDay) bump(i.title, null);
    for (const b of currentBlocks(Object.values(blocks))) {
      const t = tasks[b.taskId];
      if (!t || t.generatedFrom === task.id || toLocalDate(new Date(b.start)) > last) continue;
      const from = t.generatedFrom ? tasks[t.generatedFrom] : null;
      bump(from ? `${from.title} sessions` : t.title, lists[t.listId]?.color ?? null);
    }
    return [...counts].sort(([a, x], [b, y]) => y.n - x.n || a.localeCompare(b)).slice(0, 4);
  }, [events, blocks, tasks, lists, task.id, day]);

  const title = (c: FitChoice) =>
    c.kind === "extraDay" ? `Study on ${format(fromLocalDate(c.day), "EEEE d MMM")}`
    : c.kind === "lateEvenings" ? "Use two late evenings"
    : c.kind === "moveOthers" ? `Move ${c.moved.length} other ${c.moved.length === 1 ? "session" : "sessions"} later`
    : "Plan what fits";
  const sub = (c: FitChoice) =>
    c.kind === "extraDay" ? "A day you don’t usually plan. Only this date opens."
    : c.kind === "lateEvenings" ? `${c.days.map((d) => dayLabel(d)).join(" and ")}, after your usual hours.`
    : c.kind === "moveOthers" ? "The other deadlines stay on track."
    : `Places ${c.placed} ${c.placed === 1 ? "session" : "sessions"} now. ${task.title} shows “Behind by ${c.total - c.placed}” until you make room.`;
  const side = (c: FitChoice) =>
    c.kind === "extraDay" || c.kind === "lateEvenings" ? (c.used ? `${time(c.used.start)}–${time(c.used.end)}` : "")
    : c.kind === "moveOthers" ? `${c.moved.length} moved`
    : `${c.placed} of ${c.total}`;
  const count = chosen?.kind === "whatFits" ? chosen.placed : (whatFits?.kind === "whatFits" ? whatFits.total : sessions.length);
  const place = async () => {
    if (busy || !chosen) return;
    setBusy(true);
    try {
      if (chosen.kind === "whatFits") usePlanStudying.setState({ step: { kind: "placed", taskId: task.id, before } });
      else await chooseFit(task.id, chosen);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto p-[20px_22px]">
        <SheetHead task={task} extra={`${formatMinutes(totalMin)} of work`} onClose={() => void undoStudyPlan(task.id, before)} />
        <div className="flex flex-col gap-2.5">
          <span className="text-[length:var(--fs-lg)] font-[650] leading-[1.35] tracking-[-0.01em]">
            {formatMinutes(fitMin)} fits before {dayLabel(day)}. {formatMinutes(shortMin)} doesn’t.
          </span>
          <div aria-hidden className="flex h-1.5 gap-[3px]">
            <span className="rounded-[3px] bg-fg" style={{ flex: fitMin || 0.001 }} />
            <span className="rounded-[3px] border border-dashed border-border-strong bg-surface" style={{ flex: shortMin }} />
          </div>
          {fillers.length > 0 && (
            <>
              <span className="leading-[1.45] text-fg-2">This week is already full with:</span>
              <div className="flex flex-wrap gap-1.5">
                {fillers.map(([label, { n, color }]) => (
                  <span key={label} className="inline-flex h-6 items-center gap-1.5 rounded-[7px] border border-border bg-surface px-[9px] text-[length:var(--fs-xs)]">
                    <span aria-hidden className={`size-[7px] rounded-[2px] ${color ? "" : "bg-border-strong"}`} style={color ? { background: color } : undefined} />
                    {n > 1 ? `${n} × ${label}` : label}
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[length:var(--fs-xs)] font-semibold text-fg-2">Pick how to make room</legend>
          {shown.map((c, i) => {
            const on = chosen === c;
            return (
              <label key={c.kind} className={`relative flex cursor-pointer items-start gap-3 rounded-card border bg-surface px-3.5 py-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-text ${on ? "border-fg" : "border-border hover:border-border-strong"}`}>
                <input type="radio" name="make-room" checked={on} onChange={() => setPick(i)} className="sr-only" />
                <span aria-hidden className={`mt-px grid size-[18px] shrink-0 place-items-center rounded-full ${on ? "bg-fg" : "border border-control-border bg-surface"}`}>
                  <span className="size-1.5 rounded-full bg-surface" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
                  <span className="font-semibold">{title(c)}</span>
                  <span className="text-[length:var(--fs-xs)] leading-[1.4] text-fg-2">{sub(c)}</span>
                </span>
                <span className="whitespace-nowrap text-[length:var(--fs-xs)] font-[550] text-muted tabular-nums">{side(c)}</span>
              </label>
            );
          })}
        </fieldset>
      </div>
      <div className="flex justify-end gap-2 border-t border-border px-[22px] py-3.5">
        <button type="button" onClick={() => void undoStudyPlan(task.id, before)} className="btn btn-secondary">
          Cancel
        </button>
        <button type="button" disabled={busy || !chosen} onClick={() => void place()} className="btn btn-primary">
          Place {count} {count === 1 ? "session" : "sessions"}
        </button>
      </div>
    </>
  );
}
