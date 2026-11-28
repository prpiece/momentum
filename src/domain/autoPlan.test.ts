import { describe, expect, it } from "vitest";
import { AUTO_PLAN_DEFAULTS, autoPlan, nextBlock, planInputs, type AutoPlanSettings, type Busy, type Plan, type PlanInput, type PlanItem, type PlanWarning, type Unplaced } from "./autoPlan";
import { fromWall, wallIn } from "./dates";
import type { CalendarEvent, Schedule, Task } from "./types";

const NY = "America/New_York";
const LON = "Europe/London";
/** The instant of local wall clock `YYYY-MM-DDTHH:mm` in `zone`. */
const at = (local: string, zone = NY) => fromWall(new Date(`${local}:00.000Z`), zone).toISOString();
const local = (iso: string, zone = NY) => wallIn(new Date(iso), zone).toISOString().slice(0, 16);
const item = (key: string, minutes: number | null, p: Partial<PlanItem> = {}): PlanItem => ({
  key, minutes, notBefore: null, deadline: null, priority: 0, after: [], group: null, splittable: true, order: 0, ...p,
});
const busy = (from: string, to: string, key: string | null = null): Busy => ({ start: at(from), end: at(to), key });

type Case = Omit<Partial<PlanInput>, "settings"> & { settings?: Partial<AutoPlanSettings> };
/** Monday 30 Nov 2026, 08:00 in New York, a 5-day window, default settings. */
function run(c: Case = {}): Plan {
  return autoPlan({
    now: at("2026-11-30T08:00"), zone: NY, items: [], busy: [], previous: [], groupCaps: {},
    ...c,
    settings: { ...AUTO_PLAN_DEFAULTS, horizonDays: 5, ...c.settings },
  });
}
/** "key chunk/chunks local-start-end", local to `zone`. */
const show = (p: Plan, zone = NY) => p.blocks.map((b) => `${b.key} ${b.chunk}/${b.chunks} ${local(b.start, zone)}-${local(b.end, zone).slice(11)}`);
const MON = "2026-11-30";

