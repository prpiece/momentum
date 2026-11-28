import { describe, expect, it } from "vitest";
import { DEFAULT_POMODORO, pause, start, type TimerState } from "./focus";
import { DEFAULT_RULES } from "./matrix";
import { buildSnapshot, miniClockMs, parseMiniAction, parseMiniSnapshot, stepMinutes } from "./mini";
import { toVM, type TaskVM } from "./taskViews";
import type { Priority, Schedule, Task } from "./types";

const TODAY = "2026-10-25";
function vm(id: string, priority: Priority, schedule: Schedule, status: Task["status"] = "open"): TaskVM {
  const t: Task = {
    id, title: `T${id}`, description: "", listId: "inbox", parentId: null, sectionId: null, status, priority, schedule,
    recurrence: null, deadline: null, durationMin: null, waiting: null, assigneeId: null, actualMin: null, study: { kind: "none" }, generatedFrom: null, recurrenceParentId: null, tags: [], checklist: [], reminders: [], sortOrder: 0, pinned: false,
    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", completedAt: null, deletedAt: null,
  };
  return toVM(t) as TaskVM;
}
const day = (date: string): Schedule => ({ kind: "day", date });
const idle: TimerState = { status: "idle" };
const snap = (vms: TaskVM[], timer: TimerState = idle, now = 1000) =>
  buildSnapshot(vms, new Map(vms.map((v) => [v.task.id, v])), timer, DEFAULT_POMODORO, DEFAULT_RULES, TODAY, now);

