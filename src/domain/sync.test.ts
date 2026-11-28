import { describe, expect, it } from "vitest";
import { CODE_LIFETIME_MS, RESEND_COOLDOWN_MS, progressText, resendWaitSeconds, waitingNote, classifyVerifyError, coalesceOutbox, keyFromId, pickProfile, parentCycleBreaks, pendingFields, planApply, pushBatches, tagWinner, toPatch, zoneToWrite, type OutboxRow, type RemoteRow, type SyncTable } from "./sync";

const COLS = {
  folders: ["id", "name", "parent_id"],
  lists: ["id", "name", "color"],
  task_activity: ["id", "task_id", "kind"],
  tasks: ["id", "title", "list_id", "parent_id", "recurrence_parent_id", "deleted_at"],
  habit_checkins: ["habit_id", "date", "value", "note"],
  rest_days: ["date"],
} as Record<SyncTable, string[]>;

const ob = (seq: number, tbl: string, row_id: string, fields: object): OutboxRow => ({ seq, tbl, row_id, fields: JSON.stringify(fields) });
const rr = (tbl: RemoteRow["tbl"], id: string, data: Record<string, unknown>, version = 1): RemoteRow => ({ tbl, id, data, version });

describe("planApply", () => {
  it("drops activity for a task deleted in the same batch or deleted locally and pending", () => {
    const act = (id: string, taskId: string) => rr("task_activity", id, { id, task_id: taskId, kind: "renamed", deleted_at: null });
    const ids = (ops: ReturnType<typeof planApply>) => ops.map((o) => (o.kind === "settings" ? "" : o.id));
    const gone = rr("tasks", "t1", { id: "t1", deleted_at: "2026-01-02T00:00:00.000Z" });
    expect(ids(planApply([gone, act("a1", "t1"), act("a2", "t2")], new Map(), COLS))).toEqual(["t1", "a2"]);
    const pending = pendingFields([ob(1, "tasks", "t3", { deleted_at: "2026-01-02T00:00:00.000Z" })]);
    const live = rr("tasks", "t3", { id: "t3", title: "x", deleted_at: null });
    expect(ids(planApply([live, act("a3", "t3")], pending, COLS))).toEqual([]);
    // D371: a task going to the Trash stays, and so does its "deleted" entry.
    const trashed = rr("tasks", "t4", { id: "t4", title: "x", deleted_at: "2026-01-02T00:00:00.000Z" });
    expect(ids(planApply([trashed, act("a4", "t4")], new Map(), COLS))).toEqual(["t4", "a4"]);
  });

  it("writes remote rows when nothing is pending, dropping unknown columns", () => {
    const ops = planApply([rr("lists", "l1", { id: "l1", name: "Work", color: null, deleted_at: null, future_col: 1 })], new Map(), COLS);
    expect(ops).toEqual([{ kind: "upsert", tbl: "lists", id: "l1", row: { id: "l1", name: "Work", color: null } }]);
  });

  it("H13: merges a personal-layer patch onto the record instead of keeping only the highest version", () => {
    const ops = planApply([rr("tasks", "t1", { title: "Shared", list_id: "l1" }, 5), rr("tasks", "t1", { title: "Mine" }, 9)], new Map(), COLS);
    expect(ops).toEqual([{ kind: "upsert", tbl: "tasks", id: "t1", row: { id: "t1", title: "Mine", list_id: "l1" } }]);
  });

  it("keeps fields this device hasn't pushed yet, but takes the rest", () => {
    const pending = pendingFields([ob(1, "lists", "l1", { name: "Mine" })]);
    const ops = planApply([rr("lists", "l1", { id: "l1", name: "Theirs", color: "#fff" })], pending, COLS);
    expect(ops).toEqual([{ kind: "upsert", tbl: "lists", id: "l1", row: { id: "l1", color: "#fff" } }]);
  });

  it("deletes tombstoned rows unless this device has a pending delete or re-create", () => {
    const tomb = { date: "2026-01-01", deleted_at: "2026-01-02T00:00:00.000Z" };
    expect(planApply([rr("rest_days", "2026-01-01", tomb)], new Map(), COLS)).toEqual([{ kind: "delete", tbl: "rest_days", id: "2026-01-01", key: { date: "2026-01-01" } }]);
    const pending = pendingFields([ob(1, "rest_days", "2026-01-01", { date: "2026-01-01", deleted_at: null })]);
    expect(planApply([rr("rest_days", "2026-01-01", tomb)], pending, COLS)).toEqual([]);
  });

  it("SYNC-01: keeps a trashed record as a soft delete where the table has deleted_at; only a bare tombstone deletes", () => {
    const trashed = { id: "t1", title: "A", list_id: "inbox", deleted_at: "2026-01-02T00:00:00.000Z" };
    expect(planApply([rr("tasks", "t1", trashed)], new Map(), COLS)).toEqual([{ kind: "upsert", tbl: "tasks", id: "t1", row: trashed }]);
    expect(planApply([rr("tasks", "t1", { deleted_at: "2026-01-02T00:00:00.000Z" })], new Map(), COLS)).toEqual([{ kind: "delete", tbl: "tasks", id: "t1", key: { id: "t1" } }]);
    expect(planApply([rr("lists", "l1", { id: "l1", name: "L", deleted_at: "2026-01-02T00:00:00.000Z" })], new Map(), COLS)).toEqual([{ kind: "delete", tbl: "lists", id: "l1", key: { id: "l1" } }]);
  });

  it("treats a pending check-in increment as a pending value, keeping the natural key", () => {
    const pending = pendingFields([ob(1, "habit_checkins", "h|2026-01-01", { _delta: 1 })]);
    const ops = planApply([rr("habit_checkins", "h|2026-01-01", { habit_id: "h", date: "2026-01-01", value: 3, note: "ok" })], pending, COLS);
    expect(ops).toEqual([{ kind: "upsert", tbl: "habit_checkins", id: "h|2026-01-01", row: { habit_id: "h", date: "2026-01-01", note: "ok" } }]);
  });

  it("orders parents before children across and within tables, deletes first", () => {
    const ops = planApply(
      [
        rr("tasks", "child", { id: "child", list_id: "l1", parent_id: "mid" }, 1),
        rr("tasks", "mid", { id: "mid", list_id: "l1", parent_id: "top" }, 2),
        rr("tasks", "top", { id: "top", list_id: "l1", parent_id: null }, 3),
        rr("lists", "l1", { id: "l1", name: "Work" }, 4),
        rr("folders", "f2", { id: "f2", parent_id: "f1" }, 5),
        rr("folders", "f1", { id: "f1", parent_id: null }, 6),
        rr("tasks", "gone", { id: "gone", deleted_at: "2026-01-01T00:00:00.000Z" }, 7),
      ],
      new Map(),
      COLS,
    );
    expect(ops.map((o) => ("id" in o ? o.id : o.kind))).toEqual(["gone", "f1", "f2", "l1", "top", "mid", "child"]);
  });

  it("keeps the newest version when a row appears twice", () => {
    const ops = planApply([rr("lists", "l1", { id: "l1", name: "New" }, 9), rr("lists", "l1", { id: "l1", name: "Old" }, 3)], new Map(), COLS);
    expect(ops).toEqual([{ kind: "upsert", tbl: "lists", id: "l1", row: { id: "l1", name: "New" } }]);
  });

  it("collects user settings, minus pending keys", () => {
    const pending = pendingFields([ob(1, "settings", "user", { theme: "light" })]);
    const ops = planApply([rr("settings", "user", { theme: "dark", weekStart: 0 })], pending, COLS);
    expect(ops).toEqual([{ kind: "settings", fields: { weekStart: 0 } }]);
  });

  it("survives a self-reference cycle in bad data", () => {
    const ops = planApply([rr("tasks", "a", { id: "a", parent_id: "b" }), rr("tasks", "b", { id: "b", parent_id: "a" })], new Map(), COLS);
    expect(ops).toHaveLength(2);
  });
});

