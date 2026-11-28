import { describe, expect, it } from "vitest";
import { AUTO_REPLAN_LIMIT, canAutoRebuild, countRebuild, planInputsChanged } from "./replanLimit";
import type { Task } from "./types";

const t = (p: Partial<Task> = {}) => ({ id: "a", title: "x", durationMin: 60, deadline: null, status: "open", schedule: { kind: "none" }, deletedAt: null, waiting: null, ...p }) as unknown as Task;

describe("rebuild limit", () => {
  it("allows six automatic rebuilds a day, then none until the next day", () => {
    let c = null as ReturnType<typeof countRebuild> | null;
    for (let i = 0; i < AUTO_REPLAN_LIMIT; i++) {
      expect(canAutoRebuild(c, "2026-11-30")).toBe(true);
      c = countRebuild(c, "2026-11-30");
    }
    expect(canAutoRebuild(c, "2026-11-30")).toBe(false);
    expect(canAutoRebuild(c, "2026-12-01")).toBe(true);
    expect(countRebuild(c, "2026-12-01")).toEqual({ day: "2026-12-01", count: 1 });
  });
});

describe("planInputsChanged", () => {
  it("fires on duration, deadline, status, planned date and removal; not on a title edit", () => {
    const a = { a: t() };
    expect(planInputsChanged(a, { a: t({ title: "y" }) })).toBe(false);
    expect(planInputsChanged(a, { a: t({ durationMin: 90 }) })).toBe(true);
    expect(planInputsChanged(a, { a: t({ deadline: "2026-12-01" }) })).toBe(true);
    expect(planInputsChanged(a, { a: t({ status: "done" }) })).toBe(true);
    expect(planInputsChanged(a, { a: t({ schedule: { kind: "day", date: "2026-12-01" } }) })).toBe(true);
    expect(planInputsChanged(a, {})).toBe(true);
  });
  it("a new task counts only with a Duration", () => {
    expect(planInputsChanged({}, { a: t({ durationMin: null }) })).toBe(false);
    expect(planInputsChanged({}, { a: t() })).toBe(true);
  });
});
