import { format } from "date-fns";
import { Check } from "lucide-react";
import { useMemo } from "react";
import { currentBlocks } from "../../domain/autoPlan";
import { daysBetween, formatMinutes, formatTime, fromLocalDate, toLocalDate, todayLocal } from "../../domain/dates";
import { deadlineTrack, trackLabel } from "../../domain/onTrack";
import type { Study } from "../../domain/study";
import type { Task } from "../../domain/types";
import { useData } from "../../stores/data";
import { usePlan } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { closePlanStudying, undoStudyPlan } from "../../stores/study";
import { go, setCalAnchor } from "../../stores/ui";
import { dayLabel, inDays } from "./format";

export type SessionTime = { task: Task; start: Date | null; end: Date | null; day: string | null };

/** The exam's sessions with when they happen: a timed Planned date, else the first plan block, else just the day they're for. */
function useSessionTimes(examId: string): SessionTime[] {
  const tasks = useData((s) => s.tasks);
  const blocks = usePlan((s) => s.blocks);
  return useMemo(() => {
    const plan = currentBlocks(Object.values(blocks));
    return Object.values(tasks)
      .filter((t) => t.generatedFrom === examId && !t.deletedAt && t.status !== "wont_do")
      .map((t) => {
        const s = t.schedule;
        const b = plan.find((x) => x.taskId === t.id);
        const start = s.kind === "timed" ? new Date(s.start) : b ? new Date(b.start) : null;
        const end = s.kind === "timed" ? new Date(s.end) : b ? new Date(plan.filter((x) => x.taskId === t.id).slice(-1)[0].end) : null;
        return { task: t, start, end, day: start ? toLocalDate(start) : s.kind === "day" ? s.date : t.deadline };
      })
      .sort((a, b) => (a.start?.getTime() ?? fromLocalDate(a.day ?? "9999-12-31").getTime()) - (b.start?.getTime() ?? fromLocalDate(b.day ?? "9999-12-31").getTime()));
  }, [tasks, blocks, examId]);
}

