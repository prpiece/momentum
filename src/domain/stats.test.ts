import { describe, expect, it } from "vitest";
import { atLocalTime, setDayEndHour } from "./dates";
import { focusPerDay, secondsOn, sessionDay, sessionParts, completedPerDay, completedPerWeek, dayStreaks, heatLevel, niceScale } from "./stats";
import type { Task } from "./types";

const TODAY = "2026-10-25";
const done = (local: string, p: Partial<Task> = {}): Task =>
  ({
    id: Math.random().toString(36),
    title: "",
    description: "",
    listId: "inbox",
    parentId: null,
    sectionId: null,
    status: "done",
    priority: 0,
    schedule: { kind: "none" },
    recurrence: null,
    deadline: null, durationMin: null, waiting: null, assigneeId: null, actualMin: null, study: { kind: "none" }, generatedFrom: null, recurrenceParentId: null,
    tags: [],
    checklist: [],
    reminders: [],
    sortOrder: 0,
    pinned: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    completedAt: atLocalTime(local.slice(0, 10), local.slice(11) || "12:00").toISOString(),
    deletedAt: null,
    ...p,
  }) satisfies Task;

describe("completedPerDay", () => {
  it("counts a 01:00 completion on the previous day with an end-of-day hour of 3", () => {
    setDayEndHour(3);
    try {
      const tasks = [done("2026-10-25T01:00"), done("2026-10-25T04:00")];
      expect(completedPerDay(tasks, TODAY, 2).map((b) => [b.start, b.value])).toEqual([
        ["2026-10-24", 1],
        ["2026-10-25", 1],
      ]);
    } finally {
      setDayEndHour(0);
    }
  });


  it("buckets by local completion day and ignores open/deleted tasks", () => {
    const tasks = [done("2026-10-25T23:50"), done("2026-10-25T00:10"), done("2026-10-24"), done("2026-10-20"), done("2026-10-25", { status: "open" }), done("2026-10-25", { deletedAt: "2026-10-25T01:00:00.000Z" })];
    expect(completedPerDay(tasks, TODAY, 3).map((b) => [b.start, b.value])).toEqual([
      ["2026-10-23", 0],
      ["2026-10-24", 1],
      ["2026-10-25", 2],
    ]);
  });

  it("counts every completion, quick ones too: there's no score to protect (D256)", () => {
    const quick = done('2026-10-25', { createdAt: atLocalTime('2026-10-25', '12:00').toISOString() });
    expect(completedPerDay([quick, done('2026-10-25')], TODAY, 1)[0].value).toBe(2);
  });

  it("sums weeks by the week-start setting", () => {
    const tasks = [done("2026-10-19"), done("2026-10-25"), done("2026-10-18")];
    expect(completedPerWeek(tasks, TODAY, 2, 1).map((b) => [b.start, b.value])).toEqual([
      ["2026-10-12", 1],
      ["2026-10-19", 2],
    ]);
    expect(completedPerWeek(tasks, TODAY, 1, 0).map((b) => [b.start, b.value])).toEqual([["2026-10-25", 1]]);
  });
});

describe("niceScale", () => {
  it("rounds the axis up to friendly steps", () => {
    expect(niceScale(0)).toEqual({ top: 3, step: 1 });
    expect(niceScale(7)).toEqual({ top: 9, step: 3 });
    expect(niceScale(10)).toEqual({ top: 10, step: 5 });
    expect(niceScale(130)).toEqual({ top: 150, step: 50 });
  });
});

describe("motivation stats", () => {
  const b = (values: number[]) => values.map((value, i) => ({ start: `2026-10-${String(20 + i).padStart(2, "0")}`, label: "", value }));

  it("counts the current streak through an empty today, and the best run", () => {
    expect(dayStreaks(b([1, 1, 0, 2, 1, 3, 0]))).toEqual({ current: 3, best: 3 });
    expect(dayStreaks(b([1, 1, 1, 1, 0, 0, 1]))).toEqual({ current: 1, best: 4 });
    expect(dayStreaks(b([0, 0]))).toEqual({ current: 0, best: 0 });
  });

  it("grades heat", () => {
    expect([0, 1, 5, 10].map((v) => heatLevel(v, 10))).toEqual([0, 1, 2, 4]);
  });
});

describe("focus sessions by day", () => {
  it("HAB-03: a 01:00 session belongs to the previous day when the day ends at 3", () => {
    setDayEndHour(3);
    try {
      const startAt = atLocalTime("2026-10-26", "01:00").toISOString();
      expect(sessionDay(startAt)).toBe("2026-10-25");
      expect(focusPerDay([{ startAt, seconds: 1800 }], "2026-10-25", 1)[0].value).toBe(30);
    } finally {
      setDayEndHour(0);
    }
  });
  it("HAB-16: values stay unrounded so totals round once", () => {
    const startAt = atLocalTime("2026-10-25", "10:00").toISOString();
    const [b] = focusPerDay([{ startAt, seconds: 90 }, { startAt, seconds: 90 }], "2026-10-25", 1);
    expect(b.value).toBe(3);
    expect(focusPerDay([{ startAt, seconds: 90 }], "2026-10-25", 1)[0].value).toBe(1.5);
  });
});

describe("HAB-25: sessions crossing midnight", () => {
  const at = (d: string, t: string) => atLocalTime(d, t).toISOString();
  it("splits in proportion to the time on each side", () => {
    const s = { startAt: at("2026-10-24", "23:00"), endAt: at("2026-10-25", "01:00"), seconds: 7200 };
    expect(sessionParts(s).map((p) => [p.day, p.seconds])).toEqual([["2026-10-24", 3600], ["2026-10-25", 3600]]);
    expect(focusPerDay([s], "2026-10-25", 2).map((b) => b.value)).toEqual([60, 60]);
    expect(secondsOn([s], "2026-10-25")).toBe(3600);
  });
  it("leaves a same-day session whole and spreads over three days", () => {
    expect(sessionParts({ startAt: at("2026-10-25", "10:00"), endAt: at("2026-10-25", "11:00"), seconds: 3000 })).toEqual([{ day: "2026-10-25", seconds: 3000 }]);
    const long = { startAt: at("2026-10-23", "12:00"), endAt: at("2026-10-26", "12:00"), seconds: 72 * 3600 };
    expect(sessionParts(long).map((p) => p.seconds / 3600)).toEqual([12, 24, 24, 12]);
  });
  it("follows the End-of-day hour", () => {
    setDayEndHour(3);
    try {
      const s = { startAt: at("2026-10-26", "02:00"), endAt: at("2026-10-26", "04:00"), seconds: 7200 };
      expect(sessionParts(s).map((p) => [p.day, p.seconds])).toEqual([["2026-10-25", 3600], ["2026-10-26", 3600]]);
    } finally {
      setDayEndHour(0);
    }
  });
});
