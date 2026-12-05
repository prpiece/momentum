import { format } from "date-fns";
import { RRule, Weekday, type Options } from "rrule";
import { addDaysLocal, atLocalTime, atWallKey, daysBetween, durationMinutes, fromLocalDate, fromWall, hhmm, isZone, scheduleDate, timed, wallIn, wallKey } from "./dates";
import type { Recurrence, Schedule, Task, WeekStart } from "./types";

/*
 * Floating wall-clock recurrence. rrule works in UTC, so local wall-clock components are
 * smuggled through as UTC fields ("floating" dates) and read back the same way. A series
 * anchored at 09:00 therefore stays at 09:00 local on both sides of a DST change.
 * Occurrence keys are those wall-clock components as text, so they never shift either.
 */

const toFloating = (d: Date) =>
  new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()));

type Recurring = Pick<Task, "schedule" | "recurrence">;
/** Anything that recurs: tasks and calendar events share the exception machinery. */
export type Series = Recurring & Pick<Task, "id" | "recurrenceParentId" | "createdAt" | "updatedAt">;
export type Occurrence = { key: string; schedule: Schedule };

const MAX_SCAN = 20000;

/** A rule we can expand (TIME-12): it parses, yields a first occurrence without throwing, and is at most hourly. */
export function isValidRule(rule: string): boolean {
  try {
    const opts = parse(rule);
    if (opts.freq === undefined || opts.freq > RRule.HOURLY) return false;
    new RRule(opts).after(new Date(0), true);
    return true;
  } catch {
    return false;
  }
}

function anchorOf(s: Schedule): Date | null {
  if (s.kind === "day") return fromLocalDate(s.date);
  if (s.kind === "timed") return new Date(s.start);
  return null;
}

function parse(rule: string): Partial<Options> {
  const { dtstart: _d, tzid: _t, ...opts } = RRule.parseString(rule);
  return opts;
}

/**
 * Month-end clamping (TIME-18): a plain monthly rule from the 29th–31st falls on the month's last
 * day when the month is shorter, and a plain yearly rule from Feb 29 falls on Feb 28 in common
 * years, as countdowns already count (TIME-14). Explicit BY* rules are left as RFC 5545 has them.
 */
function clamped(opts: Partial<Options>, start: Date): Partial<Options> {
  if (Object.keys(opts).some((k) => !["freq", "interval", "count", "until", "wkst"].includes(k))) return opts;
  const day = start.getUTCDate();
  if (opts.freq === RRule.MONTHLY && day > 28) return { ...opts, bymonthday: Array.from({ length: day - 27 }, (_, i) => 28 + i), bysetpos: -1 };
  if (opts.freq === RRule.YEARLY && start.getUTCMonth() === 1 && day === 29) return { ...opts, bymonth: 2, bymonthday: [28, 29], bysetpos: -1 };
  return opts;
}

/** The rrule for a rule string from a floating start. */
const ruleFrom = (rule: string, start: Date) => new RRule({ ...clamped(parse(rule), start), dtstart: start, tzid: null });

/** The series start as a floating wall clock: in the zone it was written in (TIME-03), else the viewer's. */
function floatAnchor(t: Recurring, anchor: Date): Date {
  const tz = t.schedule.kind === "timed" ? t.recurrence?.tz : null;
  return tz && isZone(tz) ? wallIn(anchor, tz) : toFloating(anchor);
}

function build(t: Recurring, anchor: Date): RRule {
  return ruleFrom(t.recurrence?.rule ?? "", floatAnchor(t, anchor));
}

function serialize(opts: Partial<Options>, zoned?: { tz: string; start: Date }): string {
  const rule = RRule.optionsToString({ ...opts, dtstart: null, tzid: null }).replace(/^RRULE:/, "");
  if (!zoned) return rule;
  return `DTSTART;TZID=${zoned.tz}:${zoned.start.toISOString().replace(/[-:]|\.\d+|Z/g, "")}\nRRULE:${rule}`;
}

/** `YYYY-MM-DD` for day schedules, `YYYY-MM-DDTHH:mm` for timed ones. */
function keyOf(kind: Schedule["kind"], floating: Date): string {
  return floating.toISOString().slice(0, kind === "timed" ? 16 : 10);
}

function floatingOfKey(key: string): Date {
  return new Date(`${key.length === 10 ? `${key}T00:00` : key.slice(0, 16)}:00.000Z`);
}

