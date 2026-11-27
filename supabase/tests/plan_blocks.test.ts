/*
 * Auto-plan blocks (D369) sync like any personal record: they push and pull for their owner, a tombstone removes
 * them, and nobody else reads them, not even a member of the shared list the task is in.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { list, pull, replica, row, rpc, send, task, uid, user, type User } from "./helpers";

let O: User, E: User, S: User;
const L = uid(), t = uid(), blockId = `${t}@2026-12-01T14:00:00.000Z`;
const block = { tbl: "plan_blocks", id: blockId, fields: { id: blockId, task_id: t, occurrence_key: null, chunk: 1, chunks: 2, start_at: "2026-12-01T14:00:00.000Z", end_at: "2026-12-01T15:00:00.000Z", revision: 5, deleted_at: null } };

beforeAll(async () => {
  [O, E, S] = await Promise.all([user(), user(), user()]);
  expect((await send(O.db, list(L), task(t, L))).refused).toEqual([]);
  const share = await rpc<string>(O.db, "create_share", { p_kind: "list", p_container: L });
  const code = await rpc<string>(O.db, "create_share_invite", { p_share: share, p_role: "editor" });
  await rpc(E.db, "redeem_invite", { p_code: code });
});

describe("plan blocks", () => {
  it("push and pull for the owner", async () => {
    expect((await send(O.db, block)).refused).toEqual([]);
    expect(await row(O.db, "plan_blocks", blockId)).toMatchObject({ task_id: t, chunk: 1, chunks: 2, revision: 5 });
    expect((await send(O.db, { tbl: "plan_blocks", id: blockId, fields: { revision: 6 } })).refused).toEqual([]);
    expect((await row(O.db, "plan_blocks", blockId))?.revision).toBe(6);
  });

  it("stay with the account that planned them, even for a task in a shared list", async () => {
    expect(await row(E.db, "tasks", t)).toBeDefined(); // the member sees the task
    for (const other of [E, S]) {
      expect((await pull(other.db)).some((r) => r.tbl === "plan_blocks")).toBe(false);
      expect((await other.db.from("sync_rows").select("id").eq("tbl", "plan_blocks")).data).toEqual([]);
    }
    // The member's own block for the same task lands in the member's namespace, not the owner's.
    const mine = `${t}@2026-12-02T14:00:00.000Z`;
    expect((await send(E.db, { ...block, id: mine, fields: { ...block.fields, id: mine } })).refused).toEqual([]);
    expect(await row(E.db, "plan_blocks", mine)).toBeDefined();
    expect(await row(O.db, "plan_blocks", mine)).toBeUndefined();
  });

  it("a tombstone removes the block", async () => {
    await send(O.db, { tbl: "plan_blocks", id: blockId, fields: { deleted_at: "2026-12-01T16:00:00.000Z" } });
    expect((await replica(O.db)).has(`plan_blocks/${blockId}`)).toBe(false);
  });
});
