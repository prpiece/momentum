import { CalendarDays, GraduationCap, Minus, Plus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { addDaysLocal, daysBetween, formatMinutes, formatTime, fromLocalDate, todayLocal } from "../../domain/dates";
import { calendarItems } from "../../domain/calendar";
import { learnDurations, learnedFor } from "../../domain/learnDurations";
import { deadlineOf } from "../../domain/onTrack";
import { planStudy, studyDay, summarizeSessions, workingMinutes, type StudyPlanTask } from "../../domain/study";
import type { Task } from "../../domain/types";
import { vocab } from "../../domain/weekFill";
import { updateTask, useData } from "../../stores/data";
import { useFocus } from "../../stores/focus";
import { useSettings } from "../../stores/settings";
import { closePlanStudying, openPlanStudying, placeStudyPlan, undoStudyPlan, usePlanStudying } from "../../stores/study";
import { DoesntFitStep } from "./DoesntFitStep";
import { dayLabel, inDays } from "./format";
import { PlacedStep } from "./PlacedStep";

export { openPlanStudying };

/** Plan studying (v2, mocks 12–14): a sheet at the right edge. Mounted once; `openPlanStudying(taskId?)` opens it. */
export function PlanStudyingSheet() {
  const step = usePlanStudying((s) => s.step);
  const tasks = useData((s) => s.tasks);
  const task = step.kind === "closed" || step.kind === "pick" ? null : tasks[step.taskId];
  const missing = step.kind !== "closed" && step.kind !== "pick" && (!task || !!task.deletedAt);
  useEffect(() => {
    if (missing) closePlanStudying();
  }, [missing]);
  if (step.kind === "closed" || missing) return null;
  const onDismiss = step.kind === "doesntFit" ? () => void undoStudyPlan(step.taskId, step.before) : closePlanStudying;
  return (
    <Sheet onDismiss={onDismiss}>
      {step.kind === "pick" ? <PickStep /> : step.kind === "form" ? <FormStep task={task!} /> : step.kind === "placed" ? <PlacedStep task={task!} before={step.before} /> : <DoesntFitStep task={task!} shortMin={step.shortMin} before={step.before} />}
    </Sheet>
  );
}

function Sheet({ children, onDismiss }: { children: ReactNode; onDismiss: () => void }) {
  const ref = useRef<HTMLElement>(null);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("[autofocus], button:not([disabled])")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || ref.current !== [...document.querySelectorAll("[role=dialog]")].pop()) return;
      e.stopPropagation();
      dismissRef.current();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      prev?.focus?.();
    };
  }, []);
  return createPortal(
    <div className="anim-fade fixed inset-0 z-50 bg-[var(--scrim)]" onPointerDown={(e) => e.target === e.currentTarget && dismissRef.current()}>
      <section
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={vocab(useSettings.getState().settings.weekFill).plan}
        className="absolute bottom-2 right-2 top-2 flex w-[460px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-panel border border-border bg-surface shadow-float max-[719px]:inset-x-0 max-[719px]:bottom-0 max-[719px]:top-auto max-[719px]:max-h-[92vh] max-[719px]:w-full max-[719px]:max-w-none max-[719px]:rounded-b-none"
      >
        {children}
      </section>
    </div>,
    document.body,
  );
}

/** The sheet's head: the action name, the task, its course and date. */
export function SheetHead({ task, extra, onClose }: { task: Task; extra?: string; onClose?: () => void }) {
  const fill = useSettings((s) => s.settings.weekFill);
  const timeFormat = useSettings((s) => s.settings.timeFormat);
  const list = useData((s) => s.lists[task.listId]);
  const day = deadlineOf(task);
  const at = task.schedule.kind === "timed" ? `, ${formatTime(new Date(task.schedule.start), timeFormat)}` : "";
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1.5">
        <span className="flex items-center gap-1.5 text-[length:var(--fs-xs)] font-semibold text-fg-2">
          <GraduationCap size={14} strokeWidth={1.75} /> {vocab(fill).plan}
        </span>
        <h2 className="t-heading truncate text-[length:var(--fs-xl)]">{task.title}</h2>
        <span className="flex items-center gap-1.5 text-fg-2 tabular-nums">
          {list?.color && <span aria-hidden className="size-[7px] shrink-0 rounded-[2px]" style={{ background: list.color }} />}
          {[list?.name, day && `${dayLabel(day)}${at}`, day && inDays(daysBetween(todayLocal(), day)), extra].filter(Boolean).join(" · ")}
        </span>
      </div>
      <button type="button" aria-label="Close" onClick={onClose ?? closePlanStudying} className="btn btn-ghost btn-sm icon-btn bg-surface-2">
        <X size={16} strokeWidth={1.75} />
      </button>
    </div>
  );
}

