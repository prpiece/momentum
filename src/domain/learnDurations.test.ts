import { describe, expect, it } from "vitest";
import type { FocusSession } from "./focus";
import { adjustedMinutes, learnDurations, learnedFor, learnedLine, longSessions, plannedMinutes, plannerMinutes, suggestedMinutes, type Learned, type LearnSettings } from "./learnDurations";
import type { Task } from "./types";

const day = (n: number) => `2026-11-${String(n).padStart(2, "0")}`;
const at = (n: number, h = 15) => `${day(n)}T${String(h).padStart(2, "0")}:00:00.000Z`;

function task(id: string, p: Partial<Task> = {}): Task {
  return {
    id, title: id, description: "", listId: "chem", parentId: null, sectionId: null, status: "done", priority: 0, schedule: { kind: "none" },
    recurrence: null, deadline: null, durationMin: 60, waiting: null, assigneeId: null, actualMin: null, study: { kind: "none" }, generatedFrom: null, recurrenceParentId: null, tags: [],
    checklist: [], reminders: [], sortOrder: 0, pinned: false, createdAt: at(1), updatedAt: at(1), completedAt: at(10), deletedAt: null, ...p,
  };
}
/** A session of `min` minutes ending at `end`. */
const sess = (taskId: string, min: number, end = at(10), p: Partial<FocusSession> = {}): FocusSession => ({
  id: `${taskId}-${end}-${min}`, taskId, mode: "stopwatch", startAt: new Date(Date.parse(end) - min * 60_000).toISOString(), endAt: end, seconds: min * 60, confirmed: false, ...p,
});
/** `n` finished tasks of 60 minutes that took `actual` minutes, one per day from the 1st. */
function history(n: number, actual: number, listId = "chem", from = 1) {
  const tasks: Task[] = [];
  const sessions: FocusSession[] = [];
  for (let i = 0; i < n; i++) {
    const id = `${listId}${from + i}`;
    tasks.push(task(id, { listId, completedAt: at(from + i) }));
    sessions.push(sess(id, actual, at(from + i)));
  }
  return { tasks, sessions };
}
const factor = (r: Learned) => (r.kind === "learned" ? r.factor : null);
const chem = (tasks: Task[], sessions: FocusSession[], resetAt = {}) => learnDurations(tasks, sessions, { resetAt }).byList.chem;

