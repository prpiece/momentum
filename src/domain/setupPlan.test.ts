import { describe, expect, it } from "vitest";
import { STUDY_DEFAULTS } from "./study";
import { busyBlocks, parseWeekTasks, studyPreview, weekSummary } from "./setupPlan";

const now = new Date(2026, 10, 30, 9, 0); // Mon 30 Nov 2026

describe("parseWeekTasks", () => {
  it("reads time and day words, guesses 30 minutes otherwise", () => {
    const t = parseWeekTasks("Finish the launch deck 3h fri\nReview Sam's pull request 45m\n\nBook the dentist", now);
    expect(t.map((x) => [x.title, x.durationMin, x.guessed, x.deadline])).toEqual([
      ["Finish the launch deck", 180, false, "2026-12-04"],
      ["Review Sam's pull request", 45, false, null],
      ["Book the dentist", 30, true, null],
    ]);
    expect(weekSummary(t)?.line).toBe("3 tasks · about 4.3h");
    expect(weekSummary(t)?.note).toBe("1 has no time, so it gets 30 minutes. “Finish the launch deck” is due Friday.");
  });
  it("says nothing for an empty box", () => expect(weekSummary(parseWeekTasks("  \n", now))).toBeNull());
});

describe("studyPreview", () => {
  it("fits the sessions before the deadline, and none without one", () => {
    const p = studyPreview("exam", "2026-12-01", "2026-12-22", STUDY_DEFAULTS);
    expect(p.days.filter((d) => d.session)).toHaveLength(12);
    expect(studyPreview("exam", "2026-12-01", null, STUDY_DEFAULTS).days.some((d) => d.session)).toBe(false);
  });
});

describe("busyBlocks", () => {
  it("places a timed event by day and minute", () => {
    const e = { id: "e", title: "Lab", deletedAt: null, recurrence: null, schedule: { kind: "timed", start: new Date(2026, 11, 1, 13, 0).toISOString(), end: new Date(2026, 11, 1, 14, 30).toISOString() } } as never;
    expect(busyBlocks([e], new Date(2026, 10, 30), 6)).toEqual([{ day: 1, startMin: 780, endMin: 870, title: "Lab" }]);
  });
});
