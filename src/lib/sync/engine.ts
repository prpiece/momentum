/*
 * Sync engine (v1.1, PLAN D225): push the outbox, pull what changed, apply it, refresh the stores.
 * Pure rules live in domain/sync.ts; this file is the I/O around them. Main window only.
 */
import { create } from "zustand";
import { onWrite, select, transact, write, type Driver } from "../../db/client";
import { saveSettings } from "../../db/settings";
import { DEFAULT_SETTINGS, USER_SETTING_KEYS, withRemoteSettings } from "../../domain/settings";
import { coalesceOutbox, pendingFields, planApply, pushBatches, SYNC_TABLES, toPatch, zoneToWrite, type OutboxEntry, type OutboxRow, type RemoteRow, type SyncTable } from "../../domain/sync";
import { hydrate, setEventHook } from "../../stores/data";
import { hydrateFocus, useFocus } from "../../stores/focus";
import { hydrateHabits } from "../../stores/habits";
import { dismissMoveNote, hydratePlan, usePlan } from "../../stores/plan";
import { closePlanStudying } from "../../stores/study";
import { hydrateSubscriptions } from "../../stores/subscriptions";
import { useSettings } from "../../stores/settings";
import { toast } from "../../stores/toast";
import { useUndo } from "../../stores/undo";
import { applyOp, columnsOf, parseRemote, repairTaskCycles, setState, settleAwaiting } from "./apply";
import { restoreSession, supabase, syncConfigured } from "./supabase";

/** The local schema this client speaks (latest migration); the server refuses older clients (spec, "Version skew"). */
export const CLIENT_SCHEMA = 19;
const PAGE = 1000;
/** Pulled rows that failed to apply, kept to try again (more than this makes the cursor wait for the rest). */
const RETRY_MAX = 500;

export type SyncStatus =
  | { kind: "off" }
  | { kind: "idle"; at: string | null }
  | { kind: "syncing" }
  | { kind: "offline" }
  | { kind: "error"; message: string }
  | { kind: "updateRequired" };
export type SyncIssue = { at: string; tbl: string; id: string; reason: string };

/** Changes waiting in the outbox (and since when), and when a push last reached the server (SYNC-18). */
export type SyncHealth = { pending: number; oldest: string | null; pushedAt: string | null };

/** The first sync after sign-in: changes sent so far of those queued (D381). Null at any other time. */
export type SyncProgress = { done: number; total: number };

export const useSync = create<{ status: SyncStatus; account: string | null; issues: SyncIssue[]; health: SyncHealth; progress: SyncProgress | null }>(() => ({
  status: { kind: "off" },
  account: null,
  issues: [],
  health: { pending: 0, oldest: null, pushedAt: null },
  progress: null,
}));

async function refreshHealth() {
  try {
    const [o] = await select<{ n: number; oldest: string | null }>("SELECT count(*) AS n, min(created_at) AS oldest FROM sync_outbox");
    const pending = o?.n ?? 0;
    const p = useSync.getState().progress;
    useSync.setState({
      health: { pending, oldest: o?.oldest ?? null, pushedAt: await state("pushed_at") },
      ...(p && { progress: { total: p.total, done: Math.max(0, p.total - pending) } }),
    });
  } catch (err) {
    console.error("Couldn't read the sync queue", err);
  }
}

// ---------- local sync state ----------

export async function state(key: string): Promise<string | null> {
  const rows = await select<{ value: string }>("SELECT value FROM sync_state WHERE key = $1", [key]);
  return rows[0]?.value ?? null;
}
/** Copies the database aside before sign-in replaces or removes data. Each app plugs in its own (it knows where backups go). */
let snapshotDatabase: (reason: string) => Promise<unknown> = async () => undefined;
export const setSnapshot = (fn: typeof snapshotDatabase) => void (snapshotDatabase = fn);


