import { describe, expect, it } from "vitest";
import { calendarHead, deadlinesInMonth } from "./calendarHead";
import { dayRange } from "./calendar";
import type { CalItem } from "./calendar";

const task = (startDate: string, done = false) => ({ source: "task", allDay: true, done, startDate }) as CalItem;

describe("calendarHead", () => {
  const week = dayRange("2026-11-30", 7);
  it("week: month title, week number and range", () => {
    expect(calendarHead("week", week, "2026-12-01", 1, 0)).toEqual({ title: "December 2026", sub: "Week 49 · 30 Nov – 6 Dec" });
  });
  it("month: counts deadlines", () => {
    expect(calendarHead("month", dayRange("2026-11-30", 42), "2026-12-01", 1, 5)).toEqual({ title: "December 2026", sub: "5 deadlines" });
    expect(calendarHead("month", dayRange("2026-11-30", 42), "2026-12-01", 1, 1).sub).toBe("1 deadline");
  });
  it("day: one date", () => {
    expect(calendarHead("day", ["2026-12-01"], "2026-12-01", 1, 0).sub).toBe("Tuesday 1 Dec");
  });
  it("counts only open dated tasks in the anchor's month", () => {
    expect(deadlinesInMonth([task("2026-12-04"), task("2026-12-05", true), task("2026-11-30")], "2026-12-01")).toBe(1);
  });
});
