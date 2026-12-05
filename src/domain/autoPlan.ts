import { addDaysLocal, fromWall, wallIn } from "./dates";
import { occurrencesBetween } from "./recurrence";
import { blockerOpen } from "./waiting";
import { STUDY_GROUP } from "./study";
import type { CalendarEvent, Instant, LocalDate, Priority, Task } from "./types";

/*
 * Auto-plan (PLAN D368, spec docs/specs/2026-11-27-roadmap/auto-scheduler.md): places open tasks with a
 * Duration into free working hours. Pure: `now` and the zone are inputs, and nothing reads the process zone.
 * Busy and block times are instants; working hours, deadlines and planned days are local to `zone`.
 */

/** Local `HH:mm` range. `end <= start` crosses midnight and belongs to the start day. */
export type HourRange = { start: string; end: string };

export type AutoPlanSettings = {
  horizonDays: number;
  /** Per weekday, index 0 = Sunday. An empty list is a day off. */
  workingHours: HourRange[][];
  bufferMin: number;
  minChunkMin: number;
  maxChunkMin: number | null;
  dailyCapMin: number | null;
  /** Place what doesn't fit before its deadline after it, with a `late` warning. */
  planLate: boolean;
};

const NINE_TO_FIVE: HourRange[] = [{ start: "09:00", end: "17:00" }];
export const AUTO_PLAN_DEFAULTS: AutoPlanSettings = {
  horizonDays: 14,
  workingHours: [[], NINE_TO_FIVE, NINE_TO_FIVE, NINE_TO_FIVE, NINE_TO_FIVE, NINE_TO_FIVE, []],
  bufferMin: 5,
  minChunkMin: 30,
  maxChunkMin: null,
  dailyCapMin: null,
  planLate: false,
};

export type PlanItem = {
  /** Task id, or `taskId:occurrenceKey` for an occurrence of a repeating task. */
  key: string;
  /** null: the task has no Duration. */
  minutes: number | null;
  notBefore: LocalDate | null;
  deadline: LocalDate | null;
  priority: Priority;
  /** Keys that must finish first (Waiting for a task). */
  after: string[];
  group: string | null;
  splittable: boolean;
  /** The task's sort order, the last tie-break before the key. */
  order: number;
};

/** Time nothing may be placed in. `key` marks a hand-placed task (timed Planned date); null is a calendar event. */
export type Busy = { start: Instant; end: Instant; key: string | null };

/** One placed stretch of an item; a split item has several (`chunk` 1..`chunks`). */
export type PlanBlock = { key: string; chunk: number; chunks: number; start: Instant; end: Instant };

export type UnplacedReason =
  | { kind: "noDuration" }
  | { kind: "deadlinePassed"; deadline: LocalDate }
  | { kind: "noTimeBeforeDeadline"; deadline: LocalDate }
  /** No deadline, and the plan window is full. */
  | { kind: "noFreeTime" }
  /** Longer than all working time it may use (or, unsplittable, than its longest working range). */
  | { kind: "windowTooShort" }
  | { kind: "blocked"; by: string };

/** `missingMin` is null only for `noDuration`. */
export type Unplaced = { key: string; missingMin: number | null; reason: UnplacedReason };

export type PlanWarning =
  | { kind: "dayOverCap"; date: LocalDate; minutes: number; cap: number }
  /** A hand-placed task overlaps another one (`with` its key) or a calendar event (`with` null). */
  | { kind: "handPlacedOverlap"; key: string; with: string | null }
  | { kind: "late"; key: string; deadline: LocalDate; lateMin: number };

export type PlanInput = {
  now: Instant;
  zone: string;
  settings: AutoPlanSettings;
  items: readonly PlanItem[];
  busy: readonly Busy[];
  /** The last plan's blocks. Still-valid ones are kept; started ones always are. */
  previous: readonly PlanBlock[];
  /** Minutes per local day per item group. */
  groupCaps: Readonly<Record<string, number>>;
  /** Blocks starting within this many minutes of `now` are kept as they are, even if they now clash (the freeze window). */
  freezeMin?: number;
};