export { repairTaskCycles, applyOp };
export const setLocalState = (key: string, value: string) =>
  write(["INSERT INTO sync_state (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [key, value]]);
/** Atomically read-modify-write a `sync_state` key inside `transact` (avoids lost-update races). */
export const updateLocalState = (key: string, fn: (current: string | null) => string) =>
  transact(async (d) => {
    const [row] = await d.select<{ value: string }[]>("SELECT value FROM sync_state WHERE key = $1", [key]);
    await setState(d, key, fn(row?.value ?? null));
  });

const wipeListeners = new Set<() => void | Promise<void>>();
/** Register desktop-only cleanup (UI dialogs, reminder scheduler) to run on `wipeLocal()`. */
export const onWipe = (fn: () => void | Promise<void>) => {
  wipeListeners.add(fn);
  return () => void wipeListeners.delete(fn);
};

let syncPaused = false;
/** Pauses sync triggers and waits for any active sync to finish while `fn` runs (e.g. backup restore). */
export async function withSyncPaused<T>(fn: () => Promise<T>): Promise<T> {
  syncPaused = true;
  if (running) await running.catch(() => undefined);
  try {
    return await fn();
  } finally {
    syncPaused = false;
  }
}

/**
 * Where this machine keeps its device id outside the database file (desktop: the OS keychain), so a database
 * copied to another machine is always caught: its id isn't the one kept here (SYNC-06, D335). Each app plugs in its own.
 */
export type DeviceStore = { get(): Promise<string | null>; set(id: string): Promise<unknown> };
let deviceStore: DeviceStore | null = null;
/** The id already checked against the store this launch (also used by Realtime echo filtering). */
let verified: string | null = null;
let currentDevice: string | null = null;
export const setDeviceStore = (s: DeviceStore | null) => {
  deviceStore = s;
  verified = null;
};

/** This device's id in the account's device list: the database's, while it matches the one this machine keeps. */
export async function deviceId(): Promise<string> {
  const have = await state("device_id");
  if (have && (have === verified || !deviceStore)) return (currentDevice = have);
  // An unreadable store trusts the file (the seq check in push still catches a restore).
  if (have && (await deviceStore!.get().catch(() => have)) === have) return (currentDevice = verified = have);
  return newDeviceId();
}

async function newDeviceId(): Promise<string> {
  const id = crypto.randomUUID();
  await transact((d) => setState(d, "device_id", id));
  await deviceStore?.set(id).catch((e) => console.error("Couldn't keep the device id", e));
  verified = id;
  currentDevice = id;
  return id;
}

/** Settings → Account → Sync issues → Clear: the list is history, not state to act on. */
export async function clearSyncIssues() {
  useSync.setState({ issues: [] });
  await transact((d) => setState(d, "issues", "[]"));
}

async function addIssues(found: SyncIssue[]) {
  if (!found.length) return;
  const issues = [...found, ...useSync.getState().issues].slice(0, 50);
  useSync.setState({ issues });
  await transact((d) => setState(d, "issues", JSON.stringify(issues)));
}

// ---------- push ----------

type PushResult = { last_seq: number; refused: { seq: number; tbl: string; id: string; reason: string }[]; now: number | null } | { error: "update_required" };

/** Boundary check on the RPC response. */
function parsePush(v: unknown): PushResult | null {
  if (typeof v !== "object" || v === null) return null;
  const r = v as Record<string, unknown>;
  if (r.error === "update_required") return { error: "update_required" };
  if (typeof r.last_seq !== "number" || !Array.isArray(r.refused)) return null;
  const refused = r.refused.filter(
    (x): x is { seq: number; tbl: string; id: string; reason: string } =>
      typeof x === "object" && x !== null && typeof x.seq === "number" && typeof x.reason === "string",
  );
  // The server's clock (D365); servers before it send none.
  const now = typeof r.now === "string" ? Date.parse(r.now) : NaN;
  return { last_seq: r.last_seq, refused, now: Number.isNaN(now) ? null : now };
}

/**
 * Merges consecutive patches to the same record (SYNC-19, domain/sync.ts coalesceOutbox). Rows a push
 * already sent (`sent_seq`) stay as they are: the server may have them, and a merged row would apply twice.
 */
async function compactOutbox() {
  await transact(async (d) => {
    const [s] = await d.select<{ value: string }[]>("SELECT value FROM sync_state WHERE key = 'sent_seq'");
    const sent = Number(s?.value ?? 0);
    const rows = await d.select<OutboxEntry[]>("SELECT seq, tbl, row_id, fields, created_at FROM sync_outbox WHERE seq > $1 ORDER BY seq", [sent]);
    for (const m of coalesceOutbox(rows, sent)) {
      await d.execute("UPDATE sync_outbox SET fields = $1 WHERE seq = $2", [m.fields, m.seq]);
      await d.execute("DELETE FROM sync_outbox WHERE seq IN (SELECT value FROM json_each($1))", [JSON.stringify(m.drop)]);
    }
  });
}

const MAX_PATCH_BYTES = 1_000_000;
const isClientReject = (err: unknown) => {
  if (typeof err !== "object" || err === null) return false;
  const s = (err as { status?: unknown }).status;
  return s === 413 || s === 400;
};

async function quarantineRow(row: OutboxEntry, reason: string) {
  await transact((d) => d.execute("DELETE FROM sync_outbox WHERE seq = $1", [row.seq]));
  await addIssues([{ at: new Date().toISOString(), tbl: row.tbl, id: row.row_id, reason }]);
  await refreshHealth();
}

async function push(device: string): Promise<"ok" | "updateRequired"> {
  const started = session;
  await compactOutbox();
  pages: for (;;) {
    const rows = await select<OutboxEntry>("SELECT seq, tbl, row_id, fields, created_at FROM sync_outbox ORDER BY seq LIMIT 5000");
    if (!rows.length) return "ok";
    // Drop any single oversized patch (>1 MB) before it permanently poisons the outbox with HTTP 413.
    let quarantined = false;
    for (const r of rows) {
      if (r.fields.length > MAX_PATCH_BYTES) {
        await quarantineRow(r, "Change is too large to sync (>1 MB).");
        quarantined = true;
      }
    }
    if (quarantined) continue pages;
    // The highest seq this database ever made. The server can only be ahead of it when this file is a copy or a
    // restored backup that shares its device id with the original (SYNC-06).
    // A copy that has since made more seqs than the original is caught by the id kept outside the file (deviceId).
    const [made] = await select<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'sync_outbox'");
    // Server minus device clock, learned from the last push (D365); 0 until this device has reached the server.
    let offset = Number((await state("clock_offset")) ?? 0) || 0;
    const queue = [...pushBatches(rows)];
    while (queue.length) {
      const batch = queue.shift()!;
      // Each patch says when its fields were edited, so the server keeps the newest edit of each field (SYNC-11).
      const patches = batch.map((r) => toPatch(r, offset));
      // Signed out (and maybe into another account) since these rows were read: they are not this session's to send (SYNC-04).
      if (session !== started) return "ok";
      await transact((d) => setState(d, "sent_seq", String(batch[batch.length - 1].seq)));
      const sentAt = Date.now();
      const { data, error } = await supabase.rpc("sync_push", { p_device: device, p_schema: CLIENT_SCHEMA, p_patches: patches });
      const midpoint = (sentAt + Date.now()) / 2;
      if (error) {
        if (isClientReject(error)) {
          if (batch.length > 1) {
            const mid = Math.ceil(batch.length / 2);
            queue.unshift(batch.slice(0, mid), batch.slice(mid));
            continue;
          }
          await quarantineRow(batch[0], error instanceof Error ? error.message : String((error as { message?: unknown }).message ?? error));
          continue;
        }
        throw error;
      }
      if (session !== started) return "ok"; // the wipe took the outbox: its seqs must not be deleted again
      const res = parsePush(data);
      if (!res) throw new Error("Unexpected reply from the sync server");
      if ("error" in res) return "updateRequired";
      if (res.last_seq > (made?.seq ?? 0)) {
        // The server skipped these patches as seen before: push them again as a new device (field merges replay safely).
        device = await newDeviceId();
        named = false;
        // An increment isn't safe to replay: the server may have counted it already. Send the local total instead (an absolute value is).
        await transact(async (d) => {
          const local = "SELECT c.value FROM habit_checkins c WHERE c.habit_id || '|' || c.date = sync_outbox.row_id";
          const queued = "tbl = 'habit_checkins' AND json_type(fields, '$._delta') IS NOT NULL";
          await d.execute(`UPDATE sync_outbox SET fields = json_remove(json_set(fields, '$.value', (${local})), '$._delta') WHERE ${queued} AND EXISTS (${local})`);
          await d.execute(`UPDATE sync_outbox SET fields = json_remove(fields, '$._delta') WHERE ${queued}`); // check-in gone here: its delete is queued too
        });
        continue pages;
      }
      const at = new Date().toISOString();
      // ponytail: one constant offset (a clock drifts slowly); measure per edit if devices change their clock often.
      if (res.now !== null) offset = Math.round(res.now - midpoint);
      await transact(async (d) => {
        await d.execute("DELETE FROM sync_outbox WHERE seq <= $1", [res.last_seq]);
        await setState(d, "pushed_at", at);
        if (res.now !== null) await setState(d, "clock_offset", String(offset));
      });
      await addIssues(res.refused.map((x) => ({ at, tbl: String(x.tbl), id: String(x.id), reason: x.reason })));
      await refreshHealth(); // the count (and the first sync's progress) moves with each batch
    }
    if (rows.length < 5000) return "ok";
  }
}

// ---------- pull ----------

/** Pulls what the server has changed and applies it; returns the rows it received. */
async function pull(): Promise<RemoteRow[]> {
  const started = session;
  let cursor = Number((await state("cursor")) ?? 0);
  const remote: RemoteRow[] = [];
  for (;;) {
    const { data, error } = await supabase.rpc("sync_pull", { p_cursor: cursor, p_limit: PAGE });
    if (error) throw error;
    const page = parseRemote(data);
    if (!page) throw new Error("Unexpected reply from the sync server");
    remote.push(...page);
    // parseRemote checked every row has a numeric version; the cursor needs the raw page (it includes tables we skip).
    const rows: { version: number }[] = Array.isArray(data) ? data : [];
    const last = rows[rows.length - 1];
    if (last) cursor = last.version;
    if (rows.length < PAGE) break;
  }
  // Rows that failed to apply before go in again, oldest version first, so anything newer still wins (SYNC-17).
  let retry: RemoteRow[] = [];
  try {
    retry = parseRemote(JSON.parse((await state("retry")) ?? "[]")) ?? [];
  } catch {
    /* a bad list only loses the retries */
  }
  if (!remote.length && !retry.length) {
    // Loops already in this database (made before the repair existed) get fixed once per session, even when nothing arrives.
    if (!cyclesChecked) {
      const broke = await transact(async (d) => (session === started ? repairTaskCycles(d) : 0));
      if (session === started) {
        cyclesChecked = true;
        if (broke) {
          again = true; // the break was written outside the write trigger: push it in this run
          await hydrate(false);
        }
      }
    }
    return [];
  }
  const retried = new Set(retry.map((r) => `${r.tbl}|${r.id}`));
  const incoming = [...retry, ...remote];

  const at = new Date().toISOString();
  // A settings change still waiting on its debounce goes into the outbox first, so it wins like any pending edit.
  await useSettings.getState().flush();
  let broke = false;
  const applied = await transact(async (d) => {
    // Signed out while this pull was on the wire: the old account's rows must not land (SYNC-04).
    if (session !== started) return null;
    const outbox = await d.select<OutboxRow[]>("SELECT seq, tbl, row_id, fields FROM sync_outbox");
    const ops = planApply(incoming, pendingFields(outbox), await columnsOf(d));
    const issues: SyncIssue[] = [];
    let settings: Record<string, unknown> | null = null;
    // The triggers must not send other devices' changes back to the server.
    await setState(d, "record", "0");
    try {
      for (const op of ops) {
        if (op.kind === "settings") {
          settings = op.fields;
          continue;
        }
        const reason = await applyOp(d, op);
        if (reason) issues.push({ at, tbl: op.tbl, id: op.id, reason });
      }
    } finally {
      await setState(d, "record", "1");
    }
    // Only a pull that brought tasks can have made a loop; the first pull of a session checks regardless.
    if (!cyclesChecked || incoming.some((r) => r.tbl === "tasks")) broke = (await repairTaskCycles(d)) > 0;
    // Keep what failed, with its data, to apply again on the next pull; report each row once.
    // Only 500 are kept. The cursor stops before the oldest one dropped, so the next pull fetches it again instead of losing it.
    // ponytail: a row that never applies keeps the cursor there, so each pull refetches from it (its issue is shown once); add an age limit if that bites.
    const failed = new Set(issues.map((i) => `${i.tbl}|${i.id}`));
    // Deduplicate failed rows by (tbl, id) so repeated remote edits to one unapplyable row can't fill RETRY_MAX and stall cursor.
    const failedMap = new Map<string, RemoteRow>();
    for (const r of incoming) {
      const k = `${r.tbl}|${r.id}`;
      if (!failed.has(k)) continue;
      const prev = failedMap.get(k);
      failedMap.set(k, prev ? { ...r, version: Math.max(prev.version, r.version), data: { ...prev.data, ...r.data } } : r);
    }
    const failedRows = [...failedMap.values()];
    const dropped = failedRows.slice(0, -RETRY_MAX);
    if (dropped.length) cursor = Math.min(cursor, Math.min(...dropped.map((r) => r.version)) - 1);
    await setState(d, "retry", JSON.stringify(failedRows.slice(-RETRY_MAX)));
    // ponytail: a whole re-pull when an awaited list or parent arrives; rare. Re-request by id if it gets costly.
    if (await settleAwaiting(d)) {
      cursor = 0;
      again = true;
    }
    await setState(d, "cursor", String(cursor));
    await setState(d, "cursor_schema", String(CLIENT_SCHEMA));
    const known = new Set(useSync.getState().issues.map((i) => `${i.tbl}|${i.id}`));
    return { settings, issues: issues.filter((i) => !retried.has(`${i.tbl}|${i.id}`) && !known.has(`${i.tbl}|${i.id}`)) };
  });
  if (!applied) return [];
  const { settings, issues } = applied;
  cyclesChecked = true;
  if (broke) again = true;
  await addIssues(issues);
  if (settings) {
    const next = withRemoteSettings(useSettings.getState().settings, settings);
    useSettings.setState({ settings: next });
    await saveSettings(next, false);
  }
  await Promise.all([hydrate(false), hydrateHabits(), hydrateFocus(), hydrateSubscriptions(false), hydratePlan()]);
  return remote;
}

// ---------- scheduling ----------

let running: Promise<void> | null = null;
let again = false;
/** Bumped by signOut: a run that started before it writes nothing more (SYNC-04). */
let session = 0;
/** Whether this session has looked for parent loops yet (see `pull`). */
let cyclesChecked = false;

/** Push then pull. Overlapping calls coalesce into one follow-up run. */
export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await runOnce();
      await refreshHealth();
    } while (again);
  })().finally(() => (running = null));
  return running;
}

