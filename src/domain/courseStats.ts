import { endOfWeek, startOfWeek } from "date-fns";
import { currentBlocks, type PlanBlockRecord } from "./autoPlan";
import { daysBetween, fromLocalDate, toLocalDate } from "./dates";
import { deadlineOf, deadlineTrack, trackLabel } from "./onTrack";
import { focusBreakdown } from "./timeReport";
import type { LocalDate, Task, WeekStart } from "./types";

/*
 * What a course page (a list) says about itself (v2 mock 08/09): a row's status and progress, and the stat strip.
 * Pure: the view hands in the tasks, the plan and the focus sessions.
 */
export type RowStatus = { label: string; tone: "grey" | "danger" | "open"; done: number; total: number };

const kidsCache = new WeakMap<Readonly<Record<string, Task>>, Map<string, Task[]>>();
function kidsByParent(tasks: Readonly<Record<string, Task>>): Map<string, Task[]> {
  let m = kidsCache.get(tasks);
  if (!m) {
    m = new Map();
    for (const k of Object.values(tasks)) {
      if (!k.parentId || k.deletedAt || k.generatedFrom === k.parentId) continue;
      let arr = m.get(k.parentId);
      if (!arr) m.set(k.parentId, (arr = []));
      arr.push(k);
    }
    kidsCache.set(tasks, m);
  }
  return m;
}

const planByTaskCache = new WeakMap<readonly PlanBlockRecord[], Map<string, PlanBlockRecord[]>>();
function planByTask(plan: readonly PlanBlockRecord[]): Map<string, PlanBlockRecord[]> {
  let m = planByTaskCache.get(plan);
  if (!m) {
    m = new Map();
    for (const b of currentBlocks(plan)) {
      let arr = m.get(b.taskId);
      if (!arr) m.set(b.taskId, (arr = []));
      arr.push(b);
    }
    planByTaskCache.set(plan, m);
  }
  return m;
}

/**
 * Status: the deadline's track (On track, Behind by 1, Done...) when it has one, else Planned when auto-plan has a
 * block ahead of it, else Not planned. Progress: sessions or blocks done of all, else subtasks, else none (total 0).
 */
export function rowStatus(task: Task, tasks: Readonly<Record<string, Task>>, plan: readonly PlanBlockRecord[], now: Date): RowStatus {
  const t = deadlineTrack(task, tasks, plan, now);
  const kids = kidsByParent(tasks).get(task.id) ?? [];
  const progress = t.kind === "track" && t.total > 0 ? { done: t.done, total: t.total } : { done: kids.filter((k) => k.status === "done").length, total: kids.length };
  if (task.status === "done") return { label: "Done", tone: "grey", ...progress };
  if (t.kind === "track") {
    const label = trackLabel(t);
    // A deadline task with nothing planned yet reads Not planned, not On track.
    if (t.total === 0 && t.state === "on") return { label: "Not planned", tone: "open", ...progress };
    return { label, tone: t.state === "behind" || t.state === "passed" ? "danger" : "grey", ...progress };
  }
  const nowIso = now.toISOString();
  const ahead = (planByTask(plan).get(task.id) ?? []).some((b) => b.end > nowIso);
  return { label: ahead ? "Planned" : "Not planned", tone: ahead ? "grey" : "open", ...progress };
}

export type CourseStats = {
  nextDeadline: { task: Task; date: LocalDate } | null;
  /** Focus minutes on this list this week, and the plan blocks' minutes this week. */
  studiedMin: number;
  plannedMin: number;
  nextExam: { task: Task; date: LocalDate; days: number } | null;
};

type Session = Parameters<typeof focusBreakdown>[0] extends Iterable<infer S> ? S : never;

export function courseStats(input: { listId: string; tasks: Readonly<Record<string, Task>>; plan: readonly PlanBlockRecord[]; sessions: Iterable<Session>; today: LocalDate; weekStart: WeekStart }): CourseStats {
  const { listId, tasks, today } = input;
  const mine = Object.values(tasks).filter((t) => t.listId === listId && !t.deletedAt && t.status === "open");
  const dated = mine.flatMap((t) => (deadlineOf(t) ? [{ task: t, date: deadlineOf(t) as LocalDate }] : [])).sort((a, b) => a.date.localeCompare(b.date));
  const exams = dated.filter((d) => d.task.study.kind === "plan" && d.task.study.mode === "exam" && d.date >= today);
  const anchor = fromLocalDate(today);
  const from = toLocalDate(startOfWeek(anchor, { weekStartsOn: input.weekStart }));
  const to = toLocalDate(endOfWeek(anchor, { weekStartsOn: input.weekStart }));
  const ofList = (id: string) => tasks[id]?.listId === listId;
  const plannedMin = currentBlocks(input.plan)
    .filter((b) => ofList(b.taskId) && toLocalDate(new Date(b.start)) >= from && toLocalDate(new Date(b.start)) <= to)
    .reduce((n, b) => n + (Date.parse(b.end) - Date.parse(b.start)) / 60_000, 0);
  const studiedMin = Math.round(focusBreakdown(input.sessions, tasks, from, to).byList.find((r) => r.id === listId)?.minutes ?? 0);
  return {
    nextDeadline: dated[0] ?? null,
    studiedMin,
    plannedMin: Math.round(plannedMin),
    nextExam: exams[0] ? { ...exams[0], days: daysBetween(today, exams[0].date) } : null,
  };
}

/** "Tomorrow" style counts for the exam card: "21 days", "Tomorrow", "Today". */
export const daysText = (n: number) => (n <= 0 ? "Today" : n === 1 ? "Tomorrow" : `${n} days`);

/** "in 3 days", "tomorrow", "2 days ago": the grey note next to a due date. */
export function dueIn(date: LocalDate, today: LocalDate): string {
  const n = daysBetween(today, date);
  return n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n > 0 ? `in ${n} days` : `${-n} days ago`;
}