/** The schedule a given occurrence of a series has (same duration as the anchor). */
export function scheduleForKey(base: Schedule, key: string): Schedule {
  if (base.kind === "day") return { kind: "day", date: key.slice(0, 10) };
  if (base.kind === "timed") return timed(atWallKey(key), durationMinutes(base) ?? 0);
  return base;
}

function occurrence(base: Schedule, floating: Date): Occurrence {
  const key = keyOf(base.kind, floating);
  return { key, schedule: scheduleForKey(base, key) };
}

/**
 * How a series expands. Normally in the viewer's floating wall-clock time. A timed rule that
 * carries `DTSTART;TZID=…` (imported .ics, TIME-04) expands in that zone's wall clock instead,
 * so a UTC or London series keeps its real times when the viewer's DST differs. Keys stay the
 * viewer's wall clock either way.
 */
function expansion(t: Recurring): { tz: string | null; rrule: RRule; toF: (d: Date) => Date; key: (f: Date) => string; occ: (f: Date) => Occurrence } | null {
  const anchor = anchorOf(t.schedule);
  if (!anchor || !t.recurrence) return null;
  const { rule } = t.recurrence;
  const tz = t.schedule.kind === "timed" ? RRule.parseString(rule).tzid : null;
  if (!tz || !isZone(tz)) return { tz: null, rrule: build(t, anchor), toF: toFloating, key: (f) => keyOf(t.schedule.kind, f), occ: (f) => occurrence(t.schedule, f) };
  const dur = durationMinutes(t.schedule) ?? 0;
  return {
    tz,
    rrule: ruleFrom(rule, wallIn(anchor, tz)),
    toF: (d) => wallIn(d, tz),
    key: (f) => wallKey(fromWall(f, tz)),
    occ: (f) => {
      const start = fromWall(f, tz);
      return { key: wallKey(start), schedule: timed(start, dur) };
    },
  };
}

/** Occurrences overlapping [from, to], minus exdates. Empty for non-recurring tasks. */
export function occurrencesBetween(t: Recurring, from: Date, to: Date): Occurrence[] {
  const x = expansion(t);
  if (!x || !t.recurrence) return [];
  const dur = durationMinutes(t.schedule) ?? 0;
  const ex = new Set(t.recurrence.exdates);
  return x.rrule
    .between(x.toF(new Date(from.getTime() - dur * 60_000)), x.toF(to), true)
    .map(x.occ)
    .filter((o) => !ex.has(o.key));
}

/** First occurrence (at or after `from`, default: the series start) that isn't excluded. */
export function nextOccurrence(t: Recurring, from?: Date): Occurrence | null {
  const x = expansion(t);
  if (!x || !t.recurrence) return null;
  const ex = new Set(t.recurrence.exdates);
  // Jump to `from` with after() instead of counting occurrences from dtstart, so an old infinite series never "runs out".
  let cursor = from ? x.toF(from) : new Date(x.rrule.options.dtstart.getTime() - 1);
  let found = x.rrule.after(cursor, true);
  while (found && ex.has(x.key(found))) {
    cursor = found;
    found = x.rrule.after(cursor, false);
  }
  return found ? x.occ(found) : null;
}

/**
 * What a task looks like right now in list views: its own schedule, or for a series the
 * current (first not-yet-handled) occurrence. `null` means the series has run out.
 */
export function effective(t: Task): { schedule: Schedule; key: string | null } | null {
  if (!t.recurrence || t.schedule.kind === "none") return { schedule: t.schedule, key: null };
  const next = nextOccurrence(t);
  return next ? { schedule: next.schedule, key: next.key } : null;
}

/** "This occurrence": exclude it from the series and return it as a standalone task. */
export function detachOccurrence<T extends Series>(series: T, key: string, newId: string, now: string): { series: T; single: T } {
  const rec: Recurrence = series.recurrence ?? { rule: "", exdates: [], tz: null };
  return {
    series: { ...series, recurrence: { ...rec, exdates: [...new Set([...rec.exdates, key])] }, updatedAt: now },
    single: {
      ...series,
      id: newId,
      recurrence: null,
      recurrenceParentId: series.id,
      schedule: scheduleForKey(series.schedule, key),
      createdAt: now,
      updatedAt: now,
    },
  };
}

/**
 * "This and following": end the series just before `key` and start a new series there.
 * `head` is null when `key` is the first occurrence (the whole series is "following").
 */
