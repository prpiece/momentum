import { describe, expect, it } from "vitest";
import {
  ago,
  attribute,
  filterEntries,
  showValue,
  undoText,
  describeChange,
  entrySource,
  diffFields,
  expiredEntries,
  groupEntries,
  originOf,
  parseChanges,
  parseSource,
  planUndo,
  sourceName,
  whatMovedAndWhy,
  type ChangeSource,
  type FieldChange,
} from "./changeHistory";
import type { Activity } from "./types";

const YOU: ChangeSource = { kind: "you" };
const CLAUDE: ChangeSource = { kind: "agent", grantId: "g1", name: "Claude", via: "remote" };
const TG: ChangeSource = { kind: "connection", linkId: "l1", platform: "telegram" };
const REPLAN: ChangeSource = { kind: "replan" };

let n = 0;
function entry(at: string, changes: FieldChange[], o: Partial<Activity> & { source?: ChangeSource; batchId?: string; reason?: string | null; undoneAt?: string | null } = {}): Activity {
  const { source = YOU, batchId = `b${++n}`, reason = null, undoneAt = null, ...rest } = o;
  return { id: `e${++n}`, taskId: "t1", at, kind: "edited", detail: "", actorId: null, log: { source, batchId, changes, reason, undoneAt }, ...rest };
}
const legacy = (at: string): Activity => ({ id: `e${++n}`, taskId: "t1", at, kind: "renamed", detail: "Old", actorId: null, log: null });
const at = (min: number) => new Date(Date.UTC(2026, 10, 27, 9, min)).toISOString();

describe("diffFields", () => {
  const row = { id: "t1", title: "Call mom", description: "", priority: 0, tags: "[]", sort_order: 1, updated_at: at(0), created_at: at(0) };

  it("returns only the fields that differ, ignoring timestamps and order", () => {
    const next = { ...row, title: "Call dad", priority: 3, sort_order: 5, updated_at: at(1) };
    expect(diffFields(row, next)).toEqual([
      { field: "title", before: "Call mom", after: "Call dad" },
      { field: "priority", before: 0, after: 3 },
    ]);
    expect(diffFields(row, { ...row, updated_at: at(9) })).toEqual([]);
  });

  it("truncates long text at 2,000 characters and marks it", () => {
    const long = "x".repeat(2500);
    const [c] = diffFields(row, { ...row, description: long });
    expect(c.field).toBe("description");
    expect((c.after as string).length).toBe(2000);
    expect(c.truncated).toBe(true);
  });
});

describe("describeChange", () => {
  const names = (id: string) => (id === "w" ? "Work" : "");
  it("picks the most telling kind and a one-line detail for older apps", () => {
    expect(describeChange(null, names)).toEqual({ kind: "created", detail: "" });
    expect(describeChange([{ field: "deleted_at", before: null, after: at(0) }], names).kind).toBe("deleted");
    expect(describeChange([{ field: "deleted_at", before: at(0), after: null }], names).kind).toBe("restored");
    expect(describeChange([{ field: "status", before: "open", after: "done" }, { field: "completed_at", before: null, after: at(1) }], names).kind).toBe("completed");
    expect(describeChange([{ field: "list_id", before: "inbox", after: "w" }, { field: "title", before: "a", after: "b" }], names)).toEqual({ kind: "moved", detail: "Work" });
    expect(describeChange([{ field: "title", before: "a", after: "b" }], names)).toEqual({ kind: "renamed", detail: "b" });
    expect(describeChange([{ field: "due_date", before: "2026-11-27", after: "2026-11-28" }], names)).toEqual({ kind: "scheduled", detail: "2026-11-27 → 2026-11-28" });
    expect(describeChange([{ field: "priority", before: 0, after: 3 }], names)).toEqual({ kind: "priority", detail: "High" });
    expect(describeChange([{ field: "description", before: "", after: "x" }], names).kind).toBe("notes");
    expect(describeChange([{ field: "tags", before: "[]", after: '["a"]' }], names).kind).toBe("tags");
    expect(describeChange([{ field: "section_id", before: null, after: "s" }], names).kind).toBe("section");
    expect(describeChange([{ field: "pinned", before: 0, after: 1 }], names).kind).toBe("edited");
  });
});

describe("boundary", () => {
  it("parses every source and refuses junk", () => {
    for (const s of [YOU, CLAUDE, TG, REPLAN, { kind: "inbound" }, { kind: "friend", accountId: "a", handle: "sam" }, { kind: "calendar-sync", provider: "google" }] as ChangeSource[])
      expect(parseSource(JSON.stringify(s))).toEqual(s);
    expect(parseSource('{"kind":"agent","name":"x"}')).toBeNull();
    expect(parseSource('{"kind":"connection","linkId":"l","platform":"irc"}')).toBeNull();
    expect(parseSource("nope")).toBeNull();
    expect(parseChanges('[{"field":"title","before":"a","after":"b"},{"bad":1}]')).toEqual([{ field: "title", before: "a", after: "b" }]);
    expect(parseChanges("{}")).toBeNull();
  });

  it("names sources as the user reads them", () => {
    expect(sourceName(YOU)).toBe("You");
    expect(sourceName(CLAUDE)).toBe("Claude (remote)");
    expect(sourceName(TG)).toBe("Telegram");
    expect(sourceName({ kind: "friend", accountId: "a", handle: "sam" })).toBe("@sam");
    expect(sourceName({ kind: "calendar-sync", provider: "outlook" })).toBe("Outlook");
  });
});