describe("pendingFields", () => {
  it("unions fields across patches and skips unreadable ones", () => {
    const p = pendingFields([ob(1, "lists", "l1", { name: "a" }), ob(2, "lists", "l1", { color: "b" }), { seq: 3, tbl: "lists", row_id: "l1", fields: "{bad" }]);
    expect([...(p.get("lists\u0000l1") ?? [])].sort()).toEqual(["color", "name"]);
  });
});

describe("pushBatches", () => {
  it("splits by count and by size", () => {
    const rows = Array.from({ length: 7 }, (_, i) => ob(i, "lists", `l${i}`, { name: "x".repeat(100) }));
    expect(pushBatches(rows, 3).map((b) => b.length)).toEqual([3, 3, 1]);
    expect(pushBatches(rows, 500, 400).every((b) => b.length <= 2)).toBe(true);
    expect(pushBatches([])).toEqual([]);
  });

  it("still sends a single patch bigger than the byte limit, alone", () => {
    const big = ob(1, "tasks", "t", { description: "x".repeat(5000) });
    expect(pushBatches([ob(0, "lists", "l", {}), big, ob(2, "lists", "m", {})], 500, 1000).map((b) => b.length)).toEqual([1, 1, 1]);
  });
});

it("tagWinner picks the same id from either side", () => {
  expect(tagWinner("b", "a")).toBe(tagWinner("a", "b"));
});

