import { describe, expect, it } from "vitest";
import { unplacedText, warningText } from "./planText";

const title = (k: string) => `T${k}`;
describe("planText", () => {
  it("says what is missing and why", () => {
    expect(unplacedText({ key: "a", missingMin: 120, reason: { kind: "noTimeBeforeDeadline", deadline: "2026-12-01" } }, "2026-11-30", title)).toBe("2h short. No free time before Tomorrow");
    expect(unplacedText({ key: "a", missingMin: 30, reason: { kind: "blocked", by: "b" } }, "2026-11-30", title)).toBe("30m short. Blocked by Tb");
  });
  it("words warnings", () => {
    expect(warningText({ kind: "dayOverCap", date: "2026-11-30", minutes: 420, cap: 360 }, "2026-11-30", title)).toBe("Today is planned for 7h, over your 6h limit");
    expect(warningText({ kind: "handPlacedOverlap", key: "a", with: null }, "2026-11-30", title)).toBe("Ta overlaps a calendar event");
  });
});

import { plannedWhen } from "./planText";
describe("plannedWhen", () => {
  it("drops the day name for today", () => {
    const start = new Date(2026, 10, 30, 9, 0).toISOString();
    expect(plannedWhen({ start }, "2026-11-30", "24h")).toBe("09:00");
    expect(plannedWhen({ start }, "2026-11-29", "24h")).toBe("Tomorrow 09:00");
  });
});
