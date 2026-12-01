import { describe, expect, it } from "vitest";
import { AUTO_PLAN_DEFAULTS, autoPlan, planInputs } from "./autoPlan";
import { addDaysLocal } from "./dates";
import { catchUpSession, NO_STUDY, STUDY_DEFAULTS, STUDY_GROUP, parseStudy, planStudy, plannerShort, reconcile, sessionize, studyDay, studyLine, summarizeSessions, wantsSessions, workingMinutes, type SessionChanges, type StudyPlanTask, type StudyPrefs, type StudyTaskInput } from "./study";
import type { Task } from "./types";

const TODAY = "2026-11-30"; // a Monday
const ZONE = "UTC";
const plan = (p: Partial<StudyPlanTask> = {}): StudyPlanTask => ({ kind: "plan", mode: "exam", targetMin: 600, weight: 2, leadDays: null, paused: false, ...p });
const prefs = (p: Partial<StudyPrefs> = {}): StudyPrefs => ({ ...STUDY_DEFAULTS, ...p });
const flat = (n: number) => () => n;
const task = (id: string, p: Partial<Task> = {}): Task => ({
  id, title: id, description: "", listId: "chem", parentId: null, sectionId: null, status: "open", priority: 0, schedule: { kind: "none" }, deadline: null,
  durationMin: null, waiting: null, assigneeId: null, actualMin: null, study: NO_STUDY, generatedFrom: null, recurrence: null, recurrenceParentId: null, tags: [], checklist: [],
  reminders: [], sortOrder: 0, pinned: false, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", completedAt: null, deletedAt: null, ...p,
});
const input = (id: string, day: string | null, p: Partial<StudyTaskInput> = {}, pl: Partial<StudyPlanTask> = {}): StudyTaskInput =>
  ({ id, listId: "chem", plan: plan(pl), day, doneMin: 0, heldMin: 0, ...p });
const sum = (xs: { minutes: number }[]) => xs.reduce((n, x) => n + x.minutes, 0);
const byDay = (ws: { day: string; minutes: number }[]) => {
  const m: Record<string, number> = {};
  for (const w of ws) m[w.day] = (m[w.day] ?? 0) + w.minutes;
  return m;
};

