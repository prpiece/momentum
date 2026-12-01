import { describe, expect, it } from "vitest";
import type { PlanBlockRecord } from "./autoPlan";
import { courseStats, rowStatus } from "./courseStats";
import { atLocalTime } from "./dates";
import { NO_STUDY } from "./study";
import type { Task } from "./types";

const NOW = atLocalTime("2026-12-01", "10:45"); // a Tuesday
const task = (id: string, p: Partial<Task> = {}): Task => ({
  id, title: id, description: "", listId: "chem", parentId: null, sectionId: null, status: "open", priority: 0, schedule: { kind: "none" }, deadline: null,
  durationMin: null, waiting: null, assigneeId: null, actualMin: null, study: NO_STUDY, generatedFrom: null, recurrence: null, recurrenceParentId: null, tags: [], checklist: [],
  reminders: [], sortOrder: 0, pinned: false, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", completedAt: null, deletedAt: null, ...p,
});
const block = (taskId: string, date: string, start: string, end: string): PlanBlockRecord => ({
  id: `${taskId}@${date}${start}`, taskId, occurrenceKey: null, chunk: 1, chunks: 1, start: atLocalTime(date, start).toISOString(), end: atLocalTime(date, end).toISOString(), revision: 1,
});
const all = (...ts: Task[]) => Object.fromEntries(ts.map((t) => [t.id, t]));
const exam = task("exam", { deadline: "2026-12-22", study: { kind: "plan", mode: "exam", targetMin: 540, weight: 2, leadDays: null, paused: false } });

describe("rowStatus", () => {
  it("reads Planned with a block ahead, Not planned without", () => {
    const t = task("a");
    expect(rowStatus(t, all(t), [block("a", "2026-12-03", "09:00", "10:00")], NOW).label).toBe("Planned");
    expect(rowStatus(t, all(t), [], NOW).label).toBe("Not planned");
  });
  it("counts study sessions as progress and goes red only when behind", () => {
    const s1 = task("s1", { generatedFrom: "exam", parentId: "exam", status: "done", deadline: "2026-11-30" });
    const s2 = task("s2", { generatedFrom: "exam", parentId: "exam", deadline: "2026-12-05" });
    const r = rowStatus(exam, all(exam, s1, s2), [block("s2", "2026-12-04", "09:00", "09:45")], NOW);
    expect(r).toMatchObject({ label: "On track", tone: "grey", done: 1, total: 2 });
    const late = task("s3", { generatedFrom: "exam", parentId: "exam", deadline: "2026-11-30" });
    expect(rowStatus(exam, all(exam, late), [], NOW).tone).toBe("danger");
  });
  it("uses subtasks for progress when there are no sessions", () => {
    const t = task("a");
    const k = task("k", { parentId: "a", status: "done" });
    expect(rowStatus(t, all(t, k, task("k2", { parentId: "a" })), [], NOW)).toMatchObject({ done: 1, total: 2 });
  });
});

describe("courseStats", () => {
  it("finds the next deadline and exam, and this week's planned minutes", () => {
    const lab = task("lab", { deadline: "2026-12-04" });
    const other = task("x", { listId: "hist", deadline: "2026-12-02" });
    const tasks = all(exam, lab, other);
    const plan = [block("lab", "2026-12-03", "11:15", "12:15"), block("lab", "2026-12-14", "09:00", "10:00"), block("x", "2026-12-02", "09:00", "10:00")];
    const s = courseStats({ listId: "chem", tasks, plan, sessions: [], today: "2026-12-01", weekStart: 1 });
    expect(s.nextDeadline?.task.id).toBe("lab");
    expect(s.nextExam).toMatchObject({ date: "2026-12-22", days: 21 });
    expect(s.plannedMin).toBe(60);
    expect(s.studiedMin).toBe(0);
  });
});

describe("dueIn", () => {
  it("reads like the drawer's note", async () => {
    const { dueIn } = await import("./courseStats");
    expect(dueIn("2026-12-04", "2026-12-01")).toBe("in 3 days");
    expect(dueIn("2026-12-02", "2026-12-01")).toBe("tomorrow");
    expect(dueIn("2026-11-29", "2026-12-01")).toBe("2 days ago");
  });
});
