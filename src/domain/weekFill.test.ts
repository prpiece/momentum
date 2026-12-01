import { describe, expect, it } from "vitest";
import { planningHours, planningHoursLabel, vocab } from "./weekFill";

describe("vocab", () => {
  it("calls lists Courses only for people who study", () => {
    expect(vocab("studying").lists).toBe("Courses");
    expect(vocab("both").plan).toBe("Plan studying");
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
