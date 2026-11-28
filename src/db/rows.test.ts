import { describe, expect, it } from "vitest";
import { activityToRow, eventToRow, parseActivity, parseEvent, parsePlanBlock, parseTask, planBlockToRow, taskToRow } from "./rows";
import { parseSession, sessionRow } from "./miscRows";
import type { CalendarEvent, Task } from "../domain/types";

const base: Task = {
  id: "t1",
  title: "Write report",
  description: "**bold**",
  listId: "inbox",
  parentId: null,
  sectionId: null,
  status: "open",
  priority: 2,
  schedule: { kind: "timed", start: "2026-10-25T14:00:00.000Z", end: "2026-10-25T15:00:00.000Z" },
  recurrence: { rule: "FREQ=WEEKLY;BYDAY=MO", exdates: ["2026-10-26T10:00"], tz: null },
  deadline: null,
  durationMin: null,
  waiting: null,
  assigneeId: null, actualMin: null, study: { kind: "none" }, generatedFrom: null,
  recurrenceParentId: null,
  tags: ["a"],
  checklist: [{ id: "c", title: "Outline", done: true }],
  reminders: [{ kind: "before", minutes: 15 }],
  sortOrder: 1.5,
  pinned: true,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-02T00:00:00.000Z",
  completedAt: null,
  deletedAt: null,
};

describe("task rows", () => {
  it("round-trips a hand-entered actual and a confirmed session (D373)", () => {
    expect(parseTask(taskToRow({ ...base, actualMin: 95 }))?.actualMin).toBe(95);
    expect(parseTask({ ...taskToRow(base), actual_min: -3 })?.actualMin).toBeNull();
    const s = { id: "s", taskId: "t1", mode: "stopwatch" as const, startAt: "2026-10-25T14:00:00.000Z", endAt: "2026-10-25T15:00:00.000Z", seconds: 3600, confirmed: true };
    expect(parseSession(sessionRow(s))).toEqual(s);
    expect(parseSession({ ...sessionRow(s), confirmed: 0 })?.confirmed).toBe(false);
  });

  it("round-trips through the row shape (SQLite stores booleans as 0/1)", () => {
    expect(parseTask(taskToRow(base))).toEqual(base);
    const day: Task = { ...base, schedule: { kind: "day", date: "2026-10-25" }, recurrence: null };
    expect(parseTask(taskToRow(day))).toEqual(day);
  });

  it("round-trips the planning fields (D267)", () => {
    const t: Task = { ...base, schedule: { kind: "someday" }, recurrence: null, deadline: "2026-10-30", durationMin: 45, waiting: { kind: "person", who: "Sam", followUp: "2026-11-02" } };
    expect(parseTask(taskToRow(t))).toEqual(t);
    const w: Task = { ...base, waiting: { kind: "task", taskId: "t2" } };
    expect(parseTask(taskToRow(w))).toEqual(w);
  });

  it("round-trips the assignee, and reads anything but an account id as nobody", () => {
    const t: Task = { ...base, assigneeId: "3f0c8a52-0000-4000-8000-000000000001" };
    expect(taskToRow(t).assignee_id).toBe(t.assigneeId);
    expect(parseTask(taskToRow(t))).toEqual(t);
    expect(parseTask({ ...taskToRow(base), assignee_id: 7 })?.assigneeId).toBeNull();
    expect(parseTask({ ...taskToRow(base), assignee_id: "" })?.assigneeId).toBeNull();
    expect(parseTask({ ...taskToRow(base) })?.assigneeId).toBeNull();
  });

  it("round-trips the study plan and the exam a session came from, and reads bad values as none (D374)", () => {
    const t: Task = { ...base, study: { kind: "plan", mode: "assignment", targetMin: 300, weight: 3, leadDays: 2, paused: true }, generatedFrom: "exam1" };
    expect(taskToRow(t)).toMatchObject({ study: JSON.stringify(t.study), generated_from: "exam1" });
    expect(parseTask(taskToRow(t))).toEqual(t);
    expect(taskToRow(base)).toMatchObject({ study: null, generated_from: null });
    expect(parseTask({ ...taskToRow(base), study: "{not json", generated_from: 7 })).toMatchObject({ study: { kind: "none" }, generatedFrom: null });
    expect(parseTask({ ...taskToRow(base) })).toMatchObject({ study: { kind: "none" }, generatedFrom: null });
  });

  it("drops bad planning fields: a wait on itself, odd durations, a someday series", () => {
    const t = parseTask({ ...taskToRow(base), start_at: null, end_at: null, someday: 1, duration_min: 0, deadline: "fri", waiting: JSON.stringify({ kind: "task", taskId: "t1" }) });
    expect(t).toMatchObject({ schedule: { kind: "someday" }, recurrence: null, durationMin: null, deadline: null, waiting: null });
    expect(parseTask({ ...taskToRow(base), duration_min: 2000 })?.durationMin).toBeNull();
  });

  it("repairs bad fields instead of crashing", () => {
    const t = parseTask({
      ...taskToRow(base),
      status: "weird",
      priority: 9,
      tags: "{not json",
      checklist: JSON.stringify([{ id: 1 }, { id: "ok", title: "x" }]),
      reminders: JSON.stringify([{ kind: "before", minutes: -5 }, { kind: "dayOf", daysBefore: 1, time: "09:00" }]),
      rrule: "NONSENSE",
      due_date: "2026-02-30",
      start_at: null,
    });
    expect(t).toMatchObject({
      status: "open",
      priority: 0,
      tags: [],
      checklist: [{ id: "ok", title: "x", done: false }],
      reminders: [{ kind: "dayOf", daysBefore: 1, time: "09:00" }],
      recurrence: null,
      schedule: { kind: "none" },
    });
  });

  it("drops rows without identity", () => {
    expect(parseTask({ title: "x" })).toBeNull();
  });
});

