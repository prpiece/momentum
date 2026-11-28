import { describe, expect, it } from "vitest";
import type { PlanBlockRecord } from "./autoPlan";
import { movedKeys, movedText } from "./planMoves";

const b = (taskId: string, start: string, end: string): PlanBlockRecord => ({ id: `${taskId}${start}`, taskId, occurrenceKey: null, chunk: 1, chunks: 1, start, end, revision: 1 });
const NOW = "2026-11-30T14:00:00.000Z";

describe("movedKeys", () => {
  it("lists tasks whose upcoming block changed, not new, unchanged or past ones", () => {
    const before = [b("a", "2026-11-30T15:00:00.000Z", "2026-11-30T16:00:00.000Z"), b("c", "2026-11-30T17:00:00.000Z", "2026-11-30T18:00:00.000Z"), b("p", "2026-11-30T09:00:00.000Z", "2026-11-30T10:00:00.000Z")];
    const after = [b("a", "2026-12-01T15:00:00.000Z", "2026-12-01T16:00:00.000Z"), b("c", "2026-11-30T17:00:00.000Z", "2026-11-30T18:00:00.000Z"), b("n", "2026-11-30T19:00:00.000Z", "2026-11-30T20:00:00.000Z")];
    expect(movedKeys(before, after, NOW)).toEqual(["a"]);
  });
});
describe("movedText", () => {
  it("names up to two tasks, then counts", () => {
    expect(movedText(["Report"], "you asked")).toBe("Replanning moved Report: you asked");
    expect(movedText(["A", "B", "C"], "x")).toBe("Replanning moved 3 tasks: x");
  });
});