/**
 * What sync needs from the app it runs in (PLAN D229): the platform name for the device list,
 * whether the network is up, and when to sync again (back online; on the phone, back in front).
 * `afterPush` runs in the background once the server has this device's records (desktop: note image uploads, D291).
 */
export type SyncHost = { platform: string | null; online(): boolean; watch(sync: () => void): () => void; afterPush?(): void };
let host: SyncHost = { platform: null, online: () => true, watch: () => () => undefined };
export const setSyncHost = (h: SyncHost) => void (host = h);

let named = false;
/**
 * Names this device's platform for the device list, once per launch. The row only exists after
 * a push that carried patches, so this retries on later runs until the update finds it.
 */
async function namePlatform(device: string): Promise<boolean> {
  const { platform } = host;
  if (!platform) return true;
  const { data, error } = await supabase.from("devices").update({ platform }).eq("id", device).select("id");
  return !error && !!data?.length;
}

let zoneWritten: string | null = null;
/**
 * Keeps `profiles.time_zone` at this device's zone: the server parses chat times and sends digests in it. Writes only
 * when it changed since the last write this launch, and retries on the next sync if it fails (offline). With several
 * devices in different zones the one that synced last wins. Upsert, since an account may have no profile row yet.
 */
async function writeZone(account: string) {
  const zone = zoneToWrite(Intl.DateTimeFormat().resolvedOptions().timeZone, zoneWritten);
  if (!zone) return;
  const started = session;
  const { error } = await supabase.from("profiles").upsert({ id: account, time_zone: zone });
  if (!error && session === started) zoneWritten = zone; // a sign-out meanwhile reset it for the next account
}

