import { describe, expect, it } from "vitest";
import type { CalItem } from "./calendar";
import { atLocalTime } from "./dates";
import { blockMoves, dayLoad, dayShape, replannedLine, dayTimeline, freeLabel, freeWorkingMinutes, loadLine } from "./dayPlan";

const DAY = "2026-12-01";
const at = (hhmm: string) => atLocalTime(DAY, hhmm);
const item = (uid: string, source: CalItem["source"], start: string, end: string, p: Partial<CalItem> = {}): CalItem => ({
  uid, source, id: uid, key: null, title: uid, allDay: false, startDate: DAY, endDate: DAY, start: at(start), end: at(end), color: "", done: false, recurring: false, readOnly: false, priority: 0, ...p,
});

describe("dayTimeline", () => {
  const items = [
    item("shift", "event", "14:00", "18:00"),
    item("lecture", "event", "09:00", "10:30"),
    item("study", "plan", "10:45", "11:30"),
    item("essay", "plan", "12:15", "13:00"),
    item("ps", "task", "18:30", "19:30"),
    item("allday", "event", "00:00", "00:00", { allDay: true }),
  ];

  it("orders the day's timed items, marks now, and shows the free gaps ahead", () => {
    const rows = dayTimeline(items, DAY, at("10:50"));
    expect(rows.map((r) => (r.kind === "item" ? r.item.uid + (r.now ? "*" : "") : `free ${r.minutes}`))).toEqual([
      "lecture", "study*", "free 45", "essay", "free 60", "shift", "free 30", "ps",
    ]);
  });

  it("prefers work over an event for now, and clips a gap to now", () => {
    const rows = dayTimeline([item("ev", "event", "10:00", "12:00"), item("w", "plan", "10:30", "11:00"), item("x", "task", "13:00", "14:00")], DAY, at("10:40"));
    expect(rows.filter((r) => r.kind === "item" && r.now).map((r) => r.kind === "item" && r.item.uid)).toEqual(["w"]);
    const late = dayTimeline([item("a", "plan", "09:00", "10:00"), item("b", "plan", "13:00", "14:00")], DAY, at("12:00"));
    expect(late[1]).toMatchObject({ kind: "free", minutes: 60 });
  });

  it("summarises blocks and the last end", () => {
    const shape = dayShape(dayTimeline(items, DAY, at("08:00")));
    expect(shape.blocks).toBe(3);
    expect(shape.lastEnd?.getTime()).toBe(at("19:30").getTime());
  });
});

describe("load", () => {
  it("counts free working time around busy spans", () => {
    expect(freeWorkingMinutes([{ start: "09:00", end: "21:00" }], DAY, [{ start: at("09:00"), end: at("10:30") }, { start: at("10:00"), end: at("11:00") }, { start: at("14:00"), end: at("18:00") }])).toBe(360);
  });

  it("is over when the work outgrows the free time, and moves the latest-due items first", () => {
    const l = dayLoad(
      [
        { id: "a", minutes: 120, due: "2026-12-01" },
        { id: "reading", minutes: 60, due: "2026-12-04" },
        { id: "ps6", minutes: 90, due: "2026-12-07" },
        { id: "b", minutes: 90, due: "2026-12-02" },
      ],
      240,
    );
    expect(l).toEqual({ workMin: 360, freeMin: 240, overMin: 120, move: ["ps6", "reading"] });
    expect(loadLine(l)).toBe("6h of work, 4h free");
    expect(dayLoad([{ id: "a", minutes: 30, due: null }], 60).move).toEqual([]);
  });

  it("labels free time", () => {
    expect([freeLabel(45), freeLabel(60), freeLabel(90)]).toEqual(["45 min free", "1 hour free", "1h 30m free"]);
  });
});

describe("re-plan note", () => {
  const rec = (taskId: string, start: string, end: string, date = DAY) => ({ id: `${taskId}@${start}`, taskId, occurrenceKey: null, chunk: 1, chunks: 1, start: atLocalTime(date, start).toISOString(), end: atLocalTime(date, end).toISOString(), revision: 1 });
  it("says where each moved block went", () => {
    const before = [rec("essay", "12:15", "13:00"), rec("groceries", "19:45", "20:00")];
    const after = [rec("essay", "19:30", "20:15"), rec("groceries", "19:45", "20:00", "2026-12-02")];
    expect(blockMoves(before, after, ["essay", "groceries"], at("11:00").toISOString())).toEqual([
      { key: "essay", from: before[0].start, to: after[0].start },
      { key: "groceries", from: before[1].start, to: after[1].start },
    ]);
    expect(replannedLine("13:10", 2)).toBe("Re-planned at 13:10. 2 blocks moved.");
  });
});