describe("planStudy", () => {
  it("spreads an exam's hours over the days before it, ends the day before, lightest first, with review at the end", () => {
    const exam = addDaysLocal(TODAY, 14);
    const r = planStudy({ today: TODAY, tasks: [input("e", exam)], prefs: prefs(), room: flat(240) });
    expect(sum(r.wanted)).toBe(600);
    expect(r.short).toEqual({});
    const days = Object.keys(byDay(r.wanted)).sort();
    expect(days[0]).toBe(TODAY);
    expect(days[days.length - 1]).toBe(addDaysLocal(exam, -1));
    const study = byDay(r.wanted.filter((w) => !w.review));
    expect(study[days[0]]).toBeLessThan(study[days[days.length - 1]]);
    const review = r.wanted.filter((w) => w.review);
    expect(sum(review)).toBe(90);
    expect(new Set(review.map((w) => w.day))).toEqual(new Set(days.slice(-2)));
    expect(r.wanted.every((w) => w.minutes <= 90)).toBe(true);
  });

  it("an assignment also finishes a day before it is due, and leadDays moves that", () => {
    const due = addDaysLocal(TODAY, 5);
    const a = planStudy({ today: TODAY, tasks: [input("a", due, {}, { mode: "assignment", targetMin: 180 })], prefs: prefs(), room: flat(240) });
    expect(Math.max(...a.wanted.map((w) => Date.parse(w.day)))).toBe(Date.parse(addDaysLocal(due, -1)));
    const b = planStudy({ today: TODAY, tasks: [input("a", due, {}, { targetMin: 180, leadDays: 3 })], prefs: prefs(), room: flat(240) });
    expect(Math.max(...b.wanted.map((w) => Date.parse(w.day)))).toBe(Date.parse(addDaysLocal(due, -3)));
  });

  it("reports the hours that no day can hold, by task", () => {
    const r = planStudy({ today: TODAY, tasks: [input("e", addDaysLocal(TODAY, 6))], prefs: prefs(), room: flat(60) }); // 6 days of 60
    expect(sum(r.wanted)).toBe(360);
    expect(r.short).toEqual({ e: 240 });
  });

  it("an exam too close for any study day is all short, and one already past is left alone", () => {
    expect(planStudy({ today: TODAY, tasks: [input("e", TODAY)], prefs: prefs(), room: flat(240) })).toMatchObject({ wanted: [], short: { e: 600 } });
    expect(planStudy({ today: TODAY, tasks: [input("e", addDaysLocal(TODAY, -2))], prefs: prefs(), room: flat(240) })).toMatchObject({ wanted: [], short: {} });
  });

  it("shares a day's time by weight when two exams compete, and reports each one's shortage", () => {
    const day = addDaysLocal(TODAY, 4);
    const r = planStudy({
      today: TODAY,
      tasks: [input("big", day, {}, { targetMin: 300, weight: 3, leadDays: 0 }), input("small", day, {}, { targetMin: 300, weight: 1, leadDays: 0 })],
      prefs: prefs(),
      room: flat(60), // 5 days, 300 minutes in all, 600 asked
    });
    const got = (id: string) => sum(r.wanted.filter((w) => w.taskId === id));
    expect(got("big")).toBeGreaterThan(got("small"));
    expect(got("big") + got("small")).toBe(300);
    expect(r.short.big + r.short.small).toBe(300);
  });

  it("keeps the daily cap across subjects, not per exam", () => {
    const r = planStudy({
      today: TODAY,
      tasks: [input("a", addDaysLocal(TODAY, 8)), input("b", addDaysLocal(TODAY, 9), {}, { weight: 3 })],
      prefs: prefs({ dailyCapMin: 120 }),
      room: flat(600),
    });
    expect(Math.max(...Object.values(byDay(r.wanted)))).toBeLessThanOrEqual(120);
    expect(sum(r.wanted) + Object.values(r.short).reduce((n, x) => n + x, 0)).toBe(1200);
  });

  it("finished minutes count toward the target, and a longer wait doesn't add work", () => {
    const soon = planStudy({ today: TODAY, tasks: [input("e", addDaysLocal(TODAY, 10), { doneMin: 200 })], prefs: prefs(), room: flat(240) });
    expect(sum(soon.wanted)).toBe(400);
    const later = planStudy({ today: TODAY, tasks: [input("e", addDaysLocal(TODAY, 20), { doneMin: 200 })], prefs: prefs(), room: flat(240) });
    expect(sum(later.wanted)).toBe(400);
    const peak = (r: typeof soon) => Math.max(...Object.values(byDay(r.wanted)));
    expect(peak(later)).toBeLessThanOrEqual(peak(soon));
    expect(planStudy({ today: TODAY, tasks: [input("e", addDaysLocal(TODAY, 10), { doneMin: 700 })], prefs: prefs(), room: flat(240) }).wanted).toEqual([]);
  });

  it("minutes the user placed by hand count as planned", () => {
    const r = planStudy({ today: TODAY, tasks: [input("e", addDaysLocal(TODAY, 10), { heldMin: 100 })], prefs: prefs(), room: flat(240) });
    expect(sum(r.wanted)).toBe(500);
  });

  it("refuses a plan with no target and no subject default, and uses the default when there is one", () => {
    const open = input("e", addDaysLocal(TODAY, 10), {}, { targetMin: null });
    expect(planStudy({ today: TODAY, tasks: [open], prefs: prefs(), room: flat(240) })).toMatchObject({ wanted: [], needsTarget: ["e"] });
    const r = planStudy({ today: TODAY, tasks: [open], prefs: prefs({ subjectMin: { chem: 360 } }), room: flat(240) });
    expect(r.needsTarget).toEqual([]);
    expect(sum(r.wanted)).toBe(360);
  });

  it("a paused plan or one with no date wants nothing", () => {
    const paused = input("p", addDaysLocal(TODAY, 10), {}, { paused: true });
    expect(planStudy({ today: TODAY, tasks: [paused, input("n", null)], prefs: prefs(), room: flat(240) })).toMatchObject({ wanted: [], short: {} });
  });

  it("a plan far out starts four weeks before its end", () => {
    const r = planStudy({ today: TODAY, tasks: [input("e", addDaysLocal(TODAY, 200))], prefs: prefs(), room: flat(240) });
    expect(Object.keys(byDay(r.wanted)).sort()[0]).toBe(addDaysLocal(TODAY, 199 - 27));
  });

  it("is the same whatever order the tasks come in", () => {
    const a = input("a", addDaysLocal(TODAY, 5));
    const b = input("b", addDaysLocal(TODAY, 7), {}, { weight: 3 });
    const p = (ts: StudyTaskInput[]) => planStudy({ today: TODAY, tasks: ts, prefs: prefs({ dailyCapMin: 90 }), room: flat(240) });
    expect(p([a, b])).toEqual(p([b, a]));
  });
});

