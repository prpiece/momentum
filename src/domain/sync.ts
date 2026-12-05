/*
 * Pure sync rules (v1.1, PLAN D225). The device keeps an outbox of field patches written by
 * SQLite triggers; the server keeps one jsonb row per record and merges patches field by field.
 * This file decides what a pull may overwrite locally and in which order rows are applied.
 */
import { isZone } from "./dates";

/**
 * The zone to write to `profiles.time_zone`, or null for nothing to do: `current` is this device's IANA zone,
 * `written` the last value this launch put on the server. Unknown zones aren't written (the server would refuse them).
 */
export function zoneToWrite(current: string | undefined, written: string | null): string | null {
  return current && current !== written && isZone(current) ? current : null;
}

/** Synced tables in parent-before-child order, with the columns that name a row. */
export const SYNC_TABLES = {
  folders: ["id"],
  lists: ["id"],
  sections: ["id"],
  tags: ["id"],
  tasks: ["id"],
  task_activity: ["id"],
  plan_blocks: ["id"],
  calendar_subscriptions: ["id"],
  calendar_events: ["id"],
  habit_groups: ["id"],
  habits: ["id"],
  habit_checkins: ["habit_id", "date"],
  focus_sessions: ["id"],
  // Retired with the rewards (D256): nothing writes these two any more. They stay listed so v1.1 clients' rows
  // still apply and their triggers match, until a local migration drops them.
  rest_days: ["date"],
  celebrations: ["key"],
} as const;
export type SyncTable = keyof typeof SYNC_TABLES;
/** `settings`/`user` carries the user settings (domain/settings.ts USER_SETTING_KEYS). */
export type SyncTarget = SyncTable | "settings";

export const isSyncTarget = (t: unknown): t is SyncTarget => t === "settings" || (typeof t === "string" && Object.prototype.hasOwnProperty.call(SYNC_TABLES, t));

export type OutboxRow = { seq: number; tbl: string; row_id: string; fields: string };
/** A row as the server returns it: the merged record, tombstoned when `data.deleted_at` is set. */
export type RemoteRow = { tbl: SyncTarget; id: string; data: Record<string, unknown>; version: number };

export type ApplyOp =
  | { kind: "upsert"; tbl: SyncTable; id: string; row: Record<string, unknown> }
  | { kind: "delete"; tbl: SyncTable; id: string; key: Record<string, string> }
  | { kind: "settings"; fields: Record<string, unknown> };

const rowKey = (tbl: string, id: string) => `${tbl}\u0000${id}`;

/** Fields this device changed but hasn't pushed yet, per row. `_delta` stands for the check-in `value`. */
export function pendingFields(outbox: OutboxRow[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const r of outbox) {
    let fields: unknown;
    try {
      fields = JSON.parse(r.fields);
    } catch {
      continue;
    }
    if (typeof fields !== "object" || fields === null) continue;
    const set = out.get(rowKey(r.tbl, r.row_id)) ?? new Set<string>();
    for (const f of Object.keys(fields)) if (f !== "_ts") set.add(f === "_delta" ? "value" : f);
    out.set(rowKey(r.tbl, r.row_id), set);
  }
  return out;
}

/**
 * Turns pulled rows into local writes. Local edits that haven't been pushed win field by field:
 * the push that follows decides those fields on the server. A row with a pending delete or
 * re-create (`deleted_at` pending) is left alone entirely. Only known local columns are written.
 */