/** PostgREST's "JWT expired" codes. */
export const isExpiredJwt = (err: unknown) => typeof err === "object" && err !== null && "code" in err && (err.code === "PGRST301" || err.code === "PGRST303");

/** The server ended this session (signed out everywhere, revoked): keep the data, ask to sign in again. */
async function endedSession() {
  await signOut("keep");
  toast("You were signed out. Your data is still on this device; sign in again to keep syncing.");
}

/** Set while enableSync's first pull and queueing run: the account already shows, but no other run may start (D381). */
let firstSyncing = false;

async function runOnce() {
  if (!useSync.getState().account || firstSyncing || syncPaused) return;
  const started = session;
  if (!host.online()) return useSync.setState({ status: { kind: "offline" } });
  if (!(await supabase.auth.getSession()).data.session) {
    const restored = await restoreSession();
    if (session !== started || !useSync.getState().account) return;
    if (restored === "offline") return useSync.setState({ status: { kind: "offline" } });
    if (restored === "ended") return endedSession();
  }
  if (session !== started || !useSync.getState().account) return;
  useSync.setState({ status: { kind: "syncing" } });
  try {
    // The server's floor, read even with nothing to push, so an idle client still learns it's too old.
    const { data: meta } = await supabase.from("server_meta").select("min_client_schema").maybeSingle();
    const tooOld = typeof meta?.min_client_schema === "number" && meta.min_client_schema > CLIENT_SCHEMA;
    if (tooOld) return useSync.setState({ status: { kind: "updateRequired" } });
    let pushErr: unknown = null;
    try {
      if ((await push(await deviceId())) === "updateRequired") return useSync.setState({ status: { kind: "updateRequired" } });
      if (session !== started) return; // signed out during the push
      host.afterPush?.();
    } catch (err) {
      if (isExpiredJwt(err) || !host.online()) throw err;
      pushErr = err;
    }
    await pull();
    if (session !== started) return; // signed out meanwhile
    if (pushErr) throw pushErr;
    if (!named) named = await namePlatform(await deviceId()); // push may have taken a new id
    const account = useSync.getState().account;
    if (account) await writeZone(account).catch((e) => console.warn("sync: couldn't write the time zone", e));
    useSync.setState({ status: { kind: "idle", at: new Date().toISOString() } });
  } catch (err) {
    // An access token the server no longer accepts: refresh the session from the stored refresh token. Only a
    // refresh the server refuses ends sign-in; a plain sign-out here would delete that token (H14).
    if (isExpiredJwt(err)) {
      const restored = await restoreSession();
      if (restored === "ok") return void (again = true);
      if (restored === "ended") return endedSession();
      return useSync.setState({ status: { kind: "offline" } });
    }
    console.error("Sync failed", err);
    useSync.setState({ status: host.online() ? { kind: "error", message: err instanceof Error ? err.message : String(err) } : { kind: "offline" } });
  }
}

