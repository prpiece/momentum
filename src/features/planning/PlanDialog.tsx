import { useMyTasks } from "../../stores/members";
import { addDays, format } from "date-fns";
import { type ReactNode, useMemo, useState } from "react";
import { Dialog } from "../../components/ui/Dialog";
import type { CalItem } from "../../domain/calendar";
import { addDaysLocal, formatMinutes, formatTime, fromLocalDate, taskMinutes, todayLocal } from "../../domain/dates";
import { isBuild, isDoneOn, isScheduled } from "../../domain/habits";
import { deadlineOf, deadlineTrack, trackLabel } from "../../domain/onTrack";
import { dayItems } from "../../domain/periodStats";
import { overdueTasks, pickCandidates, shutdownSummary, todayPlan, triagePatch, type Triage } from "../../domain/planDay";
import type { TaskVM } from "../../domain/taskViews";
import { vocab } from "../../domain/weekFill";
import { setStatus, updateTask, useData } from "../../stores/data";
import { useFocus } from "../../stores/focus";
import { useHabits, valuesOf } from "../../stores/habits";
import { usePlan } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { go, openPlanning, openTask, useUi } from "../../stores/ui";
import { useCalendarItems } from "../calendar/useCalendarItems";
import { useDerived } from "../tasks/selectors";
import { TriageList } from "./TriageList";
import { trackFeature, trackFirst } from "../../stores/analytics";

const ESTIMATES = [15, 30, 60, 90];
const PLAN_OPTIONS = ["keep", "tomorrow", "someday", "drop"] as const;
const SHUT_OPTIONS = ["tomorrow", "someday", "drop"] as const;

/** Make `a` true for the task: a drop is "won't do", so choosing something else afterwards reopens it. */
function applyTriage(vm: TaskVM, a: Triage, today: string, was?: Triage) {
  if (a === "drop") return setStatus(vm.task.id, "wont_do");
  if (was === "drop") setStatus(vm.task.id, "open");
  updateTask(vm.task.id, triagePatch(vm, a, today));
}

/** Plan my day / Shut down (FEAT-03): optional, no scores. The rules are in domain/planDay.ts. Laid out like a page, shown in a wide dialog. */
export function PlanDialog() {
  const mode = useUi((s) => s.planning);
  if (!mode) return null;
  return (
    <Dialog label={mode === "plan" ? "Plan my day" : "Shut down"} width="max-w-[1040px]" onClose={() => openPlanning(null)}>
      <div className="flex flex-col gap-6 p-8 max-[719px]:p-5">{mode === "plan" ? <Plan /> : <Shutdown />}</div>
    </Dialog>
  );
}

function Head({ kicker, title, sub }: { kicker: string; title: string; sub: string }) {
  return (
    <header className="flex flex-col gap-2">
      <span className="text-[length:var(--fs-sm)] text-muted tabular-nums">{kicker}</span>
      <h2 className="t-title">{title}</h2>
      <p className="text-[length:var(--fs-lg)] text-fg-2">{sub}</p>
    </header>
  );
}

const Step = ({ n, children }: { n: number; children: ReactNode }) => (
  <h3 className="flex items-center gap-2 text-[length:var(--fs-base)] font-semibold">
    <span className="flex h-5 w-5 items-center justify-center rounded-full border border-border-strong text-[length:var(--fs-xs)] font-semibold text-fg-2">{n}</span>
    {children}
  </h3>
);

const Dot = ({ color, dim }: { color: string | null | undefined; dim?: boolean }) => (
  <span aria-hidden="true" className="h-[7px] w-[7px] shrink-0 rounded-[2px]" style={{ background: dim ? "transparent" : (color ?? "var(--border-strong)") }} />
);

const Foot = ({ children }: { children: ReactNode }) => <div className="flex justify-end gap-2">{children}</div>;

