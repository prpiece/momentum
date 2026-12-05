/*
 * The change log (PLAN D371, spec agent-activity-log): every change to a task, with who or what made it and each
 * field's before and after. Entries are task_activity records. Fields are the synced row's columns (`title`,
 * `due_date`, `tags` as JSON text), the format the device and the server's `server_write` both diff, so one entry
 * reads the same wherever it was written. Pure: the stores and the server call it.
 */
import { toLocalDate } from "./dates";
import { isRecord, oneOf } from "./settings";
import { PRIORITIES, PRIORITY_LABEL, type Activity, type ActivityKind, type Instant } from "./types";

export type ChangeSource =
  | { kind: "you" }
  | { kind: "friend"; accountId: string; handle: string }
  | { kind: "agent"; grantId: string; name: string; via: "local" | "remote" }
  | { kind: "connection"; linkId: string; platform: "discord" | "slack" | "telegram" | "webhook" }
  | { kind: "calendar-sync"; provider: "google" | "outlook" }
  | { kind: "replan" }
  | { kind: "inbound" }; // a Sent task arriving

/** One changed column. `truncated`: the logged text was cut at MAX_LOGGED, so Undo can't put it back. */
export type FieldChange = { field: string; before: unknown; after: unknown; truncated?: true };

/** What an entry written by this version carries. Entries from older apps have none (`Activity.log` null). */
export type ChangeLog = { source: ChangeSource; batchId: string; changes: FieldChange[]; reason: string | null; undoneAt: Instant | null };

export const MAX_LOGGED = 2000;
export const GROUP_GAP_MS = 2 * 60_000;
export const KEEP_DAYS = 90;
export const KEEP_ENTRIES = 5000;
export const MAX_REASON = 200;

/** Bookkeeping columns: they change on every write and say nothing to the user. A reorder logs nothing. */
const IGNORED = new Set(["id", "created_at", "updated_at", "sort_order"]);
const SCHEDULE = ["due_date", "start_at", "end_at", "someday"];

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const cut = (v: unknown) => (typeof v === "string" && v.length > MAX_LOGGED ? v.slice(0, MAX_LOGGED) : v);

/** The columns that differ between two rows of a task, text cut at MAX_LOGGED. */
export function diffFields(before: Record<string, unknown>, after: Record<string, unknown>): FieldChange[] {
  const out: FieldChange[] = [];
  for (const field of Object.keys(after)) {
    if (IGNORED.has(field) || same(before[field], after[field])) continue;
    const [b, a] = [cut(before[field] ?? null), cut(after[field] ?? null)];
    out.push({ field, before: b, after: a, ...(b !== (before[field] ?? null) || a !== (after[field] ?? null) ? { truncated: true as const } : {}) });
  }
  return out;
}

/** The entry's kind (its label) and the one line older apps show. `changes` null: the task was just created. */
export function describeChange(changes: FieldChange[] | null, listName: (id: string) => string): { kind: ActivityKind; detail: string } {
  if (!changes) return { kind: "created", detail: "" };
  const c = (f: string) => changes.find((x) => x.field === f);
  const del = c("deleted_at");
  if (del) return { kind: del.after ? "deleted" : "restored", detail: "" };
  const status = c("status");
  if (status) return { kind: status.after === "done" ? "completed" : status.after === "wont_do" ? "wont_do" : "reopened", detail: "" };
  const list = c("list_id");
  if (list) return { kind: "moved", detail: typeof list.after === "string" ? listName(list.after) : "" };
  const title = c("title");
  if (title) return { kind: "renamed", detail: String(title.after ?? "") };
  if (SCHEDULE.some(c)) {
    const day = (k: "before" | "after") => {
      const due = c("due_date")?.[k];
      if (typeof due === "string") return due.slice(0, 10);
      const start = c("start_at")?.[k];
      if (typeof start === "string") {
        const dt = new Date(start);
        return Number.isNaN(dt.getTime()) ? start.slice(0, 10) : toLocalDate(dt);
      }
      return "";
    };
    return { kind: "scheduled", detail: day("before") && day("after") ? `${day("before")} → ${day("after")}` : "" };
  }
  const prio = c("priority");
  if (prio) return { kind: "priority", detail: oneOf(PRIORITIES, prio.after) ? PRIORITY_LABEL[prio.after] : "" };
  if (c("description")) return { kind: "notes", detail: "" };
  if (c("tags")) return { kind: "tags", detail: "" };
  if (c("section_id")) return { kind: "section", detail: "" };
  return { kind: "edited", detail: "" };
}