describe("sessionize", () => {
  it("cuts a day into sessions near the preferred length, none over the maximum", () => {
    expect(sessionize(45, STUDY_DEFAULTS)).toEqual([45]);
    expect(sessionize(120, STUDY_DEFAULTS)).toEqual([40, 40, 40]);
    expect(sessionize(200, STUDY_DEFAULTS).every((m) => m <= 90)).toBe(true);
    expect(sum(sessionize(205, STUDY_DEFAULTS).map((minutes) => ({ minutes })))).toBe(205);
    expect(sessionize(15, STUDY_DEFAULTS)).toEqual([15]); // a leftover below the minimum stays one short session
    expect(sessionize(0, STUDY_DEFAULTS)).toEqual([]);
  });
});

/** The store's job, in memory: apply reconcile's changes to the tasks. */
function apply(tasks: Task[], c: SessionChanges): Task[] {
  const next = tasks.map((t) => {
    const u = c.update.find((x) => x.id === t.id);
    return c.remove.includes(t.id) ? { ...t, deletedAt: "2026-11-30T00:00:00.000Z" } : u ? { ...t, ...u.patch } : t;
  });
  return [...next, ...c.create.map((n, i) => task(`s${next.length + i}`, { ...n, sortOrder: next.length + i }))];
}
/** One generate-and-reconcile pass for one exam. */
function run(tasks: Task[], exam: Task, today = TODAY, p = prefs(), room = flat(240)) {
  const sessions = tasks.filter((t) => t.generatedFrom === exam.id);
  const s = summarizeSessions(sessions, today, ZONE);
  const wanted = wantsSessions(exam) ? planStudy({ today, tasks: [{ id: exam.id, listId: exam.listId, plan: exam.study, day: studyDay(exam, ZONE), doneMin: s.doneMin, heldMin: s.heldMin }], prefs: p, room }).wanted : [];
  const changes = reconcile(exam, s.auto, wanted);
  return { changes, tasks: apply(tasks, changes), carried: s.carriedMin };
}
const open = (ts: Task[]) => ts.filter((t) => t.generatedFrom && t.status === "open" && !t.deletedAt);
const exam = (p: Partial<Task> = {}) => task("e", { title: "Chem exam", study: plan(), deadline: addDaysLocal(TODAY, 14), ...p });