/** No task given: which deadline to plan for. */
function PickStep() {
  const tasks = useData((s) => s.tasks);
  const lists = useData((s) => s.lists);
  const fill = useSettings((s) => s.settings.weekFill);
  const today = todayLocal();
  const due = useMemo(
    () =>
      Object.values(tasks)
        .filter((t) => t.status === "open" && !t.deletedAt && !t.generatedFrom && (deadlineOf(t) ?? "") >= today)
        .sort((a, b) => (deadlineOf(a) ?? "").localeCompare(deadlineOf(b) ?? "")),
    [tasks, today],
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 p-[20px_22px]">
      <div className="flex items-start justify-between">
        <div className="flex flex-col gap-1.5">
          <span className="flex items-center gap-1.5 text-[length:var(--fs-xs)] font-semibold text-fg-2">
            <GraduationCap size={14} strokeWidth={1.75} /> {vocab(fill).plan}
          </span>
          <h2 className="t-heading text-[length:var(--fs-xl)]">Which deadline?</h2>
        </div>
        <button type="button" aria-label="Close" onClick={closePlanStudying} className="btn btn-ghost btn-sm icon-btn bg-surface-2">
          <X size={16} strokeWidth={1.75} />
        </button>
      </div>
      {due.length ? (
        <ul className="flex min-h-0 flex-col overflow-y-auto rounded-card border border-border">
          {due.map((t) => (
            <li key={t.id} className="border-b border-border last:border-b-0">
              <button type="button" onClick={() => openPlanStudying(t.id)} className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left hover:bg-surface-2">
                {lists[t.listId]?.color && <span aria-hidden className="size-[7px] shrink-0 rounded-[2px]" style={{ background: lists[t.listId].color ?? undefined }} />}
                <span className="min-w-0 flex-1 truncate font-medium">{t.title}</span>
                <span className="text-[length:var(--fs-xs)] text-fg-2 tabular-nums">{dayLabel(deadlineOf(t)!)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-fg-2">Nothing has a deadline yet. Add one, like “Chem final Dec 22 exam 9h”, then plan it here.</p>
      )}
    </div>
  );
}

const LENGTHS = [30, 45, 60] as const;
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const; // Monday first, as the mock
const LETTER = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAME = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const weekdayOf = (d: string) => fromLocalDate(d).getDay();

/** The form (mock 12): total time, session length, weekdays, finish-by, the month preview, and Place. */
function FormStep({ task }: { task: Task }) {
  const settings = useSettings((s) => s.settings);
  const tasks = useData((s) => s.tasks);
  const events = useData((s) => s.events);
  const focus = useFocus((s) => s.sessions);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = todayLocal();
  const prefs = settings.study;
  const existing = task.study.kind === "plan" ? task.study : null;
  const storedDay = studyDay(task, zone);
  const [customDay, setCustomDay] = useState(() => storedDay ?? addDaysLocal(today, 14));
  const examDay = storedDay ?? customDay;
  const hours = settings.autoPlan.workingHours;

  const [target, setTarget] = useState(existing?.targetMin ?? prefs.subjectMin[task.listId] ?? task.durationMin ?? 360);
  const [length, setLength] = useState(existing?.sessionMin ?? prefs.sessionMin);
  const [days, setDays] = useState<number[]>(existing?.days ?? WEEK.filter((d) => (hours[d] ?? []).length));
  const [finishBy, setFinishBy] = useState(addDaysLocal(examDay, -(existing?.leadDays ?? prefs.leadDays)));
  const [busy, setBusy] = useState(false);
  const leadDays = Math.max(0, Math.min(60, daysBetween(finishBy, examDay)));
  const mode = existing?.mode ?? "exam";
  const weight = existing?.weight ?? 2;
  const plan: StudyPlanTask = useMemo(() => ({ kind: "plan", mode, targetMin: target, weight, leadDays, paused: false, days, sessionMin: length }), [mode, target, weight, leadDays, days, length]);

  const learned = useMemo(() => {
    if (settings.learn.mode === "off") return null;
    const l = learnedFor(learnDurations(Object.values(tasks), Object.values(focus), settings.learn), task.listId, settings.learn.useGlobal);
    return l.kind === "learned" && Math.abs(l.factor - 1) >= 0.1 ? l : null;
  }, [tasks, focus, settings.learn, task.listId]);
  const suggested = learned ? Math.max(30, Math.round((target * learned.factor) / 30) * 30) : null;

  const preview = useMemo(() => {
    const sessions = Object.values(tasks).filter((t) => t.generatedFrom === task.id && !t.deletedAt);
    const s = summarizeSessions(sessions, today, zone);
    const r = planStudy({
      today,
      tasks: [{ id: task.id, listId: task.listId, plan, day: examDay, doneMin: s.doneMin, heldMin: s.heldMin }],
      prefs,
      room: (d) => workingMinutes(hours[weekdayOf(d)] ?? []),
    });
    const byDay = new Map<string, number[]>();
    for (const w of r.wanted) byDay.set(w.day, [...(byDay.get(w.day) ?? []), w.minutes]);
    return { byDay, count: r.wanted.length, short: r.short[task.id] ?? 0 };
  }, [tasks, task.id, task.listId, today, zone, examDay, prefs, hours, plan]);

  const placedDays = useMemo(() => [...preview.byDay.keys()].sort(), [preview.byDay]);
  const busiest = [...preview.byDay].sort(([a, x], [b, y]) => y.reduce((m, n) => m + n, 0) - x.reduce((m, n) => m + n, 0) || a.localeCompare(b))[0];
  const eventCount = useMemo(() => {
    if (!placedDays.length) return 0;
    return calendarItems({ tasks: [], events: Object.values(events), colorOf: () => "", showCompleted: false }, placedDays[0], placedDays[placedDays.length - 1]).filter((i) => !i.allDay).length;
  }, [events, placedDays]);

  const onPlace = async () => {
    if (busy || !days.length || !preview.count) return;
    setBusy(true);
    try {
      if (!storedDay) updateTask(task.id, { deadline: examDay });
      const st = useSettings.getState();
      if (!st.settings.autoPlan.on) st.update({ autoPlan: { ...st.settings.autoPlan, on: true } });
      await placeStudyPlan(task.id, plan);
    } finally {
      setBusy(false);
    }
  };

  const step = 30;
  const toggleDay = (d: number) => setDays((ds) => (ds.includes(d) ? ds.filter((x) => x !== d) : [...ds, d]));
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto p-[20px_22px]">
        <SheetHead task={task} />
        <div className="flex flex-col rounded-card border border-border">
          <div className="flex flex-col gap-2.5 p-3.5">
            <div className="flex items-center justify-between">
              <span className="font-[550]">Total study time</span>
              <div className="flex items-center overflow-hidden rounded-[9px] border border-border">
                <button type="button" aria-label="Less" onClick={() => setTarget((t) => Math.max(step, t - step))} className="grid size-[30px] place-items-center text-fg-2 hover:bg-surface-2">
                  <Minus size={14} />
                </button>
                <span aria-live="polite" className="min-w-11 border-x border-border px-1.5 text-center font-[650] leading-[30px] tabular-nums">{formatMinutes(target)}</span>
                <button type="button" aria-label="More" onClick={() => setTarget((t) => t + step)} className="grid size-[30px] place-items-center text-fg-2 hover:bg-surface-2">
                  <Plus size={14} />
                </button>
              </div>
            </div>
            {learned && suggested !== null && suggested !== target && (
              <span className="flex flex-wrap items-center gap-x-2 rounded-[9px] bg-surface-2 px-2.5 py-2 text-[length:var(--fs-xs)] leading-[1.4] text-fg-2">
                Suggested from your last {learned.count} finished tasks here: you needed about {Math.round(Math.abs(learned.factor - 1) * 100)}% {learned.factor > 1 ? "more" : "less"} time than you planned.
                <button type="button" onClick={() => setTarget(suggested)} className="rounded-xs font-semibold text-accent-text hover:underline">
                  Use {formatMinutes(suggested)}
                </button>
              </span>
            )}
          </div>
          <Row label="Session length">
            <div role="radiogroup" aria-label="Session length" className="seg">
              {LENGTHS.map((m) => (
                <button key={m} type="button" role="radio" aria-checked={length === m} onClick={() => setLength(m)} className={`seg-item h-[26px] px-[11px] ${length === m ? "is-on" : ""}`}>
                  {formatMinutes(m)}
                </button>
              ))}
            </div>
          </Row>
          <Row label="Study on">
            <div className="flex gap-1">
              {WEEK.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={days.includes(d)}
                  aria-label={DAY_NAME[d]}
                  onClick={() => toggleDay(d)}
                  className={`size-7 rounded-control text-[length:var(--fs-xs)] font-semibold ${days.includes(d) ? "bg-fg text-surface" : "border border-border bg-surface text-muted hover:text-fg"}`}
                >
                  {LETTER[d]}
                </button>
              ))}
            </div>
          </Row>
          {!storedDay && (
            <Row label="Deadline">
              <label className="flex h-[30px] items-center gap-1.5 rounded-[9px] border border-border px-2.5">
                <CalendarDays size={14} strokeWidth={1.75} className="text-muted" />
                <span className="sr-only">Deadline</span>
                <input
                  type="date"
                  value={customDay}
                  min={addDaysLocal(today, 1)}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setCustomDay(e.target.value);
                    setFinishBy((f) => (f > e.target.value ? e.target.value : f));
                  }}
                  className="bg-transparent tabular-nums outline-none focus-visible:outline-2 focus-visible:outline-accent-text"
                />
              </label>
            </Row>
          )}
          <Row label="Finish by">
            <label className="flex h-[30px] items-center gap-1.5 rounded-[9px] border border-border px-2.5">
              <CalendarDays size={14} strokeWidth={1.75} className="text-muted" />
              <span className="sr-only">Finish by</span>
              <input type="date" value={finishBy} min={today} max={examDay} onChange={(e) => e.target.value && setFinishBy(e.target.value)} className="bg-transparent tabular-nums outline-none focus-visible:outline-2 focus-visible:outline-accent-text" />
            </label>
          </Row>
        </div>
        <MonthPreview from={today} examDay={examDay} byDay={preview.byDay} count={preview.count} length={length} />
        <p className="leading-[1.45] text-fg-2">
          {placedDays.length
            ? `${dayLabel(placedDays[0])} to ${dayLabel(placedDays[placedDays.length - 1])}${eventCount ? `, around ${eventCount} ${eventCount === 1 ? "event" : "events"}` : ""}. Busiest day is ${dayLabel(busiest[0])} with ${formatMinutes(busiest[1].reduce((m, n) => m + n, 0))}.`
            : "No day has room before the finish date. Pick more days or a later finish date."}
          {preview.short > 0 && ` ${formatMinutes(preview.short)} doesn’t fit.`}
        </p>
      </div>
      <div className="flex justify-end gap-2 border-t border-border px-[22px] py-3.5">
        <button type="button" onClick={closePlanStudying} className="btn btn-secondary">
          Cancel
        </button>
        <button type="button" disabled={busy || !days.length || !preview.count} onClick={() => void onPlace()} className="btn btn-primary">
          {busy ? "Placing…" : `Place ${preview.count} ${preview.count === 1 ? "session" : "sessions"}`}
        </button>
      </div>
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-bg px-3.5 py-3">
      <span className="font-[550]">{label}</span>
      {children}
    </div>
  );
}