describe("groupEntries", () => {
  it("groups one source within two minutes, newest first, and keeps batches together", () => {
    const a = entry(at(0), [], { source: CLAUDE, batchId: "x" });
    const b = entry(at(0), [], { source: CLAUDE, batchId: "x", taskId: "t2" });
    const c = entry(at(2), [], { source: CLAUDE, batchId: "y" });
    const d = entry(at(3), [], { source: YOU });
    const e = entry(at(9), [], { source: CLAUDE, batchId: "z" });
    const old = legacy(at(10));
    const groups = groupEntries([a, b, c, d, e, old]);
    expect(groups.map((g) => g.entries.map((x) => x.id))).toEqual([[old.id], [e.id], [d.id], [c.id, a.id, b.id]]);
    expect(groups[3].batches).toEqual(["y", "x"]);
  });
});

describe("planUndo", () => {
  const row = { id: "t1", title: "Call dad", priority: 0, deleted_at: null };
  const rename = () => entry(at(0), [{ field: "title", before: "Call mom", after: "Call dad" }]);
  const ctx = (task: Record<string, unknown> | null, entries: Activity[] = [], o = {}) => ({ task, entries, canEdit: true, hasChildren: false, ...o });

  it("ok: puts back the recorded fields when nothing changed since", () => {
    const e = rename();
    expect(planUndo(e, ctx(row, [e]))).toEqual({ kind: "ok", fields: { title: "Call mom" } });
  });

  it("conflict: a later change to the same field, with the chain newest first", () => {
    const e = rename();
    const later = entry(at(5), [{ field: "title", before: "Call dad", after: "Call Dad!" }]);
    const latest = entry(at(7), [{ field: "title", before: "Call Dad!", after: "Ring dad" }]);
    const other = entry(at(6), [{ field: "priority", before: 0, after: 3 }]);
    expect(planUndo(e, ctx({ ...row, title: "Ring dad" }, [e, later, latest, other]))).toEqual({ kind: "conflict", newer: [latest, later] });
  });

  it("restore: a delete comes back from the Trash with what the same batch deleted", () => {
    const del = entry(at(0), [{ field: "deleted_at", before: null, after: at(0) }], { batchId: "d", kind: "deleted" });
    const kid = entry(at(0), [{ field: "deleted_at", before: null, after: at(0) }], { batchId: "d", taskId: "t2", kind: "deleted" });
    expect(planUndo(del, ctx({ ...row, deleted_at: at(0) }, [del, kid]))).toEqual({ kind: "restore", taskIds: ["t1", "t2"] });
    expect(planUndo(del, ctx(row, [del]))).toEqual({ kind: "noop" }); // already back
  });

  it("trash: a creation moves to the Trash, warning when the task has grown", () => {
    const made = { ...entry(at(0), []), kind: "created" as const };
    expect(planUndo(made, ctx(row, [made]))).toEqual({ kind: "trash", warn: false });
    expect(planUndo(made, ctx(row, [made], { hasChildren: true }))).toEqual({ kind: "trash", warn: true });
    expect(planUndo(made, ctx(row, [made, rename()]))).toEqual({ kind: "trash", warn: false }); // the rename is older
    expect(planUndo(made, ctx(row, [made, entry(at(4), [{ field: "priority", before: 0, after: 1 }])]))).toEqual({ kind: "trash", warn: true });
  });

  it("gone, forbidden, noop and older-app entries", () => {
    const e = rename();
    expect(planUndo(e, ctx(null, [e]))).toEqual({ kind: "gone" });
    expect(planUndo(e, ctx(row, [e], { canEdit: false }))).toEqual({ kind: "forbidden" });
    const undone = entry(at(0), [{ field: "title", before: "a", after: "b" }], { undoneAt: at(1) });
    expect(planUndo(undone, ctx(row, [undone]))).toEqual({ kind: "noop" });
    expect(planUndo(legacy(at(0)), ctx(row))).toEqual({ kind: "unavailable", why: "older-app" });
  });

  it("truncated text can't be put back", () => {
    const e = entry(at(0), [{ field: "description", before: "x".repeat(2000), after: "", truncated: true }]);
    expect(planUndo(e, ctx({ ...row, description: "" }, [e]))).toEqual({ kind: "unavailable", why: "truncated" });
  });
});