export function planApply(remote: RemoteRow[], pending: Map<string, Set<string>>, columns: Record<SyncTable, string[]>): ApplyOp[] {
  // A page can hold a row twice: the record and a personal-layer patch over it (H13). Merge them
  // oldest first, so each field takes its newest value and the highest version labels the result.
  const latest = new Map<string, RemoteRow>();
  for (const r of [...remote].sort((x, y) => x.version - y.version)) {
    const k = rowKey(r.tbl, r.id);
    const prev = latest.get(k);
    latest.set(k, prev ? { ...r, data: { ...prev.data, ...r.data } } : r);
  }
  const deletes: ApplyOp[] = [];
  const upserts: Extract<ApplyOp, { kind: "upsert" }>[] = [];
  const settings: Record<string, unknown> = {};
  // Tasks this batch removes or leaves alone: their activity rows and plan blocks would be orphans (the server doesn't cascade).
  // A task going to the Trash stays, so its change log (the "deleted" entry Undo reads, D371) is kept.
  const goneTasks = new Set<string>();
  for (const r of latest.values()) {
    const mine = pending.get(rowKey(r.tbl, r.id)) ?? new Set<string>();
    if (r.tbl === "tasks" && mine.has("deleted_at")) goneTasks.add(r.id);
    if (mine.has("deleted_at")) continue;
    const fields = Object.fromEntries(Object.entries(r.data).filter(([f]) => !mine.has(f)));
    if (r.tbl === "settings") {
      Object.assign(settings, fields);
      continue;
    }
    const cols = new Set(columns[r.tbl]);
    // Tasks, events and subscriptions keep `deleted_at` locally (the Trash, D121): a trashed record is a
    // soft delete to apply as is. A purge (`_purged`, D333) or a bare tombstone (only the key and
    // `deleted_at`, from older apps and the server's own tombstones) is a hard delete.
    const key: readonly string[] = SYNC_TABLES[r.tbl];
    const bare = r.data._purged === 1 || r.data._purged === true || Object.keys(r.data).every((f) => f === "deleted_at" || key.includes(f));
    if (r.data.deleted_at != null && (bare || !cols.has("deleted_at"))) {
      if (r.tbl === "tasks") goneTasks.add(r.id);
      deletes.push({ kind: "delete", tbl: r.tbl, id: r.id, key: keyFromId(r.tbl, r.id) });
      continue;
    }
    // Key columns always go in, so the upsert can find the row even when a key field is pending.
    const row = Object.fromEntries(Object.entries({ ...fields, ...keyFromId(r.tbl, r.id) }).filter(([c]) => cols.has(c)));
    upserts.push({ kind: "upsert", tbl: r.tbl, id: r.id, row });
  }
  const kept = upserts.filter((o) => !((o.tbl === "task_activity" || o.tbl === "plan_blocks") && typeof o.row.task_id === "string" && goneTasks.has(o.row.task_id)));
  return [...deletes, ...orderUpserts(kept), ...(Object.keys(settings).length ? [{ kind: "settings" as const, fields: settings }] : [])];
}

/** The key columns a row id stands for: the id itself, or `habit_id|date` for check-ins (as the triggers build it). */
export function keyFromId(tbl: SyncTable, id: string): Record<string, string> {
  const cols = SYNC_TABLES[tbl];
  if (cols.length === 1) return { [cols[0]]: id };
  const cut = id.lastIndexOf("|");
  if (cut < 0) return { [cols[0]]: id, [cols[1]]: "" };
  return { [cols[0]]: id.slice(0, cut), [cols[1]]: id.slice(cut + 1) };
}

const TABLE_ORDER = Object.keys(SYNC_TABLES) as SyncTable[];
/** Columns that point at a row of the same table, so parents go first. */
const SELF_REFS: Partial<Record<SyncTable, string[]>> = {
  folders: ["parent_id"],
  tasks: ["parent_id", "recurrence_parent_id"],
  calendar_events: ["recurrence_parent_id"],
};

/** Parents before children: by table, then by depth inside the batch for self-referencing tables. */
function orderUpserts<T extends { tbl: SyncTable; id: string; row: Record<string, unknown> }>(ops: T[]): T[] {
  const byId = new Map(ops.map((o) => [rowKey(o.tbl, o.id), o]));
  const depth = (o: T, n = 0): number => {
    if (n > 50) return n; // a cycle in bad data must not hang
    let d = 0;
    for (const c of SELF_REFS[o.tbl] ?? []) {
      const ref = o.row[c];
      const parent = typeof ref === "string" ? byId.get(rowKey(o.tbl, ref)) : undefined;
      if (parent && parent !== o) d = Math.max(d, depth(parent, n + 1) + 1);
    }
    return d;
  };
  return ops
    .map((o) => ({ o, t: TABLE_ORDER.indexOf(o.tbl), d: depth(o) }))
    .sort((a, b) => a.t - b.t || a.d - b.d)
    .map((x) => x.o);
}

