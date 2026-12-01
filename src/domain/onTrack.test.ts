import { describe, expect, it } from "vitest";
import type { PlanBlockRecord } from "./autoPlan";
import { atLocalTime } from "./dates";
import { deadlineTrack, trackLabel } from "./onTrack";
import { NO_STUDY } from "./study";
import type { Task } from "./types";

const NOW = atLocalTime("2026-12-01", "10:45");
const task = (id: string, p: Partial<Task> = {}): Task => ({
  id, title: id, description: "", listId: "chem", parentId: null, sectionId: null, status: "open", priority: 0, schedule: { kind: "none" }, deadline: null,
  durationMin: null, waiting: null, assigneeId: null, actualMin: null, study: NO_STUDY, generatedFrom: null, recurrence: null, recurrenceParentId: null, tags: [], checklist: [],
  reminders: [], sortOrder: 0, pinned: false, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", completedAt: null, deletedAt: null, ...p,
});
const exam = (p: Partial<Task> = {}) => task("exam", { deadline: "2026-12-21", study: { kind: "plan", mode: "exam", targetMin: 540, weight: 2, leadDays: null, paused: false }, ...p });
const session = (id: string, day: string, p: Partial<Task> = {}) => task(id, { generatedFrom: "exam", parentId: "exam", deadline: day, durationMin: 45, ...p });
const block = (taskId: string, date: string, start: string, end: string): PlanBlockRecord => ({
  id: `${taskId}@${date}${start}`, taskId, occurrenceKey: null, chunk: 1, chunks: 1, start: atLocalTime(date, start).toISOString(), end: atLocalTime(date, end).toISOString(), revision: 1,
});
const all = (...ts: Task[]) => Object.fromEntries(ts.map((t) => [t.id, t]));

describe("deadlineTrack", () => {
  it("is none for a task with no deadline, or a plain one with no blocks", () => {
    expect(deadlineTrack(task("a"), {}, [], NOW)).toEqual({ kind: "none" });
    expect(deadlineTrack(task("a", { deadline: "2026-12-09" }), {}, [], NOW)).toEqual({ kind: "none" });
  });

  it("is on track when every session that should be done is", () => {
    const tasks = all(exam(), session("s1", "2026-11-30", { status: "done" }), session("s2", "2026-12-01"), session("s3", "2026-12-02"));
    const plan = [block("s2", "2026-12-01", "10:45", "11:30"), block("s3", "2026-12-02", "09:00", "09:45")];
    const t = deadlineTrack(tasks.exam, tasks, plan, NOW);
    expect(t).toEqual({ kind: "track", done: 1, total: 3, state: "on", behindBy: 0, nextAt: plan[0].start });
    expect(trackLabel(t)).toBe("On track");
  });

  it("is behind by the sessions whose time passed unfinished and the ones that don't fit", () => {
    const tasks = all(exam(), session("s1", "2026-11-30"), session("s2", "2026-12-02"), session("s3", "2026-12-03"));
    const plan = [block("s1", "2026-11-30", "09:00", "09:45"), block("s2", "2026-12-02", "09:00", "09:45")];
    const t = deadlineTrack(tasks.exam, tasks, plan, NOW);
    expect(t.kind === "track" && [t.state, t.behindBy]).toEqual(["behind", 2]);
    expect(trackLabel(t)).toBe("Behind by 2");
  });

  it("counts a session placed after the deadline as behind", () => {
    const tasks = all(exam({ deadline: "2026-12-02" }), session("s1", "2026-12-02"));
    const t = deadlineTrack(tasks.exam, tasks, [block("s1", "2026-12-03", "09:00", "09:45")], NOW);
    expect(t.kind === "track" && t.state).toBe("behind");
  });

  it("without a plan, a session whose day passed is behind", () => {
    const tasks = all(exam(), session("s1", "2026-11-30"), session("s2", "2026-12-05"));
    const t = deadlineTrack(tasks.exam, tasks, [], NOW);
    expect(t.kind === "track" && [t.state, t.behindBy]).toEqual(["behind", 1]);
  });

  it("is done when the exam or every session is", () => {
    const tasks = all(exam(), session("s1", "2026-11-30", { status: "done" }));
    expect(trackLabel(deadlineTrack(tasks.exam, tasks, [], NOW))).toBe("Done");
  });

  it("is passed, with the days since, when the deadline is gone and it isn't done", () => {
    const tasks = all(exam({ deadline: "2026-11-30" }), session("s1", "2026-11-29", { status: "done" }), session("s2", "2026-11-29"));
    const t = deadlineTrack(tasks.exam, tasks, [], NOW);
    expect(t.kind === "track" && [t.state, t.done, t.total]).toEqual(["passed", 1, 2]);
    expect(trackLabel(t)).toBe("Due yesterday");
    expect(trackLabel(deadlineTrack(task("p", { deadline: "2026-11-28" }), {}, [], NOW))).toBe("Due 3 days ago");
  });

  it("tracks a plain task with a deadline by its blocks", () => {
    const ps = task("ps", { deadline: "2026-12-01", durationMin: 60 });
    const plan = [block("ps", "2026-12-01", "18:30", "19:30")];
    const t = deadlineTrack(ps, all(ps), plan, NOW);
    expect(t).toEqual({ kind: "track", done: 0, total: 1, state: "on", behindBy: 0, nextAt: plan[0].start });
  });
});
