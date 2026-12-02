import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { todayLocal } from "../domain/dates";
import { MAX_SUBTASK_DEPTH } from "../domain/types";
import { addEvent, addList, addTask, replaceAll, setEditGuard, updateList, useData } from "../stores/data";
import { replaceHabits, setCheckin, useHabits } from "../stores/habits";
import { usePlan } from "../stores/plan";
import { normaliseScopes, type AgentGrant, type AgentScope } from "../domain/agentPermissions";
import { answerAgentRequest, runAgentRequest } from "./agentApi";
import { addLocalAgent, answerLocal, revokeLocalAgent, updateLocalAgent, useAgentAccess } from "../stores/agentAccess";
import { APPROVAL_MS } from "../domain/agentApprovals";
import { fetchAttachment, readAttachment } from "./appFiles";

vi.mock("./appFiles", async (orig) => ({ ...(await orig<typeof import("./appFiles")>()), readAttachment: vi.fn(async () => null), fetchAttachment: vi.fn(async () => false) }));

// Repos are no-ops outside Tauri, so this runs the agent ops against the real stores.
beforeEach(() => {
  replaceAll({ tasks: [], events: [], lists: [], folders: [], sections: [], tags: [] });
  replaceHabits({ habits: [], groups: [], checkins: [] });
});
/** Approvals off unless a test says so: these tests are about the ops themselves. */
const run = (op: string, args: unknown, grant?: AgentGrant, approvals = false) => runAgentRequest(op, args, grant, approvals);
const live = () => Object.values(useData.getState().tasks).filter((t) => !t.deletedAt);
type Res = { task: { id: string; title: string; tags: string[]; planned: string | null }; subtasks: { id: string }[] };
const call = (op: string, args: unknown) => run(op, args) as Res;
/** `get` answers asynchronously: it reads the note images. */
const got = (id: string | undefined) => run("get", { id }) as Promise<Res & { attachments: Att[] }>;
type Att = { name: string; mimeType?: string; data?: string; skipped?: string };

describe("add", () => {
  it("lists the tags it just created", () => {
    expect(call("add", { text: "call mom #family" }).task.tags).toEqual(["family"]);
  });
  it("refuses a subtask past MAX_SUBTASK_DEPTH", () => {
    let id = call("add", { text: "level 1" }).task.id;
    for (let i = 2; i <= MAX_SUBTASK_DEPTH; i++) id = call("add", { text: `level ${i}`, parentId: id }).task.id;
    expect(() => run("add", { text: "too deep", parentId: id })).toThrow(/levels deep/);
  });
});

describe("complete", () => {
  it("returns the finished occurrence when it was the last one", () => {
    const t = addTask({ title: "Once more", schedule: { kind: "day", date: "2026-10-25" }, recurrence: { rule: "FREQ=DAILY;COUNT=1", exdates: [], tz: null } });
    const r = call("complete", { id: t.id });
    expect(r.task).toMatchObject({ title: "Once more", status: "done" });
  });
  it("scope this (default) completes only the current occurrence", () => {
    const s = addTask({ title: "Stretch", schedule: { kind: "day", date: "2026-10-25" }, recurrence: { rule: "FREQ=DAILY", exdates: [], tz: null } });
    call("complete", { id: s.id });
    expect(useData.getState().tasks[s.id].status).toBe("open");
    expect(useData.getState().tasks[s.id].recurrence?.exdates).toEqual(["2026-10-25"]);
  });
  it("scope all ends the series, so no more occurrences come (AGENT-17)", () => {
    const s = addTask({ title: "Stretch", schedule: { kind: "day", date: "2026-10-25" }, recurrence: { rule: "FREQ=DAILY", exdates: [], tz: null } });
    const r = call("complete", { id: s.id, scope: "all" });
    expect(r.task).toMatchObject({ title: "Stretch", status: "done" });
    expect(useData.getState().tasks[s.id].status).toBe("done");
    expect(live().filter((t) => t.status === "open")).toHaveLength(0);
  });
  it("scope following behaves like all", () => {
    const s = addTask({ title: "Stretch", schedule: { kind: "day", date: "2026-10-25" }, recurrence: { rule: "FREQ=DAILY", exdates: [], tz: null } });
    call("complete", { id: s.id, scope: "following" });
    expect(useData.getState().tasks[s.id].status).toBe("done");
  });
});

describe("update on a recurring task", () => {
  const series = () => addTask({ title: "Gym", schedule: { kind: "day", date: "2026-10-25" }, recurrence: { rule: "FREQ=DAILY", exdates: [], tz: null } });
  it("changes only this occurrence by default", () => {
    const s = series();
    const r = call("update", { id: s.id, title: "Gym (light)" });
    expect(r.task.id).not.toBe(s.id);
    expect(useData.getState().tasks[s.id].title).toBe("Gym");
  });
  it("keeps the current occurrence's date when only the duration changes (AGENT-02)", () => {
    const timedSeries = () => {
      const t = addTask({ title: "Run", schedule: { kind: "timed", start: "2026-10-01T13:00:00.000Z", end: "2026-10-01T14:00:00.000Z" }, recurrence: { rule: "FREQ=DAILY", exdates: ["2026-10-01T09:00", "2026-10-02T09:00"], tz: null } });
      return t;
    };
    const startOf = (id: string) => {
      const s = useData.getState().tasks[id].schedule;
      return s.kind === "timed" ? [s.start, s.end] : [];
    };
    const one = timedSeries();
    const r = call("update", { id: one.id, durationMin: 30 });
    expect(startOf(r.task.id)).toEqual(["2026-10-03T13:00:00.000Z", "2026-10-03T13:30:00.000Z"]);
    const all = timedSeries();
    call("update", { id: all.id, durationMin: 30, scope: "all" });
    expect(startOf(all.id)).toEqual(["2026-10-01T13:00:00.000Z", "2026-10-01T13:30:00.000Z"]);
  });
  it("changes the whole series with scope all", () => {
    const s = series();
    call("update", { id: s.id, title: "Swim", scope: "all" });
    expect(useData.getState().tasks[s.id].title).toBe("Swim");
    expect(live()).toHaveLength(1);
  });
});

