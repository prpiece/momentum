import { describe, expect, it } from "vitest";
import { freeMinutes, loadOf, suggestMove, type LoadItem } from "./dayLoad";

const nine = [{ start: "09:00", end: "17:00" }];
const hours = [[], nine, nine, nine, nine, nine, []]; // Mon-Fri
const at = (d: string, hm: string) => new Date(`${d}T${hm}:00`).toISOString();

describe("freeMinutes", () => {
  it("is the planning hours of a weekday, none on a day off", () => {
    expect(freeMinutes("2026-12-02", hours, [])).toBe(480); // Wednesday
    expect(freeMinutes("2026-12-05", hours, [])).toBe(0); // Saturday
  });
  it("subtracts busy time once, even when events overlap or spill out of the hours", () => {
    const busy = [
      { start: at("2026-12-02", "08:00"), end: at("2026-12-02", "10:00"), key: null },
      { start: at("2026-12-02", "09:30"), end: at("2026-12-02", "11:00"), key: null },
    ];
    expect(freeMinutes("2026-12-02", hours, busy)).toBe(480 - 120);
  });
});

describe("loadOf", () => {
  it("reports how far over", () => {
    expect(loadOf(360, 300)).toEqual({ workMin: 360, freeMin: 300, overMin: 60 });
    expect(loadOf(60, 300).overMin).toBe(0);
  });
});

describe("suggestMove", () => {
  const free = (d: string) => (d === "2026-12-05" || d === "2026-12-06" ? 0 : 300);
  const items: LoadItem[] = [
    { id: "a", date: "2026-12-03", minutes: 240, due: "2026-12-04" },
    { id: "b", date: "2026-12-03", minutes: 120, due: "2026-12-09" },
    { id: "c", date: "2026-12-04", minutes: 280, due: null },
  ];
  it("moves the item due latest to the next day with room", () => {
    // Friday has 20 min of room, so b waits for Monday (Sat and Sun are off)
    expect(suggestMove("2026-12-03", items, free)).toEqual({ id: "b", to: "2026-12-07" });
  });
  it("never moves past an item's due date", () => {
    expect(suggestMove("2026-12-03", [items[0], items[2]], free)).toBeNull();
  });
});