describe("learnDurations", () => {
  it("needs five usable tasks", () => {
    const four = history(4, 90);
    expect(chem(four.tasks, four.sessions)).toEqual({ kind: "none" });
    expect(adjustedMinutes(60, { kind: "none" })).toBe(60);
    const five = history(5, 90);
    expect(chem(five.tasks, five.sessions)).toEqual({ kind: "learned", factor: 1.5, count: 5, medianActual: 90, medianEstimate: 60 });
  });

  it("uses the median, so one huge outlier does not skew it", () => {
    const h = history(5, 72);
    h.sessions[0] = sess("chem1", 240); // 4x, exactly at the long-session limit
    expect(factor(chem(h.tasks, h.sessions))).toBe(1.2);
  });

  it("counts only the latest 20 tasks", () => {
    const old = history(10, 30, "chem", 1); // 0.5x, days 1..10
    const recent = history(20, 120, "chem", 11); // 2x, days 11..30
    const r = chem([...old.tasks, ...recent.tasks], [...old.sessions, ...recent.sessions]);
    expect(r).toMatchObject({ count: 20, factor: 2 });
  });

  it("clamps the factor to 0.5 and 3 but keeps the real medians", () => {
    const fast = history(5, 6);
    expect(factor(chem(fast.tasks, fast.sessions))).toBe(0.5);
    const slow = history(5, 230);
    expect(factor(chem(slow.tasks, slow.sessions))).toBe(3);
    expect(chem(slow.tasks, slow.sessions)).toMatchObject({ medianActual: 230 });
  });

  it("rounds the adjusted minutes to 5", () => {
    const l: Learned = { kind: "learned", factor: 1.4, count: 5, medianActual: 0, medianEstimate: 0 };
    expect(adjustedMinutes(120, l)).toBe(170);
    expect(adjustedMinutes(45, l)).toBe(65); // 63
    expect(adjustedMinutes(2, l)).toBe(5);
  });

  it("adds up the sessions of a split task", () => {
    const h = history(5, 90);
    h.sessions.splice(0, 1, sess("chem1", 30, at(1, 9)), sess("chem1", 30, at(1, 12)), sess("chem1", 30, at(1)));
    expect(chem(h.tasks, h.sessions)).toMatchObject({ factor: 1.5, count: 5 });
  });

  it("leaves out a session over 4 hours until it is confirmed or trimmed", () => {
    const h = history(5, 90);
    h.sessions[0] = sess("chem1", 11 * 60);
    expect(chem(h.tasks, h.sessions)).toEqual({ kind: "none" }); // chem1 has no usable time left
    h.sessions[0] = sess("chem1", 90, at(1), { confirmed: true }); // trimmed
    expect(factor(chem(h.tasks, h.sessions))).toBe(1.5);
    h.sessions[0] = sess("chem1", 11 * 60, at(1), { confirmed: true }); // kept
    expect(chem(h.tasks, h.sessions)).toMatchObject({ count: 5, factor: 1.5 });
  });

  it("ignores a task ticked days after its last session", () => {
    const h = history(5, 90);
    h.tasks[0] = task("chem1", { completedAt: at(4) });
    expect(chem(h.tasks, h.sessions)).toEqual({ kind: "none" });
    h.tasks[0] = task("chem1", { completedAt: at(2, 14) }); // within a day
    expect(chem(h.tasks, h.sessions)).toMatchObject({ count: 5 });
  });

  it("leaves out tasks with no estimate or no actual time", () => {
    const h = history(5, 90);
    h.tasks[0] = task("chem1", { durationMin: null, completedAt: at(1) });
    h.sessions.shift();
    h.tasks.push(task("chem9", { completedAt: at(9) })); // no sessions
    expect(chem(h.tasks, h.sessions)).toEqual({ kind: "none" });
  });

  it("leaves out won't-do, trashed and reopened tasks", () => {
    const h = history(8, 90);
    h.tasks[0] = task("chem1", { status: "wont_do", completedAt: at(1) });
    h.tasks[1] = task("chem2", { deletedAt: at(3), completedAt: at(2) });
    h.tasks[2] = task("chem3", { status: "open", completedAt: null });
    expect(chem(h.tasks, h.sessions)).toMatchObject({ count: 5 });
  });

  it("lets a hand-entered actual override the timer, and count without one", () => {
    const h = history(5, 90);
    h.tasks[0] = task("chem1", { actualMin: 60, completedAt: at(1) }); // timer said 90
    h.tasks[1] = task("chem2", { actualMin: 150, completedAt: at(20) }); // ticked days later, still counts
    expect(chem(h.tasks, h.sessions)).toMatchObject({ count: 5, medianActual: 90 });
    const timerless = history(5, 90);
    timerless.tasks.forEach((t, i) => (timerless.tasks[i] = { ...t, actualMin: 120 }));
    expect(chem(timerless.tasks, [])).toMatchObject({ factor: 2, count: 5 });
  });

  it("counts each finished occurrence and each subtask as its own task, without double counting", () => {
    const h = history(3, 90);
    const occ = [4, 5].map((n) => task(`chem${n}`, { recurrenceParentId: "series", completedAt: at(n) }));
    const parent = task("parent", { completedAt: at(6) });
    const sub = task("sub", { parentId: "parent", completedAt: at(6) });
    const tasks = [...h.tasks, ...occ, parent, sub];
    const sessions = [...h.sessions, sess("chem4", 90, at(4)), sess("chem5", 90, at(5)), sess("sub", 90, at(6))];
    // parent has no time of its own (the subtask's time is not added to it), so 5 points: 3 + 2 occurrences, plus sub = 6
    expect(chem(tasks, sessions)).toMatchObject({ count: 6 });
  });

  it("ignores tasks completed before a list's reset day", () => {
    const h = history(8, 90);
    expect(chem(h.tasks, h.sessions, { chem: day(4) })).toMatchObject({ count: 5 }); // days 4..8
    expect(chem(h.tasks, h.sessions, { chem: day(5) })).toEqual({ kind: "none" });
    expect(chem(h.tasks, h.sessions, { other: day(9) })).toMatchObject({ count: 8 });
  });

  it("keeps lists apart, and falls back to the all-lists figure only when asked and clearly not 1", () => {
    const a = history(5, 90, "chem");
    const b = history(2, 90, "gym", 6);
    const l = learnDurations([...a.tasks, ...b.tasks], [...a.sessions, ...b.sessions]);
    expect(l.byList.gym).toEqual({ kind: "none" });
    expect(learnedFor(l, "gym", false)).toEqual({ kind: "none" });
    expect(learnedFor(l, "gym", true)).toMatchObject({ factor: 1.5 });
    expect(learnedFor(l, "chem", false)).toMatchObject({ factor: 1.5 });
    const flat = history(5, 63);
    expect(learnedFor(learnDurations(flat.tasks, flat.sessions), "gym", true)).toEqual({ kind: "none" }); // 1.05
  });
});