describe("retention, summary and origin", () => {
  it("drops entries past 90 days, then the oldest past 5,000", () => {
    const now = new Date("2026-11-27T00:00:00Z");
    const day = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
    const xs = [{ id: "old", at: day(91) }, { id: "a", at: day(3) }, { id: "b", at: day(2) }, { id: "c", at: day(1) }];
    expect(expiredEntries(xs, now)).toEqual(["old"]);
    expect(expiredEntries(xs, now, 90, 2).sort()).toEqual(["a", "old"]);
  });

  it("summarises what moved and why, by source and reason", () => {
    const moved = (min: number, taskId: string, reason: string | null, source: ChangeSource = REPLAN) =>
      entry(at(min), [{ field: "start_at", before: at(0), after: at(60) }], { taskId, reason, source });
    const xs = [moved(1, "t1", "meeting added"), moved(2, "t2", "meeting added"), moved(3, "t3", null, CLAUDE), entry(at(4), [{ field: "title", before: "a", after: "b" }]), moved(40, "t4", "late")];
    expect(whatMovedAndWhy(xs, at(0), at(30))).toEqual([
      { text: "Claude (remote) moved 1 task", taskIds: ["t3"] },
      { text: "Replanning moved 2 tasks: meeting added", taskIds: ["t2", "t1"] },
    ]);
  });

  it("origin comes from the created entry; pre-upgrade tasks count as you", () => {
    const made = { ...entry(at(0), [], { source: TG }), kind: "created" as const };
    expect(originOf([rename(), made])).toEqual(TG);
    expect(originOf([legacy(at(0))])).toEqual(YOU);
    expect(originOf([])).toEqual(YOU);
    function rename() {
      return entry(at(1), [{ field: "title", before: "a", after: "b" }], { source: CLAUDE });
    }
  });
});

describe("Activity view helpers", () => {
  const mine = entry(at(1), []);
  const theirs = { ...entry(at(2), []), actorId: "f1" };
  const agent = entry(at(3), [], { source: CLAUDE });
  const hook = entry(at(4), [], { source: TG });
  const old = legacy(at(5));

  it("reads another account's entry as that friend, with a handle when known", () => {
    expect(attribute([mine, theirs], "me", (id) => (id === "f1" ? "sam" : null))[1].log?.source).toEqual({ kind: "friend", accountId: "f1", handle: "sam" });
    expect(attribute([theirs], "me", () => null)[0].log?.source).toMatchObject({ handle: "friend" });
    expect(attribute([mine], "me", () => null)[0]).toBe(mine);
  });

  it("filters by kind of source and by connection; older entries show under All only", () => {
    const all = attribute([mine, theirs, agent, hook, old], "me", () => "sam");
    expect(filterEntries(all, "all")).toHaveLength(5);
    expect(filterEntries(all, "you")).toEqual([mine]);
    expect(filterEntries(all, "agents")).toEqual([agent]);
    expect(filterEntries(all, "friends")).toHaveLength(1);
    expect(filterEntries(all, "connections")).toEqual([hook]);
    expect(filterEntries(all, "all", "l1")).toEqual([hook]);
    expect(filterEntries(all, "all", "other")).toEqual([]);
    expect(filterEntries(all, "all", "g1")).toEqual([agent]);
  });

  it("shows values as short phrases", () => {
    const list = (id: string) => (id === "l9" ? "Home" : "?");
    expect(showValue("list_id", "l9", list)).toBe("Home");
    expect(showValue("priority", 3, list)).toBe("High");
    expect(showValue("tags", '["a","b"]', list)).toBe("a, b");
    expect(showValue("due_date", null, list)).toBe("none");
    expect(showValue("title", "x".repeat(100), list)).toHaveLength(81);
  });

  it("says how long ago", () => {
    const now = Date.parse(at(0));
    expect(ago(at(0), now)).toBe("just now");
    expect(ago(new Date(now - 5 * 60_000).toISOString(), now)).toBe("5 min ago");
    expect(ago(new Date(now - 3 * 3_600_000).toISOString(), now)).toBe("3 h ago");
    expect(ago(new Date(now - 2 * 86_400_000).toISOString(), now)).toBe("2 d ago");
  });

  it("has a message for every plan", () => {
    expect(undoText({ kind: "gone" })).toMatch(/gone for good/);
    expect(undoText({ kind: "unavailable", why: "older-app" })).toMatch(/older app/);
  });
});

it("names an entry's source, a friend by handle", () => {
  const e = entry("2026-11-28T10:00:00.000Z", [{ field: "title", before: "a", after: "b" }], { actorId: "f1" });
  expect(entrySource(e, "me", (id) => (id === "f1" ? "sam" : null))).toBe("@sam");
  expect(entrySource({ ...e, actorId: "me" }, "me", () => null)).toBe("You");
  expect(entrySource({ ...e, log: null }, "me", () => null)).toBeNull();
});
