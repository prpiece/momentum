import { describe, expect, it } from "vitest";
import type { PlanBlockRecord } from "./autoPlan";
import { atLocalTime } from "./dates";
import { busiestDay, deadlinesMet, dayItems, isPerfectDay, perfectDays, periodRanges, reviewWeek, sumRange } from "./periodStats";
import { dayStreaks } from "./stats";
import type { Task } from "./types";

const task = (id: string, p: Partial<Task> = {}): Task =>
  ({
    id, title: id, description: "", listId: "inbox", parentId: null, sectionId: null, status: "open", priority: 0, schedule: { kind: "none" },
    recurrence: null, deadline: null, durationMin: null, waiting: null, assigneeId: null, actualMin: null, study: { kind: "none" }, generatedFrom: null,
    recurrenceParentId: null, tags: [], checklist: [], reminders: [], sortOrder: 0, pinned: false, createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z", completedAt: null, deletedAt: null, ...p,
  }) satisfies Task;
const block = (taskId: string, day: string): PlanBlockRecord => {
  const start = atLocalTime(day, "09:00");
  return { id: `${taskId}@${day}`, taskId, occurrenceKey: null, chunk: 1, chunks: 1, start: start.toISOString(), end: new Date(start.getTime() + 3600_000).toISOString(), revision: 1 };
};
const doneAt = (id: string, day: string, p: Partial<Task> = {}) => task(id, { status: "done", completedAt: atLocalTime(day, "12:00").toISOString(), ...p });

describe("periods", () => {
  it("cuts the previous week to the days elapsed", () => {
    const { range, elapsed, prev } = periodRanges("week", "2026-12-02", 1); // Wednesday
    expect(range).toEqual({ from: "2026-11-30", to: "2026-12-06" });
    expect(elapsed.to).toBe("2026-12-02");
    expect(prev).toEqual({ from: "2026-11-23", to: "2026-11-25" });
  });
  it("month compares with the same days of last month", () => {
    const { range, prev } = periodRanges("month", "2026-12-03", 1);
    expect(range).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(prev).toEqual({ from: "2026-11-01", to: "2026-11-03" });
  });
  it("reviews the week just ending on its last day, else the previous week", () => {
    expect(reviewWeek("2026-12-06", 1).week.from).toBe("2026-11-30");
    expect(reviewWeek("2026-12-03", 1).week.from).toBe("2026-11-23");
  });
  it("finds the busiest day and sums a range", () => {
    const b = ["a", "b", "c"].map((d, i) => ({ start: `2026-12-0${i + 1}`, label: d, value: [1, 5, 2][i] }));
    expect(busiestDay(b, { from: "2026-12-01", to: "2026-12-03" })?.start).toBe("2026-12-02");
    expect(busiestDay(b.map((x) => ({ ...x, value: 0 })), { from: "2026-12-01", to: "2026-12-03" })).toBeNull();
    expect(sumRange(b, { from: "2026-12-02", to: "2026-12-03" })).toBe(7);
  });
});

describe("deadlinesMet", () => {
  it("counts on-time finishes, late ones and passed open ones; leaves future ones out", () => {
    const r = { from: "2026-11-30", to: "2026-12-06" };
    const ts = [
      doneAt("a", "2026-12-01", { deadline: "2026-12-02" }),
      doneAt("b", "2026-12-04", { deadline: "2026-12-03" }),
      task("c", { deadline: "2026-12-01" }),
      task("d", { deadline: "2026-12-06" }),
      task("e", { deadline: "2026-12-02", status: "wont_do" }),
    ];
    const { met, total } = deadlinesMet(ts, r, "2026-12-04");
    expect(met.map((t) => t.id)).toEqual(["a"]);
    expect(total).toBe(3);
  });
});

describe("perfect days", () => {
  it("uses plan blocks when the day has them", () => {
    const ts = { a: doneAt("a", "2026-12-01"), b: task("b") };
    expect(isPerfectDay(dayItems("2026-12-01", ts, [block("a", "2026-12-01")]))).toBe(true);
    expect(isPerfectDay(dayItems("2026-12-01", ts, [block("a", "2026-12-01"), block("b", "2026-12-01")]))).toBe(false);
  });
  it("falls back to tasks dated that day, and an empty day is not perfect", () => {
    const ts = { a: doneAt("a", "2026-12-01", { schedule: { kind: "day", date: "2026-12-01" } }) };
    expect(isPerfectDay(dayItems("2026-12-01", ts, []))).toBe(true);
    expect(isPerfectDay(dayItems("2026-12-02", ts, []))).toBe(false);
  });
  it("feeds the streak", () => {
    const ts = { a: doneAt("a", "2026-12-01", { schedule: { kind: "day", date: "2026-12-01" } }), b: doneAt("b", "2026-12-02", { schedule: { kind: "day", date: "2026-12-02" } }) };
    const { buckets, count } = perfectDays(["2026-12-01", "2026-12-02", "2026-12-03"], ts, []);
    expect(count).toBe(2);
    expect(dayStreaks(buckets)).toEqual({ current: 2, best: 2 });
  });
});
