import { describe, expect, it } from "vitest";
import { assignable, findAssignee, handleOf, inMyViews, matchesAssignee, mineToSchedule, myScope, type Person } from "./assignee";

const p = (id: string, role: Person["role"], extra: Partial<Person> = {}): Person => ({ id, handle: id, displayName: null, role, status: "active", ...extra });
const people = [p("owen", "owner"), p("eve", "editor"), p("vic", "viewer"), p("ivy", "editor", { status: "invited" })];

describe("assignable", () => {
  it("lists editors and the owner, not viewers or people who haven't accepted", () => {
    expect(assignable(people).map((x) => x.id)).toEqual(["owen", "eve"]);
  });
  it("keeps each person once, at their best role across shares", () => {
    const two = [p("eve", "viewer"), p("eve", "editor"), p("eve", "viewer")];
    expect(assignable(two)).toEqual([p("eve", "editor")]);
  });
});

describe("findAssignee", () => {
  it("resolves me and handles, ignoring case and a leading @", () => {
    expect(findAssignee("me", "eve", people)).toBe("eve");
    expect(findAssignee("@OWEN", "eve", people)).toBe("owen");
  });
  it("refuses viewers, pending invites, strangers, and me when I can't be assigned", () => {
    expect(findAssignee("vic", "eve", people)).toBeNull();
    expect(findAssignee("ivy", "eve", people)).toBeNull();
    expect(findAssignee("zed", "eve", people)).toBeNull();
    expect(findAssignee("me", "vic", people)).toBeNull();
    expect(findAssignee("me", null, people)).toBeNull();
  });
});

it("names the assignee by handle", () => {
  expect(handleOf("eve", people)).toBe("eve");
  expect(handleOf("gone", people)).toBeNull();
  expect(handleOf(null, people)).toBeNull();
});

it("selects tasks assigned to me, or to nobody", () => {
  const tasks = [{ assigneeId: "me" }, { assigneeId: "eve" }, { assigneeId: null }];
  expect(tasks.map((t) => matchesAssignee(t, "me", "me"))).toEqual([true, false, false]);
  expect(tasks.map((t) => matchesAssignee(t, "none", "me"))).toEqual([false, false, true]);
  expect(matchesAssignee(tasks[0], "me", null)).toBe(false);
});

it("schedules a task for its assignee, or for the planner when nobody has it", () => {
  expect(mineToSchedule({ assigneeId: "me" }, "me")).toBe(true);
  expect(mineToSchedule({ assigneeId: "eve" }, "me")).toBe(false);
  expect(mineToSchedule({ assigneeId: null }, "me")).toBe(true);
  expect(mineToSchedule({ assigneeId: null }, null)).toBe(true);
});

describe("inMyViews (D411)", () => {
  const share = (containerId: string, ownerId: string, kind: "list" | "folder" = "list") => ({ kind, containerId, ownerId, role: "editor" as const, status: "active" as const });
  const lists = { mine: { id: "mine", folderId: null }, theirs: { id: "theirs", folderId: null }, inFolder: { id: "inFolder", folderId: "f" }, solo: { id: "solo", folderId: null } };
  const folders = { f: { id: "f", parentId: null } };
  const shares = [share("mine", "me"), share("theirs", "ann"), share("f", "ann", "folder")];
  const t = (listId: string, assigneeId: string | null = null) => ({ listId, assigneeId });

  it("keeps my own lists, shared or not, whatever the mode", () => {
    const s = myScope("me", shares, lists, folders, { mode: "none", lists: {} });
    expect([t("mine"), t("solo")].every((x) => inMyViews(x, s))).toBe(true);
  });
  it("shows only what is assigned to me from someone else's list, folder shares included, by default", () => {
    const s = myScope("me", shares, lists, folders, { mode: "assigned", lists: {} });
    expect(inMyViews(t("theirs", "me"), s)).toBe(true);
    expect(inMyViews(t("theirs"), s)).toBe(false);
    expect(inMyViews(t("theirs", "ann"), s)).toBe(false);
    expect(inMyViews(t("inFolder", "me"), s)).toBe(true);
    expect(inMyViews(t("inFolder"), s)).toBe(false);
  });
  it("follows All and None, and a list's own override beats the default", () => {
    const all = myScope("me", shares, lists, folders, { mode: "all", lists: { inFolder: "none" } });
    expect(inMyViews(t("theirs"), all)).toBe(true);
    expect(inMyViews(t("inFolder", "me"), all)).toBe(false);
  });
  it("ignores shares that aren't active yet", () => {
    const s = myScope("me", [{ ...share("theirs", "ann"), status: "invited" as const }], lists, folders, { mode: "none", lists: {} });
    expect(inMyViews(t("theirs"), s)).toBe(true);
  });
});
