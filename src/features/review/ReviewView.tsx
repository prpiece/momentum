import { useMyTasks } from "../../stores/members";
import { addDays, format } from "date-fns";
import { type ReactNode, useMemo } from "react";
import { PageHead } from "../../components/ui/PageHead";
import { currentBlocks } from "../../domain/autoPlan";
import { daysBetween, formatMinutes, fromLocalDate, relativeDayLabel, toLocalDate, todayLocal } from "../../domain/dates";
import { deadlineTrack } from "../../domain/onTrack";
import { busiestDay, deadlinesMet, perfectDays, rangeDays, reviewWeek, sumRange } from "../../domain/periodStats";
import { triagePatch } from "../../domain/planDay";
import { weeklyReview } from "../../domain/review";
import { completedPerDay, focusPerDay } from "../../domain/stats";
import type { TaskVM } from "../../domain/taskViews";
import { deleteTasks, restoreTasks, setStatus, updateTask, useData } from "../../stores/data";
import { useFocus } from "../../stores/focus";
import { usePlan } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { go, openTask, toast } from "../../stores/ui";
import { useDerived } from "../tasks/selectors";

const SHOWN = 8;

/** Weekly review (FEAT-04): the week just done as numbers, then checklist sections that are plain selectors over live tasks. Nothing here is stored. */
export function ReviewView() {
  const derived = useDerived();
  const tasks = useMyTasks();
  const lists = useData((s) => s.lists);
  const sessions = useFocus((s) => s.sessions);
  const blocks = usePlan((s) => s.blocks);
  const ws = useSettings((s) => s.settings.weekStart);
  const today = todayLocal();
  const now = useMemo(() => new Date(), [today]);
  const r = useMemo(() => weeklyReview(derived.active, Object.values(tasks), today, ws), [derived, tasks, today, ws]);

  const stats = useMemo(() => {
    const { week, prev } = reviewWeek(today, ws);
    const all = Object.values(tasks);
    const n = daysBetween(prev.from, week.to) + 1;
    const done = completedPerDay(all, week.to, n);
    const focus = focusPerDay(Object.values(sessions), week.to, n);
    const days = rangeDays(week).filter((d) => d <= today);
    return {
      week,
      done: sumRange(done, week),
      before: sumRange(done, prev),
      focus: sumRange(focus, week),
      busiest: busiestDay(focus, week),
      met: deadlinesMet(all, week, today),
      perfect: perfectDays(days, tasks, Object.values(blocks)).count,
    };
  }, [tasks, sessions, blocks, today, ws]);

  const planned = useMemo(() => new Set(currentBlocks(Object.values(blocks)).map((b) => b.taskId)), [blocks]);
  const tomorrowName = format(addDays(fromLocalDate(today), 1), "EEEE");
  const act = {
    done: (vm: TaskVM) => setStatus(vm.task.id, "done", vm.key),
    tomorrow: (vm: TaskVM) => updateTask(vm.task.id, triagePatch(vm, "tomorrow", today)),
    someday: (vm: TaskVM) => updateTask(vm.task.id, triagePatch(vm, "someday", today)),
    open: (vm: TaskVM) => openTask(vm.task.id, vm.key),
    del: (vm: TaskVM) => {
      const ids = deleteTasks([vm.task.id]);
      toast("Moved to Trash", { label: "Undo", run: () => restoreTasks(ids) });
    },
  };
  const delta = stats.done - stats.before;
  const dayLabel = (d: string) => format(fromLocalDate(d), "EEE d MMM");
  const dot = (vm: TaskVM) => lists[vm.task.listId]?.color;
  const listName = (vm: TaskVM) => lists[vm.task.listId]?.name;

  return (
    <div className="h-full overflow-y-auto px-[var(--gutter)] pb-10 pt-2">
      <div className="mx-auto flex max-w-[1040px] flex-col gap-5">
        <PageHead title="Last week, and the week ahead" sub={`Weekly review · ${format(fromLocalDate(today), "EEEE d MMMM")}`}>
          <button type="button" className="btn btn-primary" onClick={() => go("today")}>Done reviewing</button>
        </PageHead>

        <dl className="grid grid-cols-2 overflow-hidden rounded-panel border border-border min-[720px]:grid-cols-4">
          <Tile label="Tasks done" value={stats.done} note={delta === 0 ? "Same as the week before" : `${Math.abs(delta)} ${delta > 0 ? "more" : "fewer"} than the week before`} />
          <Tile label="Focus time" value={formatMinutes(Math.round(stats.focus))} note={stats.busiest ? `Most on ${format(fromLocalDate(stats.busiest.start), "EEEE")}` : "No focus yet"} />
          <Tile label="Deadlines met" value={stats.met.total ? `${stats.met.met.length} of ${stats.met.total}` : "None due"} note={stats.met.met.map((t) => t.title).slice(0, 2).join(", ") || "Nothing was due"} />
          <Tile label="Perfect days" value={stats.perfect} note="Every block done" />
        </dl>

        <div className="grid items-start gap-x-7 gap-y-5 min-[720px]:grid-cols-2">
          <Section title="Overdue" items={r.overdue} empty="Nothing overdue." main={{ label: `Do ${tomorrowName}`, run: act.tomorrow }} more={["done", "someday", "del"]} act={act} sub={(vm) => [vm.date ? `Was due ${relativeDayLabel(vm.date, today)}` : null, listName(vm)].filter(Boolean).join(" · ")} dot={dot} />
          <Section
            title="Due next week"
            items={r.nextWeek}
            empty="Nothing planned yet."
            main={(vm) => {
              const t = deadlineTrack(vm.task, tasks, Object.values(blocks), now);
              return t.kind === "track" && t.state === "behind" ? { label: "Catch up", run: act.open } : planned.has(vm.task.id) || vm.schedule.kind === "timed" ? { label: "Open", run: act.open } : { label: "Plan it", run: act.open };
            }}
            more={["done", "tomorrow", "someday"]}
            act={act}
            dot={dot}
            sub={(vm) => {
              const t = deadlineTrack(vm.task, tasks, Object.values(blocks), now);
              const day = vm.date ? dayLabel(vm.date) : "";
              return (
                <>
                  {day}
                  {t.kind === "track" && t.state === "behind" ? (
                    <span className="ml-1.5 inline-flex h-5 items-center rounded-full bg-danger-soft px-2 text-[length:var(--fs-xs)] font-semibold text-danger">Behind by {t.behindBy}</span>
                  ) : planned.has(vm.task.id) || vm.schedule.kind === "timed" ? (
                    " · planned"
                  ) : (
                    " · not planned yet"
                  )}
                </>
              );
            }}
          />
          <Section title="Waiting on someone" items={r.followUps} empty="No one to chase." main={{ label: "Follow up", run: act.open }} more={["done", "del"]} act={act} dot={dot} sub={(vm) => [vm.task.waiting?.kind === "person" ? `Waiting on ${vm.task.waiting.who}` : null, listName(vm)].filter(Boolean).join(" · ")} />
          <Section title="Sitting in Inbox" items={r.staleInbox} empty="Inbox is fresh." main={{ label: "Someday", run: act.someday }} more={["done", "tomorrow", "del"]} act={act} dot={dot} sub={(vm) => `${daysBetween(toLocalDate(new Date(vm.task.createdAt)), today)} days old`} />
          <Section title="Someday" items={r.someday} empty="Nothing parked." hint="Anything worth doing now?" main={{ label: "Do tomorrow", run: act.tomorrow }} more={["done", "del"]} act={act} dot={dot} sub={listName} />
        </div>
      </div>
    </div>
  );
}