export function splitSeries<T extends Series>(series: T, key: string, newId: string, now: string): { head: T | null; tail: T } {
  const rec = series.recurrence;
  const anchor = anchorOf(series.schedule);
  if (!rec || !anchor) return { head: null, tail: series };
  const x = expansion(series);
  if (!x) return { head: null, tail: series };
  const opts = clamped(parse(rec.rule), x.rrule.options.dtstart);
  const tailSchedule = scheduleForKey(series.schedule, key);
  // A zoned series cuts at the wall clock in its own zone (as expansion() reads it) and keeps its TZID (D347).
  const cut = x.tz && tailSchedule.kind === "timed" ? x.toF(new Date(tailSchedule.start)) : floatingOfKey(key);
  const zoned = (start: Date) => (x.tz ? { tz: x.tz, start } : undefined);
  let before = 0;
  x.rrule.all((f, i) => {
    if (i > MAX_SCAN || f >= cut) return false;
    before++;
    return true;
  });

  const tail: T = {
    ...series,
    id: newId,
    schedule: tailSchedule,
    recurrence: {
      rule: serialize(opts.count ? { ...opts, count: Math.max(1, opts.count - before) } : opts, zoned(cut)),
      exdates: rec.exdates.filter((k) => k >= key),
      tz: rec.tz ?? null,
    },
    createdAt: now,
    updatedAt: now,
  };
  if (before === 0) return { head: null, tail };

  const headOpts = opts.count ? { ...opts, count: before } : { ...opts, until: new Date(cut.getTime() - 60_000) };
  const head: T = {
    ...series,
    recurrence: { rule: serialize(headOpts, zoned(x.rrule.options.dtstart)), exdates: rec.exdates.filter((k) => k < key), tz: rec.tz ?? null },
    updatedAt: now,
  };
  return { head, tail };
}

