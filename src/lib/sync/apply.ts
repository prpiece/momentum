// Applying pulled rows to the local database (split from engine.ts).
import type { Driver } from "../../db/client";
import { isSyncTarget, parentCycleBreaks, tagWinner, SYNC_TABLES, type ApplyOp, type RemoteRow, type SyncTable } from "../../domain/sync";
import { INBOX_ID } from "../../domain/types";

export const setState = (d: Driver, key: string, value: string) =>
  d.execute("INSERT INTO sync_state (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [key, value]);

export function parseRemote(v: unknown): RemoteRow[] | null {
  if (!Array.isArray(v)) return null;
  const out: RemoteRow[] = [];
  for (const x of v) {
    if (typeof x !== "object" || x === null) return null;
    const r = x as Record<string, unknown>;
    if (typeof r.id !== "string" || typeof r.version !== "number" || typeof r.data !== "object" || r.data === null || Array.isArray(r.data)) return null;
    if (!isSyncTarget(r.tbl)) continue; // a table a newer client added: not ours to apply
    out.push({ tbl: r.tbl, id: r.id, data: r.data as Record<string, unknown>, version: r.version });
  }
  return out;
}

export async function columnsOf(d: Driver): Promise<Record<SyncTable, string[]>> {
  const entries = await Promise.all(
    (Object.keys(SYNC_TABLES) as SyncTable[]).map(async (t) => [t, (await d.select<{ name: string }[]>(`PRAGMA table_info(${t})`)).map((c) => c.name)] as const),
  );
  return Object.fromEntries(entries) as Record<SyncTable, string[]>;
}

const where = (key: Record<string, unknown>, from = 1) => Object.keys(key).map((c, i) => `${c} = $${i + from}`).join(" AND ");

type Upsert = Extract<ApplyOp, { kind: "upsert" }>;
const exists = async (d: Driver, tbl: string, id: unknown) => (await d.select<unknown[]>(`SELECT 1 FROM ${tbl} WHERE id = $1`, [id])).length > 0;

/**
 * A task record can name a list, parent or section this device never received (seen live: a list
 * whose create never reached the server). Rather than failing the foreign key on every sync, the
 * task goes to the Inbox and loses the missing parent or section. A record for a task that isn't
 * here and lacks what a task needs (a fragment of later edits) has nothing to build: skip it (null).
 */
async function resolveTaskRefs(d: Driver, op: Upsert): Promise<Upsert | null> {
  const row = { ...op.row };
  if (!(await exists(d, "tasks", op.id)) && (row.title == null || row.list_id == null)) {
    console.warn(`sync: skipped an incomplete record for task ${op.id}`);
    return null;
  }
  const missing: string[] = [];
  for (const [col, tbl, to] of [["list_id", "lists", INBOX_ID], ["parent_id", "tasks", null], ["section_id", "sections", null]] as const) {
    if (row[col] == null || (await exists(d, tbl, row[col]))) continue;
    missing.push(`${tbl}|${String(row[col])}`);
    row[col] = to;
  }
  // Remember what's missing: when it arrives, the next pull starts over so the task moves to it (SYNC-10).
  if (missing.length) await setState(d, "awaiting", JSON.stringify([...new Set([...(await awaiting(d)), ...missing])]));
  return { ...op, row };
}

/** Lists, tasks and sections that pulled tasks named before this device had them (`tbl|id`). */
async function awaiting(d: Driver): Promise<string[]> {
  const [r] = await d.select<{ value: string }[]>("SELECT value FROM sync_state WHERE key = 'awaiting'");
  try {
    const v: unknown = JSON.parse(r?.value ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Drops the awaited rows that are here now; true when any arrived. */
export async function settleAwaiting(d: Driver): Promise<boolean> {
  const waiting = await awaiting(d);
  if (!waiting.length) return false;
  const left: string[] = [];
  for (const k of waiting) {
    const [tbl, id] = [k.slice(0, k.indexOf("|")), k.slice(k.indexOf("|") + 1)];
    if ((tbl === "lists" || tbl === "tasks" || tbl === "sections") && !(await exists(d, tbl, id))) left.push(k);
  }
  if (left.length === waiting.length) return false;
  await setState(d, "awaiting", JSON.stringify(left));
  return true;
}

/**
 * A remote list or task delete would cascade away tasks here that the server has never seen (their create
 * is still in the outbox), and the push would then upload them alive (SYNC-07). Keep them, in the Inbox or
 * at the top level, and push that move, so every device ends up the same.
 */
async function keepUnpushedChildren(d: Driver, tbl: "lists" | "tasks", id: string) {
  const patch = tbl === "lists" ? { list_id: INBOX_ID, section_id: null } : { parent_id: null };
  const kids = await d.select<{ id: string }[]>(
    `SELECT id FROM tasks WHERE ${tbl === "lists" ? "list_id" : "parent_id"} = $1
       AND EXISTS (SELECT 1 FROM sync_outbox o WHERE o.tbl = 'tasks' AND o.row_id = tasks.id AND json_type(o.fields, '$.id') IS NOT NULL)`,
    [id],
  );
  for (const k of kids) {
    await d.execute(`UPDATE tasks SET ${Object.keys(patch).map((c, i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [k.id, ...Object.values(patch)]);
    await d.execute("INSERT INTO sync_outbox (tbl, row_id, fields, created_at) VALUES ('tasks', $1, $2, $3)", [k.id, JSON.stringify(patch), new Date().toISOString()]);
  }
}

/**
 * Merged `parent_id` edits from two devices can loop (X under Y, Y under X) and hide both tasks.
 * Break each loop at its smallest id. Run with the triggers on, so the fix is queued and pushed:
 * every device makes the same choice, so they converge.
 */
export async function repairTaskCycles(d: Driver): Promise<number> {
  const rows = await d.select<{ id: string; parent_id: string | null }[]>("SELECT id, parent_id FROM tasks WHERE parent_id IS NOT NULL");
  const breaks = parentCycleBreaks(rows.map((r) => [r.id, r.parent_id]));
  for (const id of breaks) await d.execute("UPDATE tasks SET parent_id = NULL WHERE id = $1", [id]);
  return breaks.length;
}

/** Applies one op; returns an issue instead of throwing, so one bad row never blocks the rest. */
export async function applyOp(d: Driver, op: Exclude<ApplyOp, { kind: "settings" }>): Promise<string | null> {
  try {
    if (op.kind === "delete") {
      if (op.tbl === "lists" || op.tbl === "tasks") await keepUnpushedChildren(d, op.tbl, op.id);
      await d.execute(`DELETE FROM ${op.tbl} WHERE ${where(op.key)}`, Object.values(op.key));
      return null;
    }
    // A trashed record for a row this device doesn't have stays gone: it was purged here (a purge elsewhere
    // looks the same), and bringing it back would start another 30 days in the Trash.
    if (op.row.deleted_at != null && !(await exists(d, op.tbl, op.id))) return null;
    // Partial container_placement updates for a deleted/missing shared list or folder lack `name`: skip instead of failing NOT NULL.
    if ((op.tbl === "lists" || op.tbl === "folders") && op.row.name == null && !(await exists(d, op.tbl, op.id))) {
      console.warn(`sync: skipped an incomplete record for ${op.tbl} ${op.id}`);
      return null;
    }
    const up = op.tbl === "tasks" ? await resolveTaskRefs(d, op) : op;
    if (!up) return null;
    const key = SYNC_TABLES[up.tbl];
    const cols = Object.keys(up.row);
    const rest = cols.filter((c) => !(key as readonly string[]).includes(c));
    const p = (c: string) => `$${cols.indexOf(c) + 1}`;
    const match = key.map((c) => `${c} = ${p(c)}`).join(" AND ");
    // Fields with pending local edits are left out of the row, so it can lack NOT NULL columns
    // (updated_at, title). SQLite checks NOT NULL before ON CONFLICT, so an upsert would fail:
    // update the row in place, and insert only when there is none.
    const guards = [`NOT EXISTS (SELECT 1 FROM ${op.tbl} WHERE ${match})`];
    // Activity and plan blocks whose task is gone locally (purged, or tombstoned elsewhere) are skipped, not an error.
    if ((op.tbl === "task_activity" || op.tbl === "plan_blocks") && cols.includes("task_id")) guards.push(`EXISTS (SELECT 1 FROM tasks WHERE id = ${p("task_id")})`);
    const insert = `INSERT INTO ${op.tbl} (${cols.join(", ")}) SELECT ${cols.map(p).join(", ")} WHERE ${guards.join(" AND ")}`;
    const update = `UPDATE ${op.tbl} SET ${rest.map((c) => `${c} = ${p(c)}`).join(", ")} WHERE ${match}`;
    const run = async () => {
      if (rest.length) {
        const res = await d.execute(update, Object.values(up.row));
        if (res.rowsAffected > 0) return;
      }
      await d.execute(insert, Object.values(up.row));
    };
    try {
      await run();
    } catch (err) {
      if (op.tbl !== "tags" || !/UNIQUE/i.test(String(err))) throw err;
      // Same tag name made on two devices: both keep the smaller id and tombstone the other (D225).
      const [mine] = await d.select<{ id: string }[]>("SELECT id FROM tags WHERE name = $1 COLLATE NOCASE", [up.row.name]);
      if (!mine) throw err;
      const winner = tagWinner(mine.id, op.id);
      const loser = winner === mine.id ? op.id : mine.id;
      const now = new Date().toISOString();
      await d.execute("INSERT INTO sync_outbox (tbl, row_id, fields, created_at) VALUES ('tags', $1, json_object('deleted_at', $2), $2)", [loser, now]);
      // Tasks hold tag ids: move this device's tasks to the winner and push that, so no device loses the tag.
      const tagged = await d.select<{ id: string; tags: string }[]>(
        "SELECT id, tags FROM tasks WHERE EXISTS (SELECT 1 FROM json_each(tasks.tags) WHERE value = $1)",
        [loser],
      );
      for (const t of tagged) {
        const had: unknown = JSON.parse(t.tags);
        const tags = JSON.stringify([...new Set((Array.isArray(had) ? had : []).map((x) => (x === loser ? winner : x)))]);
        await d.execute("UPDATE tasks SET tags = $1 WHERE id = $2", [tags, t.id]);
        // With the set delta, so the server merges it into tag edits made elsewhere (SYNC-08).
        const delta = JSON.stringify({ tags, _add_tags: [winner], _del_tags: [loser] });
        await d.execute("INSERT INTO sync_outbox (tbl, row_id, fields, created_at) VALUES ('tasks', $1, $2, $3)", [t.id, delta, now]);
      }
      if (loser === mine.id) {
        await d.execute("DELETE FROM tags WHERE id = $1", [mine.id]);
        await run();
      }
    }
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}