export type Plan = { blocks: PlanBlock[]; unplaced: Unplaced[]; warnings: PlanWarning[] };

const MIN = 60_000;
type Span = { s: number; e: number };
type Window = Span & { day: LocalDate };
type Placed = Span & { key: string; day: LocalDate; started: boolean };

/** The instant of wall clock `hhmm` on `date` in `zone`. */
const at = (date: LocalDate, hhmm: string, zone: string) => fromWall(new Date(`${date}T${hhmm}:00.000Z`), zone).getTime();
const dayIn = (ms: number, zone: string): LocalDate => wallIn(new Date(ms), zone).toISOString().slice(0, 10);
const weekday = (date: LocalDate) => new Date(`${date}T00:00:00.000Z`).getUTCDay();
const mins = (x: Span) => Math.round((x.e - x.s) / MIN);
/** Code-point order: the same on every device, unlike localeCompare. */
const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
const iso = (ms: number) => new Date(ms).toISOString();

/** Working ranges from today (and yesterday's overnight range) to the horizon, clipped to `from`, in time order. */
function windows(today: LocalDate, st: AutoPlanSettings, zone: string, from: number): Window[] {
  const out: Window[] = [];
  for (let i = -1; i < st.horizonDays; i++) {
    const day = addDaysLocal(today, i);
    for (const r of st.workingHours[weekday(day)] ?? []) {
      const s = at(day, r.start, zone);
      const e = at(r.end <= r.start ? addDaysLocal(day, 1) : day, r.end, zone);
      if (e > from) out.push({ day, s: Math.max(s, from), e });
    }
  }
  return out.sort((a, b) => a.s - b.s || a.e - b.e);
}

const byItem = (a: PlanItem, b: PlanItem) =>
  cmp(a.deadline ?? "~", b.deadline ?? "~") || b.priority - a.priority || a.order - b.order || cmp(a.key, b.key);

/**
 * Greedy, earliest-first: keep still-valid previous blocks, then take items by deadline, priority, order
 * and key (prerequisites first) and fill the earliest free gaps.
 * ponytail: greedy, not optimal; an earlier item can take the slot a later deadline needed. Search if that bites.
 */