export function describeRule(rule: string): string {
  if (!isValidRule(rule)) return "Custom";
  const text = new RRule(parse(rule)).toText();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const WKST: Record<WeekStart, string> = { 0: "SU", 1: "MO", 6: "SA" };

export type RuleEnd = { kind: "never" } | { kind: "count"; n: number } | { kind: "until"; date: string };

/**
 * The Custom repeat builder's rule. Multi-day, multi-week rules count weeks from the user's week start (TIME-09).
 * `nth` makes a monthly rule "on the 2nd Tuesday" (n = -1: the last); `end` adds COUNT or a floating UNTIL (TIME-19).
 */
export function customRule(freq: string, interval: number, days: string[], ws: WeekStart, opts: { end?: RuleEnd; nth?: { n: number; day: string } } = {}): string {
  const nth = freq === "MONTHLY" && opts.nth ? `;BYDAY=${opts.nth.n}${opts.nth.day}` : "";
  const byday = nth || (freq === "WEEKLY" && days.length ? `;BYDAY=${days.join(",")}` : "");
  const wkst = !nth && byday && interval > 1 && days.length > 1 && ws !== 1 ? `;WKST=${WKST[ws]}` : "";
  const e = opts.end;
  const end = e?.kind === "count" ? `;COUNT=${e.n}` : e?.kind === "until" ? `;UNTIL=${e.date.replace(/-/g, "")}T235959` : "";
  return `FREQ=${freq}${interval > 1 ? `;INTERVAL=${interval}` : ""}${byday}${wkst}${end}`;
}

/** Keys of occurrences before `today` that are neither handled nor excluded: what "Skip to today" excludes (TIME-20). */
export function missedKeys(t: Recurring, today: string): string[] {
  const from = scheduleDate(t.schedule);
  if (!t.recurrence || !from || from >= today) return [];
  const x = expansion(t);
  if (!x) return [];
  const dur = durationMinutes(t.schedule) ?? 0;
  const ex = new Set(t.recurrence.exdates);
  const lo = x.toF(new Date(fromLocalDate(from).getTime() - dur * 60_000));
  const hi = x.toF(atLocalTime(today, "00:00"));
  const out: string[] = [];
  x.rrule.all((cur, i) => {
    if (i >= MAX_SCAN || cur > hi) return false;
    if (cur >= lo) {
      const k = x.key(cur);
      if (!ex.has(k) && k.slice(0, 10) < today) out.push(k);
    }
    return true;
  });
  return out;
}

export const REPEAT_PRESETS = [
  { label: "Daily", rule: "FREQ=DAILY" },
  { label: "Weekdays", rule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR" },
  { label: "Weekly", rule: "FREQ=WEEKLY" },
  { label: "Every 2 weeks", rule: "FREQ=WEEKLY;INTERVAL=2" },
  { label: "Monthly", rule: "FREQ=MONTHLY" },
  { label: "Yearly", rule: "FREQ=YEARLY" },
] as const;

/** One-line chip label for a task's schedule, e.g. "Tue 5 Nov · 09:00 · Weekly" or "No date". */
export function summarizeSchedule(s: Schedule, rule: string | null): string {
  if (s.kind === "someday") return "Someday";
  const date = scheduleDate(s);
  if (!date) return "No date";
  const parts = [format(fromLocalDate(date), "EEE d MMM")];
  if (s.kind === "timed") parts.push(hhmm(new Date(s.start)));
  if (rule) parts.push(REPEAT_PRESETS.find((p) => p.rule === rule)?.label ?? describeRule(rule));
  return parts.join(" · ");
}

/** rrule weekday (MO = 0) of a local date. */
const weekdayOf = (date: string) => (fromLocalDate(date).getDay() + 6) % 7;

/**
 * "All occurrences": the user moved occurrence `key` to `to`. The series adopts the new wall-clock
 * time and duration and moves by the same number of days; for a BYDAY rule the moved weekday is
 * rewritten instead (TIME-08). Exdates move along, so handled occurrences stay handled (TIME-02).
 */
export function shiftSeries<T extends Recurring>(t: T, key: string, to: Schedule): Pick<T, "schedule" | "recurrence"> {
  const a = scheduleDate(t.schedule);
  const toDate = scheduleDate(to);
  const unchanged = { schedule: t.schedule, recurrence: t.recurrence };
  if (!a || !toDate || to.kind === "none" || to.kind === "someday") return unchanged;
  const from = key.slice(0, 10);
  const days = daysBetween(from, toDate);
  const rec = t.recurrence;
  const opts = rec ? parse(rec.rule) : {};
  const rawByday = Array.isArray(opts.byweekday) && opts.byweekday.length ? (opts.byweekday as Weekday[]) : null;
  const monthlyNth = opts.freq === RRule.MONTHLY && rawByday?.some((w) => w.n != null);
  const byday = rawByday && (days % 7 !== 0 || (monthlyNth && days !== 0)) ? rawByday : null;
  const fromWd = weekdayOf(from);
  const moves = (date: string) => !byday || weekdayOf(date) === fromWd;
  const time = to.kind === "timed" ? hhmm(new Date(to.start)) : null;
  const at = (date: string): Schedule => (time ? timed(atLocalTime(date, time), durationMinutes(to) ?? 0) : { kind: "day", date });
  const remap = (k: string) => {
    const second = k.endsWith("#2");
    const d = moves(k.slice(0, 10)) ? addDaysLocal(k.slice(0, 10), days) : k.slice(0, 10);
    if (!time) return d;
    const base = `${d}T${time}`;
    if (!second) return base;
    const first = atLocalTime(d, time);
    return [60, 30].some((m) => wallKey(new Date(first.getTime() + m * 60_000)) === `${base}#2`) ? `${base}#2` : base;
  };
  const toWd = weekdayOf(toDate);
  const toNth = Math.floor((Number(toDate.slice(8, 10)) - 1) / 7) + 1;
  const isLastInMonth = addDaysLocal(toDate, 7).slice(0, 7) !== toDate.slice(0, 7);
  const schedule = at(byday ? a : addDaysLocal(a, days));
  // A rewritten BYDAY rule keeps its `DTSTART;TZID=` line (the series start in its own zone).
  const tz = rec && schedule.kind === "timed" ? RRule.parseString(rec.rule).tzid : null;
  const zoned = tz && isZone(tz) && schedule.kind === "timed" ? { tz, start: wallIn(new Date(schedule.start), tz) } : undefined;
  const rule = byday
    ? serialize(
        {
          ...opts,
          byweekday: [
            ...new Map(
              byday
                .map((w) => {
                  if (w.weekday !== fromWd) return w;
                  const n = w.n == null ? undefined : w.n === -1 && isLastInMonth ? -1 : toNth;
                  return new Weekday(toWd, n);
                })
                .map((w) => [`${w.weekday}:${w.n ?? ""}`, w]),
            ).values(),
          ],
        },
        zoned,
      )
    : rec?.rule;
  return {
    schedule,
    recurrence: rec && { ...rec, rule: rule ?? rec.rule, exdates: rec.exdates.map(remap) },
  };
}
