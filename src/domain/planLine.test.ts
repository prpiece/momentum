import { expect, it } from "vitest";
import type { PlanBlockRecord } from "./autoPlan";
import { planLine } from "./planLine";

// Tests run in America/New_York; 14:00Z is 9:00 there (EST).
const block = (day: string, from: string, to: string): PlanBlockRecord => ({ id: `${day}${from}`, taskId: "t", occurrenceKey: null, chunk: 1, chunks: 1, start: `${day}T${from}:00.000Z`, end: `${day}T${to}:00.000Z`, revision: 1 });
const now = new Date("2026-12-01T12:00:00.000Z"); // Tue 7:00

it("names the next block and counts the rest", () => {
  const bs = [block("2026-12-03", "14:00", "15:30"), block("2026-12-01", "14:00", "15:30"), block("2026-12-02", "14:00", "15:30")];
  expect(planLine(bs, now, "24h")).toBe("Planned Today 09:00-10:30, 2 more blocks");
});
it("skips blocks that ended, says one more block, and is null with none left", () => {
  const bs = [block("2026-12-01", "10:00", "11:00"), block("2026-12-02", "14:00", "15:00"), block("2026-12-03", "14:00", "15:00")];
  expect(planLine(bs, now, "24h")).toBe("Planned Tomorrow 09:00-10:00, 1 more block");
  expect(planLine([bs[0]], now, "24h")).toBeNull();
  expect(planLine([], now, "24h")).toBeNull();
});