it("keyFromId undoes the trigger's row naming", () => {
  expect(keyFromId("habit_checkins", "a|b|2026-01-01")).toEqual({ habit_id: "a|b", date: "2026-01-01" });
  expect(keyFromId("rest_days", "2026-01-01")).toEqual({ date: "2026-01-01" });
});

describe("pickProfile", () => {
  const known = { handle: "ada", display_name: "Ada" };
  it("keeps the last known profile when the fetch failed", () => expect(pickProfile(null, true, known)).toEqual(known));
  it("is unknown, not empty, when offline with nothing cached", () => expect(pickProfile(null, true, null)).toBeNull());
  it("is empty only when the server confirms no profile", () => expect(pickProfile(null, false, known)).toEqual({ handle: null, display_name: null }));
  it("prefers the fetched profile", () => expect(pickProfile({ handle: "b", display_name: "B" }, false, known)?.handle).toBe("b"));
});

describe("SYNC-19: coalesceOutbox", () => {
  const e = (seq: number, row_id: string, fields: object, created_at = `2026-11-01T00:00:0${seq}.000Z`, tbl = "tasks") => ({ ...ob(seq, tbl, row_id, fields), created_at });
  it("merges consecutive edits of one record into the last row, keeping each field's edit time", () => {
    const out = coalesceOutbox([e(1, "a", { id: "a", title: "x", sort_order: 1 }), e(2, "a", { sort_order: 2 }), e(3, "a", { sort_order: 3 })]);
    expect(out).toEqual([{ seq: 3, drop: [1, 2], fields: expect.any(String) }]);
    expect(JSON.parse(out[0].fields)).toEqual({
      id: "a", title: "x", sort_order: 3,
      _ts: { id: "2026-11-01T00:00:01.000Z", title: "2026-11-01T00:00:01.000Z", sort_order: "2026-11-01T00:00:03.000Z" },
    });
  });
  it("never reorders against other records, skips tombstones and rows a push may already have sent", () => {
    const rows = [e(1, "a", { title: "1" }), e(2, "b", { title: "2" }), e(3, "a", { title: "3" }), e(4, "a", { deleted_at: "t", _purged: 1 }), e(5, "a", { title: "5" })];
    expect(coalesceOutbox(rows)).toEqual([]);
    expect(coalesceOutbox([e(1, "a", { title: "1" }), e(2, "a", { title: "2" }), e(3, "a", { title: "3" })], 1)).toEqual([{ seq: 3, drop: [2], fields: expect.any(String) }]);
  });
  it("adds check-in increments and combines set deltas; a plain value absorbs a later delta", () => {
    const [ci] = coalesceOutbox([e(1, "h|d", { _delta: 1 }, undefined, "habit_checkins"), e(2, "h|d", { _delta: 2 }, undefined, "habit_checkins")]);
    expect(JSON.parse(ci.fields)._delta).toBe(3);
    const [d] = coalesceOutbox([
      e(1, "a", { tags: '["x"]', _add_tags: ["x"], _del_tags: ["y"] }),
      e(2, "a", { tags: '["z"]', _add_tags: ["z"], _del_tags: ["x"] }),
    ]);
    expect(JSON.parse(d.fields)).toMatchObject({ tags: '["z"]', _add_tags: ["z"], _del_tags: ["y", "x"] });
    const [c] = coalesceOutbox([e(1, "a", { id: "a", tags: '["x"]', _purged: null }), e(2, "a", { tags: '["x","z"]', _add_tags: ["z"], _del_tags: [] })]);
    const merged = JSON.parse(c.fields);
    expect(merged).toMatchObject({ id: "a", tags: '["x","z"]', _purged: null });
    expect(merged).not.toHaveProperty("_add_tags");
  });
});

