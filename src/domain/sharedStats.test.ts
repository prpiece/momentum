import { describe, expect, it } from "vitest";
import { atLocalTime } from "./dates";
import { parseFriendProgress, pickShared, progressSnapshot, statGroups } from "./sharedStats";
import type { Task } from "./types";

const task = (id: string, p: Partial<Task> = {}): Task =>
  ({
    id, title: id, description: "", listId: "inbox", parentId: null, sectionId: null, status: "open", priority: 0, schedule: { kind: "none" },
    recurrence: null, deadline: null, durationMin: null, waiting: null, assigneeId: null, actualMin: null, study: { kind: "none" }, generatedFrom: null,
    recurrenceParentId: null, tags: [], checklist: [], reminders: [], sortOrder: 0, pinned: false, createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z", completedAt: null, deletedAt: null, ...p,
  }) satisfies Task;
const doneAt = (id: string, day: string) => task(id, { status: "done", completedAt: atLocalTime(day, "12:00").toISOString() });

describe("shared progress (D402)", () => {
  it("counts this week only, and focus in whole minutes", () => {
    // Week starts Monday 2026-11-30; today is Wednesday.
    const tasks = Object.fromEntries([doneAt("a", "2026-11-29"), doneAt("b", "2026-11-30"), doneAt("c", "2026-12-02")].map((t) => [t.id, t]));
    const sessions = [{ startAt: atLocalTime("2026-12-01", "10:00").toISOString(), seconds: 25 * 60 + 40 }];
    const p = progressSnapshot(tasks, sessions, [], "2026-12-02", 1);
    expect(p.tasks).toEqual({ week: 2 });
    expect(p.focus).toEqual({ weekMin: 26 });
    expect(p.streak).toEqual({ current: 0, best: 0 });
  });

  it("keeps only the chosen groups", () => {
    const p = { tasks: { week: 3 }, focus: { weekMin: 50 }, streak: { current: 2, best: 4 } };
    expect(pickShared(p, ["focus"])).toEqual({ focus: { weekMin: 50 } });
    expect(pickShared(p, [])).toEqual({});
  });

  it("reads a friend's progress at the boundary, dropping groups they don't share and bad values", () => {
    expect(statGroups(["streak", "nope", "tasks"])).toEqual(["tasks", "streak"]);
    expect(parseFriendProgress(null)).toBeNull();
    expect(parseFriendProgress({ groups: ["tasks", "focus"], data: { tasks: { week: 4 }, focus: { weekMin: -1 }, streak: { current: 9, best: 9 } }, updatedAt: "2026-12-04T10:00:00Z" })).toEqual({
      groups: ["tasks", "focus"],
      data: { tasks: { week: 4 } },
      updatedAt: "2026-12-04T10:00:00Z",
    });
  });
});