// ---------- boundary ----------

const PLATFORMS = ["discord", "slack", "telegram", "webhook"] as const;
const PROVIDERS = ["google", "outlook"] as const;
const text = (v: unknown): v is string => typeof v === "string" && v !== "";

function parseJson(v: unknown): unknown {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return undefined;
  }
}

/** A stored source (JSON text or an object), or null when it isn't one. */
export function parseSource(raw: unknown): ChangeSource | null {
  const v = parseJson(raw);
  if (!isRecord(v)) return null;
  switch (v.kind) {
    case "you": case "replan": case "inbound": return { kind: v.kind };
    case "friend": return text(v.accountId) && typeof v.handle === "string" ? { kind: "friend", accountId: v.accountId, handle: v.handle } : null;
    case "agent": return text(v.grantId) && typeof v.name === "string" && (v.via === "local" || v.via === "remote") ? { kind: "agent", grantId: v.grantId, name: v.name, via: v.via } : null;
    case "connection": return text(v.linkId) && oneOf(PLATFORMS, v.platform) ? { kind: "connection", linkId: v.linkId, platform: v.platform } : null;
    case "calendar-sync": return oneOf(PROVIDERS, v.provider) ? { kind: "calendar-sync", provider: v.provider } : null;
    default: return null;
  }
}

/** Stored changes (JSON text), dropping malformed items; null when it isn't a list. */
export function parseChanges(raw: unknown): FieldChange[] | null {
  const v = parseJson(raw);
  if (!Array.isArray(v)) return null;
  return v.flatMap((x): FieldChange[] => (isRecord(x) && text(x.field) ? [{ field: x.field, before: x.before ?? null, after: x.after ?? null, ...(x.truncated === true ? { truncated: true as const } : {}) }] : []));
}

/** An agent's own reason: one short line, or null. */
export const cleanReason = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, MAX_REASON) : null);

const PLATFORM_NAME: Record<(typeof PLATFORMS)[number], string> = { discord: "Discord", slack: "Slack", telegram: "Telegram", webhook: "Webhook" };

/** How the user reads a source. The name is stored with the entry, so a renamed or revoked agent still reads right. */
export function sourceName(s: ChangeSource): string {
  switch (s.kind) {
    case "you": return "You";
    case "friend": return `@${s.handle}`;
    case "agent": return `${s.name} (${s.via})`;
    case "connection": return PLATFORM_NAME[s.platform];
    case "calendar-sync": return s.provider === "google" ? "Google Calendar" : "Outlook";
    case "replan": return "Replanning";
    case "inbound": return "Sent task";
  }
}

/**
 * Who made an entry, for the task's history: the stored source's name, or for a friend's change (a device writes "you",
 * the server stamps `actorId`) their handle. Null for an older app's entry, which names no source.
 */
export function entrySource(e: Pick<Activity, "log" | "actorId">, me: string | null, handleOf: (id: string) => string | null): string | null {
  if (!e.log) return null;
  if (e.log.source.kind === "you" && e.actorId && me && e.actorId !== me) return `@${handleOf(e.actorId) ?? "friend"}`;
  return sourceName(e.log.source);
}