describe("reconcile", () => {
  it("creates the sessions as subtasks of the exam, with a Duration and a Deadline and no Planned date", () => {
    const e = exam();
    const { tasks } = run([e], e);
    const made = open(tasks);
    expect(made.length).toBeGreaterThan(5);
    expect(made.every((t) => t.parentId === "e" && t.listId === "chem" && t.generatedFrom === "e" && t.schedule.kind === "none" && !!t.durationMin && !!t.deadline)).toBe(true);
    expect(made.reduce((n, t) => n + t.durationMin!, 0)).toBe(600);
    expect(made.some((t) => t.title === "Study: Chem exam") && made.some((t) => t.title.startsWith("Review"))).toBe(true);
  });

  it("is idempotent: a second run changes nothing", () => {
    const e = exam();
    const first = run([e], e);
    const second = run(first.tasks, e);
    expect(second.changes).toEqual({ create: [], update: [], remove: [] });
    // And after the target changes, once to settle and then nothing.
    const edited = { ...e, study: plan({ targetMin: 420 }) };
    const a = run(second.tasks, edited);
    expect(run(a.tasks, edited).changes).toEqual({ create: [], update: [], remove: [] });
    expect(open(a.tasks).reduce((n, t) => n + t.durationMin!, 0)).toBe(420);
  });

  it("keeps finished sessions and counts them when the date moves earlier or later, and never adds work", () => {
    const e = exam();
    let { tasks } = run([e], e);
    const [first, second] = open(tasks);
    tasks = tasks.map((t) => (t.id === first.id || t.id === second.id ? { ...t, status: "done" as const } : t));
    const doneMin = first.durationMin! + second.durationMin!;
    const today = addDaysLocal(TODAY, 2);
    for (const moved of [addDaysLocal(TODAY, 8), addDaysLocal(TODAY, 30)]) {
      const e2 = { ...e, deadline: moved };
      const r = run(tasks, e2, today);
      expect(r.tasks.filter((t) => t.status === "done").map((t) => t.id)).toEqual([first.id, second.id]);
      expect(open(r.tasks).reduce((n, t) => n + t.durationMin!, 0)).toBe(600 - doneMin);
      expect(open(r.tasks).every((t) => t.deadline! < moved && t.deadline! >= today)).toBe(true);
      expect(run(r.tasks, e2, today).changes).toEqual({ create: [], update: [], remove: [] });
    }
  });

  it("a session placed by hand stays, and its minutes come off the plan", () => {
    const e = exam();
    let { tasks } = run([e], e);
    const mine = open(tasks)[3];
    tasks = tasks.map((t) => (t.id === mine.id ? { ...t, schedule: { kind: "day" as const, date: addDaysLocal(TODAY, 5) } } : t));
    const r = run(tasks, e);
    const kept = r.tasks.find((t) => t.id === mine.id)!;
    expect(kept).toMatchObject({ schedule: { kind: "day" }, durationMin: mine.durationMin, deletedAt: null });
    expect(open(r.tasks).filter((t) => t.schedule.kind === "none").reduce((n, t) => n + t.durationMin!, 0) + mine.durationMin!).toBe(600);
  });

  it("a missed session rolls its minutes into the sessions that remain, and says how many", () => {
    const e = exam();
    const { tasks } = run([e], e);
    const missed = open(tasks).filter((t) => t.deadline! < addDaysLocal(TODAY, 3)).reduce((n, t) => n + t.durationMin!, 0);
    const r = run(tasks, e, addDaysLocal(TODAY, 3));
    expect(r.carried).toBe(missed);
    expect(missed).toBeGreaterThan(0);
    expect(open(r.tasks).reduce((n, t) => n + t.durationMin!, 0)).toBe(600);
    expect(open(r.tasks).every((t) => t.deadline! >= addDaysLocal(TODAY, 3))).toBe(true);
    // A skipped session (won't do) rolls forward the same way.
    const skipped = tasks.map((t) => (t.id === open(tasks)[0].id ? { ...t, status: "wont_do" as const } : t));
    expect(open(run(skipped, e).tasks).reduce((n, t) => n + t.durationMin!, 0)).toBe(600);
  });

  it("a paused plan, a finished exam or a deleted one removes only open sessions", () => {
    const e = exam();
    let { tasks } = run([e], e);
    const done = open(tasks)[0];
    tasks = tasks.map((t) => (t.id === done.id ? { ...t, status: "done" as const } : t));
    for (const gone of [{ ...e, study: plan({ paused: true }) }, { ...e, status: "done" as const }, { ...e, deletedAt: "2026-11-30T00:00:00.000Z" }]) {
      const r = run(tasks, gone);
      expect(open(r.tasks)).toEqual([]);
      expect(r.tasks.find((t) => t.id === done.id)).toMatchObject({ status: "done", deletedAt: null });
    }
    // Resuming brings the rest of the target back.
    const paused = run(tasks, { ...e, study: plan({ paused: true }) }).tasks;
    expect(open(run(paused, e).tasks).reduce((n, t) => n + t.durationMin!, 0)).toBe(600 - done.durationMin!);
  });

  it("keeps a renamed session's title when it is resized", () => {
    const e = exam();
    let { tasks } = run([e], e);
    tasks = tasks.map((t, i) => (i === 1 ? { ...t, title: "Organic reactions" } : t));
    const r = run(tasks, { ...e, study: plan({ targetMin: 900 }) });
    expect(r.tasks.some((t) => t.title === "Organic reactions" && !t.deletedAt)).toBe(true);
  });
});

describe("with the planner", () => {
  it("places the sessions before their deadlines, within the daily cap, and not the exam itself", () => {
    const e = exam({ deadline: addDaysLocal(TODAY, 9) });
    const cap = 120;
    const { tasks } = run([e], e, TODAY, prefs({ dailyCapMin: cap }), flat(cap));
    const all = tasks.filter((t) => !t.deletedAt);
    const now = `${TODAY}T00:00:00.000Z`;
    const { items, busy } = planInputs({ tasks: all, events: [], now, zone: ZONE, horizonDays: 14 });
    expect(items.some((i) => i.key === "e")).toBe(false);
    expect(items.every((i) => i.group === STUDY_GROUP)).toBe(true);
    const p = autoPlan({ now, zone: ZONE, settings: { ...AUTO_PLAN_DEFAULTS, workingHours: Array(7).fill([{ start: "09:00", end: "17:00" }]) }, items, busy, previous: [], groupCaps: { [STUDY_GROUP]: cap } });
    expect(p.unplaced).toEqual([]);
    const deadline = (key: string) => all.find((t) => t.id === key)!.deadline!;
    for (const b of p.blocks) expect(b.start.slice(0, 10) <= deadline(b.key)).toBe(true);
    const perDay: Record<string, number> = {};
    for (const b of p.blocks) perDay[b.start.slice(0, 10)] = (perDay[b.start.slice(0, 10)] ?? 0) + (Date.parse(b.end) - Date.parse(b.start)) / 60_000;
    expect(Math.max(...Object.values(perDay))).toBeLessThanOrEqual(cap);
    expect(Object.values(perDay).reduce((n, x) => n + x, 0)).toBe(600);
  });

  it("reads the planner's shortage back per exam", () => {
    const tasks = { s1: task("s1", { generatedFrom: "e" }), s2: task("s2", { generatedFrom: "e" }), x: task("x") };
    expect(plannerShort([{ key: "s1", missingMin: 30 }, { key: "s2", missingMin: 45 }, { key: "x", missingMin: 10 }, { key: "s1:occ", missingMin: 5 }], tasks)).toEqual({ e: 75 });
  });
});

