import { blockKey, type HourRange, type PlanBlockRecord } from "./autoPlan";
import type { CalItem } from "./calendar";
import { atLocalTime, addDaysLocal, formatMinutes } from "./dates";
import type { Instant, LocalDate } from "./types";

/*
 * Today as a plan (v2 redesign): the day's timed items (events, plan blocks, timed tasks) as one timeline, with
 * the NOW item and the free gaps between them, the "4 blocks · last ends 20:00" line, and the day's load against
 * its free working time ("6h of work, 4h free · Over by 2h") with what to move to fix it.
 */

export type DayEntry = { kind: "item"; item: CalItem; now: boolean } | { kind: "free"; start: Date; end: Date; minutes: number };

const MIN = 60_000;
const isWork = (i: CalItem) => i.source === "task" || i.source === "plan";

/** The timed items on `day` in start order, the one happening now marked (work before events), and free gaps of at least `minFree` minutes that end after `now`. */
export function dayTimeline(items: readonly CalItem[], day: LocalDate, now: Date, minFree = 15): DayEntry[] {
  const dayStart = atLocalTime(day, "00:00").getTime();
  const dayEnd = atLocalTime(addDaysLocal(day, 1), "00:00").getTime();
  const timed = items
    .filter((i) => !i.allDay && i.start && i.end && (i.source === "task" || i.source === "plan" || i.source === "event") && i.start.getTime() < dayEnd && i.end.getTime() > dayStart)
    .sort((a, b) => a.start!.getTime() - b.start!.getTime() || a.end!.getTime() - b.end!.getTime() || a.uid.localeCompare(b.uid));
  const live = (i: CalItem) => !i.done && i.start! <= now && i.end! > now;
  const nowItem = timed.find((i) => isWork(i) && live(i)) ?? timed.find(live);
  const out: DayEntry[] = [];
  let reach: number | null = null;
  for (const item of timed) {
    const s = item.start!.getTime();
    if (reach !== null && s > reach) {
      const from = Math.max(reach, now.getTime());
      if (s - from >= minFree * MIN) out.push({ kind: "free", start: new Date(from), end: item.start!, minutes: Math.round((s - from) / MIN) });
    }
    out.push({ kind: "item", item, now: item === nowItem });
    reach = Math.max(reach ?? 0, item.end!.getTime());
  }
  return out;
}

/** "45 min free", "1 hour free", "1h 30m free". */
export const freeLabel = (minutes: number) => (minutes < 60 ? `${minutes} min free` : minutes === 60 ? "1 hour free" : `${formatMinutes(minutes)} free`);

/** How many work blocks the day holds and when the last one ends. Events don't count. */
export function dayShape(entries: readonly DayEntry[]): { blocks: number; lastEnd: Date | null } {
  const work = entries.flatMap((e) => (e.kind === "item" && isWork(e.item) ? [e.item] : []));
  const lastEnd = work.reduce<Date | null>((m, i) => (!m || i.end! > m ? i.end! : m), null);
  return { blocks: work.length, lastEnd };
}

/** Minutes of `ranges` (working hours on `day`) that no busy span covers. */
export function freeWorkingMinutes(ranges: readonly HourRange[], day: LocalDate, busy: readonly { start: Date; end: Date }[]): number {
  let total = 0;
  for (const r of ranges) {
    const s = atLocalTime(day, r.start).getTime();
    const e = atLocalTime(r.end <= r.start ? addDaysLocal(day, 1) : day, r.end).getTime();
    const cuts = busy.map((b) => [Math.max(s, b.start.getTime()), Math.min(e, b.end.getTime())] as const).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
    let covered = 0;
    let at = s;
    for (const [a, b] of cuts) {
      if (b <= at) continue;
      covered += b - Math.max(a, at);
      at = b;
    }
    total += (e - s - covered) / MIN;
  }
  return Math.round(total);
}

export type LoadItem = { id: string; minutes: number; due: LocalDate | null };
export type DayLoad = { workMin: number; freeMin: number; overMin: number; move: string[] };

/** The day's work against its free time. Over: the items due latest (no due date counts as latest) that, moved, bring it under. */
export function dayLoad(work: readonly LoadItem[], freeMin: number): DayLoad {
  const workMin = work.reduce((n, w) => n + w.minutes, 0);
  const overMin = Math.max(0, workMin - freeMin);
  const move: string[] = [];
  let cut = 0;
  for (const w of [...work].sort((a, b) => (b.due ?? "~").localeCompare(a.due ?? "~") || b.minutes - a.minutes || a.id.localeCompare(b.id))) {
    if (cut >= overMin) break;
    move.push(w.id);
    cut += w.minutes;
  }
  return { workMin, freeMin, overMin, move };
}

/** "6h of work, 4h free". */
export const loadLine = (l: DayLoad) => `${formatMinutes(l.workMin)} of work, ${formatMinutes(l.freeMin)} free`;

export type BlockMove = { key: string; from: Instant; to: Instant | null };

/** What a re-plan moved: each moved key's first block ahead of `now` before, and its first block after (null: no longer placed). */
export function blockMoves(before: readonly PlanBlockRecord[], after: readonly PlanBlockRecord[], keys: readonly string[], now: Instant): BlockMove[] {
  const first = (bs: readonly PlanBlockRecord[], k: string) => bs.filter((b) => blockKey(b) === k && b.end > now).map((b) => b.start).sort()[0] ?? null;
  return keys.flatMap((key) => {
    const from = first(before, key);
    return from ? [{ key, from, to: first(after, key) }] : [];
  });
}

/** "Re-planned at 13:10. 2 blocks moved." */
export const replannedLine = (time: string, moved: number) => `Re-planned at ${time}. ${moved} ${moved === 1 ? "block" : "blocks"} moved.`;