describe("tags on update", () => {
  it("resolves work and Work to one tag", () => {
    const t = addTask({ title: "x" });
    call("update", { id: t.id, tags: ["work", "Work"] });
    expect(useData.getState().tasks[t.id].tags).toHaveLength(1);
  });
});

describe("delete, restore, trash", () => {
  it("deletes by full id, returns the task, and restores it", () => {
    const t = addTask({ title: "Old" });
    const d = run("delete", { id: t.id }) as { deleted: { id: string; title: string } };
    expect(d.deleted).toMatchObject({ id: t.id, title: "Old" });
    expect(live()).toHaveLength(0);
    expect((run("trash", {}) as { total: number }).total).toBe(1);
    expect(call("restore", { id: t.id.slice(0, 6) }).task.title).toBe("Old");
    expect(live()).toHaveLength(1);
  });
  it("refuses a prefix, and a task with subtasks unless withSubtasks", () => {
    const p = addTask({ title: "Parent" });
    addTask({ title: "Kid", parentId: p.id });
    expect(() => run("delete", { id: p.id.slice(0, 6) })).toThrow(/full id/);
    expect(() => run("delete", { id: p.id })).toThrow(/withSubtasks/);
    expect(live()).toHaveLength(2);
    const d = run("delete", { id: p.id, withSubtasks: true }) as { subtasks: { title: string }[] };
    expect(d.subtasks.map((s) => s.title)).toEqual(["Kid"]);
    expect(live()).toHaveLength(0);
    call("restore", { id: p.id });
    expect(live()).toHaveLength(2);
  });
  it("has no bulk delete", () => {
    expect(() => run("delete", { ids: ["a", "b"] })).toThrow(/Unknown field/);
  });
});

describe("find explains a miss (AGENT-01/03)", () => {
  it("says a trashed task is in the Trash", () => {
    const t = addTask({ title: "Gone" });
    run("delete", { id: t.id });
    expect(() => run("get", { id: t.id })).toThrow(/in the Trash.*restore_task/);
    expect(() => run("get", { id: t.id.slice(0, 6) })).toThrow(/in the Trash/);
  });
  it("says an exhausted series has no occurrences left", () => {
    const t = addTask({ title: "Spent", schedule: { kind: "day", date: "2026-10-25" }, recurrence: { rule: "FREQ=DAILY;COUNT=1", exdates: ["2026-10-25"], tz: null } });
    expect(() => run("get", { id: t.id })).toThrow(/no occurrences left/);
  });
  it("says so when nothing matches", () => {
    expect(() => run("get", { id: "deadbeef" })).toThrow(/No task with id deadbeef/);
  });
});

describe("delete on a recurring task (AGENT-04)", () => {
  const series = () => addTask({ title: "Tuesdays", schedule: { kind: "day", date: "2026-10-25" }, recurrence: { rule: "FREQ=DAILY", exdates: [], tz: null } });
  it("removes only the current occurrence by default, the series with scope all", async () => {
    const s = series();
    const d = run("delete", { id: s.id }) as { deleted: { planned: string; repeats: string } };
    expect(d.deleted.planned).toBe("2026-10-25");
    expect(useData.getState().tasks[s.id].deletedAt).toBeNull();
    expect((await got(s.id)).task.planned).toBe("2026-10-26");
    run("delete", { id: s.id, scope: "all" });
    expect(useData.getState().tasks[s.id].deletedAt).not.toBeNull();
  });
});

describe("lookups (AGENT-18)", () => {
  it("lists lists and tags, and search can filter by status", () => {
    addTask({ title: "a #x" });
    call("add", { text: "b #family" });
    const tags = (run("tags", {}) as { tags: { name: string }[] }).tags.map((t) => t.name);
    expect(tags).toContain("family");
    expect((run("lists", {}) as { lists: { name: string }[] }).lists.map((l) => l.name)).toContain("Inbox");
    const t = call("add", { text: "finish report" });
    call("complete", { id: t.task.id });
    expect((run("search", { text: "report", status: "open" }) as { total: number }).total).toBe(0);
    expect((run("search", { text: "report", status: "done" }) as { total: number }).total).toBe(1);
  });
});