/** Placed (mock 13): the plain result and proof it's on track, with Undo and the calendar. */
export function PlacedStep({ task, before }: { task: Task; before: Study }) {
  const timeFormat = useSettings((s) => s.settings.timeFormat);
  const tasks = useData((s) => s.tasks);
  const blocks = usePlan((s) => s.blocks);
  const sessions = useSessionTimes(task.id);
  const track = useMemo(() => deadlineTrack(task, tasks, Object.values(blocks), new Date()), [task, tasks, blocks]);
  const open = sessions.filter((s) => s.task.status === "open");
  const mins = (s: SessionTime) => (s.start && s.end ? Math.round((s.end.getTime() - s.start.getTime()) / 60_000) : (s.task.durationMin ?? 0));
  const total = sessions.reduce((n, s) => n + mins(s), 0);
  const lengths = [...new Set(sessions.map(mins))];
  const byDay = new Map<string, number>();
  for (const s of open) if (s.day) byDay.set(s.day, (byDay.get(s.day) ?? 0) + mins(s));
  const busiest = [...byDay].sort(([a, x], [b, y]) => y - x || a.localeCompare(b))[0];
  const days = open.map((s) => s.day).filter((d): d is string => !!d);
  const first = open.find((s) => s.start && s.start > new Date());
  const today = todayLocal();
  const t = (d: Date) => formatTime(d, timeFormat);
  const label = trackLabel(track);
  const onTrack = track.kind === "track" && (track.state === "on" || track.state === "done");
  const calendar = () => {
    if (days[0]) setCalAnchor(days[0]);
    closePlanStudying();
    go("calendar");
  };

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-7 pb-5 pt-7">
        <div className="relative size-16">
          <span className="grid size-16 place-items-center rounded-[16px] bg-surface-2 text-[28px] font-[650] text-fg">M</span>
          <span aria-hidden className="absolute -bottom-1.5 -right-1.5 grid size-[26px] place-items-center rounded-full border-[3px] border-surface bg-fg text-surface">
            <Check size={13} strokeWidth={2.6} />
          </span>
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="t-heading text-[length:var(--fs-title)] leading-[1.15]">{onTrack ? `You’re on track for ${task.title}.` : `${task.title} is planned.`}</h2>
          <p className="text-[length:var(--fs-lg)] leading-normal text-fg-2">
            {open.length} {open.length === 1 ? "session" : "sessions"} placed
            {days.length ? ` between ${dayLabel(days[0])} and ${dayLabel(days[days.length - 1])}` : ""}.
            {first?.start && ` Your first one is ${inDays(daysBetween(today, toLocalDate(first.start)))} at ${t(first.start)}.`}
          </p>
        </div>
        <dl className="grid grid-cols-3 overflow-hidden rounded-card border border-border">
          <Stat label="Total" value={formatMinutes(total)} />
          <Stat label="Sessions" value={lengths.length === 1 ? `${sessions.length} × ${formatMinutes(lengths[0])}` : String(sessions.length)} />
          <Stat label="Busiest day" value={busiest ? `${format(fromLocalDate(busiest[0]), "EEE d")} · ${formatMinutes(busiest[1])}` : "None"} />
        </dl>
        {open.length > 0 && (
          <div className="flex flex-col">
            <span className="mb-1.5 text-[length:var(--fs-xs)] font-semibold text-fg-2">Next sessions</span>
            {open.slice(0, 3).map((s) => (
              <div key={s.task.id} className="flex items-center gap-3 border-t border-bg py-[9px] first-of-type:border-t-0">
                <span className="flex w-10 flex-col items-center leading-[1.1]">
                  <span className="text-[10.5px] font-semibold uppercase text-muted">{s.day ? format(fromLocalDate(s.day), "EEE") : ""}</span>
                  <span className="text-[16px] font-[650] tabular-nums">{s.day ? fromLocalDate(s.day).getDate() : "–"}</span>
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-px">
                  <span className="truncate font-[550]">{s.task.title}</span>
                  <span className="text-[length:var(--fs-xs)] text-fg-2 tabular-nums">{s.start && s.end ? `${t(s.start)}–${t(s.end)}` : `${formatMinutes(mins(s))}, not placed yet`}</span>
                </span>
              </div>
            ))}
          </div>
        )}
        {track.kind === "track" && (
          <div className="flex flex-col gap-2 rounded-card border border-bg bg-surface-2 px-3.5 py-3">
            <div className="flex justify-between text-[length:var(--fs-xs)]">
              <span className="text-fg-2 tabular-nums">
                {track.done} of {track.total} done
              </span>
              <span className={`font-semibold ${track.state === "behind" || track.state === "passed" ? "text-danger" : ""}`}>{label}</span>
            </div>
            <Bar done={track.done} total={track.total} behind={track.state === "behind" || track.state === "passed"} />
            <span className="text-[length:var(--fs-xs)] text-fg-2">Shows on Today under Deadlines. If you fall behind, it offers a catch-up.</span>
          </div>
        )}
      </div>
      <div className="flex justify-end gap-2 border-t border-border px-[22px] py-3.5">
        <button type="button" onClick={() => void undoStudyPlan(task.id, before)} className="btn btn-secondary">
          Undo
        </button>
        <button type="button" onClick={calendar} className="btn btn-primary">
          See them on the calendar
        </button>
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-l border-bg px-3.5 py-3 first:border-l-0">
      <dt className="text-[length:var(--fs-xs)] text-muted">{label}</dt>
      <dd className="mt-[3px] text-[length:var(--fs-lg)] font-[650] tracking-[-0.01em] tabular-nums">{value}</dd>
    </div>
  );
}

/** The 4px progress bar of a deadline: ink when on track, red when behind. */
export function Bar({ done, total, behind }: { done: number; total: number; behind: boolean }) {
  return (
    <div aria-hidden className="h-1 overflow-hidden rounded-[2px] bg-border">
      <div className={`h-1 rounded-[2px] ${behind ? "bg-danger" : "bg-fg"}`} style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} />
    </div>
  );
}
