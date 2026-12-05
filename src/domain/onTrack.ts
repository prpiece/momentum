import { addDaysLocal, atLocalTime, daysBetween, toLocalDate } from "./dates";
import { currentBlocks, type PlanBlockRecord } from "./autoPlan";
import type { LocalDate, Task } from "./types";

/*
 * On track (v2 redesign): whether a deadline's planned work keeps pace. An exam or assignment counts its study
 * sessions (subtasks `generatedFrom` it); any other task with a deadline counts its plan blocks. Pure: the device
 * zone reads local dates, like the rest of domain/.
 */

/**
 * `done`/`total`: finished vs all sessions (or blocks). `behindBy`: sessions that should be done by now and aren't,
 * plus those that don't fit before the deadline. For `passed` it is the number of days since the deadline instead.
 * `nextAt`: the start of the current or next session (or block), or the last block's start for a plain task, if any.
 */
export type DeadlineTrack =
  | { kind: "none" }
  | { kind: "track"; done: number; total: number; state: "on" | "behind" | "done" | "passed"; behindBy: number; nextAt: string | null };

const NONE: DeadlineTrack = { kind: "none" };

/** The date a task must be done by: its Deadline, else (for an exam) its Planned day. */
export function deadlineOf(t: Task): LocalDate | null {
  if (t.deadline) return t.deadline;
  if (t.study.kind !== "plan") return null;
  return t.schedule.kind === "day" ? t.schedule.date : t.schedule.kind === "timed" ? toLocalDate(new Date(t.schedule.start)) : null;
}

const dayOf = (iso: string) => toLocalDate(new Date(iso));
const endOfDay = (d: LocalDate) => atLocalTime(addDaysLocal(d, 1), "00:00").getTime();

const blocksByTaskCache = new WeakMap<readonly PlanBlockRecord[], Map<string, PlanBlockRecord[]>>();
function blocksByTask(plan: readonly PlanBlockRecord[]): Map<string, PlanBlockRecord[]> {
  let m = blocksByTaskCache.get(plan);
  if (!m) {
    m = new Map();
    for (const b of currentBlocks(plan)) {
      let arr = m.get(b.taskId);
      if (!arr) m.set(b.taskId, (arr = []));
      arr.push(b);
    }
    blocksByTaskCache.set(plan, m);
  }
  return m;
}

const sessionsByExamCache = new WeakMap<Readonly<Record<string, Task>>, Map<string, Task[]>>();
function sessionsByExam(tasks: Readonly<Record<string, Task>>): Map<string, Task[]> {
  let m = sessionsByExamCache.get(tasks);
  if (!m) {
    m = new Map();
    for (const s of Object.values(tasks)) {
      if (!s.generatedFrom || s.deletedAt || s.status === "wont_do") continue;
      let arr = m.get(s.generatedFrom);
      if (!arr) m.set(s.generatedFrom, (arr = []));
      arr.push(s);
    }
    sessionsByExamCache.set(tasks, m);
  }
  return m;
}

export function deadlineTrack(task: Task, tasks: Readonly<Record<string, Task>>, plan: readonly PlanBlockRecord[], now: Date): DeadlineTrack {
  const deadline = deadlineOf(task);
  if (!deadline || task.deletedAt || task.status === "wont_do") return NONE;
  const today = toLocalDate(now);
  const nowMs = now.getTime();
  const byTask = blocksByTask(plan);
  const sessions = sessionsByExam(tasks).get(task.id) ?? [];
  const passed = task.status === "open" && deadline < today;
  const finish = (done: number, total: number, behindBy: number, nextAt: string | null): DeadlineTrack => ({
    kind: "track",
    done,
    total,
    state: task.status === "done" || (total > 0 && done === total) ? "done" : passed ? "passed" : behindBy > 0 ? "behind" : "on",
    behindBy: passed ? daysBetween(deadline, today) : behindBy,
    nextAt,
  });

  if (sessions.length) {
    let behind = 0;
    let nextAt: string | null = null;
    const planned = sessions.some((s) => (byTask.get(s.id)?.length ?? 0) > 0);
    for (const s of sessions) {
      if (s.status === "done") continue;
      const own = byTask.get(s.id) ?? [];
      const start = s.schedule.kind === "timed" ? (Date.parse(s.schedule.end) > nowMs ? s.schedule.start : null) : (own.find((b) => Date.parse(b.end) > nowMs)?.start ?? null);
      const end = s.schedule.kind === "timed" ? Date.parse(s.schedule.end) : own.length ? Date.parse(own[own.length - 1].end) : null;
      const lateBlock = own.some((b) => dayOf(b.start) > deadline);
      const unplaced = planned && end === null && s.schedule.kind !== "day";
      const overdue = end !== null ? end <= nowMs : s.schedule.kind === "day" ? s.schedule.date < today : !!s.deadline && endOfDay(s.deadline) <= nowMs;
      if (overdue || lateBlock || unplaced) behind++;
      if (start && (nextAt === null || start < nextAt)) nextAt = start;
    }
    return finish(sessions.filter((s) => s.status === "done").length, sessions.length, behind, nextAt);
  }

  const own = byTask.get(task.id) ?? [];
  if (!own.length) return passed ? finish(0, 0, 0, null) : task.status === "done" && task.study.kind === "plan" ? finish(0, 0, 0, null) : NONE;
  const done = task.status === "done" ? own.length : own.filter((b) => Date.parse(b.end) <= nowMs).length;
  return finish(done, own.length, own.filter((b) => dayOf(b.start) > deadline).length, own[own.length - 1].start);
}

/** "On track", "Behind by 1", "Done", "Due yesterday", "Due 3 days ago"; "" for no track. */
export function trackLabel(t: DeadlineTrack): string {
  if (t.kind === "none") return "";
  if (t.state === "done") return "Done";
  if (t.state === "behind") return `Behind by ${t.behindBy}`;
  if (t.state === "on") return "On track";
  return t.behindBy <= 0 ? "Due today" : t.behindBy === 1 ? "Due yesterday" : `Due ${t.behindBy} days ago`;
}