const cases: { name: string; input: Case; blocks: string[]; unplaced?: Unplaced[]; warnings?: PlanWarning[] }[] = [
  { name: "fits the first free slot after a meeting, past the buffer", input: { items: [item("a", 60)], busy: [busy("2026-11-30T09:00", "2026-11-30T10:00")] }, blocks: ["a 1/1 2026-11-30T10:05-11:05"] },
  { name: "earliest deadline goes first", input: { items: [item("a", 60, { priority: 3 }), item("b", 60, { deadline: "2026-12-04" })] }, blocks: ["b 1/1 2026-11-30T09:00-10:00", "a 1/1 2026-11-30T10:05-11:05"] },
  { name: "priority breaks a deadline tie", input: { items: [item("a", 60, { priority: 1, deadline: "2026-12-04" }), item("b", 60, { priority: 3, deadline: "2026-12-04" })] }, blocks: ["b 1/1 2026-11-30T09:00-10:00", "a 1/1 2026-11-30T10:05-11:05"] },
  { name: "sort order breaks a priority tie", input: { items: [item("a", 60, { order: 1 }), item("b", 60, { order: 0 })] }, blocks: ["b 1/1 2026-11-30T09:00-10:00", "a 1/1 2026-11-30T10:05-11:05"] },
  { name: "skips the evening and the weekend", input: { now: at("2026-12-04T16:00"), items: [item("a", 120)] }, blocks: ["a 1/2 2026-12-04T16:00-17:00", "a 2/2 2026-12-07T09:00-10:00"] },
  {
    name: "hours that cross midnight belong to their start day",
    input: { settings: { workingHours: Array.from({ length: 7 }, () => [{ start: "22:00", end: "02:00" }]) }, items: [item("a", 180, { deadline: MON })] },
    blocks: ["a 1/1 2026-11-30T22:00-01:00"],
  },
  { name: "the buffer before a meeting splits a task around it", input: { items: [item("a", 60)], busy: [busy("2026-11-30T10:00", "2026-11-30T11:00")] }, blocks: ["a 1/2 2026-11-30T09:00-09:30", "a 2/2 2026-11-30T11:05-11:35"] },
  { name: "an unsplittable task waits for a long enough slot", input: { items: [item("a", 60, { splittable: false })], busy: [busy("2026-11-30T10:00", "2026-11-30T11:00")] }, blocks: ["a 1/1 2026-11-30T11:05-12:05"] },
  { name: "no chunk is shorter than the minimum", input: { items: [item("a", 60)], busy: [busy("2026-11-30T09:20", "2026-11-30T17:00")] }, blocks: ["a 1/1 2026-12-01T09:00-10:00"] },
  { name: "a long task splits across days", input: { items: [item("a", 100)], busy: [busy("2026-11-30T09:40", "2026-11-30T17:00")] }, blocks: ["a 1/2 2026-11-30T09:00-09:35", "a 2/2 2026-12-01T09:00-10:05"] },
  { name: "the maximum chunk splits a task", input: { settings: { maxChunkMin: 60 }, items: [item("a", 150)] }, blocks: ["a 1/3 2026-11-30T09:00-10:00", "a 2/3 2026-11-30T10:05-11:05", "a 3/3 2026-11-30T11:10-11:40"] },
  { name: "a task comes after its prerequisite", input: { items: [item("b", 60, { deadline: MON, after: ["a"] }), item("a", 60)] }, blocks: ["a 1/1 2026-11-30T09:00-10:00", "b 1/1 2026-11-30T10:05-11:05"] },
  { name: "a hand-placed prerequisite", input: { items: [item("b", 60, { after: ["h"] })], busy: [busy("2026-11-30T13:00", "2026-11-30T14:00", "h")] }, blocks: ["b 1/1 2026-11-30T14:05-15:05"] },
  {
    name: "a prerequisite that can't be placed blocks the task",
    input: { items: [item("a", null), item("b", 60, { after: ["a"] })] },
    blocks: [],
    unplaced: [{ key: "a", missingMin: null, reason: { kind: "noDuration" } }, { key: "b", missingMin: 60, reason: { kind: "blocked", by: "a" } }],
  },
  {
    name: "more work than time before the deadline",
    input: { items: [item("a", 600, { deadline: MON })] },
    blocks: ["a 1/1 2026-11-30T09:00-17:00"],
    unplaced: [{ key: "a", missingMin: 120, reason: { kind: "noTimeBeforeDeadline", deadline: MON } }],
  },
  { name: "a deadline already passed", input: { items: [item("a", 60, { deadline: "2026-11-27" })] }, blocks: [], unplaced: [{ key: "a", missingMin: 60, reason: { kind: "deadlinePassed", deadline: "2026-11-27" } }] },
  { name: "longer than any working range", input: { items: [item("a", 600, { splittable: false })] }, blocks: [], unplaced: [{ key: "a", missingMin: 600, reason: { kind: "windowTooShort" } }] },
  { name: "a full window and no deadline", input: { items: [item("a", 60)], busy: [busy("2026-11-30T00:00", "2026-12-05T00:00")] }, blocks: [], unplaced: [{ key: "a", missingMin: 60, reason: { kind: "noFreeTime" } }] },
  {
    name: "plan late tasks places the rest after the deadline",
    input: { settings: { planLate: true }, items: [item("a", 600, { deadline: MON })] },
    blocks: ["a 1/2 2026-11-30T09:00-17:00", "a 2/2 2026-12-01T09:00-11:00"],
    warnings: [{ kind: "late", key: "a", deadline: MON, lateMin: 120 }],
  },
  {
    name: "a hand-placed task never moves, and an overlap warns",
    input: { items: [item("a", 60)], busy: [busy("2026-11-30T09:00", "2026-11-30T10:00", "h"), busy("2026-11-30T09:30", "2026-11-30T10:30")] },
    blocks: ["a 1/1 2026-11-30T10:35-11:35"],
    warnings: [{ kind: "handPlacedOverlap", key: "h", with: null }],
  },
  {
    name: "a started block stays, even outside working hours",
    input: { now: at("2026-11-30T08:00"), items: [item("a", 60)], previous: [{ key: "a", chunk: 1, chunks: 1, start: at("2026-11-30T07:30"), end: at("2026-11-30T08:30") }] },
    blocks: ["a 1/1 2026-11-30T07:30-08:30"],
  },
  {
    name: "a missed block is placed again from now",
    input: { items: [item("a", 60)], previous: [{ key: "a", chunk: 1, chunks: 1, start: at("2026-11-27T10:00"), end: at("2026-11-27T11:00") }] },
    blocks: ["a 1/1 2026-11-30T09:00-10:00"],
  },
  { name: "the daily cap moves work to the next day", input: { settings: { dailyCapMin: 120 }, items: [item("a", 180)] }, blocks: ["a 1/2 2026-11-30T09:00-11:00", "a 2/2 2026-12-01T09:00-10:00"] },
  {
    name: "hand-placed work over the daily cap warns",
    input: { settings: { dailyCapMin: 120 }, busy: [busy("2026-11-30T09:00", "2026-11-30T12:00", "h")] },
    blocks: [],
    warnings: [{ kind: "dayOverCap", date: MON, minutes: 180, cap: 120 }],
  },
  { name: "a group cap limits a group per day", input: { groupCaps: { study: 60 }, items: [item("a", 60, { group: "study" }), item("b", 60, { group: "study" })] }, blocks: ["a 1/1 2026-11-30T09:00-10:00", "b 1/1 2026-12-01T09:00-10:00"] },
  { name: "a planned day is the earliest day", input: { items: [item("a", 60, { notBefore: "2026-12-02" })] }, blocks: ["a 1/1 2026-12-02T09:00-10:00"] },
];