const sourceKey =(s: ChangeSource) => {
  switch (s.kind) {
    case "friend": return `friend:${s.accountId}`;
    case "agent": return `agent:${s.grantId}`;
    case "connection": return `connection:${s.linkId}`;
    case "calendar-sync": return `calendar:${s.provider}`;
    default: return s.kind;
  }
};

const newestFirst = (xs: readonly Activity[]) => [...xs].sort((a, b) => b.at.localeCompare(a.at));

// ---------- reading ----------

export type ChangeGroup = { source: ChangeSource | null; entries: Activity[]; batches: string[] };

/** Newest first. Adjacent entries from one source within two minutes form a group; an older app's entry stands alone. */
export function groupEntries(entries: readonly Activity[], gapMs = GROUP_GAP_MS): ChangeGroup[] {
  const out: ChangeGroup[] = [];
  let prev: Activity | null = null;
  for (const e of newestFirst(entries)) {
    const g = out[out.length - 1];
    const joins = g && prev?.log && e.log && sourceKey(prev.log.source) === sourceKey(e.log.source) && Date.parse(prev.at) - Date.parse(e.at) <= gapMs;
    if (joins) g.entries.push(e);
    else out.push({ source: e.log?.source ?? null, entries: [e], batches: [] });
    const cur = out[out.length - 1];
    if (e.log && !cur.batches.includes(e.log.batchId)) cur.batches.push(e.log.batchId);
    prev = e;
  }
  return out;
}

/** Who made a task: its created entry's source. Tasks from before the log (no such entry) count as the user's. */
export const originOf = (entries: readonly Activity[]): ChangeSource => entries.find((e) => e.kind === "created" && e.log)?.log?.source ?? { kind: "you" };

/** Sources whose text someone other than the user wrote (spec remote-mcp): a friend, a chat or webhook, a Sent task. */
const OUTSIDE: ReadonlySet<ChangeSource["kind"]> = new Set(["friend", "connection", "inbound"]);
/** When every write path started recording a created entry's source (D371). */
export const LOG_SINCE = "2026-11-27T00:00:00.000Z";

/**
 * Whether an agent should read a task as the user's ("you") or someone else's ("outside"), from its created entries.
 * Made by another account (a shared list's member) or from an outside source: outside. No created entry: the user's
 * if the task predates the log or its entry may have been pruned (KEEP_DAYS), otherwise outside.
 * ponytail: the KEEP_ENTRIES cap can prune a recent entry too, and that task then reads outside (the safe side).
 */
export function originLabel(entries: readonly Activity[], createdAt: Instant, me: string | null, now = new Date()): "you" | "outside" {
  const made = entries.find((e) => e.kind === "created");
  if (!made) return createdAt >= LOG_SINCE && Date.parse(createdAt) > now.getTime() - KEEP_DAYS * 86_400_000 ? "outside" : "you";
  if (made.actorId && me && made.actorId !== me) return "outside";
  return OUTSIDE.has(originOf([made]).kind) ? "outside" : "you";
}

/** Ids to drop: older than `days`, then the oldest past `max`. */
export function expiredEntries(entries: readonly { id: string; at: Instant }[], now: Date, days = KEEP_DAYS, max = KEEP_ENTRIES): string[] {
  const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString();
  const sorted = [...entries].sort((a, b) => b.at.localeCompare(a.at));
  return sorted.filter((e, i) => e.at < cutoff || i >= max).map((e) => e.id);
}

/** "What moved and why" in a time range: rescheduled or moved tasks, by source and reason, newest first. */
export function whatMovedAndWhy(entries: readonly Activity[], from: Instant, to: Instant): { text: string; taskIds: string[] }[] {
  const groups = new Map<string, { source: ChangeSource; reason: string | null; taskIds: string[] }>();
  for (const e of newestFirst(entries)) {
    if (!e.log || e.log.undoneAt || e.at < from || e.at > to) continue;
    if (!e.log.changes.some((c) => c.field === "list_id" || SCHEDULE.includes(c.field))) continue;
    const k = `${sourceKey(e.log.source)}|${e.log.reason ?? ""}`;
    const g = groups.get(k) ?? { source: e.log.source, reason: e.log.reason, taskIds: [] };
    if (!g.taskIds.includes(e.taskId)) g.taskIds.push(e.taskId);
    groups.set(k, g);
  }
  return [...groups.values()].map((g) => ({
    text: `${sourceName(g.source)} moved ${g.taskIds.length} task${g.taskIds.length === 1 ? "" : "s"}${g.reason ? `: ${g.reason}` : ""}`,
    taskIds: g.taskIds,
  }));
}

