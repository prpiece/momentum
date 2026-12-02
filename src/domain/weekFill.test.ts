import { describe, expect, it } from "vitest";
import { fillPreviewLine, fillSwitchNote, followsFill, planningHours, planningHoursLabel, sampleWeekLabel, vocab } from "./weekFill";

describe("vocab", () => {
  it("calls lists Courses only for people who study", () => {
    expect(vocab("studying").lists).toBe("Courses");
    expect(vocab("both").plan).toBe("Plan time");
    expect(vocab("studying").plan).toBe("Plan studying");
    expect(vocab("working").lists).toBe("Lists");
    expect(vocab("life").deadlines).toBe("Due soon");
    expect(vocab(null).lists).toBe("Lists");
  });
});

describe("planningHours", () => {
  it("matches the onboarding copy", () => {
    expect(planningHoursLabel(planningHours("studying"))).toBe("09:00–21:00, Mon–Sat");
    expect(planningHoursLabel(planningHours("working"))).toBe("09:00–17:00, Mon–Fri");
    expect(planningHoursLabel(planningHours("both"))).toBe("09:00–21:00, every day");
    expect(planningHoursLabel(planningHours("life"))).toBe("08:00–20:00, every day");
  });

  it("names days that don't run in a row", () => {
    const h = planningHours("working");
    h[3] = [];
    expect(planningHoursLabel(h)).toBe("09:00–17:00, Mon, Tue, Thu, Fri");
    expect(planningHoursLabel(Array.from({ length: 7 }, () => []))).toBe("No planning hours");
  });
});

describe("week fill switching", () => {
  it("says what changed, as the settings mock", () => {
    expect(fillSwitchNote("studying", "working", true)).toBe("Switched to Working. Courses are now called Lists, and planning runs 09:00–17:00, Monday to Friday. Your tasks didn't change.");
    expect(fillSwitchNote("working", "life", false)).toBe("Switched to Mostly life. Your planning hours stay as you set them. Your tasks didn't change.");
  });
  it("previews the answer and follows hours until edited", () => {
    expect(fillPreviewLine("studying")).toBe("Lists are called Courses, deadlines get study sessions, and planning runs 9:00–21:00, Monday to Saturday.");
    expect(followsFill(planningHours("working"), null)).toBe(true);
    expect(followsFill(planningHours("working"), "studying")).toBe(false);
    expect(sampleWeekLabel("working")).toBe("Add a work week");
  });
});