describe("study plan values", () => {
  it("parses the stored column and drops anything invalid", () => {
    const p = plan({ targetMin: 300, weight: 3, leadDays: 2 });
    expect(parseStudy(JSON.stringify(p))).toEqual(p);
    expect(parseStudy(p)).toEqual(p);
    for (const bad of [null, "", "nope", "[]", '{"kind":"plan","mode":"quiz"}', '{"kind":"other"}', 7]) expect(parseStudy(bad)).toEqual(NO_STUDY);
    expect(parseStudy({ kind: "plan", mode: "exam", targetMin: -5, weight: 9, leadDays: 1.5, paused: "yes" })).toEqual({ kind: "plan", mode: "exam", targetMin: null, weight: 2, leadDays: null, paused: false });
  });

  it("takes the exam date from the Deadline, else the Planned day, else the timed start in the zone", () => {
    expect(studyDay({ deadline: "2026-12-01", schedule: { kind: "day", date: "2026-12-05" } }, ZONE)).toBe("2026-12-01");
    expect(studyDay({ deadline: null, schedule: { kind: "day", date: "2026-12-05" } }, ZONE)).toBe("2026-12-05");
    expect(studyDay({ deadline: null, schedule: { kind: "timed", start: "2026-12-05T23:30:00.000Z", end: "2026-12-06T01:00:00.000Z" } }, "Australia/Brisbane")).toBe("2026-12-06");
    expect(studyDay({ deadline: null, schedule: { kind: "none" } }, ZONE)).toBeNull();
  });

  it("counts working minutes, across midnight too", () => {
    expect(workingMinutes([{ start: "09:00", end: "12:00" }, { start: "13:00", end: "17:00" }])).toBe(420);
    expect(workingMinutes([{ start: "22:00", end: "02:00" }])).toBe(240);
    expect(workingMinutes([])).toBe(0);
  });
});

it("writes the progress line", () => {
  const s = [task("a", { status: "done", durationMin: 60 }), task("b", { durationMin: 30 }), task("c", { deletedAt: "x" })];
  expect(studyLine(s, 300)).toBe("1 of 2 sessions done, 1h of 5h");
  expect(studyLine(s, null)).toBe("1 of 2 sessions done");
  expect(studyLine([], 300)).toBeNull();
});

describe("per-plan days and session length (v2 Plan studying)", () => {
  it("keeps valid days and session length, drops bad ones", () => {
    expect(parseStudy({ kind: "plan", mode: "exam", days: [1, 3, 9, 3], sessionMin: 30 })).toMatchObject({ days: [1, 3], sessionMin: 30 });
    expect(parseStudy({ kind: "plan", mode: "exam", days: "x", sessionMin: 2 })).not.toHaveProperty("days");
  });

  it("studies only on the plan's weekdays, in its session length", () => {
    const exam = addDaysLocal(TODAY, 14);
    const r = planStudy({ today: TODAY, tasks: [input("e", exam, {}, { days: [1, 3], sessionMin: 30, targetMin: 240 })], prefs: prefs({ reviewPct: 0 }), room: flat(240) });
    expect(sum(r.wanted)).toBe(240);
    expect(r.wanted.every((w) => [1, 3].includes(new Date(`${w.day}T00:00:00Z`).getUTCDay()))).toBe(true);
    expect(r.wanted.every((w) => w.minutes <= 45)).toBe(true);
  });

  it("makes a catch-up session planned for the day", () => {
    expect(catchUpSession({ id: "e", listId: "chem", title: "Chem final" }, 45, TODAY)).toEqual({
      title: "Catch-up: Chem final", listId: "chem", parentId: "e", generatedFrom: "e", durationMin: 45, deadline: TODAY, schedule: { kind: "day", date: TODAY },
    });
  });
});