// ---------- undo ----------

export type UndoPlan =
  | { kind: "ok"; fields: Record<string, unknown> } // columns to put back
  | { kind: "conflict"; newer: Activity[] } // later changes to the same fields, newest first: undo them first
  | { kind: "restore"; taskIds: string[] } // bring back from the Trash, with what the same batch deleted
  | { kind: "trash"; warn: boolean } // a creation: to the Trash (never purged); warn when it has grown since
  | { kind: "gone" } // removed for good
  | { kind: "forbidden" } // view-only now
  | { kind: "noop" } // already undone, or already the way Undo would leave it
  | { kind: "unavailable"; why: "older-app" | "truncated" };

export type UndoContext = {
  /** The task's current row, or null when it was removed for good. */
  task: Record<string, unknown> | null;
  /** Entries known for this task and its batch (any order). */
  entries: readonly Activity[];
  canEdit: boolean;
  hasChildren: boolean;
};

export function planUndo(entry: Activity, ctx: UndoContext): UndoPlan {
  const log = entry.log;
  if (!log) return { kind: "unavailable", why: "older-app" };
  if (log.undoneAt) return { kind: "noop" };
  if (!ctx.task) return { kind: "gone" };
  if (!ctx.canEdit) return { kind: "forbidden" };
  const newer = newestFirst(ctx.entries.filter((e) => e.id !== entry.id && e.taskId === entry.taskId && e.log && !e.log.undoneAt && e.at > entry.at));
  if (entry.kind === "created") return ctx.task.deleted_at ? { kind: "noop" } : { kind: "trash", warn: ctx.hasChildren || newer.length > 0 };
  if (entry.kind === "deleted") {
    if (!ctx.task.deleted_at) return { kind: "noop" };
    const peers = ctx.entries.filter((e) => e.kind === "deleted" && e.log?.batchId === log.batchId && e.taskId !== entry.taskId).map((e) => e.taskId);
    return { kind: "restore", taskIds: [entry.taskId, ...new Set(peers)] };
  }
  if (log.changes.some((c) => c.truncated)) return { kind: "unavailable", why: "truncated" };
  const task = ctx.task;
  if (log.changes.every((c) => same(task[c.field], c.after))) return { kind: "ok", fields: Object.fromEntries(log.changes.map((c) => [c.field, c.before])) };
  const fields = new Set(log.changes.map((c) => c.field));
  return { kind: "conflict", newer: newer.filter((e) => e.log?.changes.some((c) => fields.has(c.field))) };
}

// ---------- the Activity view (D378) ----------

export const SOURCE_FILTERS = ["all", "you", "agents", "friends", "connections"] as const;
export type SourceFilter = (typeof SOURCE_FILTERS)[number];
export const SOURCE_FILTER_LABEL: Record<SourceFilter, string> = { all: "All", you: "You", agents: "Agents", friends: "Friends", connections: "Connections" };

/**
 * Entries as the view reads them. A device always writes "you", so an entry another account stamped (`actorId` not
 * `me`) becomes that friend, with the handle from the members cache (or "friend" when it isn't there).
 */
export function attribute(entries: readonly Activity[], me: string | null, handleOf: (accountId: string) => string | null): Activity[] {
  return entries.map((e) =>
    e.log?.source.kind === "you" && e.actorId && me && e.actorId !== me
      ? { ...e, log: { ...e.log, source: { kind: "friend", accountId: e.actorId, handle: handleOf(e.actorId) ?? "friend" } } }
      : e,
  );
}