/** The timed things on a day, for the plan lists: events stay grey, tasks and plan blocks stand out. */
function useTimedItems(day: string): CalItem[] {
  const items = useCalendarItems(day, day);
  return useMemo(() => items.filter((i) => !i.allDay && i.start && i.end && (i.source === "task" || i.source === "plan" || i.source === "event")).sort((a, b) => a.start!.getTime() - b.start!.getTime()), [items]);
}

const Row = ({ time, dot, title, dim, end }: { time: string; dot: ReactNode; title: string; dim?: boolean; end?: ReactNode }) => (
  <li className={`grid grid-cols-[92px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-control border px-3 py-[9px] max-[719px]:grid-cols-[76px_minmax(0,1fr)_auto] ${dim ? "border-transparent" : "border-border bg-surface"}`}>
    <span className="text-[length:var(--fs-sm)] text-muted tabular-nums">{time}</span>
    <span className="flex min-w-0 items-center gap-2">
      {dot}
      <span className={`truncate ${dim ? "text-fg-2" : "font-medium"}`}>{title}</span>
    </span>
    <span className="text-[length:var(--fs-xs)] text-muted tabular-nums">{end}</span>
  </li>
);

const minutesOf = (i: CalItem) => Math.round((i.end!.getTime() - i.start!.getTime()) / 60000);