describe("SYNC-11: toPatch", () => {
  it("sends the row's time for a plain row, and a per-field map for a merged one, without _ts in the fields", () => {
    expect(toPatch({ ...ob(1, "tasks", "a", { title: "x" }), created_at: "T1" })).toEqual({ seq: 1, tbl: "tasks", id: "a", fields: { title: "x" }, ts: "T1" });
    expect(toPatch({ ...ob(2, "tasks", "a", { title: "x", pinned: 1, _ts: { title: "T0", pinned: "T2" } }), created_at: "T2" })).toEqual({
      seq: 2, tbl: "tasks", id: "a", fields: { title: "x", pinned: 1 }, ts: { title: "T0", pinned: "T2" },
    });
    expect(toPatch({ ...ob(2, "tasks", "a", { title: "x", _ts: { title: "T2" } }), created_at: "T2" }).ts).toBe("T2");
  });
});

describe("parentCycleBreaks", () => {
  const breaks = (m: Record<string, string | null>) => parentCycleBreaks(Object.entries(m)).sort();
  it("breaks each loop once, at its smallest id, whatever the order", () => {
    expect(breaks({ x: "y", y: "x" })).toEqual(["x"]);
    expect(breaks({ y: "x", x: "y" })).toEqual(["x"]);
    expect(breaks({ c: "b", b: "a", a: "c", z: "a" })).toEqual(["a"]);
    expect(breaks({ s: "s" })).toEqual(["s"]);
    expect(breaks({ a: "b", b: "a", p: "q", q: "p" })).toEqual(["a", "p"]);
  });
  it("leaves forests, and parents that are gone, alone", () => {
    expect(breaks({ a: "b", b: null, c: "gone", d: "c" })).toEqual([]);
  });
});

describe("TIME-04: zoneToWrite", () => {
  it("writes a known zone that differs from the last write, and nothing else", () => {
    expect(zoneToWrite("America/New_York", null)).toBe("America/New_York");
    expect(zoneToWrite("Asia/Tokyo", "America/New_York")).toBe("Asia/Tokyo");
    expect(zoneToWrite("Asia/Tokyo", "Asia/Tokyo")).toBeNull();
    expect(zoneToWrite("Not/AZone", null)).toBeNull();
    expect(zoneToWrite("", null)).toBeNull();
    expect(zoneToWrite(undefined, null)).toBeNull();
  });
});

describe("classifyVerifyError", () => {
  it("tells a wrong code from an expired one", () => {
    expect(classifyVerifyError({ message: "Token has expired or is invalid", code: "otp_expired", status: 403 }, 60_000)).toBe("wrong");
    expect(classifyVerifyError({ message: "Token has expired or is invalid", code: "otp_expired", status: 403 }, CODE_LIFETIME_MS + 1)).toBe("expired");
    expect(classifyVerifyError({ message: "Email link is invalid or has expired", status: 403 }, null)).toBe("wrong");
    expect(classifyVerifyError({ message: "OTP expired", code: "otp_expired", status: 403 }, null)).toBe("expired");
    expect(classifyVerifyError({ message: "Invalid token", status: 422 }, null)).toBe("wrong");
  });
  it("leaves network and server errors alone", () => {
    expect(classifyVerifyError({ message: "Failed to fetch" }, null)).toBe("other");
    expect(classifyVerifyError({ message: "Internal error", status: 500 }, null)).toBe("other");
  });
});

describe("sign-in and outbox text (D381)", () => {
  it("counts the resend wait down to zero", () => {
    expect(resendWaitSeconds(null, 0)).toBe(0);
    expect(resendWaitSeconds(1000, 1000)).toBe(30);
    expect(resendWaitSeconds(1000, 1000 + 29_001)).toBe(1);
    expect(resendWaitSeconds(1000, 1000 + RESEND_COOLDOWN_MS)).toBe(0);
  });
  it("shows the waiting note only offline, or after a day", () => {
    const now = Date.parse("2026-11-28T12:00:00Z");
    const fresh = { pending: 2, oldest: "2026-11-28T11:00:00Z" };
    expect(waitingNote(fresh, false, now)).toBeNull();
    expect(waitingNote(fresh, true, now)).toMatch(/^2 changes waiting to sync, the oldest from/);
    expect(waitingNote({ pending: 1, oldest: "2026-11-26T11:00:00Z" }, false, now)).toMatch(/^1 change waiting/);
    expect(waitingNote({ pending: 0, oldest: null }, true, now)).toBeNull();
  });
  it("words the first sync's progress", () => expect(progressText({ done: 120, total: 640 })).toBe("Syncing 120 of 640"));
});