let stop: (() => void) | null = null;

/** Starts the triggers for sync: local writes (debounced 2 s), Realtime pings, every 5 min, back online. */
function schedule(account: string, device: string) {
  stop?.();
  currentDevice = device;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const offWrite = onWrite(() => {
    clearTimeout(timer);
    timer = setTimeout(() => void syncNow(), 2000);
  });
  const every = setInterval(() => void syncNow(), 5 * 60_000);
  const unwatch = host.watch(() => void syncNow());
  // Any change for this account: a sibling device's push (`device` names it; not this device's own echo), or a
  // server-side change (a share member's push, a sent task, a bot; no device), the only device included (SYNC-09).
  // `devices` is no longer published: Realtime sent its DELETE events to every user (SYNC-15).
  let seenSub = false;
  const channel = supabase
    .channel(`sync:${account}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "sync_pings", filter: `account_id=eq.${account}` }, (p) => {
      const row = p.new as { device?: string | null } | undefined;
      if (row?.device !== currentDevice) void syncNow();
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        if (seenSub) void syncNow();
        seenSub = true;
      }
    });
  stop = () => {
    clearTimeout(timer);
    offWrite();
    clearInterval(every);
    unwatch();
    void supabase.removeChannel(channel);
  };
}

// ---------- Google Calendar and Outlook (FEAT-01, D345) ----------

/** Whether this account has a connected calendar that takes new events; only then do edits to unlinked events wake the function. */
let calendarLinked = false;
export const setCalendarLinked = (v: boolean) => void (calendarLinked = v);
let calendarTimer: ReturnType<typeof setTimeout> | null = null;

/** Asks the calendar function to send this account's event changes on, once this device has pushed them. */
export async function syncCalendars(): Promise<{ provider: string; error: string | null }[]> {
  await syncNow();
  const { data, error } = await supabase.functions.invoke("calendar/sync", { body: {} });
  if (error) throw error;
  return Array.isArray(data?.accounts) ? data.accounts : [];
}

setEventHook((changed) => {
  if (!useSync.getState().account || !changed.some((e) => e.source === "local" && (e.link || calendarLinked))) return;
  if (calendarTimer) clearTimeout(calendarTimer);
  // A few seconds' quiet first, so a drag or a run of edits goes out once.
  calendarTimer = setTimeout(() => {
    calendarTimer = null;
    void syncCalendars().catch((e) => console.warn("sync: calendar sync failed", e)); // the 10-minute server run retries
  }, 3000);
});

async function checkCalendarLinked() {
  const { data } = await supabase.from("calendar_accounts").select("write_calendar_id");
  calendarLinked = !!data?.some((a: { write_calendar_id: string | null }) => a.write_calendar_id);
}

/** At launch: resumes sync if this device was signed in. */
export async function startSync() {
  if (!syncConfigured) return;
  const account = await state("account");
  const raw = await state("issues");
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      const old = parsed as SyncIssue[];
      // Rows with pending local edits used to fail NOT NULL (D251). They apply now: pull everything again once
      // to recover the changes those failures dropped (pending local fields still win), and drop the reports.
      const notNull = (i: SyncIssue) => /NOT NULL constraint failed/.test(i.reason);
      // Tasks naming a list, parent or section that never arrived apply now too (to the Inbox, v1.2.2).
      const taskRefs = (i: SyncIssue) => i.tbl === "tasks" && /FOREIGN KEY constraint failed/.test(i.reason);
      if (old.some((i) => notNull(i) || taskRefs(i))) await setLocalState("cursor", "0");
      // Orphaned activity rows used to be reported as foreign-key issues; they're skipped now, so drop the old reports.
      const fixed = (i: SyncIssue) => notNull(i) || taskRefs(i) || (i.tbl === "task_activity" && /FOREIGN KEY constraint failed/.test(i.reason));
      const weekAgo = Date.now() - 7 * 86_400_000;
      const issues = old.filter((i) => !fixed(i) && Date.parse(i.at) > weekAgo);
      useSync.setState({ issues });
      if (issues.length < old.length) await setLocalState("issues", JSON.stringify(issues));
    }
  } catch {
    /* a bad issues list only loses the history */
  }
  // Signed out with the data kept, edits are still recorded for the next sign-in (D119): keep that queue short.
  if (!account) {
    if (await state("former_account")) await compactOutbox();
    return;
  }
  // A pull the app died in leaves recording off: turn it back on, or local edits stop syncing (SYNC-02).
  await setLocalState("record", "1");
  // The cursor was built by an older schema, which dropped the columns and tables it didn't have: pull everything
  // again once so they arrive (SYNC-05). Pending local fields still win.
  if ((await state("cursor_schema")) !== String(CLIENT_SCHEMA)) {
    await setLocalState("cursor", "0");
    await setLocalState("cursor_schema", String(CLIENT_SCHEMA));
  }
  useSync.setState({ account, status: { kind: "idle", at: null } });
  schedule(account, await deviceId());
  void syncNow();
  void checkCalendarLinked().catch((e) => console.warn("sync: couldn't check linked calendars", e)); // an older server has no calendar_accounts
}

// ---------- signing in and out ----------

export type FirstSync = { counts: Partial<Record<SyncTable, number>> };

/** Which data situation signing in to `account` meets on this device. */
export async function signInSituation(account: string): Promise<"resume" | "fresh" | "otherAccount"> {
  if ((await state("account")) === account || (await state("former_account")) === account) return "resume";
  const former = await state("former_account");
  return former && former !== account ? "otherAccount" : "fresh";
}

/**
 * Queues every local row as a create, except those the server already sent (`skip`): a second device must
 * not push its default Inbox over the server's copy (H15). Returns the row counts.
 */
export async function queueLocalRows(d: Driver, skip: readonly RemoteRow[], at: string): Promise<Partial<Record<SyncTable, number>>> {
  const counts: Partial<Record<SyncTable, number>> = {};
  const cols = await columnsOf(d);
  for (const t of Object.keys(SYNC_TABLES) as SyncTable[]) {
    const pairs = cols[t].flatMap((c) => [`'${t === "habit_checkins" && c === "value" ? "_delta" : c}'`, c]);
    pairs.push(...(cols[t].includes("deleted_at") ? ["'_purged'", "NULL"] : ["'deleted_at'", "NULL"])); // as the insert triggers
    const rowId = t === "habit_checkins" ? "habit_id || '|' || date" : SYNC_TABLES[t][0];
    const have = JSON.stringify(skip.filter((r) => r.tbl === t).map((r) => r.id));
    const res = await d.execute(
      `INSERT INTO sync_outbox (tbl, row_id, fields, created_at) SELECT '${t}', ${rowId}, json_object(${pairs.join(", ")}), $1 FROM ${t} WHERE (${rowId}) NOT IN (SELECT value FROM json_each($2))`,
      [at, have],
    );
    if (res.rowsAffected) counts[t] = res.rowsAffected;
  }
  return counts;
}

/**
 * Turns sync on for `account` (D118). `fresh`: back up, pull what the server has, then queue the local rows it
 * doesn't (rerunning this is safe: the queue is rebuilt, creates are upserts), then sync.
 * `resume`: the same account again, carry on from the cursor.
 */
export async function enableSync(account: string, mode: "fresh" | "resume"): Promise<FirstSync> {
  // Signed in from here on (D381): the app shows the account at once, with the first sync's progress. A failure
  // below puts it back, so the sign-in form returns for another code.
  useSync.setState({ account, status: { kind: "syncing" }, progress: null });
  firstSyncing = true;
  try {
    return await firstSync(account, mode);
  } catch (err) {
    firstSyncing = false;
    stop?.();
    stop = null;
    await transact(async (d) => {
      await d.execute("DELETE FROM sync_state WHERE key = 'account'");
      if (mode === "fresh") await setState(d, "record", "0");
      else await setState(d, "former_account", account);
    }).catch(() => undefined);
    useSync.setState({ account: null, status: { kind: "off" }, progress: null });
    throw err;
  }
}

async function firstSync(account: string, mode: "fresh" | "resume"): Promise<FirstSync> {
  let counts: FirstSync["counts"] = {};
  if (mode === "fresh") {
    await snapshotDatabase("before-sign-in");
    await transact(async (d) => {
      await d.execute("DELETE FROM sync_outbox");
      await d.execute("DELETE FROM sync_state WHERE key IN ('cursor', 'former_account', 'retry')");
    });
    // Pull first: the server's rows land here, and only what it lacks gets queued.
    const theirs = await pull();
    await transact(async (d) => {
      const at = new Date().toISOString();
      counts = await queueLocalRows(d, theirs, at);
      if (!theirs.some((r) => r.tbl === "settings")) {
        const s = useSettings.getState().settings;
        const user = Object.fromEntries(USER_SETTING_KEYS.map((k) => [k, s[k]]));
        await d.execute("INSERT INTO sync_outbox (tbl, row_id, fields, created_at) VALUES ('settings', 'user', $1, $2)", [JSON.stringify(user), at]);
      }
      await setState(d, "account", account);
      await setState(d, "record", "1");
    });
    const [q] = await select<{ n: number }>("SELECT count(*) AS n FROM sync_outbox");
    useSync.setState({ progress: { done: 0, total: q?.n ?? 0 } });
  } else {
    await transact(async (d) => {
      await d.execute("DELETE FROM sync_state WHERE key = 'former_account'");
      await setState(d, "account", account);
      await setState(d, "record", "1");
    });
  }
  useSync.setState({ account, status: { kind: "idle", at: null } });
  const device = await deviceId();
  schedule(account, device);
  firstSyncing = false;
  try {
    await syncNow();
  } finally {
    useSync.setState({ progress: null });
  }
  return { counts };
}

/**
 * `keep`: the data stays and keeps being recorded, so signing back in to the same account
 * pushes what changed meanwhile (D119). `remove`: snapshot, then delete every synced row.
 */
export async function signOut(how: "keep" | "remove", everywhere = false) {
  const account = useSync.getState().account;
  // Clear account and bump session before any await so no in-flight or newly triggered syncNow() can write after sign-out.
  useSync.setState({ account: null, status: { kind: "off" }, progress: null });
  session++;
  cyclesChecked = false;
  stop?.();
  stop = null;
  if (calendarTimer) clearTimeout(calendarTimer);
  calendarTimer = null;
  calendarLinked = false;
  named = false;
  zoneWritten = null;
  if (how === "keep" && account)
    await transact(async (d) => {
      await d.execute("DELETE FROM sync_state WHERE key IN ('account', 'cursor')");
      await setState(d, "former_account", account);
    });
  else await wipeLocal();
  await supabase.auth.signOut({ scope: everywhere ? "global" : "local" }).catch((e) => console.error("Sign-out request failed", e));
}

/** Deletes every synced row and the sync state (after a snapshot), leaving an empty inbox. */
export async function wipeLocal() {
  await snapshotDatabase("before-remove");
  await transact(async (d) => {
    await setState(d, "record", "0");
    await d.execute("DELETE FROM sync_outbox");
    await d.execute(
      "DELETE FROM sync_state WHERE key IN ('account', 'cursor', 'former_account', 'retry', 'issues', 'awaiting', 'pushed_at', 'profile', 'sent_seq', 'clock_offset', 'focus_timer')",
    );
    await d.execute("DELETE FROM reminder_log");
    await d.execute("DELETE FROM settings");
    for (const t of (Object.keys(SYNC_TABLES) as SyncTable[]).reverse()) await d.execute(`DELETE FROM ${t}`);
    await d.execute("INSERT INTO lists (id, name, sort_order) VALUES ('inbox', 'Inbox', -1)");
  });
  useSync.setState({ issues: [], health: { pending: 0, oldest: null, pushedAt: null }, progress: null });
  useUndo.setState({ entries: [], open: false });
  useFocus.setState({ timer: { status: "idle" }, pick: { taskId: null, subIds: [] } });
  usePlan.setState({ unplaced: [], warnings: [] });
  dismissMoveNote();
  closePlanStudying();
  useSettings.setState({ settings: DEFAULT_SETTINGS });
  await saveSettings(DEFAULT_SETTINGS, false);
  for (const fn of wipeListeners) await Promise.resolve(fn()).catch((e) => console.error("Wipe listener failed", e));
  await Promise.all([hydrate(false), hydrateHabits(), hydrateFocus(), hydrateSubscriptions(false), hydratePlan()]);
}