/** Weeks from this Monday to the exam's week, a dot per session; the exam day is marked. */
function MonthPreview({ from, examDay, byDay, count, length }: { from: string; examDay: string; byDay: Map<string, number[]>; count: number; length: number }) {
  const start = addDaysLocal(from, -((weekdayOf(from) + 6) % 7));
  const weeks = Math.min(8, Math.ceil((daysBetween(start, examDay) + 1) / 7));
  const cells = Array.from({ length: weeks * 7 }, (_, i) => addDaysLocal(start, i));
  return (
    <div className="flex flex-col gap-2.5 rounded-card border border-bg bg-surface-2 p-3.5">
      <div className="flex justify-between text-[length:var(--fs-xs)]">
        <span className="font-semibold text-fg-2">Preview</span>
        <span className="text-muted tabular-nums">
          {count} {count === 1 ? "session" : "sessions"} · {formatMinutes(length)} each
        </span>
      </div>
      <div aria-hidden className="grid grid-cols-7 gap-1 text-center text-[10.5px] text-muted">
        {WEEK.map((d) => (
          <span key={d}>{LETTER[d]}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d) => {
          const n = byDay.get(d)?.length ?? 0;
          const exam = d === examDay;
          const past = d < from || d > examDay;
          return (
            <div
              key={d}
              title={n ? `${dayLabel(d)}: ${n} ${n === 1 ? "session" : "sessions"}` : exam ? `${dayLabel(d)}: the deadline` : undefined}
              className={`flex h-8 flex-col items-center justify-center gap-[3px] rounded-[7px] border text-[10.5px] font-medium tabular-nums ${exam ? "border-fg bg-fg text-surface" : n ? "border-border bg-surface text-fg" : "border-border text-muted"} ${past && !exam ? "opacity-50" : ""}`}
            >
              <span>{exam ? "Exam" : fromLocalDate(d).getDate()}</span>
              {n > 0 && (
                <span className="flex gap-0.5">
                  {Array.from({ length: Math.min(3, n) }, (_, i) => (
                    <span key={i} className="size-1 rounded-full bg-accent" />
                  ))}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