const Tile = ({ label, value, note }: { label: string; value: ReactNode; note: string }) => (
  <div className="flex flex-col gap-1 border-l border-bg px-[18px] py-3.5 first:border-l-0 max-[719px]:nth-[3]:border-l-0">
    <dt className="text-[length:var(--fs-sm)] text-muted">{label}</dt>
    <dd className="t-stat text-[length:var(--fs-xl)] leading-[var(--lh-xl)]">{value}</dd>
    <span className="truncate text-[length:var(--fs-xs)] text-muted">{note}</span>
  </div>
);

type Act = "done" | "tomorrow" | "someday" | "del" | "open";
const LABEL: Record<Act, string> = { done: "Done", tomorrow: "Tomorrow", someday: "Someday", del: "Delete", open: "Open" };
type Main = { label: string; run: (vm: TaskVM) => void };

/** A review section: the row's one quick action is a button; the rest of the old actions appear on hover or focus. */
function Section({ title, items, empty, hint, main, more, act, sub, dot }: { title: string; items: TaskVM[]; empty: string; hint?: string; main: Main | ((vm: TaskVM) => Main); more: Act[]; act: Record<Act, (vm: TaskVM) => void>; sub?: (vm: TaskVM) => ReactNode; dot: (vm: TaskVM) => string | null | undefined }) {
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <h3 className="flex items-center gap-1.5 text-[length:var(--fs-sm)] font-semibold text-fg-2">
        {title}
        <span className="font-medium text-muted tabular-nums">{items.length}</span>
      </h3>
      {items.length === 0 ? (
        <p className="rounded-card border border-border px-3.5 py-3 text-[length:var(--fs-sm)] text-muted">{empty}</p>
      ) : (
        <>
          {hint && <p className="text-[length:var(--fs-sm)] text-muted">{hint}</p>}
          <ul className="overflow-hidden rounded-card border border-border">
            {items.slice(0, SHOWN).map((vm, i) => {
              const m = typeof main === "function" ? main(vm) : main;
              return (
                <li key={`${vm.task.id}:${vm.key ?? ""}`} className={`group flex flex-wrap items-center gap-x-3 gap-y-1 py-[11px] pl-3.5 pr-3 ${i ? "border-t border-bg" : ""}`}>
                  <span aria-hidden="true" className="h-[7px] w-[7px] shrink-0 rounded-[2px]" style={{ background: dot(vm) ?? "var(--border-strong)" }} />
                  <button type="button" onClick={() => act.open(vm)} className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-xs text-left">
                    <span className="truncate font-semibold">{vm.task.title}</span>
                    {sub && <span className="truncate text-[length:var(--fs-sm)] text-fg-2">{sub(vm)}</span>}
                  </button>
                  <span className="flex shrink-0 items-center gap-1">
                    <span className="flex gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                      {more.map((a) => (
                        <button key={a} type="button" aria-label={`${LABEL[a]}: ${vm.task.title}`} onClick={() => act[a](vm)} className={`btn btn-ghost btn-sm ${a === "del" ? "text-danger" : ""}`}>
                          {LABEL[a]}
                        </button>
                      ))}
                    </span>
                    <button type="button" className="btn btn-secondary btn-sm whitespace-nowrap" aria-label={`${m.label}: ${vm.task.title}`} onClick={() => m.run(vm)}>
                      {m.label}
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
          {items.length > SHOWN && <p className="px-1 text-[length:var(--fs-sm)] text-muted">{items.length - SHOWN} more. Handle these and they will show.</p>}
        </>
      )}
    </section>
  );
}