export function autoPlan(input: PlanInput): Plan {
  const { zone, settings: st, groupCaps } = input;
  const now = Math.ceil(Date.parse(input.now) / MIN) * MIN;
  const today = dayIn(now, zone);
  const buf = st.bufferMin * MIN;
  const wins = windows(today, st, zone, now);
  const items = new Map(input.items.map((it) => [it.key, it]));

  const busy = input.busy
    .map((b) => ({ s: Date.parse(b.start), e: Date.parse(b.end), key: b.key }))
    .filter((b) => b.e > b.s)
    .sort((a, b) => a.s - b.s || a.e - b.e || cmp(a.key ?? "", b.key ?? ""));
  /** Everything placed or busy; others keep `buf` away from it. */
  let taken: Span[] = [...busy];
  const placed = new Map<string, Placed[]>();
  const used = new Map<string, number>(); // minutes per day, and per `group|day`

  const add = (k: string, n: number) => used.set(k, (used.get(k) ?? 0) + n);
  const capLeft = (it: PlanItem, day: LocalDate) =>
    Math.min(
      st.dailyCapMin === null ? Infinity : st.dailyCapMin - (used.get(day) ?? 0),
      it.group !== null && groupCaps[it.group] !== undefined ? groupCaps[it.group] - (used.get(`${it.group}|${day}`) ?? 0) : Infinity,
    );
  const clashes = (x: Span) => taken.some((o) => x.s < o.e + buf && x.e > o.s - buf);
  const reserve = (it: PlanItem, p: Placed) => {
    // Keep `taken` sorted by `s` so `fill()` scans without re-sorting per window.
    let lo = 0;
    let hi = taken.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (taken[mid].s <= p.s) lo = mid + 1;
      else hi = mid;
    }
    taken.splice(lo, 0, p);
    let list = placed.get(it.key);
    if (!list) placed.set(it.key, (list = []));
    list.push(p);
    add(p.day, mins(p));
    if (it.group !== null) add(`${it.group}|${p.day}`, mins(p));
  };
  const release = (it: PlanItem, drop: (p: Placed) => boolean) => {
    const gone = (placed.get(it.key) ?? []).filter(drop);
    const g = new Set<Span>(gone);
    taken = taken.filter((x) => !g.has(x));
    placed.set(it.key, (placed.get(it.key) ?? []).filter((p) => !drop(p)));
    for (const p of gone) {
      add(p.day, -mins(p));
      if (it.group !== null) add(`${it.group}|${p.day}`, -mins(p));
    }
  };
  const allowed = (it: PlanItem, day: LocalDate, late: boolean) =>
    (it.notBefore === null || day >= it.notBefore) && (late || it.deadline === null || day <= it.deadline);
  const placedMin = (key: string) => (placed.get(key) ?? []).reduce((n, p) => n + mins(p), 0);

  for (const b of busy) if (b.key !== null && dayIn(b.s, zone) >= today) add(dayIn(b.s, zone), mins(b));

  // 1. Keep previous blocks that are still valid, before anything new, so adding a task moves nothing else.
  // A block that has ended is dropped: done work or a missed block, whose minutes are placed again from now.
  const previous = input.previous
    .map((b) => ({ s: Date.parse(b.start), e: Date.parse(b.end), key: b.key }))
    .sort((a, b) => a.s - b.s || cmp(a.key, b.key));
  for (const b of previous) {
    const it = items.get(b.key);
    if (!it || it.minutes === null || b.e <= now) continue;
    // ponytail: a shorter Duration drops whole kept blocks rather than trimming one.
    if (placedMin(it.key) + mins(b) > it.minutes) continue;
    if (b.s < now + (input.freezeMin ?? 0) * MIN) {
      reserve(it, { ...b, day: dayIn(b.s, zone), started: true }); // started: immovable
      continue;
    }
    const w = wins.find((w) => b.s >= w.s && b.e <= w.e);
    if (w && allowed(it, w.day, st.planLate) && !clashes(b) && capLeft(it, w.day) >= mins(b)) reserve(it, { ...b, day: w.day, started: false });
  }

  // 2. Place items in order, each after its prerequisites.
  const finish = new Map<string, number>(); // fully placed or hand-placed key -> end
  for (const b of busy) if (b.key !== null) finish.set(b.key, Math.max(finish.get(b.key) ?? 0, b.e));
  const unplaced: Unplaced[] = [];
  const queue = [...items.values()].sort(byItem);
  const pending = new Set(queue.map((it) => it.key));

  while (queue.length) {
    // The first item whose prerequisites are settled; in a loop, the first one (and it reports blocked).
    const i = queue.findIndex((it) => it.after.every((k) => !pending.has(k)));
    const it = queue.splice(Math.max(i, 0), 1)[0];
    pending.delete(it.key);
    if (it.minutes === null) {
      unplaced.push({ key: it.key, missingMin: null, reason: { kind: "noDuration" } });
      continue;
    }
    const by = it.after.find((k) => !finish.has(k));
    if (by !== undefined) {
      release(it, (p) => !p.started);
      unplaced.push({ key: it.key, missingMin: it.minutes - placedMin(it.key), reason: { kind: "blocked", by } });
      continue;
    }
    const from = Math.max(now, ...it.after.map((k) => finish.get(k)!));
    release(it, (p) => !p.started && p.s < from); // a prerequisite moved past a kept block
    let left = it.minutes - placedMin(it.key);

    const chunk = (room: number, cap: number) => {
      const max = Math.min(left, room, cap, it.splittable ? (st.maxChunkMin ?? Infinity) : Infinity);
      if (max === left) return left;
      if (!it.splittable || max < st.minChunkMin) return 0;
      if (left - max >= st.minChunkMin) return max;
      return left - st.minChunkMin >= st.minChunkMin ? left - st.minChunkMin : 0; // never leave a sliver
    };
    const fill = (late: boolean) => {
      for (const w of wins) {
        if (left <= 0) return;
        if (!allowed(it, w.day, late)) continue;
        let cur = Math.max(w.s, from);
        // Free gaps of the window, between taken spans padded by the buffer.
        const gaps: Span[] = [];
        for (const o of taken) {
          if (o.e + buf <= cur) continue;
          if (o.s - buf >= w.e) break;
          if (o.s - buf > cur) gaps.push({ s: cur, e: o.s - buf });
          cur = Math.max(cur, o.e + buf);
        }
        if (cur < w.e) gaps.push({ s: cur, e: w.e });
        for (const g of gaps) {
          let s = g.s;
          while (left > 0) {
            const n = chunk(Math.floor((g.e - s) / MIN), capLeft(it, w.day));
            if (n <= 0) break;
            reserve(it, { s, e: s + n * MIN, key: it.key, day: w.day, started: false });
            left -= n;
            s += n * MIN + buf;
          }
        }
      }
    };
    fill(false);
    if (left > 0 && st.planLate && it.deadline !== null) fill(true);
    if (left <= 0) {
      finish.set(it.key, Math.max(...(placed.get(it.key) ?? []).map((p) => p.e), now));
      continue;
    }
    const usable = wins.filter((w) => allowed(it, w.day, true)).map(mins); // the whole window, deadline aside
    const room = it.splittable ? usable.reduce((a, b) => a + b, 0) : Math.max(0, ...usable);
    const reason: UnplacedReason =
      it.deadline !== null && it.deadline < today ? { kind: "deadlinePassed", deadline: it.deadline }
      : room < it.minutes ? { kind: "windowTooShort" }
      : it.deadline !== null ? { kind: "noTimeBeforeDeadline", deadline: it.deadline }
      : { kind: "noFreeTime" };
    unplaced.push({ key: it.key, missingMin: left, reason });
  }

  // Output, in a stable order.
  const blocks: PlanBlock[] = [];
  const warnings: PlanWarning[] = [];
  for (let i = 0; i < busy.length; i++)
    for (let j = i + 1; j < busy.length && busy[j].s < busy[i].e; j++) {
      const [a, b] = busy[i].key !== null ? [busy[i], busy[j]] : [busy[j], busy[i]];
      if (a.key !== null) warnings.push({ kind: "handPlacedOverlap", key: a.key, with: b.key });
    }
  for (const key of [...placed.keys()].sort()) {
    const ps = placed.get(key)!.sort((a, b) => a.s - b.s);
    ps.forEach((p, i) => blocks.push({ key, chunk: i + 1, chunks: ps.length, start: iso(p.s), end: iso(p.e) }));
    const deadline = items.get(key)!.deadline;
    const lateMin = ps.filter((p) => deadline !== null && p.day > deadline).reduce((n, p) => n + mins(p), 0);
    if (deadline !== null && lateMin > 0) warnings.push({ kind: "late", key, deadline, lateMin });
  }
  if (st.dailyCapMin !== null)
    for (const [date, minutes] of [...used].filter(([k]) => !k.includes("|")).sort(([a], [b]) => cmp(a, b)))
      if (minutes > st.dailyCapMin) warnings.push({ kind: "dayOverCap", date, minutes, cap: st.dailyCapMin });
  blocks.sort((a, b) => cmp(a.start, b.start) || cmp(a.key, b.key));
  return { blocks, unplaced: unplaced.sort((a, b) => cmp(a.key, b.key)), warnings };
}

