import { describe, expect, it } from "vitest";
import { AgentError, agentTask, applyPlanned, eventPatch, parseRequest, reasonOf, resolveOne } from "./agentOps";
import { timed } from "./dates";
import type { CalendarEvent, Task } from "./types";

const base: Task = {
  id: "t1", title: "Call mom", description: "about Sunday", listId: "inbox", parentId: null, sectionId: null, status: "open", priority: 3,
  schedule: { kind: "day", date: "2026-10-30" }, deadline: "2026-11-02", durationMin: 15, waiting: null, assigneeId: null, actualMin: null, study: { kind: "none" }, generatedFrom: null, recurrence: null, recurrenceParentId: null,
  tags: ["g1", "gone"], checklist: [], reminders: [], sortOrder: 1, pinned: false, createdAt: "2026-10-25T10:00:00.000Z", updatedAt: "2026-10-25T10:00:00.000Z", completedAt: null, deletedAt: null,
};

describe("agentTask", () => {
  it("shows an agent plain words, tag names and no internals", () => {
    const lists = { inbox: { id: "inbox", name: "Inbox" } } as never;
    const tags = { g1: { id: "g1", name: "family", color: null } };
    expect(agentTask(base, base.schedule, { lists, tags, subtasks: 2 })).toEqual({
      id: "t1", title: "Call mom", notes: "about Sunday", list: "Inbox", status: "open", priority: "high", planned: "2026-10-30", start: null,
      deadline: "2026-11-02", durationMin: 15, tags: ["family"], subtasks: 2, parentId: null, repeats: null, isOccurrence: false, seriesId: null, assignee: null, archived: false,
    });
    expect(agentTask({ ...base, recurrence: { rule: "FREQ=WEEKLY", exdates: [], tz: null } }, base.schedule, { lists, tags, subtasks: 0 }).repeats).toBe("Every week");
  });
  it("reports someday and time blocks", () => {
    const ctx = { lists: {}, tags: {}, subtasks: 0 };
    expect(agentTask(base, { kind: "someday" }, ctx).planned).toBe("someday");
    const t = agentTask(base, timed(new Date(2026, 9, 30, 9, 30), 45), ctx);
    expect([t.planned, t.start, t.durationMin]).toEqual(["2026-10-30", "09:30", 45]);
  });
});

describe("parseRequest", () => {
  it("applies defaults and clamps the limit", () => {
    expect(parseRequest("list", undefined)).toEqual({ op: "list", view: "today", limit: 50, includeArchived: false });
    expect(parseRequest("list", { view: "Work", limit: 9999 })).toEqual({ op: "list", view: "Work", limit: 200, includeArchived: false });
  });
  it("refuses unknown fields and unknown operations", () => {
    expect(() => parseRequest("get", { id: "a", sql: "x" })).toThrow(/Unknown field: sql/);
    expect(() => parseRequest("purge", { id: "a" })).toThrow(AgentError);
    expect(() => parseRequest("add", { text: "x", status: "done" })).toThrow(/Unknown field/);
    expect(() => parseRequest("get", "nope")).toThrow(/object/);
  });
  it("requires an id and text", () => {
    expect(() => parseRequest("complete", {})).toThrow(/id is required/);
    expect(() => parseRequest("add", { text: "  " })).toThrow(/non-empty/);
    expect(parseRequest("add", { text: "call mom by fri 15m", list: " Work " })).toEqual({ op: "add", text: "call mom by fri 15m", list: "Work", parentId: null, fields: null });
  });
  it("validates a patch field by field", () => {
    const patch = parseRequest("update", { id: "a", title: " New ", priority: "High", date: "2026-11-01", deadline: "none", durationMin: 30, tags: ["#a", "b"], list: "Work" });
    expect(patch).toEqual({
      op: "update", id: "a", scope: "this",
      patch: { title: "New", priority: 3, planned: { kind: "day", date: "2026-11-01" }, deadline: null, durationMin: 30, tags: ["a", "b"], list: "Work" },
    });
    expect((parseRequest("update", { id: "a", date: "someday", durationMin: null }) as { patch: object }).patch).toEqual({ planned: { kind: "someday" }, durationMin: null });
  });
  it("rejects bad patch values and empty updates", () => {
    for (const bad of [{ date: "tomorrow" }, { date: "2026-02-30" }, { priority: "urgent" }, { priority: 7 }, { durationMin: 1.5 }, { durationMin: 5000 }, { deadline: "someday" }, { tags: ["two words"] }, { tags: "a" }, { status: "done" }, { completedAt: "x" }])
      expect(() => parseRequest("update", { id: "a", ...bad }), JSON.stringify(bad)).toThrow(AgentError);
    expect(() => parseRequest("update", { id: "a" })).toThrow(/Nothing to update/);
  });
});