/** Entries from one kind of source, or from one connection (`linkId`, whatever the filter). Older apps' entries show under All only. */
export function filterEntries(entries: readonly Activity[], filter: SourceFilter, linkId: string | null = null): Activity[] {
  return entries.filter((e) => {
    const s = e.log?.source;
    // A chat's link id, or an agent's grant id (Settings → Connections → Recent changes, D379).
    if (linkId) return (s?.kind === "connection" && s.linkId === linkId) || (s?.kind === "agent" && s.grantId === linkId);
    if (filter === "all") return true;
    if (!s) return false;
    return filter === "you" ? s.kind === "you" : filter === "agents" ? s.kind === "agent" : filter === "friends" ? s.kind === "friend" : s.kind === "connection" || s.kind === "calendar-sync";
  });
}

const FIELD_LABEL: Record<string, string> = {
  title: "Title", description: "Notes", due_date: "Due", start_at: "Starts", end_at: "Ends", status: "Status", priority: "Priority",
  list_id: "List", tags: "Tags", deleted_at: "Deleted", someday: "Someday", section_id: "Section", parent_id: "Parent", estimate: "Estimate",
};
export const fieldLabel = (f: string) => (Object.prototype.hasOwnProperty.call(FIELD_LABEL, f) ? FIELD_LABEL[f] : f.charAt(0).toUpperCase() + f.slice(1).replace(/_/g, " "));

/** A column's stored value as a short phrase: "none" when empty, a list's name, tags joined, long text cut. */
export function showValue(field: string, v: unknown, listName: (id: string) => string): string {
  if (v === null || v === undefined || v === "" || v === false) return field === "deleted_at" ? "Not deleted" : "none";
  if (field === "deleted_at") return "In the Trash";
  if (field === "list_id" && typeof v === "string") return listName(v);
  if (field === "priority" && oneOf(PRIORITIES, v)) return PRIORITY_LABEL[v];
  if (field === "tags" && typeof v === "string") {
    const t = parseJson(v);
    return Array.isArray(t) && t.length ? t.join(", ") : "none";
  }
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > 80 ? `${s.slice(0, 80)}…` : s;
}

const KIND_TEXT: Record<ActivityKind, string> = {
  created: "Added", completed: "Completed", reopened: "Reopened", wont_do: "Marked won't do", moved: "Moved", scheduled: "Rescheduled",
  priority: "Priority changed", renamed: "Renamed", restored: "Restored from the Trash", deleted: "Moved to the Trash", notes: "Notes edited",
  tags: "Tags changed", section: "Section changed", edited: "Edited",
};
/** "just now", "5 min ago", "3 h ago", "2 d ago". */
export function ago(at: Instant, now = Date.now()): string {
  const min = Math.floor((now - Date.parse(at)) / 60_000);
  return min < 1 ? "just now" : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.floor(min / 60)} h ago` : `${Math.floor(min / 1440)} d ago`;
}

export const kindText = (k: ActivityKind) => KIND_TEXT[k];

/** What to tell the user after Undo. A conflict is answered by offering the newer changes. */
export function undoText(plan: UndoPlan): string {
  switch (plan.kind) {
    case "ok": return "Change undone";
    case "conflict": return `A later change touched the same ${plan.newer.length === 1 ? "field" : "fields"}`;
    case "restore": return plan.taskIds.length > 1 ? `Restored ${plan.taskIds.length} tasks from the Trash` : "Restored from the Trash";
    case "trash": return "Moved to the Trash";
    case "gone": return "Can't undo: the task is gone for good";
    case "forbidden": return "Can't undo: you can only view this list";
    case "noop": return "Already undone";
    case "unavailable": return plan.why === "truncated" ? "Can't undo: the text was too long to keep" : "Can't undo: made by an older app";
  }
}
