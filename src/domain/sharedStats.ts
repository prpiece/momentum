/*
 * Progress a user shows their friends (D402): totals only, per group, each off until they turn it on. Computed
 * with the same selectors as the Progress page, so a friend sees the numbers the owner sees. Pure.
 */
import type { PlanBlockRecord } from "./autoPlan";
import { addDaysLocal } from "./dates";
import { perfectDays, periodRanges, rangeDays, sumRange } from "./periodStats";
import { completedPerDay, dayStreaks, focusPerDay } from "./stats";
import type { LocalDate, Task, WeekStart } from "./types";

export const STAT_GROUPS = ["tasks", "focus", "streak"] as const;
export type StatGroup = (typeof STAT_GROUPS)[number];
export const STAT_GROUP_LABEL: Record<StatGroup, string> = { tasks: "Tasks done this week", focus: "Focus this week", streak: "Perfect-day streak" };

export type Progress = { tasks?: { week: number }; focus?: { weekMin: number }; streak?: { current: number; best: number } };
/** What a friend's profile returns: the groups they share and, once their app published, the numbers. */
export type FriendProgress = { groups: StatGroup[]; data: Progress; updatedAt: string | null };

/** Same window as the Progress page's streak card. */
const STREAK_DAYS = 120;

/** This week's totals and the perfect-day streak, as the Progress page shows them. */
export function progressSnapshot(
  tasks: Readonly<Record<string, Task>>,
  sessions: Iterable<{ startAt: string; endAt?: string; seconds: number }>,
  blocks: readonly PlanBlockRecord[],
  today: LocalDate,
  ws: WeekStart,
): Required<Progress> {
  const { elapsed } = periodRanges("week", today, ws);
  const all = Object.values(tasks);
  const streak = dayStreaks(perfectDays(rangeDays({ from: addDaysLocal(today, 1 - STREAK_DAYS), to: today }), tasks, blocks).buckets);
  return {
    tasks: { week: sumRange(completedPerDay(all, today, 7), elapsed) },
    focus: { weekMin: Math.round(sumRange(focusPerDay(sessions, today, 7), elapsed)) },
    streak,
  };
}

/** Only the groups the user chose. */
export function pickShared(p: Progress, groups: readonly StatGroup[]): Progress {
  const out: Progress = {};
  if (groups.includes("tasks") && p.tasks) out.tasks = p.tasks;
  if (groups.includes("focus") && p.focus) out.focus = p.focus;
  if (groups.includes("streak") && p.streak) out.streak = p.streak;
  return out;
}

const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1_000_000 ? v : null);
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Groups from a `profiles.share_stats` value; anything unknown is dropped. */
export const statGroups = (v: unknown): StatGroup[] => (Array.isArray(v) ? STAT_GROUPS.filter((g) => v.includes(g)) : []);

/** The boundary for `friend_stats`: null when the friend can't be read (not a friend, old server). */
export function parseFriendProgress(raw: unknown): FriendProgress | null {
  const r = obj(raw);
  if (!r) return null;
  const groups = statGroups(r.groups);
  const d = obj(r.data) ?? {};
  const data: Progress = {};
  const t = obj(d.tasks), f = obj(d.focus), s = obj(d.streak);
  if (groups.includes("tasks") && t && count(t.week) !== null) data.tasks = { week: count(t.week)! };
  if (groups.includes("focus") && f && count(f.weekMin) !== null) data.focus = { weekMin: count(f.weekMin)! };
  if (groups.includes("streak") && s && count(s.current) !== null && count(s.best) !== null) data.streak = { current: count(s.current)!, best: count(s.best)! };
  return { groups, data, updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : null };
}