describe("habits", () => {
  it("reports a weekly goal's week total, not just today", () => {
    const today = todayLocal();
    replaceHabits({
      habits: [{ id: "h1", name: "Run", icon: "", color: "", goal: { kind: "count", target: 3, unit: "runs", period: "week" }, frequency: { kind: "daily" }, reminders: [], groupId: null, sortOrder: 0, archived: false, startDate: "2020-01-01", createdAt: "2020-01-01T00:00:00.000Z" }],
      groups: [],
      checkins: [],
    });
    setCheckin("h1", today, { value: 2 });
    const h = (run("habits", {}) as { habits: { value: number; period: string }[] }).habits[0];
    expect(h).toMatchObject({ value: 2, period: "week" });
  });
});

describe("recurrence info, archived lists, structured add (AGENT-15/17/19)", () => {
  it("says whether a task is an occurrence and of which series", async () => {
    const t = addTask({ title: "Weekly", schedule: { kind: "day", date: "2026-10-25" }, recurrence: { rule: "FREQ=WEEKLY;COUNT=5", exdates: [], tz: null } });
    expect((await got(t.id)).task).toMatchObject({ isOccurrence: true, seriesId: t.id });
    const plain = call("add", { text: "plain" }).task;
    expect(plain).toMatchObject({ isOccurrence: false, seriesId: null, archived: false });
    run("complete", { id: t.id });
    const done = Object.values(useData.getState().tasks).find((x) => x.recurrenceParentId === t.id);
    expect((await got(done?.id)).task).toMatchObject({ isOccurrence: true, seriesId: t.id });
  });
  it("adds with structured fields and a time block, and updates the time and pin", () => {
    const r = call("add", { text: "dentist", date: "2026-12-01", time: "14:30", durationMin: 45, priority: "high", tags: ["health"], deadline: "2026-12-02" });
    expect(r.task).toMatchObject({ planned: "2026-12-01", start: "14:30", durationMin: 45, priority: "high", tags: ["health"], deadline: "2026-12-02" });
    const u = call("update", { id: r.task.id, time: "09:00", pinned: true });
    expect(u.task).toMatchObject({ start: "09:00", durationMin: 45, planned: "2026-12-01" });
    expect(Object.values(useData.getState().tasks).find((x) => x.id === r.task.id)?.pinned).toBe(true);
  });
  it("updates repeat, reminders and checklist, and refuses what doesn't fit", () => {
    const t = call("add", { text: "water plants", date: "2026-12-01" }).task;
    const get = () => useData.getState().tasks[t.id];
    expect(() => run("update", { id: t.id, repeat: "FREQ=NOPE" })).toThrow(/RRULE/);
    expect(() => run("update", { id: t.id, reminders: [{ minutes: 10 }] })).toThrow(/time block/);
    run("update", { id: t.id, repeat: "FREQ=WEEKLY;BYDAY=MO", reminders: [{ daysBefore: 1, time: "09:00" }], checklist: ["fill can", "water"] });
    expect(get().recurrence).toEqual({ rule: "FREQ=WEEKLY;BYDAY=MO", exdates: [], tz: null });
    expect(get().reminders).toEqual([{ kind: "dayOf", daysBefore: 1, time: "09:00" }]);
    expect(get().checklist.map((i) => i.title)).toEqual(["fill can", "water"]);
    expect(() => run("update", { id: t.id, repeat: "none" })).toThrow(/scope/);
    run("update", { id: t.id, repeat: "none", scope: "all", checklist: [] });
    expect(get().recurrence).toBeNull();
    expect(get().checklist).toEqual([]);
    const u = call("add", { text: "undated" }).task;
    expect(() => run("update", { id: u.id, repeat: "FREQ=DAILY" })).toThrow(/planned day/);
  });
  it("moves a task under a parent with the loop and depth checks", () => {
    const a = call("add", { text: "A" }).task;
    const b = call("add", { text: "B", parentId: a.id }).task;
    const c = call("add", { text: "C" }).task;
    expect(() => run("update", { id: a.id, parentId: b.id })).toThrow(/loop/);
    run("update", { id: c.id, parentId: a.id });
    expect(useData.getState().tasks[c.id].parentId).toBe(a.id);
    run("update", { id: c.id, parentId: "none" });
    expect(useData.getState().tasks[c.id].parentId).toBeNull();
    let id = call("add", { text: "level 1" }).task.id;
    for (let i = 2; i <= MAX_SUBTASK_DEPTH; i++) id = call("add", { text: `level ${i}`, parentId: id }).task.id;
    expect(() => run("update", { id: c.id, parentId: id })).toThrow(/deeper/);
    expect(useData.getState().tasks[c.id].parentId).toBeNull();
  });
  it("hides tasks of archived lists from list and search unless asked", () => {
    const l = addList("Old");
    const t = call("add", { text: "old thing", list: "Old" }).task;
    expect((run("search", { text: "old thing" }) as { total: number }).total).toBe(1);
    updateList(l.id, { archived: true });
    expect((run("search", { text: "old thing" }) as { total: number }).total).toBe(0);
    expect((run("list", { view: "Old" }) as { total: number }).total).toBe(0);
    const all = run("search", { text: "old thing", includeArchived: true }) as { tasks: { id: string; archived: boolean }[] };
    expect(all.tasks[0]).toMatchObject({ id: t.id, archived: true });
    expect((run("list", { view: "Old", includeArchived: true }) as { total: number }).total).toBe(1);
  });
});