describe("parseRequest hardening and new ops (AGENT-04/16/18)", () => {
  it("delete takes a scope, default this", () => {
    expect(parseRequest("delete", { id: "a" })).toEqual({ op: "delete", id: "a", withSubtasks: false, scope: "this" });
    expect(parseRequest("delete", { id: "a", scope: "all" })).toMatchObject({ scope: "all" });
    expect(() => parseRequest("delete", { id: "a", scope: "some" })).toThrow(/scope/);
  });
  it("lists lists and tags; search takes a status", () => {
    expect(parseRequest("lists", {})).toEqual({ op: "lists" });
    expect(parseRequest("tags", undefined)).toEqual({ op: "tags" });
    expect(parseRequest("search", { text: "x" })).toEqual({ op: "search", text: "x", limit: 50, status: "all", includeArchived: false });
    expect(parseRequest("search", { text: "x", status: "done" })).toMatchObject({ status: "done" });
    expect(() => parseRequest("search", { text: "x", status: "bogus" })).toThrow(/status/);
  });
  it("ids are case-insensitive", () => {
    expect(parseRequest("get", { id: "ABCD-1234" })).toEqual({ op: "get", id: "abcd-1234" });
  });
  it("caps and cleans text", () => {
    expect(() => parseRequest("add", { text: "x".repeat(2000) })).toThrow(/too long/);
    expect(() => parseRequest("update", { id: "a", title: "x".repeat(501) })).toThrow(/too long/);
    expect(() => parseRequest("update", { id: "a", description: "x".repeat(50001) })).toThrow(/too long/);
    expect((parseRequest("add", { text: "a\nb\u0000c" }) as { text: string }).text).toBe("a b c");
    expect((parseRequest("update", { id: "a", title: "a\nb" }) as { patch: { title: string } }).patch.title).toBe("a b");
  });
  it("refuses odd tags and list with parentId", () => {
    for (const t of ["x#y", "e​"]) expect(() => parseRequest("update", { id: "a", tags: [t] }), t).toThrow(/tags/);
    expect(() => parseRequest("add", { text: "x", list: "Work", parentId: "p" })).toThrow(/list or parentId/);
  });
});

describe("applyPlanned", () => {
  it("keeps a time block's wall-clock time and length when the day moves", () => {
    const s = applyPlanned(timed(new Date(2026, 9, 30, 9, 30), 45), { kind: "day", date: "2026-11-02" });
    expect(s.kind).toBe("timed");
    expect(s.kind === "timed" && new Date(s.start).getDate()).toBe(2);
  });
  it("plans an undated task for a day and clears or parks on request", () => {
    expect(applyPlanned({ kind: "none" }, { kind: "day", date: "2026-11-02" })).toEqual({ kind: "day", date: "2026-11-02" });
    expect(applyPlanned(base.schedule, { kind: "none" })).toEqual({ kind: "none" });
    expect(applyPlanned(base.schedule, { kind: "someday" })).toEqual({ kind: "someday" });
  });
});

describe("contradictory date and time", () => {
  it("refuses a time with date none or someday, but not with a day or no date", () => {
    expect(() => parseRequest("update", { id: "abcd", date: "none", time: "09:00" })).toThrow(/time needs a day/);
    expect(() => parseRequest("update", { id: "abcd", date: "someday", time: "09:00" })).toThrow(/time needs a day/);
    expect(() => parseRequest("update", { id: "abcd", date: "2026-11-02", time: "09:00" })).not.toThrow();
    expect(() => parseRequest("update", { id: "abcd", time: "09:00" })).not.toThrow();
  });
});

describe("reason (D371)", () => {
  it("writes take an optional short reason; reads refuse it", () => {
    expect(parseRequest("update", { id: "abcd", title: "x", reason: "typo" })).toMatchObject({ op: "update", patch: { title: "x" } });
    expect(reasonOf("delete", { id: "abcd", reason: "  done\nalready " })).toBe("done already");
    expect(reasonOf("update", { id: "abcd" })).toBeNull();
    expect(reasonOf("list", { reason: "x" })).toBeNull();
    expect(() => parseRequest("list", { reason: "x" })).toThrow(AgentError);
    expect(() => reasonOf("add", { text: "x", reason: 3 })).toThrow(AgentError);
    expect(reasonOf("add", { text: "x", reason: "y".repeat(500) })).toHaveLength(200);
  });
});