// ---------- adapter ----------

export type PlanSources = {
  tasks: readonly Task[];
  events: readonly CalendarEvent[];
  now: Instant;
  zone: string;
  horizonDays: number;
  /** Per-calendar choice for all-day events (`Settings.calendar.allDay`, keyed by `calendarOf`). */
  allDay?: Readonly<Record<string, AllDay>>;
  /** The minutes to reserve for a task; default its own `durationMin`. Learned durations plug in here (D373). */
  minutes?: (t: Task) => number | null;
};

export const ALL_DAY = ["busy", "free"] as const;
export type AllDay = (typeof ALL_DAY)[number];

/** The calendar an event belongs to: a subscription, a Google or Outlook calendar, or Momentum's own (`local`). */
export const calendarOf = (e: CalendarEvent): string =>
  e.subscriptionId ? `sub:${e.subscriptionId}` : e.link ? `${e.link.provider}:${e.link.calendarId}` : "local";

/**
 * Whether an all-day event blocks its days: the calendar's choice, else busy, except countdowns and a
 * Google birthdays calendar (spec stories 20, 21).
 * ponytail: no per-event override yet (story 22); add a column on calendar_events when the UI wants it.
 */
export function allDayBusy(choices: Readonly<Record<string, AllDay>>, e: CalendarEvent): boolean {
  const pick = choices[calendarOf(e)];
  if (pick) return pick === "busy";
  return e.countdown === null && calendarDefault(e.link?.calendarId ?? "") === "busy";
}

