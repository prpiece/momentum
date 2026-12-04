import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addList, addTask, replaceAll, setEditGuard, useData } from "../stores/data";
import { replaceHabits } from "../stores/habits";
import { runAgentRequest as run } from "./agentApi";
import { useSync } from "./sync/engine";

const team = vi.hoisted(() => ({ people: {} as Record<string, unknown[]> }));
vi.mock("../stores/members", async () => {
  const { EVERYTHING } = await import("../domain/assignee");
  return { loadMembers: async () => undefined, peopleOf: (id: string) => team.people[id] ?? [], currentScope: () => EVERYTHING };
});

type A = { task: { assignee: string | null } };
const ME = "acct-me";
const person = (id: string, role: "owner" | "editor" | "viewer") => ({ id, handle: id.replace("acct-", ""), displayName: null, role, status: "active" as const });

beforeEach(() => {
  replaceAll({ tasks: [], events: [], lists: [], folders: [], sections: [], tags: [] });
  replaceHabits({ habits: [], groups: [], checkins: [] });
});
afterEach(() => {
  team.people = {};
  useSync.setState({ account: null });
  setEditGuard(() => true);
});

function shared() {
  const l = addList("Team");
  team.people[l.id] = [person(ME, "editor"), person("acct-eve", "editor"), person("acct-vic", "viewer")];
  useSync.setState({ account: ME });
  return l;
}

describe("agent assignee", () => {
  it("sets an assignee by handle or me, shows the handle, and clears it", async () => {
    const t = addTask({ title: "Water plants", listId: shared().id });
    expect((run("update", { id: t.id, assignee: "@Eve" }) as A).task.assignee).toBe("eve");
    expect(useData.getState().tasks[t.id].assigneeId).toBe("acct-eve");
    expect((run("update", { id: t.id, assignee: "me" }) as A).task.assignee).toBe("me");
    expect(await (run("get", { id: t.id }) as Promise<A>)).toMatchObject({ task: { assignee: "me" } });
    expect((run("update", { id: t.id, assignee: "none" }) as A).task.assignee).toBeNull();
    expect(useData.getState().tasks[t.id].assigneeId).toBeNull();
  });

  it("assigns on add", () => {
    shared();
    expect((run("add", { text: "Buy soil", list: "Team", assignee: "eve" }) as A).task.assignee).toBe("eve");
  });

  it("refuses a non-member, a viewer and a private list, changing nothing", () => {
    const t = addTask({ title: "x", listId: shared().id });
    expect(() => run("update", { id: t.id, assignee: "zed" })).toThrow(/can't be assigned here/);
    expect(() => run("update", { id: t.id, assignee: "vic" })).toThrow(/Members: me, eve/);
    const mine = addTask({ title: "private" });
    expect(() => run("update", { id: mine.id, assignee: "me" })).toThrow(/shared list/);
    expect(useData.getState().tasks[t.id].assigneeId).toBeNull();
  });

  it("refuses when you can only view the list", () => {
    const l = shared();
    const t = addTask({ title: "x", listId: l.id });
    setEditGuard((id) => id !== l.id);
    expect(() => run("update", { id: t.id, assignee: "eve" })).toThrow(/view-only/);
  });

  it("filters with @me in a list view", () => {
    const l = shared();
    const a = addTask({ title: "a", listId: l.id });
    addTask({ title: "b", listId: l.id });
    run("update", { id: a.id, assignee: "me" });
    expect((run("list", { view: "@me" }) as { tasks: { title: string }[] }).tasks.map((t) => t.title)).toEqual(["a"]);
  });
});