describe("event rows", () => {
  const e: CalendarEvent = {
    id: "e1",
    title: "Conference",
    notes: "",
    schedule: { kind: "day", date: "2026-11-02" },
    spanDays: 3,
    color: "#2f6fed",
    subscriptionId: null,    countdown: "until",
    pinned: true,
    recurrence: null,
    recurrenceParentId: null,
    source: "ics",
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    deletedAt: null,
  };
  it("round-trips and rejects events without a time", () => {
    expect(parseEvent(eventToRow(e))).toEqual(e);
    expect(parseEvent({ ...eventToRow(e), start_date: null })).toBeNull();
    expect(parseEvent({ ...eventToRow(e), span_days: -4 })?.spanDays).toBe(1);
  });
});

describe("plan block rows (D369)", () => {
  const b = { id: "t1@2026-12-01T14:00:00.000Z", taskId: "t1", occurrenceKey: null, chunk: 1, chunks: 2, start: "2026-12-01T14:00:00.000Z", end: "2026-12-01T15:30:00.000Z", revision: 7 };
  it("round-trips, with an occurrence key or without", () => {
    expect(parsePlanBlock(planBlockToRow(b))).toEqual(b);
    expect(parsePlanBlock({ ...planBlockToRow(b), occurrence_key: "2026-12-01" })?.occurrenceKey).toBe("2026-12-01");
    expect(parsePlanBlock({ ...planBlockToRow(b), occurrence_key: "" })?.occurrenceKey).toBeNull();
  });
  it("drops a row that can't be a block", () => {
    const row = planBlockToRow(b);
    for (const bad of [{ task_id: null }, { chunk: 0 }, { chunk: 3 }, { chunks: 1.5 }, { revision: -1 }, { start_at: "soon" }, { end_at: b.start }, { end_at: "2026-12-01T13:00:00.000Z" }])
      expect(parsePlanBlock({ ...row, ...bad }), JSON.stringify(bad)).toBeNull();
  });
});

describe("change-log entries (D371)", () => {
  const old = { id: "a1", task_id: "t1", at: "2026-11-01T10:00:00.000Z", kind: "renamed", detail: "Call mom" };
  it("an entry from an older app parses read-only, with its text", () => {
    expect(parseActivity(old)).toEqual({ id: "a1", taskId: "t1", at: old.at, kind: "renamed", detail: "Call mom", actorId: null, log: null });
    expect(parseActivity({ ...old, kind: "edited", source: "{bad", changes: "[]", batch_id: "b" })?.log).toBeNull();
    expect(parseActivity({ ...old, kind: "zapped" })).toBeNull();
  });
  it("a new entry round-trips", () => {
    const a = parseActivity({
      ...old, actor_id: "acc", batch_id: "b1", reason: "deadline is Friday", undone_at: null,
      source: JSON.stringify({ kind: "agent", grantId: "cli", name: "CLI", via: "local" }),
      changes: JSON.stringify([{ field: "title", before: "Call mom", after: "Call dad" }]),
    });
    if (!a) throw new Error("the entry didn't parse");
    expect(a.actorId).toBe("acc");
    expect(a.log).toEqual({ source: { kind: "agent", grantId: "cli", name: "CLI", via: "local" }, batchId: "b1", changes: [{ field: "title", before: "Call mom", after: "Call dad" }], reason: "deadline is Friday", undoneAt: null });
    expect(parseActivity({ ...activityToRow(a), actor_id: "acc" })).toEqual(a);
  });
});