describe("managing lists, tags, habits and events", () => {
  it("parses each request, mapping colour names to the presets and refusing unknown fields", () => {
    expect(parseRequest("createList", { name: " Work ", color: "Ocean", folder: "School" })).toEqual({ op: "createList", name: "Work", color: "#2f6fed", folder: "School" });
    expect(parseRequest("updateList", { list: "Work", folder: "none", archived: true })).toEqual({ op: "updateList", list: "Work", folder: null, archived: true });
    expect(() => parseRequest("updateList", { list: "Work" })).toThrow(/Nothing to update/);
    expect(() => parseRequest("createList", { name: "x", color: "#fff" })).toThrow(/color must be one of/);
    expect(() => parseRequest("deleteList", { list: "x", extra: 1 })).toThrow(/Unknown field/);
    expect(parseRequest("updateTag", { tag: "#home", name: "house" })).toEqual({ op: "updateTag", tag: "home", name: "house" });
    expect(() => parseRequest("updateTag", { tag: "home", name: "two words" })).toThrow(/single word/);
  });
  it("habit goals and frequencies are the domain unions, and perWeek needs a goal to reach", () => {
    expect(parseRequest("createHabit", { name: "Read", goal: { kind: "count", target: 3, unit: "chapters", period: "week" }, frequency: { kind: "perWeek", count: 3 } })).toMatchObject({
      fields: { goal: { kind: "count", target: 3, unit: "chapters", period: "week" }, frequency: { kind: "perWeek", count: 3 } },
    });
    expect(parseRequest("createHabit", { name: "Walk", frequency: { kind: "weekdays", days: [3, 1, 3] } })).toMatchObject({ fields: { frequency: { kind: "weekdays", days: [1, 3] } } });
    expect(() => parseRequest("createHabit", { name: "Smoke", goal: { kind: "quit" }, frequency: { kind: "perWeek", count: 2 } })).toThrow(/can't be perWeek/);
    expect(() => parseRequest("createHabit", { name: "x", goal: { kind: "count" } })).toThrow(/goal must be/);
    expect(() => parseRequest("createHabit", { name: "x", frequency: { kind: "weekdays", days: [7] } })).toThrow(/frequency must be/);
    expect(parseRequest("updateHabit", { habit: "Read", archived: true })).toMatchObject({ op: "updateHabit", archived: true, fields: {} });
  });
  it("events: all-day by default, a time block with a time; the patch keeps what isn't named", () => {
    expect(eventPatch(null, parseEventArgs({ title: "Trip", date: "2026-12-10", days: 3 }))).toMatchObject({ schedule: { kind: "day", date: "2026-12-10" }, spanDays: 3 });
    const block = eventPatch(null, parseEventArgs({ title: "Dentist", date: "2026-12-10", time: "09:30", durationMin: 45 }));
    expect(block.schedule).toEqual(timed(new Date(2026, 11, 10, 9, 30), 45));
    const e = { schedule: block.schedule, spanDays: 1 } as CalendarEvent;
    expect(eventPatch(e, { date: "2026-12-11" }).schedule).toEqual(timed(new Date(2026, 11, 11, 9, 30), 45));
    expect(eventPatch(e, { time: null }).schedule).toEqual({ kind: "day", date: "2026-12-10" });
    expect(() => parseRequest("createEvent", { title: "x", date: "2026-12-10", durationMin: 30 })).toThrow(/needs a time/);
    expect(() => parseRequest("createEvent", { title: "x", date: "2026-12-10", time: "09:00", days: 2 })).toThrow(/all-day/);
    expect(() => parseRequest("createEvent", { title: "x" })).toThrow(/title and date/);
    expect(() => parseRequest("updateEvent", { id: "abc" })).toThrow(/Nothing to update/);
  });
  it("resolves an id, a prefix or a name, and says when it is ambiguous", () => {
    const items = [{ id: "aaaa1111", name: "Work" }, { id: "bbbb2222", name: "Work Home" }, { id: "aaaa3333", name: "Gym" }];
    const pick = (ref: string) => resolveOne(items, ref, "list", (i) => i.name).id;
    expect(pick("work")).toBe("aaaa1111");
    expect(pick("bbbb")).toBe("bbbb2222");
    expect(() => pick("aaaa")).toThrow(/Several lists/);
    expect(() => pick("Nope")).toThrow(/No list “Nope”. Lists: Work, Work Home, Gym/);
  });
});
const parseEventArgs = (a: Record<string, unknown>) => (parseRequest("createEvent", a) as Extract<ReturnType<typeof parseRequest>, { op: "createEvent" }>).fields;
