import { describe, expect, it } from "vitest";
import { AUTO_PLAN_DEFAULTS, type PlanInput, type PlanItem } from "./autoPlan";
import { applyChoice, fitChoices } from "./fitChoices";

const TWO: { start: string; end: string }[] = [{ start: "09:00", end: "11:00" }];
const input = (items: PlanItem[]): PlanInput => ({
  now: "2026-11-30T08:00:00.000Z", // Monday
  zone: "UTC",
  settings: { ...AUTO_PLAN_DEFAULTS, bufferMin: 0, workingHours: [[], TWO, TWO, [], [], [], []] },
  items,
  busy: [],
  previous: [],
  groupCaps: {},
});
const item = (key: string, deadline: string): PlanItem => ({ key, minutes: 60, notBefore: null, deadline, priority: 0, after: [], group: null, splittable: true, order: 0 });
const mineOf = (n: number) => new Set(Array.from({ length: n }, (_, i) => `m${i + 1}`));

describe("fitChoices", () => {
  it("offers a normally-off day and two late evenings, each re-planned, and what fits now", () => {
    const mine = mineOf(6);
    const cs = fitChoices(input([...mine].map((k) => item(k, "2026-12-03"))), mine, "2026-12-03", {});
    expect(cs.map((c) => c.kind)).toEqual(["extraDay", "lateEvenings", "whatFits"]);
    const day = cs[0];
    expect(day.kind === "extraDay" && [day.day, day.fits, day.used]).toEqual(["2026-12-02", true, { start: "2026-12-02T09:00:00.000Z", end: "2026-12-02T11:00:00.000Z" }]);
    const eve = cs[1];
    expect(eve.kind === "lateEvenings" && [eve.days, eve.fits]).toEqual([["2026-11-30", "2026-12-01"], true]);
    expect(cs[2]).toMatchObject({ kind: "whatFits", placed: 4, total: 6 });
  });

  it("only opens the extra day's date, not every date of that weekday", () => {
    const mine = mineOf(8);
    const cs = fitChoices(input([...mine].map((k) => item(k, "2026-12-10"))), mine, "2026-12-10", {});
    const day = cs.find((c) => c.kind === "extraDay");
    const wed = day?.plan.blocks.filter((b) => b.start.slice(0, 10) === "2026-12-09") ?? [];
    expect(day?.kind === "extraDay" && day.day).toBe("2026-12-02");
    expect(wed).toEqual([]);
  });

  it("moves other exams' sessions later when they still fit, and hand-places the exam's", () => {
    const mine = mineOf(2);
    const cs = fitChoices(input([item("a1", "2026-11-30"), item("a2", "2026-11-30"), item("m1", "2026-11-30"), item("m2", "2026-11-30")]), mine, "2026-11-30", { a1: "2026-12-03", a2: "2026-12-03" });
    const move = cs.find((c) => c.kind === "moveOthers");
    expect(move?.kind === "moveOthers" && [move.moved, move.fits]).toEqual([["a1", "a2"], true]);
    const changes = applyChoice(move!, mine, "UTC");
    expect(changes.timed.map((t) => t.key).sort()).toEqual(["m1", "m2"]);
    expect(changes.deadlines).toEqual([{ key: "a1", date: "2026-12-01" }, { key: "a2", date: "2026-12-01" }]);
  });

  it("hand-places only the sessions in the extra time", () => {
    const mine = mineOf(6);
    const day = fitChoices(input([...mine].map((k) => item(k, "2026-12-03"))), mine, "2026-12-03", {})[0];
    const changes = applyChoice(day, mine, "UTC");
    expect(changes.timed.every((t) => t.start.startsWith("2026-12-02"))).toBe(true);
    expect(changes.timed).toHaveLength(2);
    expect(applyChoice(fitChoices(input([]), mine, "2026-12-03", {}).slice(-1)[0], mine, "UTC")).toEqual({ timed: [], deadlines: [] });
  });
});