/** What an all-day event in this provider calendar does when the user hasn't chosen: busy, except Google's birthdays. */
export const calendarDefault = (calendarId: string): AllDay => (/#contacts@group\.v\.calendar\.google\.com$/.test(calendarId) ? "free" : "busy");

const DAY = 86_400_000;

/**
 * Planner items and busy time from tasks and calendar events. Skips done, trashed, Someday and
 * Waiting-for-a-person tasks; a timed Planned date is hand-placed busy time; a day Planned date is
 * `notBefore`; Waiting for a task becomes `after`. A repeating task gives one item (or busy slot) per
 * occurrence in the window, due on its own day.
 * ponytail: occurrences expand in the device zone (recurrence.ts), so run this where `zone` is the device's.
 * ponytail: a task waiting on a repeating task is reported blocked (its `after` key names no occurrence).
 * ponytail: habits have no time span (only reminder times), so none become busy time yet.
 */
export function planInputs(src: PlanSources): { items: PlanItem[]; busy: Busy[] } {
  const { zone } = src;
  const nowMs = Date.parse(src.now);
  const today = dayIn(nowMs, zone);
  const last = addDaysLocal(today, src.horizonDays - 1);
  const from = new Date(nowMs - DAY);
  const to = new Date(nowMs + (src.horizonDays + 1) * DAY);
  const tasks = Object.fromEntries(src.tasks.map((t) => [t.id, t]));
  const choices = src.allDay ?? {};
  const items: PlanItem[] = [];
  const busy: Busy[] = [];

  for (const t of src.tasks) {
    if (t.status !== "open" || t.deletedAt || t.schedule.kind === "someday" || t.waiting?.kind === "person") continue;
    const plans = t.study.kind === "plan"; // an exam or assignment is the deadline its sessions work toward, not work to place
    const repeats = !!t.recurrence && t.schedule.kind !== "none";
    const occs = repeats ? occurrencesBetween(t, from, to).map((o) => ({ key: `${t.id}:${o.key}`, schedule: o.schedule })) : [{ key: t.id, schedule: t.schedule }];
    for (const { key, schedule: s } of occs) {
      if (s.kind === "timed") {
        busy.push({ start: s.start, end: s.end, key });
        continue;
      }
      const day = s.kind === "day" ? s.date : null;
      if (repeats && (day === null || day < today || day > last)) continue;
      if (plans) continue;
      items.push({
        key,
        minutes: src.minutes ? src.minutes(t) : t.durationMin,
        notBefore: day,
        deadline: repeats ? day : t.deadline,
        priority: t.priority,
        after: t.waiting?.kind === "task" && blockerOpen(t.waiting, tasks) ? [t.waiting.taskId] : [],
        group: t.generatedFrom ? STUDY_GROUP : null,
        splittable: true,
        order: t.sortOrder,
      });
    }
  }

  for (const e of src.events) {
    if (e.deletedAt) continue;
    const span = Math.max(1, e.spanDays);
    const occs = e.recurrence ? occurrencesBetween(e, new Date(from.getTime() - span * DAY), to) : [{ schedule: e.schedule }];
    for (const { schedule: s } of occs) {
      if (s.kind === "timed") busy.push({ start: s.start, end: s.end, key: null });
      else if (s.kind === "day" && allDayBusy(choices, e))
        busy.push({ start: iso(at(s.date, "00:00", zone)), end: iso(at(addDaysLocal(s.date, span), "00:00", zone)), key: null });
    }
  }
  return { items, busy };
}

// ---------- stored blocks (table plan_blocks, PLAN D369) ----------

/** A stored plan block. The planner's key is `taskId`, or `taskId:occurrenceKey` for an occurrence. */
export type PlanBlockRecord = {
  id: string;
  taskId: string;
  occurrenceKey: string | null;
  chunk: number;
  chunks: number;
  start: Instant;
  end: Instant;
  revision: number;
};

export const blockKey = (b: Pick<PlanBlockRecord, "taskId" | "occurrenceKey">) => (b.occurrenceKey === null ? b.taskId : `${b.taskId}:${b.occurrenceKey}`);

/** A planner key as task id and occurrence key. `isTask` tells a plain task id from `taskId:occurrenceKey`. */
export function splitKey(key: string, isTask: (id: string) => boolean): { taskId: string; occurrenceKey: string | null } {
  const cut = isTask(key) ? -1 : key.indexOf(":");
  return cut < 0 ? { taskId: key, occurrenceKey: null } : { taskId: key.slice(0, cut), occurrenceKey: key.slice(cut + 1) };
}

/** The plan's blocks as records under `revision`. A kept block keeps its id (key and start), so a replan rewrites only its revision. */
export const toRecords = (blocks: readonly PlanBlock[], isTask: (id: string) => boolean, revision: number): PlanBlockRecord[] =>
  blocks.map((b) => ({ id: `${b.key}@${b.start}`, ...splitKey(b.key, isTask), chunk: b.chunk, chunks: b.chunks, start: b.start, end: b.end, revision }));

/** The current plan: the blocks of the highest revision (an older or concurrent replan's leftovers are ignored), by start. */
export function currentBlocks(records: readonly PlanBlockRecord[]): PlanBlockRecord[] {
  const top = Math.max(-1, ...records.map((r) => r.revision));
  return records.filter((r) => r.revision === top).sort((a, b) => cmp(a.start, b.start) || cmp(a.id, b.id));
}

/** As planner blocks, for `PlanInput.previous`. */
export const asPlanBlocks = (records: readonly PlanBlockRecord[]): PlanBlock[] =>
  records.map((r) => ({ key: blockKey(r), chunk: r.chunk, chunks: r.chunks, start: r.start, end: r.end }));

/** "Essay 2/3" for a chunk of a split task, the plain title otherwise. */
export const planLabel = (title: string, chunk: number, chunks: number) => (chunks > 1 ? `${title} ${chunk}/${chunks}` : title);

/** The task's (or occurrence's) first block that hasn't ended, for Today and Upcoming. `records` need not be the current plan only. */
export const nextBlock = (records: readonly PlanBlockRecord[], taskId: string, occurrenceKey: string | null, now: Instant): PlanBlockRecord | undefined =>
  currentBlocks(records).find((b) => b.taskId === taskId && b.occurrenceKey === occurrenceKey && b.end > now);

/** "Doesn't fit": unplaced work that has a Duration. A task with none is "needs a duration" instead (story 9). */
export const doesntFit = (unplaced: readonly Unplaced[]): Unplaced[] => unplaced.filter((u) => u.reason.kind !== "noDuration");