describe("habit check-ins, events, focus, revision (AGENT-20/21)", () => {
  const habit = (id: string, goal: unknown) => ({ id, name: id === "h1" ? "Read" : "Water", icon: "", color: "", goal, frequency: { kind: "daily" }, reminders: [], groupId: null, sortOrder: 0, archived: false, startDate: "2020-01-01", createdAt: "2020-01-01T00:00:00.000Z" }) as never;
  it("checks in, counts and undoes", () => {
    replaceHabits({ habits: [habit("h1", { kind: "once" }), habit("h2", { kind: "count", target: 3, unit: "glasses", period: "day" })], groups: [], checkins: [] });
    expect(run("checkin", { habit: "read" })).toMatchObject({ checkin: 1, habit: { done: true } });
    expect(run("checkin", { habit: "Read", delta: -1 })).toMatchObject({ checkin: 0, habit: { done: false } });
    run("checkin", { habit: "water", delta: 2 });
    expect(run("checkin", { habit: "water" })).toMatchObject({ checkin: 3, habit: { done: true } });
    expect(run("checkin", { habit: "water", value: 0 })).toMatchObject({ checkin: 0 });
    expect(() => run("checkin", { habit: "nope" })).toThrow(/No habit/);
    expect(() => run("checkin", { habit: "read", date: "2999-01-01" })).toThrow(/future/);
  });
  it("lists calendar events and reports an idle timer", () => {
    replaceAll({ tasks: [], events: [{ id: "e1", title: "Standup", notes: "", schedule: { kind: "day", date: "2026-12-03" }, spanDays: 1, color: null, recurrence: null, recurrenceParentId: null, source: "local", subscriptionId: null, countdown: null, pinned: false, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", deletedAt: null } as never], lists: [], folders: [], sections: [], tags: [] });
    expect(run("events", { from: "2026-12-01", to: "2026-12-07" })).toMatchObject({ total: 1, events: [{ title: "Standup", date: "2026-12-03", allDay: true }] });
    expect(run("events", { from: "2026-12-04", to: "2026-12-07" })).toMatchObject({ total: 0 });
    expect(run("focus", {})).toMatchObject({ status: "idle" });
  });
  it("counts changes so a client can see the data moved", async () => {
    const { agentRevision } = await import("./agentApi");
    const before = agentRevision();
    call("add", { text: "x" });
    expect(agentRevision()).toBeGreaterThan(before);
  });
});

describe("view-only lists", () => {
  const MSG = /shared with you as view-only/;
  afterEach(() => setEditGuard(() => true));
  function setup() {
    const ro = addList("Shared");
    const rw = addList("Mine");
    const inRo = addTask({ title: "Theirs", listId: ro.id });
    const inRw = addTask({ title: "Mine", listId: rw.id });
    setEditGuard((id) => id !== ro.id);
    return { ro, rw, inRo, inRw, snap: () => JSON.stringify(useData.getState().tasks) };
  }
  it("refuses update, complete, reopen, delete and subtask-add on a view-only task, changing nothing", () => {
    const { inRo, snap } = setup();
    const before = snap();
    for (const [op, args] of [["update", { id: inRo.id, title: "x" }], ["complete", { id: inRo.id }], ["reopen", { id: inRo.id }], ["delete", { id: inRo.id }], ["add", { text: "sub", parentId: inRo.id }]] as const)
      expect(() => run(op, args), op).toThrow(MSG);
    expect(snap()).toBe(before);
  });
  it("refuses add into, and moves into or out of, a view-only list", () => {
    const { inRw, inRo, snap } = setup();
    const before = snap();
    expect(() => run("add", { text: "new", list: "Shared" })).toThrow(MSG);
    expect(() => run("update", { id: inRw.id, list: "Shared" })).toThrow(MSG);
    expect(() => run("update", { id: inRo.id, list: "Mine" })).toThrow(MSG);
    expect(snap()).toBe(before);
  });
  it("refuses an add whose ~List token (or default) lands in a view-only list, but not an editable one", () => {
    const { snap } = setup();
    const before = snap();
    expect(() => run("add", { text: "~Shared sneaky" })).toThrow(MSG);
    expect(snap()).toBe(before);
    expect(call("add", { text: "~Mine fine" }).task.title).toBe("fine");
  });
  it("refuses restore of a trashed task from a view-only list", () => {
    const ro = addList("Shared");
    const t = addTask({ title: "Gone", listId: ro.id });
    run("delete", { id: t.id });
    setEditGuard((id) => id !== ro.id);
    expect(() => run("restore", { id: t.id })).toThrow(MSG);
    expect(useData.getState().tasks[t.id].deletedAt).not.toBeNull();
  });
  it("still works on editable lists", () => {
    const { inRw } = setup();
    expect(call("update", { id: inRw.id, title: "Renamed" }).task.title).toBe("Renamed");
    expect(call("add", { text: "new", list: "Mine" }).task.title).toBe("new");
  });
});

describe("agent:request nonce", () => {
  const req = { id: "r1", op: "add", args: { text: "spoofed" } };
  it("ignores a request with a missing or wrong nonce, and runs one with the right nonce", async () => {
    expect(await answerAgentRequest(req, "secret")).toBeNull();
    expect(await answerAgentRequest({ ...req, nonce: "guess" }, "secret")).toBeNull();
    expect(await answerAgentRequest({ ...req, nonce: "secret" }, null)).toBeNull();
    expect(await answerAgentRequest({ ...req, nonce: "" }, "")).toBeNull();
    expect(live()).toHaveLength(0);
    const out = await answerAgentRequest({ ...req, nonce: "secret" }, "secret");
    expect(JSON.parse(out ?? "{}").ok).toBe(true);
    // Tasks are labelled with who wrote them, as on the hosted server (D372). No log in tests: created now, so "outside".
    expect(JSON.parse(out ?? "{}").data.task.origin).toMatch(/^(you|outside)$/);
    expect(live()).toHaveLength(1);
  });
});

describe("spent repeat rules and event ranges", () => {
  it("refuses an expired repeat rule up front and leaves the task as it was", async () => {
    const t = addTask({ title: "Plain", schedule: { kind: "day", date: "2026-10-25" } });
    const before = JSON.stringify(useData.getState().tasks);
    for (const repeat of ["FREQ=DAILY;UNTIL=20200101", "FREQ=DAILY;COUNT=0"]) expect(() => run("update", { id: t.id, repeat }), repeat).toThrow(/no occurrence/);
    expect(JSON.stringify(useData.getState().tasks)).toBe(before);
    expect((await got(t.id)).task.title).toBe("Plain");
    expect(() => run("update", { id: t.id, repeat: "FREQ=DAILY" })).not.toThrow();
  });
  it("rejects events with only a `to` before today", () => {
    expect(() => run("events", { to: "2000-01-01" })).toThrow(/to is before from/);
  });
});

describe("get returns the note images (D363)", () => {
  const read = vi.mocked(readAttachment);
  const fetchIt = vi.mocked(fetchAttachment);
  const MB = 1024 * 1024;
  /** Files on this device, by name: their size in bytes. */
  let disk: Record<string, number>;
  beforeEach(() => {
    disk = {};
    read.mockReset().mockImplementation(async (name) => (name in disk ? new Blob([new Uint8Array(disk[name])]) : null));
    fetchIt.mockReset().mockResolvedValue(false);
  });
  afterEach(() => vi.useRealTimers());
  const img = (n: string) => `![](attachment:${n})`;

  it("returns each image as base64 in note order, subtask images after the task's", async () => {
    disk = { "b.png": 3, "a.jpg": 3, "c.webp": 3 };
    const p = addTask({ title: "Feedback", description: `look ${img("b.png")}\nand ${img("a.jpg")} ${img("b.png")}` });
    addTask({ title: "Kid", parentId: p.id, description: img("c.webp") });
    const r = await got(p.id);
    expect(r.attachments).toEqual([
      { name: "b.png", mimeType: "image/png", data: "AAAA" },
      { name: "a.jpg", mimeType: "image/jpeg", data: "AAAA" },
      { name: "c.webp", mimeType: "image/webp", data: "AAAA" },
    ]);
    expect(r.task).toMatchObject({ title: "Feedback" });
  });
  it("never reads a name that isn't the attachment shape, and marks other files unsupported", async () => {
    const t = addTask({ title: "x", description: `${img("../../secret.png")} ${img("C:\\a.png")} ${img(`${"a".repeat(65)}.png`)} ${img("doc.pdf")}` });
    expect((await got(t.id)).attachments).toEqual([{ name: "doc.pdf", skipped: "unsupported" }]);
    expect(read).not.toHaveBeenCalled();
  });
  it("downloads an image this device doesn't have yet, and says when it can't", async () => {
    fetchIt.mockImplementation(async (name) => {
      if (name !== "synced.png") return false;
      disk[name] = 6;
      return true;
    });
    const t = addTask({ title: "x", description: `${img("synced.png")} ${img("gone.png")}` });
    expect((await got(t.id)).attachments).toEqual([{ name: "synced.png", mimeType: "image/png", data: "AAAAAAAA" }, { name: "gone.png", skipped: "missing" }]);
    expect(fetchIt.mock.calls.map((c) => c[0])).toEqual(["synced.png", "gone.png"]);
  });
  it("gives up on downloads after the time budget, so the reply beats the bridge's 10 s timeout", async () => {
    vi.useFakeTimers();
    fetchIt.mockReturnValue(new Promise(() => {}));
    disk = { "here.png": 3 };
    const t = addTask({ title: "x", description: `${img("slow.png")} ${img("slower.png")} ${img("here.png")}` });
    const pending = got(t.id);
    await vi.advanceTimersByTimeAsync(6000);
    expect((await pending).attachments).toEqual([{ name: "slow.png", skipped: "offline" }, { name: "slower.png", skipped: "offline" }, { name: "here.png", mimeType: "image/png", data: "AAAA" }]);
    expect(fetchIt).toHaveBeenCalledTimes(1); // one budget for the whole reply, not one per image
  });
  it("caps at 4 images, 5 MB each and 8 MB in all (base64), reporting what it left out", async () => {
    disk = { "big.png": 4 * MB, "a.png": 3 * MB, "b.png": 3 * MB, "c.png": 1, "d.png": 1, "e.png": 1, "f.png": 1 };
    const t = addTask({ title: "x", description: Object.keys(disk).map(img).join(" ") });
    const r = (await got(t.id)).attachments.map((a) => [a.name, a.skipped ?? "ok"]);
    // 4 MB is over 5 MB once encoded; a and b are 4 MB each encoded, so c no longer fits the 8 MB total.
    expect(r).toEqual([["big.png", "too_large"], ["a.png", "ok"], ["b.png", "ok"], ["c.png", "over_limit"], ["d.png", "over_limit"], ["e.png", "over_limit"], ["f.png", "over_limit"]]);
    disk = { "1.png": 1, "2.png": 1, "3.png": 1, "4.png": 1, "5.png": 1 };
    read.mockClear();
    const u = addTask({ title: "y", description: Object.keys(disk).map(img).join(" ") });
    expect((await got(u.id)).attachments.map((a) => a.skipped ?? "ok")).toEqual(["ok", "ok", "ok", "ok", "over_limit"]);
    expect(read).not.toHaveBeenCalledWith("5.png"); // past the count cap nothing more is read
  });
  it("gives attachments: [] when the note has no images, and only get adds them", async () => {
    const t = addTask({ title: "plain", description: "no pictures" });
    expect((await got(t.id)).attachments).toEqual([]);
    expect(call("update", { id: t.id, title: "still plain" })).not.toHaveProperty("attachments");
  });
});

describe("auto-plan reads (D369)", () => {
  it("lists the current plan's blocks in a date range, and what doesn't fit", () => {
    const t = addTask({ title: "Essay", durationMin: 90 });
    const r = addTask({ title: "Gym", schedule: { kind: "day", date: "2026-12-01" }, recurrence: { rule: "FREQ=DAILY", exdates: [], tz: null } });
    const block = (id: string, start: string, end: string, revision: number, extra = {}) =>
      ({ id, taskId: t.id, occurrenceKey: null, chunk: 1, chunks: 1, start, end, revision, ...extra });
    usePlan.setState({
      blocks: {
        a: block("a", "2026-12-01T14:00:00.000Z", "2026-12-01T15:00:00.000Z", 2, { chunks: 2 }),
        b: block("b", "2026-12-03T14:00:00.000Z", "2026-12-03T14:30:00.000Z", 2, { chunk: 2, chunks: 2 }),
        old: block("old", "2026-12-01T18:00:00.000Z", "2026-12-01T19:00:00.000Z", 1),
        far: block("far", "2026-12-20T14:00:00.000Z", "2026-12-20T15:00:00.000Z", 2),
      },
      unplaced: [
        { key: `${r.id}:2026-12-02`, missingMin: 45, reason: { kind: "noTimeBeforeDeadline", deadline: "2026-12-02" } },
        { key: "nodur", missingMin: null, reason: { kind: "noDuration" } },
      ],
      warnings: [{ kind: "dayOverCap", date: "2026-12-01", minutes: 500, cap: 480 }],
    });
    const res = run("plan", { from: "2026-12-01", to: "2026-12-07" }) as { total: number; autoPlan: boolean; blocks: Record<string, unknown>[] };
    expect(res.total).toBe(2);
    expect(res.autoPlan).toBe(false);
    expect(res.blocks[0]).toEqual({ taskId: t.id, title: "Essay", occurrence: null, chunk: 1, chunks: 2, date: "2026-12-01", start: "09:00", end: "10:00", startAt: "2026-12-01T14:00:00.000Z", endAt: "2026-12-01T15:00:00.000Z" });
    expect(res.blocks[1]).toMatchObject({ chunk: 2, date: "2026-12-03" });
    expect(() => run("plan", { from: "2026-12-07", to: "2026-12-01" })).toThrow(/before/);
    const fit = run("doesntFit", {}) as { items: unknown[]; warnings: unknown[] };
    expect(fit.items).toEqual([{ taskId: r.id, title: "Gym", occurrence: "2026-12-02", missingMin: 45, reason: { kind: "noTimeBeforeDeadline", deadline: "2026-12-02" } }]);
    expect(fit.warnings).toHaveLength(1);
    expect(() => run("doesntFit", { x: 1 })).toThrow(/Unknown field/);
  });
});

describe("scopes on every call (D370)", () => {
  const grant = (scopes: AgentScope[], confirmDelete = true): AgentGrant => ({ id: "g", name: "Test", kind: "local", scopes: normaliseScopes(scopes), confirmDelete });
  afterEach(() => vi.restoreAllMocks());

  it("denies outside the grant, before looking the task up", () => {
    const t = addTask({ title: "Keep" });
    expect(() => run("delete", { id: t.id }, grant(["write"]))).toThrow(/can't delete tasks.*Settings → Connections/);
    expect(() => run("delete", { id: "no-such" }, grant(["read"]))).toThrow(/can't delete tasks/);
    expect(() => run("events", {}, grant(["delete"]))).toThrow(/can't see your calendar/);
    expect(() => run("list", {}, grant(["add"]))).toThrow(/can't read your tasks/);
    expect(live()).toHaveLength(1);
  });
  it("lists only the allowed ops", () => {
    expect(run("tools", {}, grant(["add"]))).toEqual({ ops: ["add"] });
    expect((run("tools", {}) as { ops: string[] }).ops).toContain("delete");
  });
  it("approvals off: a delete that would ask runs as today (D287) and is noted", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const t = addTask({ title: "Old" });
    run("delete", { id: t.id }, grant(["delete"]), false);
    expect(live()).toHaveLength(0);
    expect(info).toHaveBeenCalledWith("[agent] would ask before: Delete “Old”");
  });
  it("approvals on: the delete waits and nothing changes", () => {
    const t = addTask({ title: "Old" });
    expect(() => run("delete", { id: t.id }, grant(["delete"]), true)).toThrow(/Waiting for approval in Momentum: Delete “Old”/);
    expect(live()).toHaveLength(1);
    // With the confirmation off a single delete runs; six tasks still ask.
    run("delete", { id: t.id }, grant(["delete"], false), true);
    const p = addTask({ title: "Trip" });
    for (let i = 0; i < 5; i++) addTask({ title: `Kid ${i}`, parentId: p.id });
    expect(() => run("delete", { id: p.id, withSubtasks: true }, grant(["delete"], false), true)).toThrow(/Delete “Trip” and its 5 subtasks/);
    expect(live()).toHaveLength(6);
  });
});

describe("approvals (D379)", () => {
  const grant: AgentGrant = { id: "g", name: "Claude", kind: "local", scopes: normaliseScopes(["delete"]), confirmDelete: true };
  beforeEach(() => useAgentAccess.setState({ approvals: [] }));
  afterEach(() => vi.useRealTimers());
  const pending = () => useAgentAccess.getState().approvals.filter((a) => a.status === "pending");

  it("decision → pending → approve → the same call runs, once", () => {
    const t = addTask({ title: "Old" });
    expect(() => run("delete", { id: t.id }, grant, true)).toThrow(/Waiting for approval in Momentum: Delete “Old”.*retry the same call/);
    expect(() => run("delete", { id: t.id }, grant, true)).toThrow(/Waiting/);
    expect(pending()).toHaveLength(1);
    expect(live()).toHaveLength(1);
    answerLocal(pending()[0].id, true);
    run("delete", { id: t.id }, grant, true);
    expect(live()).toHaveLength(0);
    // Used up: another delete asks again. The reason isn't part of the request.
    const u = addTask({ title: "Next" });
    expect(() => run("delete", { id: u.id, reason: "tidy" }, grant, true)).toThrow(/Delete “Next”/);
  });
  it("an approval is for the exact request", () => {
    const a = addTask({ title: "A" });
    const b = addTask({ title: "B" });
    expect(() => run("delete", { id: a.id }, grant, true)).toThrow(/Waiting/);
    answerLocal(pending()[0].id, true);
    expect(() => run("delete", { id: b.id }, grant, true)).toThrow(/Delete “B”/);
    expect(() => run("delete", { id: a.id }, { ...grant, id: "other" }, true)).toThrow(/Waiting/);
    expect(live()).toHaveLength(2);
  });
  it("a decline is remembered, so a retry loop doesn't ask again", () => {
    const t = addTask({ title: "Old" });
    expect(() => run("delete", { id: t.id }, grant, true)).toThrow(/Waiting/);
    answerLocal(pending()[0].id, false);
    expect(() => run("delete", { id: t.id }, grant, true)).toThrow(/declined.*Don't retry/);
    expect(pending()).toHaveLength(0);
    expect(live()).toHaveLength(1);
  });
  it("expires after ten minutes", () => {
    vi.useFakeTimers({ now: Date.parse("2026-11-28T10:00:00Z"), toFake: ["Date"] });
    const t = addTask({ title: "Old" });
    expect(() => run("delete", { id: t.id }, grant, true)).toThrow(/Waiting/);
    const first = pending()[0].id;
    vi.setSystemTime(Date.now() + APPROVAL_MS);
    answerLocal(first, true); // too late
    expect(() => run("delete", { id: t.id }, grant, true)).toThrow(/Waiting/);
    expect(pending()[0].id).not.toBe(first);
    expect(live()).toHaveLength(1);
  });
  it("the reply carries the approval id and summary", async () => {
    const nonce = "n";
    const t = addTask({ title: "Old" });
    const reply = JSON.parse((await answerAgentRequest({ id: "r1", op: "delete", args: { id: t.id }, nonce }, nonce)) ?? "{}");
    expect(reply).toMatchObject({ ok: false, approval: { summary: "Delete “Old”", status: "pending" } });
    expect(reply.error).toContain(reply.approval.id);
  });
});

describe("agents on this computer (D379)", () => {
  const nonce = "n";
  const ask = async (grant: string | undefined, op = "list") => JSON.parse((await answerAgentRequest({ id: "r", op, args: op === "add" ? { text: "x" } : {}, nonce, grant }, nonce)) ?? "{}");
  it("each request runs as its grant, read on every call; revoked is refused", async () => {
    const { grant, token } = await addLocalAgent("Cursor", ["read"]);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(grant.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(grant.hash).not.toBe(token);
    expect((await ask(grant.id)).ok).toBe(true);
    expect((await ask(grant.id, "add")).error).toMatch(/can't add tasks/);
    updateLocalAgent(grant.id, { scopes: ["add"] });
    expect((await ask(grant.id)).error).toMatch(/can't read/);
    revokeLocalAgent(grant.id);
    expect((await ask(grant.id)).error).toMatch(/removed/);
    // No grant id (an older server): the agent.json token, "This computer's CLI".
    expect((await ask(undefined)).ok).toBe(true);
  });
});


describe("managing lists, folders, tags, habits and events", () => {
  const full: AgentGrant = { id: "g", name: "Claude", kind: "local", scopes: normaliseScopes(["delete", "calendar"]), confirmDelete: false };
  const go = (op: string, args: unknown) => run(op, args, full) as Record<string, any>;
  it("creates, recolours, files, archives and deletes a list with its tasks", () => {
    const folder = go("createFolder", { name: "School" }).folder;
    const l = go("createList", { name: "Chem", color: "teal", folder: "school" }).list;
    expect(l).toMatchObject({ name: "Chem", color: "#0e8a85", folder: "School" });
    go("updateList", { list: "chem", name: "Chemistry", archived: true, folder: "none" });
    expect(useData.getState().lists[l.id]).toMatchObject({ name: "Chemistry", archived: true, folderId: null });
    expect(() => go("updateList", { list: "Inbox", name: "x" })).toThrow(/Inbox/);
    addTask({ title: "Lab report", listId: l.id });
    expect(go("deleteList", { list: "Chemistry" })).toMatchObject({ tasksRemoved: 1 });
    expect(useData.getState().lists[l.id]).toBeUndefined();
    go("renameFolder", { folder: folder.id, name: "Uni" });
    expect(useData.getState().folders[folder.id].name).toBe("Uni");
    const inner = go("createList", { name: "Math", folder: "Uni" }).list;
    go("deleteFolder", { folder: "Uni" });
    expect(useData.getState().folders[folder.id]).toBeUndefined();
    expect(useData.getState().lists[inner.id].folderId).toBeNull(); // moved up
  });
  it("renames, recolours and deletes a tag, taking it off the tasks", () => {
    call("add", { text: "a #home" });
    go("updateTag", { tag: "home", name: "house", color: "rose" });
    expect(Object.values(useData.getState().tags)).toMatchObject([{ name: "house", color: "#d6457a" }]);
    expect(call("add", { text: "b #HOUSE" }).task.tags).toEqual(["house"]);
    expect(() => go("updateTag", { tag: "house", name: "house" })).not.toThrow();
    expect(go("deleteTag", { tag: "house" })).toMatchObject({ tasksChanged: 2 });
    expect(live().every((t) => t.tags.length === 0)).toBe(true);
  });
  it("deletes ask first when the grant says so, naming what goes with them", () => {
    const l = addList("Work");
    addTask({ title: "A", listId: l.id });
    const ask = { ...full, confirmDelete: true };
    expect(() => run("deleteList", { list: "Work" }, ask, true)).toThrow(/Waiting for approval.*Delete the list “Work” and its 1 task/);
    expect(useData.getState().lists[l.id]).toBeDefined();
    expect(() => run("deleteList", { list: "Work" }, { ...full, scopes: normaliseScopes(["write"]) }, true)).toThrow(/can't delete/);
  });
  it("creates and updates habits, and logs a slip on a quit habit for a past day", () => {
    go("createHabit", { name: "Smoking", goal: { kind: "quit" } });
    go("createHabit", { name: "Read", goal: { kind: "count", target: 3, unit: "chapters", period: "week" }, frequency: { kind: "perWeek", count: 3 } });
    const yesterday = "2026-10-24";
    expect(go("checkin", { habit: "smoking", date: yesterday })).toMatchObject({ checkin: 1, date: yesterday });
    expect(() => go("updateHabit", { habit: "Smoking", frequency: { kind: "perWeek", count: 2 } })).toThrow(/perWeek/);
    go("updateHabit", { habit: "Read", name: "Read books", color: "violet", archived: true });
    expect(Object.values(useHabits.getState().habits).find((h) => h.name === "Read books")).toMatchObject({ color: "#8a4fd8", archived: true });
    expect(go("habits", {}).habits.map((h: { name: string }) => h.name)).toEqual(["Smoking"]);
  });
  it("creates, moves and deletes events; subscription events are read-only", () => {
    const e = go("createEvent", { title: "Dentist", date: "2026-11-02", time: "09:30", durationMin: 45 }).event;
    expect(e).toMatchObject({ title: "Dentist", start: "09:30", end: "10:15", allDay: false });
    expect(go("updateEvent", { id: e.id, date: "2026-11-03", title: "Dentist (moved)" }).event).toMatchObject({ date: "2026-11-03", start: "09:30" });
    expect(() => run("deleteEvent", { id: e.id }, { ...full, scopes: normaliseScopes(["calendar"]) })).toThrow(/can't delete/);
    go("deleteEvent", { id: e.id });
    expect(go("events", { from: "2026-11-01", to: "2026-11-30" }).events).toHaveLength(0);
    const sub = addEvent({ title: "Holiday", schedule: { kind: "day", date: "2026-11-05" }, source: "ics" });
    expect(() => go("updateEvent", { id: sub.id, title: "x" })).toThrow(/read-only/);
  });
  it("focus starts and stops on a task; the plan refuses while auto-plan is off", async () => {
    const t = addTask({ title: "Essay" });
    expect(go("startFocus", { task: t.id, mode: "stopwatch" })).toMatchObject({ status: "running", mode: "stopwatch", task: { id: t.id } });
    expect(() => go("startFocus", {})).toThrow(/already running/);
    expect(go("stopFocus", {})).toHaveProperty("stopped");
    expect(() => go("stopFocus", {})).toThrow(/No focus timer/);
    expect(() => go("autoPlan", {})).toThrow(/Auto-plan is off/);
  });
});
