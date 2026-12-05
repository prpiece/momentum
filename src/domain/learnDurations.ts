import { formatMinutes, taskMinutes, todayLocal } from "./dates";
import type { FocusSession } from "./focus";
import type { LocalDate, Task } from "./types";

/*
 * Learned estimates (PLAN D373, spec docs/specs/2026-11-27-roadmap/learn-durations.md): how far the user's
 * Durations are off, per list, from finished tasks. Pure, and never stored: it is recomputed from tasks and
 * sessions, so it can't go stale. The task's own Duration is never rewritten.
 */

export const LEARN_MODES = ["off", "suggest", "plan"] as const;
export type LearnMode = (typeof LEARN_MODES)[number];
export type LearnSettings = {
  mode: LearnMode;
  /** Let a list with too little history inherit the all-lists figure when that is clearly not 1. */
  useGlobal: boolean;
  /** Per list: data points completed before this local day are ignored ("reset what's been learned"). */
  resetAt: Record<string, LocalDate>;
};
export const LEARN_DEFAULTS: LearnSettings = { mode: "suggest", useGlobal: false, resetAt: {} };

export const MIN_POINTS = 5;
export const LATEST_POINTS = 20;
export const FACTOR_MIN = 0.5;
export const FACTOR_MAX = 3;
/** A session longer than this is probably a forgotten timer: it's left out until the user confirms or trims it. */
export const LONG_SESSION_SEC = 4 * 3600;
const DONE_WITHIN_MS = 24 * 3600_000;
/** The all-lists figure only applies to a new list when it differs from 1 by at least this much. */
export const GLOBAL_MIN_DEVIATION = 0.15;

export type Learned = { kind: "none" } | { kind: "learned"; factor: number; count: number; medianActual: number; medianEstimate: number };
const NONE: Learned = { kind: "none" };

export type Point = { taskId: string; listId: string; completedAt: string; estimate: number; actual: number };

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/**
 * One place decides what counts: done (not won't-do, not trashed), has a Duration, has actual minutes, and was
 * completed within a day of its last session ending. A hand-entered actual replaces timer time and needs no
 * session. Sessions over 4 hours count only once confirmed. Subtasks and repeat occurrences are tasks of their
 * own, and a session belongs to one task, so nothing is counted twice.
 */
export function dataPoints(tasks: Iterable<Task>, sessions: Iterable<FocusSession>, resetAt: Record<string, LocalDate> = {}): Point[] {
  const timed = new Map<string, { sec: number; lastEnd: number }>();
  for (const s of sessions) {
    if (!s.taskId) continue;
    const cur = timed.get(s.taskId) ?? { sec: 0, lastEnd: 0 };
    cur.lastEnd = Math.max(cur.lastEnd, Date.parse(s.endAt));
    if (s.seconds <= LONG_SESSION_SEC || s.confirmed) cur.sec += s.seconds;
    timed.set(s.taskId, cur);
  }
  const out: Point[] = [];
  for (const t of tasks) {
    if (t.status !== "done" || t.deletedAt || !t.completedAt) continue;
    const estimate = taskMinutes(t);
    if (!estimate) continue;
    const done = Date.parse(t.completedAt);
    const reset = resetAt[t.listId];
    if (reset && todayLocal(new Date(done), 0) < reset) continue;
    let actual: number;
    if (t.actualMin) actual = t.actualMin;
    else {
      const w = timed.get(t.id);
      if (!w || w.sec <= 0 || done - w.lastEnd > DONE_WITHIN_MS) continue;
      actual = w.sec / 60;
    }
    out.push({ taskId: t.id, listId: t.listId, completedAt: t.completedAt, estimate, actual });
  }
  return out;
}

/** The newest data points: the ones a figure is built from. */
const latestOf = (points: Point[]): Point[] => [...points].sort((a, b) => (a.completedAt < b.completedAt ? 1 : a.completedAt > b.completedAt ? -1 : 0)).slice(0, LATEST_POINTS);

/** The finished tasks behind a list's figure, newest first (what Progress lists). Empty when the list has too little history. */
export function feedingPoints(tasks: Iterable<Task>, sessions: Iterable<FocusSession>, listId: string, resetAt: Record<string, LocalDate> = {}): Point[] {
  const latest = latestOf(dataPoints(tasks, sessions, resetAt).filter((p) => p.listId === listId));
  return latest.length < MIN_POINTS ? [] : latest;
}