/** Splits the outbox into push calls of at most `maxCount` patches and roughly `maxBytes` (spec: 500 and 1 MB). */
export function pushBatches<T extends OutboxRow>(outbox: T[], maxCount = 500, maxBytes = 1_000_000): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  let bytes = 0;
  for (const r of outbox) {
    const size = r.fields.length + r.row_id.length + 64;
    if (cur.length && (cur.length >= maxCount || bytes + size > maxBytes)) {
      out.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(r);
    bytes += size;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** An outbox row with the local time it was written: the edit time of its fields (SYNC-11). */
export type OutboxEntry = OutboxRow & { created_at: string };
type Fields = Record<string, unknown>;
/** JSON-array columns whose updates carry `_add_<c>`/`_del_<c>` set deltas (as scripts/sync-triggers.mjs SETS). */
const SETS = ["exdates", "tags"];

const parseFields = (s: string): Fields | null => {
  try {
    const v: unknown = JSON.parse(s);
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Fields) : null;
  } catch {
    return null;
  }
};

/**
 * When each column of an outbox row was edited: a merged row keeps its own map in `_ts`, any other row
 * was edited at its `created_at`. Keys starting with `_` (deltas, markers) aren't columns and carry none.
 */
function fieldTimes(f: Fields, at: string): Record<string, string> {
  const own = typeof f._ts === "object" && f._ts !== null ? (f._ts as Record<string, unknown>) : {};
  return Object.fromEntries(Object.keys(f).filter((k) => !k.startsWith("_")).map((k) => [k, typeof own[k] === "string" ? own[k] : at]));
}

/** A delete, a purge or a move to the Trash: the server and other devices read these whole, so they're never merged. */
const isTombstone = (f: Fields) => f.deleted_at != null || f._purged === 1 || f._purged === true;

const strings = (v: unknown) => (Array.isArray(v) ? v : []);

/** `a` then `b` as one patch: the server ends up where applying both in turn would leave it. */
function mergePatch(a: Fields, atA: string, b: Fields, atB: string): Fields {
  const out: Fields = { ...a, ...b };
  if ("_delta" in a && "_delta" in b) out._delta = Number(a._delta) + Number(b._delta);
  else if ("value" in b && !("_delta" in b)) delete out._delta;
  for (const c of SETS) {
    const [ka, kd] = [`_add_${c}`, `_del_${c}`];
    delete out[ka];
    delete out[kd];
    if (!(c in b)) {
      if (ka in a) [out[ka], out[kd]] = [a[ka], a[kd]];
      continue;
    }
    // A plain value (a create, an older app) replaces the set; a delta after it folds into that value.
    if (!(ka in b) || (c in a && !(ka in a))) continue;
    const [aa, ad, ba, bd] = [strings(a[ka]), strings(a[kd]), strings(b[ka]), strings(b[kd])];
    out[ka] = [...new Set([...aa.filter((x) => !bd.includes(x)), ...ba])];
    out[kd] = [...new Set([...ad.filter((x) => !ba.includes(x)), ...bd])];
  }
  out._ts = { ...fieldTimes(a, atA), ...fieldTimes(b, atB) };
  return out;
}

/**
 * SYNC-19: merges runs of consecutive outbox rows for the same record into the run's last row, so a
 * dragged or retyped task queues one patch, not hundreds. Check-in increments add up, set deltas
 * combine, and each field keeps the time it was edited (`_ts`, SYNC-11). Rows up to `sent` may already
 * be on the server (a push that failed after it landed) and are left alone, as are tombstones.
 * ponytail: only adjacent rows merge, so patches never change order against other records (the server's
 * share checks read other rows); merge across rows if interleaved edits keep the outbox long.
 */
export function coalesceOutbox(rows: readonly OutboxEntry[], sent = 0): { seq: number; fields: string; drop: number[] }[] {
  const out: { seq: number; fields: string; drop: number[] }[] = [];
  let run: { row: OutboxEntry; f: Fields; at: string; drop: number[] } | null = null;
  const close = () => {
    if (run?.drop.length) out.push({ seq: run.row.seq, fields: JSON.stringify(run.f), drop: run.drop });
    run = null;
  };
  for (const r of [...rows].sort((x, y) => x.seq - y.seq)) {
    const f = r.seq > sent ? parseFields(r.fields) : null;
    if (!f || isTombstone(f)) {
      close();
      continue;
    }
    if (run && run.row.tbl === r.tbl && run.row.row_id === r.row_id) {
      run = { row: r, f: mergePatch(run.f, run.at, f, r.created_at), at: r.created_at, drop: [...run.drop, run.row.seq] };
      continue;
    }
    close();
    run = { row: r, f, at: r.created_at, drop: [] };
  }
  close();
  return out;
}

/**
 * An outbox row as sync_push takes it: the fields, and when they were edited (`ts`): one time for the
 * whole patch, or a map per field for a merged row. Servers before SYNC-11 ignore `ts`.
 * `offset` (ms, server minus device clock, D365) is added at push time, so edits queued before it was known are corrected too.
 */
export function toPatch(r: OutboxEntry, offset = 0): { seq: number; tbl: string; id: string; fields: Fields; ts: string | Record<string, string> } {
  const shift = (t: string) => (offset && !Number.isNaN(Date.parse(t)) ? new Date(Date.parse(t) + offset).toISOString() : t);
  const { _ts, ...fields } = parseFields(r.fields) ?? {};
  if (typeof _ts !== "object" || _ts === null) return { seq: r.seq, tbl: r.tbl, id: r.row_id, fields, ts: shift(r.created_at) };
  const times = Object.fromEntries(Object.entries(fieldTimes({ ...fields, _ts }, r.created_at)).map(([k, t]) => [k, shift(t)]));
  const one = new Set(Object.values(times));
  return { seq: r.seq, tbl: r.tbl, id: r.row_id, fields, ts: one.size === 1 ? [...one][0] : times };
}

/** Two devices made a tag with the same name: both keep the smaller id, so they converge (D225). */
export const tagWinner = (a: string, b: string) => (a < b ? a : b);

export type ProfileFields = { handle: string | null; display_name: string | null };
/** The profile to show: the fetched one, or, when the fetch failed (offline), the last known one. null = unknown, never "empty". */
export const pickProfile = (fetched: ProfileFields | null, failed: boolean, cached: ProfileFields | null): ProfileFields | null =>
  failed ? cached : (fetched ?? { handle: null, display_name: null });

/**
 * Two devices can each re-parent one of two tasks under the other: `parent_id` merges per field, so
 * both edits survive and the tasks form a loop that no view reaches. Returns the task ids whose
 * parent should be cleared to break every loop (a self-parent too): the smallest id of each loop,
 * so every device makes the same choice. Clearing it leaves a forest, so a second run returns [].
 */
export function parentCycleBreaks(parents: Iterable<[string, string | null]>): string[] {
  const up = new Map(parents);
  const done = new Set<string>();
  const breaks: string[] = [];
  for (const start of up.keys()) {
    const path: string[] = [];
    const at = new Map<string, number>();
    let id: string | null | undefined = start;
    while (id != null && !done.has(id) && !at.has(id)) {
      at.set(id, path.length);
      path.push(id);
      id = up.get(id);
    }
    if (id != null && at.has(id)) breaks.push(path.slice(at.get(id)).reduce((a, b) => (b < a ? b : a)));
    for (const p of path) done.add(p);
  }
  return breaks;
}

/** How long an emailed sign-in code works (SOC-22). */
export const CODE_LIFETIME_MS = 10 * 60_000;
export type VerifyFailure = "wrong" | "expired" | "other";
/**
 * Sorts a failed code check into "wrong", "expired" or "other" (network, server). The server words
 * both as "expired or invalid", so when it says both, `sentAgoMs` (how long ago the code was sent, null
 * when unknown) decides: past the lifetime means expired.
 */
export function classifyVerifyError(e: { message: string; code?: string; status?: number }, sentAgoMs: number | null): VerifyFailure {
  const expired = e.code === "otp_expired" || /expired/i.test(e.message);
  const invalid = /invalid|incorrect/i.test(e.message);
  if (expired && invalid) return sentAgoMs !== null && sentAgoMs >= CODE_LIFETIME_MS ? "expired" : "wrong";
  if (expired) return "expired";
  if (invalid) return "wrong";
  return "other";
}

/** "Send a new code" waits this long after a code goes out (client-side; the server's email limit is the real one, D259). */
export const RESEND_COOLDOWN_MS = 30_000;
/** Whole seconds until a new code may be sent; 0 when it may. */
export const resendWaitSeconds = (sentAt: number | null, now: number) => (sentAt === null ? 0 : Math.max(0, Math.ceil((sentAt + RESEND_COOLDOWN_MS - now) / 1000)));

/** The first sync's progress as a line: "Syncing 120 of 640". */
export const progressText = (p: { done: number; total: number }) => `Syncing ${p.done} of ${p.total}`;

/** The phone's "waiting to sync" line (offline-merge spec): only when offline with changes waiting, or when the oldest has waited over a day. */
export function waitingNote(h: { pending: number; oldest: string | null }, offline: boolean, now: number): string | null {
  if (h.pending <= 0) return null;
  const since = h.oldest ? Date.parse(h.oldest) : NaN;
  if (!offline && !(now - since > 86_400_000)) return null;
  const n = `${h.pending} ${h.pending === 1 ? "change" : "changes"} waiting to sync`;
  return Number.isNaN(since) ? `${n}.` : `${n}, the oldest from ${new Date(since).toLocaleDateString([], { day: "numeric", month: "short" })}.`;
}
