import { endOfMonth, startOfMonth, startOfWeek } from "date-fns";
import { currentBlocks, type PlanBlockRecord } from "./autoPlan";
import { addDaysLocal, daysBetween, fromLocalDate, toLocalDate, todayLocal } from "./dates";
import type { Bucket } from "./stats";
import type { LocalDate, Task, WeekStart } from "./types";

/** A range of local days, both ends included. */
export type DayRange = { from: LocalDate; to: LocalDate };
export const rangeDays = (r: DayRange): LocalDate[] => Array.from({ length: daysBetween(r.from, r.to) + 1 }, (_, i) => addDaysLocal(r.from, i));

/**
 * The period a stats page shows and the one before it, cut to the same number of days so "+5 on last week" compares
 * like with like. `range.to` is the end of the period (it may be in the future); `elapsed` stops at `today`.
 */
export function periodRanges(kind: "week" | "month", today: LocalDate, ws: WeekStart): { range: DayRange; elapsed: DayRange; prev: DayRange } {
  const d = fromLocalDate(today);
  const range =
    kind === "week"
      ? (() => {
          const from = toLocalDate(startOfWeek(d, { weekStartsOn: ws }));
          return { from, to: addDaysLocal(from, 6) };
        })()
      : { from: toLocalDate(startOfMonth(d)), to: toLocalDate(endOfMonth(d)) };
  const elapsed = { from: range.from, to: today < range.to ? today : range.to };
  const prevFrom = kind === "week" ? addDaysLocal(range.from, -7) : toLocalDate(startOfMonth(addDaysLocal(range.from, -1)));
  const prevMax = addDaysLocal(range.from, -1);
  const prevTo = addDaysLocal(prevFrom, daysBetween(elapsed.from, elapsed.to));
  const prev = { from: prevFrom, to: prevTo > prevMax ? prevMax : prevTo };
  return { range, elapsed, prev };
}

/** The week a weekly review looks back on: this one on its last day, the previous one otherwise. */
export function reviewWeek(today: LocalDate, ws: WeekStart): { week: DayRange; prev: DayRange } {
  const start = toLocalDate(startOfWeek(fromLocalDate(today), { weekStartsOn: ws }));
  const from = today === addDaysLocal(start, 6) ? start : addDaysLocal(start, -7);
  return { week: { from, to: addDaysLocal(from, 6) }, prev: { from: addDaysLocal(from, -7), to: addDaysLocal(from, -1) } };
}

export const sumRange = (buckets: readonly Bucket[], r: DayRange): number => buckets.reduce((n, b) => (b.start >= r.from && b.start <= r.to ? n + b.value : n), 0);

/** The day with the most (null when every day is empty); the first wins a tie. */
export function busiestDay(buckets: readonly Bucket[], r: DayRange): Bucket | null {
  let best: Bucket | null = null;
  for (const b of buckets) if (b.start >= r.from && b.start <= r.to && b.value > 0 && (!best || b.value > best.value)) best = b;
  return best;
}

/**
 * Deadlines in `r` that were met: finished on or before their day. Open ones count against the total once their day
 * is over; ones still ahead are left out.
 */
export function deadlinesMet(tasks: Iterable<Task>, r: DayRange, today: LocalDate): { met: Task[]; total: number } {
  const met: Task[] = [];
  let total = 0;
  for (const t of tasks) {
    if (!t.deadline || t.deadline < r.from || t.deadline > r.to || t.deletedAt || t.status === "wont_do" || t.recurrence) continue;
    if (t.status === "done") {
      total++;
      if (!t.completedAt || todayLocal(new Date(t.completedAt)) <= t.deadline) met.push(t);
    } else if (t.deadline < today) total++;
  }
  return { met, total };
}

/** One thing planned for a day, finished or not. */
export type DayItem = { done: boolean };

/**
 * What was planned for `day`: its plan blocks (a task's block counts once finished), or, when the planner left none
 * there, the tasks dated that day. Past plans are rewritten by replans, so the task fallback is what old days have.
 */
export function dayItems(day: LocalDate, tasks: Readonly<Record<string, Task>>, blocks: readonly PlanBlockRecord[]): DayItem[] {
  const ofBlocks = currentBlocks(blocks).filter((b) => todayLocal(new Date(b.start), 0) === day && tasks[b.taskId] && !tasks[b.taskId].deletedAt);
  if (ofBlocks.length) return ofBlocks.map((b) => ({ done: tasks[b.taskId].status === "done" }));
  const out: DayItem[] = [];
  for (const t of Object.values(tasks)) {
    if (t.deletedAt || t.status === "wont_do" || t.recurrence || t.schedule.kind === "none" || t.schedule.kind === "someday") continue;
    const d = t.schedule.kind === "day" ? t.schedule.date : toLocalDate(new Date(t.schedule.start));
    if (d === day) out.push({ done: t.status === "done" });
  }
  return out;
}

/** A perfect day: something was planned and all of it is done. */
export const isPerfectDay = (items: readonly DayItem[]): boolean => items.length > 0 && items.every((i) => i.done);

/** Perfect days among `days`, and the run ending today (or yesterday while today is unfinished) and the best run. */
export function perfectDays(days: readonly LocalDate[], tasks: Readonly<Record<string, Task>>, blocks: readonly PlanBlockRecord[]): { buckets: Bucket[]; count: number } {
  const byBlockDay = new Map<LocalDate, DayItem[]>();
  for (const b of currentBlocks(blocks)) {
    const t = tasks[b.taskId];
    if (!t || t.deletedAt) continue;
    const d = todayLocal(new Date(b.start), 0);
    let list = byBlockDay.get(d);
    if (!list) byBlockDay.set(d, (list = []));
    list.push({ done: t.status === "done" });
  }
  const byTaskDay = new Map<LocalDate, DayItem[]>();
  for (const t of Object.values(tasks)) {
    if (t.deletedAt || t.status === "wont_do" || t.recurrence || t.schedule.kind === "none" || t.schedule.kind === "someday") continue;
    const d = t.schedule.kind === "day" ? t.schedule.date : toLocalDate(new Date(t.schedule.start));
    let list = byTaskDay.get(d);
    if (!list) byTaskDay.set(d, (list = []));
    list.push({ done: t.status === "done" });
  }
  const buckets = days.map((d) => ({ start: d, label: d, value: isPerfectDay(byBlockDay.get(d) ?? byTaskDay.get(d) ?? []) ? 1 : 0 }));
  return { buckets, count: buckets.reduce((n, b) => n + b.value, 0) };
}
