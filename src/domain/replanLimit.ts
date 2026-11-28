import type { Task } from "./types";

/*
 * When the plan may rebuild by itself (PLAN D376, spec auto-scheduler "Stability and thrash control"):
 * at most `AUTO_REPLAN_LIMIT` automatic rebuilds per local day, and blocks starting within `FREEZE_MIN` of now
 * never move. "Re-plan now" ignores the limit. Pure: the store keeps the counter.
 */
export const AUTO_REPLAN_LIMIT = 6;
export const FREEZE_MIN = 120;

export type RebuildCount = { day: string; count: number };

export const canAutoRebuild = (c: RebuildCount | null, today: string, limit = AUTO_REPLAN_LIMIT) => c === null || c.day !== today || c.count < limit;

/** The count after one more rebuild today (any rebuild counts, a manual one too). */
export const countRebuild = (c: RebuildCount | null, today: string): RebuildCount => ({ day: today, count: c && c.day === today ? c.count + 1 : 1 });

/** The task fields the planner reads and the story names as triggers: Duration, Deadline, status, Planned date, trash. */
const planKey = (t: Task) => JSON.stringify([t.durationMin, t.deadline, t.status, t.schedule, t.deletedAt, t.waiting]);

/** Whether a task was added or changed in a way that changes the plan (not a title, note or reorder edit). */
export function planInputsChanged(before: Readonly<Record<string, Task>>, after: Readonly<Record<string, Task>>): boolean {
  for (const id in after) if (!before[id] ? after[id].durationMin !== null : planKey(before[id]) !== planKey(after[id])) return true;
  for (const id in before) if (!after[id]) return true;
  return false;
}