describe("modes", () => {
  const learned: Learned = { kind: "learned", factor: 1.5, count: 5, medianActual: 90, medianEstimate: 60 };
  it("off offers nothing, suggest offers and does not plan, plan does both", () => {
    expect(suggestedMinutes(60, learned, "off")).toBeNull();
    expect(suggestedMinutes(60, learned, "suggest")).toBe(90);
    expect(suggestedMinutes(60, learned, "plan")).toBe(90);
    expect(suggestedMinutes(60, { kind: "none" }, "suggest")).toBeNull();
    expect(plannedMinutes(60, learned, "off")).toBe(60);
    expect(plannedMinutes(60, learned, "suggest")).toBe(60);
    expect(plannedMinutes(60, learned, "plan")).toBe(90);
  });

  it("plannerMinutes gives the planner learned minutes in plan mode only", () => {
    const h = history(5, 90);
    const open = task("next", { status: "open", completedAt: null });
    const other = task("errand", { status: "open", completedAt: null, listId: "gym" });
    const none = task("noDur", { status: "open", completedAt: null, durationMin: null });
    const s = (mode: LearnSettings["mode"]): LearnSettings => ({ mode, useGlobal: false, resetAt: {} });
    const all = [...h.tasks, open, other, none];
    const plan = plannerMinutes(all, h.sessions, s("plan"));
    expect([plan(open), plan(other), plan(none)]).toEqual([90, 60, null]);
    expect(plannerMinutes(all, h.sessions, s("suggest"))(open)).toBe(60);
    expect(plannerMinutes(all, h.sessions, s("off"))(open)).toBe(60);
  });
});

describe("longSessions", () => {
  it("lists sessions over 4 hours that are not yet confirmed, longest first", () => {
    const s = [sess("a", 240), sess("b", 241, at(2)), sess("c", 11 * 60, at(3)), sess("d", 600, at(4), { confirmed: true })];
    expect(longSessions(s).map((x) => x.taskId)).toEqual(["c", "b"]);
  });
});

describe("learnedLine", () => {
  const slow: Learned = { kind: "learned", factor: 1.5, count: 8, medianActual: 90, medianEstimate: 60 };
  it("offers in suggest mode, informs in plan mode, stays quiet otherwise", () => {
    expect(learnedLine(60, slow, "suggest")).toEqual({ kind: "suggest", minutes: 90, text: "You usually take longer on these: 1h 30m?" });
    expect(learnedLine(60, slow, "plan")?.text).toBe("You usually take longer on these. Planned as 1h 30m.");
    expect(learnedLine(60, slow, "off")).toBeNull();
    expect(learnedLine(60, { kind: "none" }, "suggest")).toBeNull();
    expect(learnedLine(60, { ...slow, factor: 1 }, "suggest")).toBeNull();
  });
});