function Plan() {
  const derived = useDerived();
  const lists = useData((s) => s.lists);
  const tf = useSettings((s) => s.settings.timeFormat);
  const today = todayLocal();
  const now = useMemo(() => new Date(), []);
  // Fixed when the dialog opens, so a task you handle doesn't vanish from under its row.
  const [overdue] = useState(() => overdueTasks(derived.active, today));
  const [candidates] = useState(() => pickCandidates(derived.active, today));
  const [choices, setChoices] = useState<ReadonlyMap<string, Triage>>(new Map());
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const plan = useMemo(() => todayPlan(derived.active, today), [derived, today]);
  const timed = useTimedItems(today);
  const hour = now.getHours();
  const hello = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  // Untimed tasks on today that no plan block already places, including buffered triage/candidate choices.
  const shown = new Map(overdue.map((vm) => [vm.task.id, choices.get(vm.task.id) ?? "keep"] as const));
  const placed = new Set(timed.flatMap((i) => (i.plan ? [i.plan.taskId] : i.source === "task" ? [i.id] : [])));
  const anytime: TaskVM[] = [];
  for (const vm of [...plan.vms, ...overdue.filter((v) => shown.get(v.task.id) === "keep"), ...candidates.filter((v) => picked.has(v.task.id))]) {
    if (placed.has(vm.task.id)) continue;
    placed.add(vm.task.id);
    anytime.push(vm);
  }
  const mine = timed.filter((i) => i.source !== "event");
  const minutes = mine.reduce((n, i) => n + minutesOf(i), 0) + anytime.reduce((n, vm) => n + (taskMinutes({ schedule: vm.schedule, durationMin: vm.task.durationMin }) ?? 0), 0);
  const count = mine.length + anytime.length;
  const last = mine.reduce<Date | null>((m, i) => (!m || i.end! > m ? i.end! : m), null);

  const choose = (vm: TaskVM, a: Triage) => {
    setChoices((c) => new Map(c).set(vm.task.id, a));
  };
  // Apply buffered triage choices and picked candidates only when starting the day (Skip/Escape mutates nothing).
  const start = () => {
    for (const vm of overdue) applyTriage(vm, choices.get(vm.task.id) ?? "keep", today);
    for (const vm of candidates) if (picked.has(vm.task.id)) updateTask(vm.task.id, triagePatch(vm, "keep", today));
    if (count) trackFirst({ name: "day_first_scheduled", tasks_placed: count });
    trackFeature("plan:day");
    openPlanning(null);
  };

  return (
    <>
      <Head
        kicker={`Plan my day · ${format(now, "EEEE d MMMM")}, ${formatTime(now, tf)}`}
        title={overdue.length ? `${hello}. ${overdue.length} ${overdue.length === 1 ? "thing" : "things"} to sort first.` : `${hello}. Nothing left over from before.`}
        sub="Then check the plan and start. It takes about a minute."
      />
      <div className="grid gap-7 min-[720px]:grid-cols-2">
        <section className="flex flex-col gap-2.5">
          <Step n={1}>Sort the leftovers</Step>
          {overdue.length === 0 ? (
            <p className="text-fg-2">All sorted.</p>
          ) : (
            <>
              <TriageList items={overdue} options={PLAN_OPTIONS} choices={shown} onChoose={choose} keepLabel="Today" />
              <p className="text-[length:var(--fs-sm)] text-muted">Anything you leave alone goes to Today. K, T, S and D set the highlighted row.</p>
            </>
          )}
          {candidates.length > 0 && (
            <details className="mt-1">
              <summary className="cursor-pointer rounded-control text-[length:var(--fs-sm)] font-medium text-fg-2 focus-visible:outline-2 focus-visible:outline-accent-text">Add more to today ({candidates.length})</summary>
              <ul className="mt-1 max-h-[30vh] overflow-y-auto">
                {candidates.map((vm) => (
                  <li key={vm.task.id}>
                    <label className="flex min-h-9 items-center gap-2.5 rounded-control px-2 hover:bg-surface-2">
                      <input
                        type="checkbox"
                        checked={picked.has(vm.task.id)}
                        onChange={(e) => {
                          const on = e.target.checked;
                          setPicked((p) => {
                            const n = new Set(p);
                            if (on) n.add(vm.task.id);
                            else n.delete(vm.task.id);
                            return n;
                          });
                        }}
                      />
                      <Dot color={lists[vm.task.listId]?.color} />
                      <span className="min-w-0 flex-1 truncate">{vm.task.title}</span>
                      <span className="text-[length:var(--fs-sm)] text-muted tabular-nums">{vm.date ?? "no date"}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        <section className="flex flex-col gap-3 rounded-card border border-bg bg-surface-2 p-[18px]">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <Step n={2}>Today’s plan</Step>
            <span className="text-[length:var(--fs-sm)] text-fg-2 tabular-nums">
              {count} {count === 1 ? "block" : "blocks"}
              {minutes > 0 && ` · ${formatMinutes(Math.round(minutes))}`}
              {last && ` · done by ${formatTime(last, tf)}`}
            </span>
          </div>
          {timed.length + anytime.length === 0 ? (
            <p className="text-fg-2">Today is empty.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {timed.map((i) => (
                <Row
                  key={i.uid}
                  time={`${formatTime(i.start!, tf)}–${formatTime(i.end!, tf)}`}
                  dot={<Dot color={i.color} dim={i.source === "event"} />}
                  title={i.title}
                  dim={i.source === "event"}
                  end={i.source === "event" ? null : formatMinutes(minutesOf(i))}
                />
              ))}
              {anytime.map((vm) => {
                const min = taskMinutes({ schedule: vm.schedule, durationMin: vm.task.durationMin });
                return (
                  <Row
                    key={`${vm.task.id}:${vm.key ?? ""}`}
                    time="Anytime"
                    dot={<Dot color={lists[vm.task.listId]?.color} />}
                    title={vm.task.title}
                    end={
                      vm.schedule.kind === "timed" || vm.task.recurrence ? (
                        min ? formatMinutes(min) : null
                      ) : (
                        <span className="seg" role="group" aria-label={`Estimate for ${vm.task.title}`}>
                          {ESTIMATES.map((m) => (
                            <button key={m} type="button" className={`seg-item ${min === m ? "is-on" : ""}`} aria-pressed={min === m} onClick={() => updateTask(vm.task.id, { durationMin: m })}>
                              {formatMinutes(m)}
                            </button>
                          ))}
                        </span>
                      )
                    }
                  />
                );
              })}
            </ul>
          )}
          <p className="mt-auto text-[length:var(--fs-sm)] text-muted">
            Open the{" "}
            <button type="button" className="rounded-xs underline focus-visible:outline-2 focus-visible:outline-accent-text" onClick={() => (openPlanning(null), go("calendar"))}>
              calendar
            </button>{" "}
            to move a block. {plan.unestimated > 0 && `${plan.unestimated} without an estimate.`}
          </p>
        </section>
      </div>
      <Foot>
        <button type="button" className="btn btn-secondary" onClick={() => openPlanning(null)}>Skip</button>
        <button type="button" className="btn btn-primary" onClick={start}>Start the day</button>
      </Foot>
    </>
  );
}

function Shutdown() {
  const derived = useDerived();
  const tasks = useMyTasks();
  const lists = useData((s) => s.lists);
  const sessions = useFocus((s) => s.sessions);
  const blocks = usePlan((s) => s.blocks);
  const habits = useHabits((s) => s.habits);
  const checkins = useHabits((s) => s.checkins);
  const { timeFormat: tf, weekStart: ws, weekFill } = useSettings((s) => s.settings);
  const words = vocab(weekFill);
  const today = todayLocal();
  const tomorrow = addDaysLocal(today, 1);
  const now = useMemo(() => new Date(), []);
  const sum = useMemo(() => shutdownSummary(Object.values(tasks), Object.values(sessions), derived.active, today), [tasks, sessions, derived, today]);
  const [sweep] = useState(() => sum.left); // fixed on open, so the sweep isn't reshuffled while you work through it
  const [choices, setChoices] = useState<ReadonlyMap<string, Triage>>(new Map());
  const items = useMemo(() => dayItems(today, tasks, Object.values(blocks)), [today, tasks, blocks]);
  const doneN = items.filter((i) => i.done).length;
  const next = useTimedItems(tomorrow).filter((i) => i.source !== "event");
  const nextEnd = next.reduce<Date | null>((m, i) => (!m || i.end! > m ? i.end! : m), null);
  const choiceOf = (vm: TaskVM): Triage => choices.get(vm.task.id) ?? "tomorrow";
  const joining = sweep.filter((vm) => choiceOf(vm) === "tomorrow");
  const dayName = format(addDays(fromLocalDate(today), 1), "EEEE");

  // Deadlines after today, with how their planned work is keeping pace; ones finished today show as done.
  const deadlines = useMemo(() => {
    const plan = Object.values(blocks);
    return Object.values(tasks)
      .filter((t) => !t.deletedAt && !t.generatedFrom && t.status !== "wont_do" && deadlineOf(t) && (t.status === "open" ? deadlineOf(t)! > today : sum.done.some((d) => d.id === t.id)))
      .sort((a, b) => (deadlineOf(a) ?? "").localeCompare(deadlineOf(b) ?? ""))
      .slice(0, 4)
      .map((t) => ({ t, track: deadlineTrack(t, tasks, plan, now) }));
  }, [tasks, blocks, today, now, sum.done]);

  const habitList = useMemo(() => Object.values(habits).filter((h) => !h.archived && isBuild(h) && isScheduled(h, today)), [habits, today]);
  const habitOpen = habitList.filter((h) => !isDoneOn(h, valuesOf(checkins[h.id]), today, ws));

  const finish = () => {
    for (const vm of sweep) applyTriage(vm, choiceOf(vm), today);
    openPlanning(null);
  };
  const shown = new Map(sweep.map((vm) => [vm.task.id, choiceOf(vm)] as const));
  const left = sweep.length;

  return (
    <>
      <Head
        kicker={`Shut down · ${format(now, "EEEE d MMMM")}, ${formatTime(now, tf)}`}
        title={items.length ? `${doneN} of ${items.length} ${words.session}s done.` : `${sum.done.length} ${sum.done.length === 1 ? "task" : "tasks"} done today.`}
        sub={`${formatMinutes(Math.round(sum.focusMinutes))} of focus today. ${left === 0 ? "Nothing left over" : left === 1 ? "One thing left over" : `${left} things left over`}, and tomorrow is ${next.length ? "already planned" : "still open"}.`}
      />
      <div className="grid gap-7 min-[720px]:grid-cols-[1.1fr_1fr]">
        <div className="flex flex-col gap-5">
          {deadlines.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-[length:var(--fs-sm)] font-semibold text-fg-2">Your deadlines after today</h3>
              <ul className="overflow-hidden rounded-card border border-border">
                {deadlines.map(({ t, track }, i) => {
                  const d = deadlineOf(t)!;
                  const label = t.status === "done" ? "Done" : trackLabel(track);
                  const sub = [track.kind === "track" && track.total > 0 ? `${track.done} of ${track.total} ${words.session}s` : null, format(fromLocalDate(d), "EEE d MMM")].filter(Boolean).join(" · ");
                  return (
                    <li key={t.id} className={`flex items-center gap-3 px-3.5 py-3 ${i ? "border-t border-bg" : ""}`}>
                      <Dot color={lists[t.listId]?.color} />
                      <button type="button" onClick={() => openTask(t.id)} className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-xs text-left">
                        <span className="truncate font-semibold">{t.title}</span>
                        <span className="text-[length:var(--fs-sm)] text-fg-2">{sub}</span>
                      </button>
                      {label && <span className={`text-[length:var(--fs-sm)] font-medium ${track.kind === "track" && track.state === "behind" ? "text-danger" : "text-fg-2"}`}>{label}</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {left > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-[length:var(--fs-sm)] font-semibold text-fg-2">Left over</h3>
              <TriageList items={sweep} options={SHUT_OPTIONS} choices={shown} onChoose={(vm, a) => setChoices((c) => new Map(c).set(vm.task.id, a))} />
              <p className="text-[length:var(--fs-sm)] text-muted">T, S and D set the highlighted row.</p>
            </section>
          )}
          {habitList.length > 0 && (
            <div className="flex items-center gap-2.5 rounded-card border border-border px-3.5 py-3">
              <span className="min-w-0 flex-1">
                <span className="font-semibold">
                  Habits {habitList.length - habitOpen.length} of {habitList.length}
                </span>
                {habitOpen.length > 0 && (
                  <span className="text-fg-2">
                    {" "}
                    · {habitOpen[0].name}
                    {habitOpen.length > 1 ? ` and ${habitOpen.length - 1} more` : ""} still open
                  </span>
                )}
              </span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => (openPlanning(null), go("habits"))}>Check in</button>
            </div>
          )}
        </div>
        <section className="flex flex-col gap-3 rounded-card border border-bg bg-surface-2 p-[18px]">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-[length:var(--fs-lg)] font-semibold">{next.length ? `${dayName} is planned` : `${dayName} is open`}</h3>
            {nextEnd && <span className="text-[length:var(--fs-sm)] text-fg-2 tabular-nums">done by {formatTime(nextEnd, tf)}</span>}
          </div>
          {next.length > 0 && (
            <ul className="flex flex-col gap-1.5">
              {next.map((i) => (
                <Row key={i.uid} time={`${formatTime(i.start!, tf)}–${formatTime(i.end!, tf)}`} dot={<Dot color={i.color} />} title={i.title} />
              ))}
            </ul>
          )}
          {joining.length > 0 && <p className="text-[length:var(--fs-sm)] text-fg-2">{joining.length === 1 ? joining[0].task.title : `${joining.length} left over`} joins tomorrow if you leave it on Tomorrow.</p>}
        </section>
      </div>
      <Foot>
        <button type="button" className="btn btn-secondary" onClick={() => openPlanning(null)}>Not yet</button>
        <button type="button" className="btn btn-primary" onClick={finish}>Finish the day</button>
      </Foot>
    </>
  );
}