describe("autoPlan", () => {
  it.each(cases)("$name", ({ input, blocks, unplaced = [], warnings = [] }) => {
    const p = run(input);
    expect(show(p)).toEqual(blocks);
    expect(p.unplaced).toEqual(unplaced);
    expect(p.warnings).toEqual(warnings);
  });

  it("adding a task moves nothing already planned", () => {
    const items = [item("a", 60, { deadline: "2026-12-04" }), item("b", 90)];
    const first = run({ items });
    const second = run({ items: [...items, item("c", 60, { deadline: MON, priority: 3 })], previous: first.blocks });
    expect(second.blocks.filter((b) => b.key !== "c")).toEqual(first.blocks);
    expect(show({ ...second, blocks: second.blocks.filter((b) => b.key === "c") })).toEqual(["c 1/1 2026-11-30T11:40-12:40"]);
  });

  it("a new meeting moves only the block in its way", () => {
    const previous = [
      { key: "a", chunk: 1, chunks: 1, start: at("2026-11-30T09:00"), end: at("2026-11-30T10:00") },
      { key: "b", chunk: 1, chunks: 1, start: at("2026-11-30T13:00"), end: at("2026-11-30T14:00") },
    ];
    const p = run({ items: [item("a", 60), item("b", 60)], previous, busy: [busy("2026-11-30T09:30", "2026-11-30T10:30")] });
    expect(show(p)).toEqual(["a 1/1 2026-11-30T10:35-11:35", "b 1/1 2026-11-30T13:00-14:00"]);
  });

  it("a block before a prerequisite that moved is placed again", () => {
    const previous = [{ key: "b", chunk: 1, chunks: 1, start: at("2026-11-30T09:00"), end: at("2026-11-30T10:00") }];
    const p = run({ items: [item("a", 60), item("b", 60, { after: ["a"] })], previous });
    expect(show(p)).toEqual(["a 1/1 2026-11-30T10:05-11:05", "b 1/1 2026-11-30T11:10-12:10"]);
  });

  const night = { horizonDays: 9, workingHours: [[{ start: "00:00", end: "06:00" }], [], [], [], [], [], []] };
  const realMin = (p: Plan) => p.blocks.map((b) => (Date.parse(b.end) - Date.parse(b.start)) / 60_000);

  it("a spring-forward day has 23 hours (New York)", () => {
    const p = run({ now: at("2027-03-13T20:00"), settings: night, items: [item("a", 360, { deadline: "2027-03-14" })] });
    expect(show(p)).toEqual(["a 1/1 2027-03-14T00:00-06:00"]);
    expect(realMin(p)).toEqual([300]);
    expect(p.unplaced).toEqual([{ key: "a", missingMin: 60, reason: { kind: "noTimeBeforeDeadline", deadline: "2027-03-14" } }]);
  });

  it("a fall-back day has 25 hours (New York)", () => {
    const p = run({ now: at("2026-10-31T20:00"), settings: night, items: [item("a", 420, { deadline: "2026-11-01" })] });
    expect(p.blocks).toEqual([{ key: "a", chunk: 1, chunks: 1, start: "2026-11-01T04:00:00.000Z", end: "2026-11-01T11:00:00.000Z" }]);
    expect(p.unplaced).toEqual([]);
  });

  it("uses the given zone, not the process zone (London)", () => {
    const p = run({ zone: LON, now: at("2026-11-30T08:00", LON), items: [item("a", 60)] });
    expect(p.blocks).toEqual([{ key: "a", chunk: 1, chunks: 1, start: "2026-11-30T09:00:00.000Z", end: "2026-11-30T10:00:00.000Z" }]);
    const spring = run({ zone: LON, now: at("2027-03-27T20:00", LON), settings: night, items: [item("a", 300, { deadline: "2027-03-28" })] });
    expect(show(spring, LON)).toEqual(["a 1/1 2027-03-28T00:00-06:00"]);
    expect(realMin(spring)).toEqual([300]);
  });

  it("is deterministic: same input, shuffled input, same plan", () => {
    const items = Array.from({ length: 24 }, (_, i) =>
      item(`t${i}`, i % 7 === 0 ? null : 30 + ((i * 37) % 150), {
        deadline: i % 3 ? `2026-12-0${1 + (i % 4)}` : null,
        priority: (i % 4) as PlanItem["priority"],
        after: i % 5 === 4 ? [`t${i - 1}`] : [],
        splittable: i % 6 !== 0,
      }),
    );
    const meetings = [busy("2026-11-30T11:00", "2026-11-30T12:00"), busy("2026-12-01T09:30", "2026-12-01T10:15"), busy("2026-12-02T14:00", "2026-12-02T15:00", "h")];
    const shuffle = <T,>(xs: T[]) => xs.map((x, i) => [((i * 7919) % 101) as number, x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
    const a = run({ items, busy: meetings });
    expect(run({ items, busy: meetings })).toEqual(a);
    expect(run({ items: shuffle(items), busy: shuffle(meetings) })).toEqual(a);
    expect(a.blocks.length).toBeGreaterThan(10);
  });
});

// ---------- adapter ----------

function task(id: string, schedule: Schedule, p: Partial<Task> = {}): Task {
  return {
    id, title: id, description: "", listId: "inbox", parentId: null, sectionId: null, status: "open", priority: 0, schedule,
    recurrence: null, deadline: null, durationMin: 60, waiting: null, assigneeId: null, actualMin: null, study: { kind: "none" }, generatedFrom: null, recurrenceParentId: null, tags: [],
    checklist: [], reminders: [], sortOrder: 0, pinned: false, createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z", completedAt: null, deletedAt: null, ...p,
  };
}
function event(id: string, schedule: Schedule, p: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id, title: id, notes: "", schedule, spanDays: 1, color: null, recurrence: null, recurrenceParentId: null, source: "local",
    subscriptionId: null, countdown: null, pinned: false, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", deletedAt: null, ...p,
  };
}
const none: Schedule = { kind: "none" };
const src = (tasks: Task[], events: CalendarEvent[] = []) => planInputs({ tasks, events, now: at("2026-11-30T08:00"), zone: NY, horizonDays: 3 });
const plan = (tasks: Task[], events: CalendarEvent[] = []) => run({ ...src(tasks, events), settings: { horizonDays: 3 } });

describe("planInputs", () => {
  it("reserves the minutes the caller supplies (learned durations), else the task's own Duration (D373)", () => {
    const t = [task("a", none, { durationMin: 60 }), task("b", none, { durationMin: null })];
    const plain = src(t).items.map((i) => i.minutes);
    const adjusted = planInputs({ tasks: t, events: [], now: at("2026-11-30T08:00"), zone: NY, horizonDays: 3, minutes: (x) => (x.durationMin ? x.durationMin * 1.5 : null) });
    expect(plain).toEqual([60, null]);
    expect(adjusted.items.map((i) => i.minutes)).toEqual([90, null]);
  });

  it("takes open tasks and skips done, trashed, Someday and waiting on a person", () => {
    const { items, busy: b } = src([
      task("open", none, { deadline: "2026-12-02", priority: 2, sortOrder: 4 }),
      task("noDur", none, { durationMin: null }),
      task("done", none, { status: "done" }),
      task("wont", none, { status: "wont_do" }),
      task("trashed", none, { deletedAt: "2026-11-29T00:00:00.000Z" }),
      task("later", { kind: "someday" }),
      task("person", none, { waiting: { kind: "person", who: "Sam", followUp: "2026-12-01" } }),
      task("day", { kind: "day", date: "2026-12-01" }),
      task("timed", { kind: "timed", start: at("2026-11-30T13:00"), end: at("2026-11-30T14:00") }),
      task("next", none, { waiting: { kind: "task", taskId: "open" } }),
      task("free", none, { waiting: { kind: "task", taskId: "done" } }),
    ]);
    expect(items).toEqual([
      item("open", 60, { deadline: "2026-12-02", priority: 2, order: 4 }),
      item("noDur", null),
      item("day", 60, { notBefore: "2026-12-01" }),
      item("next", 60, { after: ["open"] }),
      item("free", 60),
    ]);
    expect(b).toEqual([{ start: at("2026-11-30T13:00"), end: at("2026-11-30T14:00"), key: "timed" }]);
  });

  it("a task with no duration is unplaced, a timed task is busy", () => {
    const p = plan([task("a", none, { durationMin: null }), task("b", none), task("h", { kind: "timed", start: at("2026-11-30T09:00"), end: at("2026-11-30T10:00") })]);
    expect(show(p)).toEqual(["b 1/1 2026-11-30T10:05-11:05"]);
    expect(p.unplaced).toEqual([{ key: "a", missingMin: null, reason: { kind: "noDuration" } }]);
  });

  it("an all-day event blocks the day unless it is free (a countdown by default)", () => {
    const holiday = event("holiday", { kind: "day", date: MON });
    expect(show(plan([task("a", none)], [holiday]))).toEqual(["a 1/1 2026-12-01T09:00-10:00"]);
    expect(show(plan([task("a", none)], [{ ...holiday, countdown: "until" }]))).toEqual(["a 1/1 2026-11-30T09:00-10:00"]);
    const free = planInputs({ tasks: [], events: [holiday], now: at("2026-11-30T08:00"), zone: NY, horizonDays: 3, allDay: { local: "free" } });
    expect(free.busy).toEqual([]);
    const sub = { ...holiday, subscriptionId: "s1", source: "ics" as const };
    expect(planInputs({ tasks: [], events: [sub], now: at("2026-11-30T08:00"), zone: NY, horizonDays: 3, allDay: { local: "free" } }).busy).toHaveLength(1);
    const countdown = { ...holiday, countdown: "until" as const };
    expect(planInputs({ tasks: [], events: [countdown], now: at("2026-11-30T08:00"), zone: NY, horizonDays: 3, allDay: { local: "busy" } }).busy).toHaveLength(1);
    const birthdays = { ...holiday, link: { provider: "google" as const, calendarId: "addressbook#contacts@group.v.calendar.google.com", externalId: "x", etag: null, syncedAt: null } };
    expect(planInputs({ tasks: [], events: [birthdays], now: at("2026-11-30T08:00"), zone: NY, horizonDays: 3 }).busy).toEqual([]);
  });

  it("a timed event is busy", () => {
    const p = plan([task("a", none)], [event("standup", { kind: "timed", start: at("2026-11-30T09:00"), end: at("2026-11-30T09:30") })]);
    expect(show(p)).toEqual(["a 1/1 2026-11-30T09:35-10:35"]);
  });

  it("a repeating task gets a block per occurrence; a timed one is busy", () => {
    const rec = { rule: "FREQ=DAILY", exdates: [], tz: null };
    const daily = task("d", { kind: "day", date: "2026-11-28" }, { durationMin: 30, recurrence: rec });
    const lunch = task("l", { kind: "timed", start: at("2026-11-28T09:00"), end: at("2026-11-28T10:00") }, { recurrence: rec });
    const p = plan([daily, lunch]);
    expect(show(p)).toEqual(["d:2026-11-30 1/1 2026-11-30T10:05-10:35", "d:2026-12-01 1/1 2026-12-01T10:05-10:35", "d:2026-12-02 1/1 2026-12-02T10:05-10:35"]);
    expect(p.unplaced).toEqual([]);
  });
});

describe("freeze window", () => {
  const prev = [{ key: "a", chunk: 1, chunks: 1, start: at("2026-11-30T09:30"), end: at("2026-11-30T10:30") }];
  const meeting = [busy("2026-11-30T10:00", "2026-11-30T11:00")];
  it("keeps a block starting inside the window even when a meeting now overlaps it", () => {
    expect(show(run({ items: [item("a", 60)], busy: meeting, previous: prev, freezeMin: 120 }))).toEqual(["a 1/1 2026-11-30T09:30-10:30"]);
  });
  it("moves it when no window applies", () => {
    expect(show(run({ items: [item("a", 60)], busy: meeting, previous: prev }))).not.toEqual(["a 1/1 2026-11-30T09:30-10:30"]);
  });
});

describe("nextBlock", () => {
  const rec = (id: string, start: string, end: string, taskId = "t", revision = 2) => ({ id, taskId, occurrenceKey: null, chunk: 1, chunks: 2, start, end, revision });
  it("is the task's first block that hasn't ended, in the current revision", () => {
    const rs = [rec("a", "2026-11-30T09:00:00.000Z", "2026-11-30T10:00:00.000Z"), rec("b", "2026-12-01T09:00:00.000Z", "2026-12-01T10:00:00.000Z"), rec("old", "2026-11-30T15:00:00.000Z", "2026-11-30T16:00:00.000Z", "t", 1), rec("o", "2026-11-30T15:00:00.000Z", "2026-11-30T16:00:00.000Z", "other")];
    expect(nextBlock(rs, "t", null, "2026-11-30T09:30:00.000Z")?.id).toBe("a");
    expect(nextBlock(rs, "t", null, "2026-11-30T10:00:00.000Z")?.id).toBe("b");
    expect(nextBlock(rs, "none", null, "2026-11-30T10:00:00.000Z")).toBeUndefined();
  });
});
