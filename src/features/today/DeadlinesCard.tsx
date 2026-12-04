import { useMyTasks } from "../../stores/members";
import { Hourglass, Plus } from "lucide-react";
import { useMemo } from "react";
import { countdownDays, eventCountdown } from "../../domain/countdown";
import { addDaysLocal, daysBetween, formatTime, toLocalDate, todayLocal } from "../../domain/dates";
import { deadlineOf, deadlineTrack, trackLabel, type DeadlineTrack } from "../../domain/onTrack";
import type { Task } from "../../domain/types";
import { vocab } from "../../domain/weekFill";
import { useData } from "../../stores/data";
import { usePlan } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { addCatchUp, openPlanStudying } from "../../stores/study";
import { go, openEvent, openTask } from "../../stores/ui";
import { toggleDone } from "../tasks/actions";
import { dayLabel } from "../study/format";
import { Bar } from "../study/PlacedStep";

const SHOWN = 3;

/** Today's Deadlines (or Due soon) card: each deadline's track, a catch-up when behind, a passed one's choices, and pinned countdowns. */
export function DeadlinesCard() {
  const tasks = useMyTasks();
  const events = useData((s) => s.events);
  const blocks = usePlan((s) => s.blocks);
  const fill = useSettings((s) => s.settings.weekFill);
  const today = todayLocal();
  const rows = useMemo(() => {
    const plan = Object.values(blocks);
    const now = new Date();
    return Object.values(tasks)
      .filter((t) => t.status === "open" && !t.deletedAt && !t.generatedFrom)
      .flatMap((t) => {
        const day = deadlineOf(t);
        return day && day >= addDaysLocal(today, -7) && day <= addDaysLocal(today, 60) ? [{ t, day, track: deadlineTrack(t, tasks, plan, now) }] : [];
      })
      .sort((a, b) => Number(b.track.kind === "track" && b.track.state === "passed") - Number(a.track.kind === "track" && a.track.state === "passed") || a.day.localeCompare(b.day));
  }, [tasks, blocks, today]);
  const countdowns = useMemo(
    () =>
      Object.values(events)
        .flatMap((e) => {
          const c = e.pinned && !e.deletedAt ? eventCountdown(e) : null;
          return c ? [{ e, c, n: countdownDays(c, today) }] : [];
        })
        .sort((a, b) => Number(a.c.direction === "since") - Number(b.c.direction === "since") || a.n - b.n),
    [events, today],
  );
  if (!rows.length && !countdowns.length) return null;
  return (
    <section aria-label={vocab(fill).deadlines} className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[length:var(--fs-base)] font-semibold">{vocab(fill).deadlines}</h2>
        {rows.length > SHOWN && (
          <button type="button" onClick={() => go("upcoming")} className="rounded-xs text-[12.5px] text-fg-2 hover:text-fg">
            View all {rows.length}
          </button>
        )}
      </div>
      {rows.slice(0, SHOWN).map((r) => (
        <DeadlineRow key={r.t.id} task={r.t} day={r.day} track={r.track} />
      ))}
      {countdowns.length > 0 && (
        <ul aria-label="Pinned countdowns" className="flex flex-col">
          {countdowns.map(({ e, c, n }) => {
            const days = `${Math.abs(n)} day${Math.abs(n) === 1 ? "" : "s"}`;
            return (
              <li key={e.id}>
                <button type="button" onClick={() => openEvent(e.id)} className="flex w-full items-center gap-2 rounded-control px-1 py-1.5 text-left text-[12.5px] hover:bg-surface-2">
                  <Hourglass size={14} strokeWidth={1.75} className="shrink-0 text-muted" />
                  <span className="min-w-0 flex-1 truncate">{e.title}</span>
                  <span className="shrink-0 text-fg-2 tabular-nums">{n === 0 ? "Today" : c.direction === "since" ? `${days} since` : n < 0 ? `${days} ago` : days}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function DeadlineRow({ task, day, track }: { task: Task; day: string; track: DeadlineTrack }) {
  const list = useData((s) => s.lists[task.listId]);
  const fill = useSettings((s) => s.settings.weekFill);
  const timeFormat = useSettings((s) => s.settings.timeFormat);
  const today = todayLocal();
  const n = daysBetween(today, day);
  const when = n === 0 ? (task.schedule.kind === "timed" ? formatTime(new Date(task.schedule.start), timeFormat) : "Today") : n === 1 ? "Tomorrow" : `${n} days`;
  const session = vocab(fill).session;
  const passed = track.kind === "track" && track.state === "passed";
  const behind = track.kind === "track" && track.state === "behind";
  const open = track.kind === "track" ? track.total - track.done : 0;
  const nextAt = track.kind === "track" && track.nextAt ? new Date(track.nextAt) : null;
  const left =
    track.kind === "none" ? "Not planned yet"
    : track.total > 0 && (task.study.kind === "plan" || track.total !== 1 || !nextAt) ? `${track.done} of ${track.total} ${session}s`
    : nextAt ? `${toLocalDate(nextAt) === today ? "Planned today" : `Planned ${dayLabel(nextAt)}`}, ${formatTime(nextAt, timeFormat)}`
    : "Not planned yet";

  return (
    <div className="flex flex-col gap-2.5 rounded-[14px] border border-border bg-surface p-3.5">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => openTask(task.id)} className="flex min-w-0 items-center gap-2 rounded-xs text-left hover:underline">
          {list?.color && <span aria-hidden className="size-[7px] shrink-0 rounded-[2px]" style={{ background: list.color }} />}
          <span className="truncate font-semibold">{task.title}</span>
        </button>
        {passed ? (
          <span className="inline-flex h-[22px] shrink-0 items-center rounded-full bg-danger-soft px-[9px] text-[length:var(--fs-xs)] font-semibold text-danger">{trackLabel(track)}</span>
        ) : (
          <span className="shrink-0 whitespace-nowrap text-[12.5px] text-fg-2 tabular-nums">{when}</span>
        )}
      </div>
      {track.kind === "track" && track.total > 0 && <Bar done={track.done} total={track.total} behind={behind} />}
      {passed ? (
        <>
          <span className="text-[12.5px] text-fg-2 tabular-nums">{[track.kind === "track" && track.total ? `${track.done} of ${track.total} ${session}s` : null, list?.name, dayLabel(day)].filter(Boolean).join(" · ")}</span>
          {open > 0 && (
            <span className="text-[12.5px] leading-[1.45] text-fg-2">
              {open} {open === 1 ? `${session} was` : `${session}s were`} still open. Nothing is deleted.
            </span>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => openTask(task.id)} className="btn btn-secondary btn-sm">
              New date
            </button>
            <button type="button" onClick={() => toggleDone(task.id)} className="btn btn-secondary btn-sm">
              Mark handed in
            </button>
          </div>
        </>
      ) : (
        <div className="flex items-center justify-between gap-2 text-[12.5px]">
          <span className="text-fg-2 tabular-nums">{left}</span>
          {track.kind === "track" ? (
            <span className={behind ? "font-semibold text-danger" : "text-fg-2"}>{trackLabel(track)}</span>
          ) : (
            <button type="button" onClick={() => openPlanStudying(task.id)} className="rounded-xs font-semibold text-accent-text hover:underline">
              {vocab(fill).plan}
            </button>
          )}
        </div>
      )}
      {behind && task.study.kind === "plan" && (
        <button type="button" onClick={() => void addCatchUp(task.id)} className="btn btn-secondary h-[34px] w-full justify-center">
          <Plus size={14} /> Add a catch-up {session}
        </button>
      )}
    </div>
  );
}
