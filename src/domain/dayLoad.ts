import { addDaysLocal, atLocalTime, fromLocalDate } from "./dates";
import type { Busy, HourRange } from "./autoPlan";
import type { LocalDate } from "./types";

/*
 * How full a day is (Upcoming, PLAN D386): the minutes of work dated to it against the planning hours that are free
 * (planning hours minus calendar busy time). Pure: the view feeds it tasks, hours and busy intervals.
 */
export type DayLoad = { workMin: number; freeMin: number; overMin: number };
/** An open task dated to a day: its length, and the day it is due by (its deadline, else its date). */
export type LoadItem = { id: string; date: LocalDate; minutes: number; due: LocalDate | null };

/** Planning minutes of `date` not covered by a busy interval. `hours` is indexed by weekday, Sunday = 0. */
export function freeMinutes(date: LocalDate, hours: readonly (readonly HourRange[])[], busy: readonly Busy[]): number {
  // ponytail: busy intervals are compared as instants against the machine's local day, not the settings zone.
  const spans = busy.map((b) => [Date.parse(b.start), Date.parse(b.end)] as const);
  let free = 0;
  for (const r of hours[fromLocalDate(date).getDay()] ?? []) {
    const from = atLocalTime(date, r.start).getTime();
    let to = atLocalTime(date, r.end).getTime();
    if (to <= from) to = atLocalTime(addDaysLocal(date, 1), r.end).getTime();
    // Merge the busy parts inside this range so overlapping events count once.
    const inside = spans.filter(([s, e]) => e > from && s < to).map(([s, e]) => [Math.max(s, from), Math.min(e, to)]).sort((a, b) => a[0] - b[0]);
    let covered = 0;
    let end = from;
    for (const [s, e] of inside) {
      if (e <= end) continue;
      covered += e - Math.max(s, end);
      end = e;
    }
    free += Math.round((to - from - covered) / 60_000);
  }
  return free;
}

export function loadOf(workMin: number, freeMin: number): DayLoad {
  return { workMin, freeMin, overMin: Math.max(0, workMin - freeMin) };
}

/**
 * The fix for an over-full day: the item due latest (the most slack) moves to the next day with room for it, looking at
 * most `reach` days ahead and never past its own due date. Null when nothing moves or nothing fits.
 */
export function suggestMove(date: LocalDate, items: readonly LoadItem[], freeOf: (d: LocalDate) => number, reach = 7): { id: string; to: LocalDate } | null {
  const workOn = (d: LocalDate) => items.filter((i) => i.date === d).reduce((n, i) => n + i.minutes, 0);
  const movable = items.filter((i) => i.date === date && i.minutes > 0).sort((a, b) => (b.due ?? "9999").localeCompare(a.due ?? "9999") || b.minutes - a.minutes);
  for (const item of movable) {
    for (let n = 1; n <= reach; n++) {
      const to = addDaysLocal(date, n);
      if (item.due && to > item.due) break;
      if (freeOf(to) - workOn(to) >= item.minutes) return { id: item.id, to };
    }
  }
  return null;
}
