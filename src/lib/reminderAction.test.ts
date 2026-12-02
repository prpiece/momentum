import { describe, expect, it } from "vitest";
import { parseReminderAction } from "./reminderScheduler";

const dto = { key: "k", at: "2026-01-01T00:00:00.000Z", title: "t", body: "b", target: { kind: "task", id: "x", occurrenceKey: null } };
describe("parseReminderAction", () => {
  it("accepts valid actions", () => {
    expect(parseReminderAction({ dto, action: "done" })?.action).toBe("done");
    expect(parseReminderAction({ dto, action: "snooze", minutes: 10 })).toMatchObject({ minutes: 10 });
  });
  it("rejects malformed payloads", () => {
    for (const bad of [null, "x", {}, { dto, action: "nuke" }, { dto, action: "snooze" }, { dto, action: "snooze", minutes: -1 }, { dto: { ...dto, target: { kind: "task" } }, action: "done" }, { dto: { ...dto, target: { kind: "x", id: "1" } }, action: "open" }])
      expect(parseReminderAction(bad)).toBeNull();
  });
});