function learn(points: Point[]): Learned {
  const latest = latestOf(points);
  if (latest.length < MIN_POINTS) return NONE;
  const raw = median(latest.map((p) => p.actual / p.estimate));
  return {
    kind: "learned",
    factor: Math.min(FACTOR_MAX, Math.max(FACTOR_MIN, raw)),
    count: latest.length,
    medianActual: median(latest.map((p) => p.actual)),
    medianEstimate: median(latest.map((p) => p.estimate)),
  };
}

export type Learning = { byList: Record<string, Learned>; all: Learned };

/** The learned figure for every list that has enough history, and across all lists. */
export function learnDurations(tasks: Iterable<Task>, sessions: Iterable<FocusSession>, s: Pick<LearnSettings, "resetAt"> = LEARN_DEFAULTS): Learning {
  const points = dataPoints(tasks, sessions, s.resetAt);
  const lists = new Map<string, Point[]>();
  for (const p of points) {
    let arr = lists.get(p.listId);
    if (!arr) lists.set(p.listId, (arr = []));
    arr.push(p);
  }
  return { byList: Object.fromEntries([...lists].map(([id, ps]) => [id, learn(ps)])), all: learn(points) };
}

/** The figure that applies to a list: its own, else (when allowed) the all-lists one if clearly not 1. */
export function learnedFor(l: Learning, listId: string, useGlobal: boolean): Learned {
  const own = l.byList[listId];
  if (own?.kind === "learned") return own;
  return useGlobal && l.all.kind === "learned" && Math.abs(l.all.factor - 1) >= GLOBAL_MIN_DEVIATION ? l.all : NONE;
}

/** The Duration scaled by the learned factor, rounded to 5 minutes; unchanged when nothing is learned. */
export function adjustedMinutes(minutes: number, learned: Learned): number {
  return learned.kind === "none" ? minutes : Math.max(5, Math.round((minutes * learned.factor) / 5) * 5);
}

/** The number to offer when a Duration is set, or null (mode off, nothing learned, or it wouldn't change). */
export function suggestedMinutes(minutes: number, learned: Learned, mode: LearnMode): number | null {
  if (mode === "off") return null;
  const adj = adjustedMinutes(minutes, learned);
  return adj === minutes ? null : adj;
}

/**
 * What task details say about a task's Duration: in "suggest" mode a figure to accept, in "plan" mode the figure the
 * planner reserves as plain information; null when nothing is learned or the figure would not change.
 */
export function learnedLine(minutes: number, learned: Learned, mode: LearnMode): { kind: "suggest" | "info"; minutes: number; text: string } | null {
  if (mode === "off" || learned.kind === "none") return null;
  const adj = adjustedMinutes(minutes, learned);
  if (adj === minutes) return null;
  const usual = `You usually take ${adj > minutes ? "longer" : "less time"} on these`;
  return mode === "suggest"
    ? { kind: "suggest", minutes: adj, text: `${usual}: ${formatMinutes(adj)}?` }
    : { kind: "info", minutes: adj, text: `${usual}. Planned as ${formatMinutes(adj)}.` };
}

/** What the auto-planner reserves: the adjusted time in planning mode, else the user's own Duration. */
export const plannedMinutes = (minutes: number, learned: Learned, mode: LearnMode): number => (mode === "plan" ? adjustedMinutes(minutes, learned) : minutes);

/**
 * The minutes the auto-planner reserves for a task (`PlanSources.minutes`): in planning mode the learned
 * minutes, otherwise (and for a task with no Duration) the task's own `durationMin`.
 */
export function plannerMinutes(tasks: Iterable<Task>, sessions: Iterable<FocusSession>, s: LearnSettings): (t: Task) => number | null {
  if (s.mode !== "plan") return (t) => t.durationMin;
  const learning = learnDurations(tasks, sessions, s);
  return (t) => (t.durationMin ? plannedMinutes(t.durationMin, learnedFor(learning, t.listId, s.useGlobal), s.mode) : t.durationMin);
}

/** Sessions to ask about on app open: over the long-session limit and not yet kept or trimmed. Longest first. */
export const longSessions = (sessions: Iterable<FocusSession>): FocusSession[] =>
  [...sessions].filter((s) => s.seconds > LONG_SESSION_SEC && !s.confirmed).sort((a, b) => b.seconds - a.seconds);