describe("buildSnapshot", () => {
  const vms = [vm("a", 3, day(TODAY)), vm("b", 0, day("2026-10-20")), vm("c", 2, day("2026-12-01")), vm("d", 0, { kind: "none" }), vm("e", 3, day(TODAY), "done")];

  it("lists open Today tasks (overdue included) and counts quadrants", () => {
    const s = snap(vms);
    expect(s.tasks.map((t) => t.id)).toEqual(["b", "a"]);
    expect(s.focusing).toBe(false);
    expect(s.matrix.map((q) => q.count)).toEqual([1, 1, 1, 1]); // a | c | b (overdue, low) | d
  });

  it("caps Today at 5 but lists every task in a quadrant", () => {
    const many = Array.from({ length: 8 }, (_, i) => vm(`x${i}`, 3, day(TODAY)));
    const s = snap(many);
    expect(s.tasks).toHaveLength(5);
    expect(s.matrix[0].count).toBe(8);
    expect(s.matrix[0].top).toHaveLength(8);
  });

  it("shows only the focused task while the timer runs on an open task", () => {
    const s = snap(vms, start("pomodoro", "c", 0), 60_000);
    expect(s.tasks.map((t) => t.id)).toEqual(["c"]);
    expect(s.focusing).toBe(true);
    expect(s.timer).toMatchObject({ status: "running", phase: "focus", elapsedMs: 60_000, remainingMs: 24 * 60_000 });
  });

  it("shows the chosen open subtasks instead of the task", () => {
    const sub = [vm("s1", 0, { kind: "none" }), vm("s2", 0, { kind: "none" }), vm("s3", 0, { kind: "none" }, "done")];
    const s = snap([...vms, ...sub], start("pomodoro", "c", 0, { kind: "infinite" }, ["s1", "s2", "s3"]));
    expect(s.tasks.map((t) => t.id)).toEqual(["s1", "s2"]);
    expect(snap([...vms, ...sub], start("pomodoro", "c", 0, { kind: "infinite" }, ["s3"])).tasks.map((t) => t.id)).toEqual(["c"]);
  });

  it("carries the configured focus length", () => {
    expect(snap(vms).focusMin).toBe(25);
  });

  it("falls back to Today when the focused task is done or unknown", () => {
    expect(snap(vms, start("pomodoro", "e", 0)).focusing).toBe(false);
    expect(snap(vms, start("pomodoro", "zzz", 0)).tasks.map((t) => t.id)).toEqual(["b", "a"]);
  });

  it("survives a JSON round trip through the validator", () => {
    const s = snap(vms, pause(start("stopwatch", "a", 0), 5000), 5000);
    expect(parseMiniSnapshot(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});

describe("parsers", () => {
  it("accepts valid actions", () => {
    expect(parseMiniAction({ type: "toggle", id: "a", key: null })).toEqual({ type: "toggle", id: "a", key: null });
    expect(parseMiniAction({ type: "open", id: "a", key: "k" })).toEqual({ type: "open", id: "a", key: "k" });
    expect(parseMiniAction({ type: "focus", op: "start", taskId: null, minutes: 45 })).toEqual({ type: "focus", op: "start", mode: "pomodoro", taskId: null, minutes: 45 });
    expect(parseMiniAction({ type: "focus", op: "start", mode: "stopwatch", taskId: null, minutes: 25 })).toMatchObject({ mode: "stopwatch" });
    expect(parseMiniAction({ type: "focus", op: "start", mode: "x", taskId: null, minutes: 25 })).toBeNull();
    expect(parseMiniAction({ type: "focus", op: "skip" })).toEqual({ type: "focus", op: "skip" });
  });
  it("rejects malformed actions and snapshots", () => {
    for (const bad of [null, "x", {}, { type: "toggle" }, { type: "toggle", id: 3 }, { type: "focus", op: "nuke" }, { type: "focus", op: "start", taskId: null }, { type: "focus", op: "start", taskId: null, minutes: 0 }, { type: "focus", op: "start", taskId: null, minutes: 999 }, { type: "toggle", id: "a", key: 1 }])
      expect(parseMiniAction(bad)).toBeNull();
    expect(parseMiniSnapshot({})).toBeNull();
    expect(parseMiniSnapshot({ ...snap([]), matrix: [] })).toBeNull();
    expect(parseMiniSnapshot({ ...snap([]), timer: { status: "running" } })).toBeNull();
  });
});

describe("stepMinutes", () => {
  it("moves in 5-minute steps on multiples of 5 and stays in range", () => {
    expect(stepMinutes(25, 1)).toBe(30);
    expect(stepMinutes(25, -1)).toBe(20);
    expect(stepMinutes(23, 1)).toBe(25);
    expect(stepMinutes(23, -1)).toBe(20);
    expect(stepMinutes(5, -1)).toBe(5);
    expect(stepMinutes(180, 1)).toBe(180);
  });
});

describe("miniClockMs", () => {
  it("counts down a running pomodoro, counts up a stopwatch, holds when paused", () => {
    expect(miniClockMs({ status: "running", mode: "pomodoro", phase: "focus", elapsedMs: 0, remainingMs: 10_000 }, 0, 3000)).toBe(7000);
    expect(miniClockMs({ status: "running", mode: "pomodoro", phase: "focus", elapsedMs: 0, remainingMs: 1000 }, 0, 3000)).toBe(0);
    expect(miniClockMs({ status: "running", mode: "stopwatch", phase: "focus", elapsedMs: 5000, remainingMs: null }, 0, 2000)).toBe(7000);
    expect(miniClockMs({ status: "paused", mode: "stopwatch", phase: "focus", elapsedMs: 5000, remainingMs: null }, 0, 2000)).toBe(5000);
    expect(miniClockMs({ status: "idle" }, 0, 2000)).toBe(0);
  });
});

it("HAB-18: tasks still waiting are left out of the matrix counts", () => {
  const w = vm("w", 3, day(TODAY));
  const waiting = toVM({ ...w.task, waiting: { kind: "person", who: "Sam", followUp: "2026-12-01" } }) as TaskVM;
  expect(snap([waiting, vm("a", 3, day(TODAY))]).matrix.map((q) => q.count)).toEqual([1, 0, 0, 0]);
});
