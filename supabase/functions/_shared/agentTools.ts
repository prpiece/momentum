/*
 * The agent tools on the account's server records (ADR 0009), run by the hosted MCP server and the personal webhook (D372, D394).
 * Same requests (the shared parser), same scope
 * decisions and the same result shapes as the desktop's lib/agentApi.ts; every task write goes through
 * `server_write` with this grant as its source, so it merges per field, is logged (D371) and syncs to every device.
 * The store actions the desktop runs (editOccurrence, setStatus, deleteOccurrence) are mirrored here on plain records.
 * The caller supplies the grant and who the change log and approvals name (`Via`).
 * ponytail: every call reads the account's tasks, lists and tags; page or cache them if big accounts get slow.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import * as core from "../mcp/core.bundle.js";
import type { AgentGrant, AgentRequest, AgentTask, CalendarEvent, Habit, LocalDate, ManageRequest, Schedule, Tag, Task, TaskList, TaskPatch, TaskVM } from "../mcp/core.bundle.js";

export const { AgentError } = core;
export type { AgentGrant, AgentRequest, AgentTask };

// ---------- time zones ----------
// The domain code reads wall-clock time from the runtime's zone. A "wall" Date carries the account's wall clock in
// the runtime's zone, so the shared rules see the user's day.

function wallFields(at: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return [n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")] as const;
}
export const toWall = (at: Date, tz: string): Date => new Date(...wallFields(at, tz));
export function fromWall(w: Date, tz: string): Date {
  const guess = Date.UTC(w.getFullYear(), w.getMonth(), w.getDate(), w.getHours(), w.getMinutes(), w.getSeconds());
  const offset = (t: number) => Date.UTC(...wallFields(new Date(t), tz)) - t;
  let t = guess - offset(guess);
  t = guess - offset(t);
  return new Date(t);
}
export const validZone = (tz: unknown): string => {
  if (typeof tz !== "string") return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
};

type Rec = Record<string, unknown> & { id: string };
type Settings = ReturnType<typeof core.parseSettings>;

/** Who a call's writes and approvals are filed under, and how a waiting or declined request is worded to the caller. */
export type Via = { source: core.ChangeSource; ask: "remote" | "webhook"; say?: (step: "pending" | "declined", summary: string, id: string) => string };
export type Ctx = { db: SupabaseClient; account: string; grant: AgentGrant; via: Via; tz: string; settings: Settings };

/** The hosted server's: writes name the grant as an agent, approvals are "remote". */
const remote = (g: AgentGrant): Via => ({ source: { kind: "agent", grantId: g.id, name: g.name, via: "remote" }, ask: "remote" });

/** The grant's account context: its time zone and synced settings. */
export async function context(db: SupabaseClient, account: string, grant: AgentGrant, via: Via = remote(grant)): Promise<Ctx> {
  const { data } = await db.from("profiles").select("time_zone").eq("id", account).maybeSingle();
  const c: Ctx = { db, account, grant, via, tz: validZone(data?.time_zone), settings: core.parseSettings({}) };
  const [s] = await rows(c, "settings");
  if (s) c.settings = core.parseSettings(s.rec);
  return c;
}

/** The account's records of a table, with shared lists' as the account sees them, and its role on each. */
async function rows(c: Ctx, tbl: string): Promise<{ rec: Rec; role: string }[]> {
  const out: { rec: Rec; role: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await c.db.rpc("agent_rows", { p_account: c.account, p_tbl: tbl }).range(from, from + 999);
    if (error) throw error;
    const page = data as { id: string; data: Record<string, unknown>; role: string }[];
    out.push(...page.map((r) => ({ rec: { ...r.data, id: r.id }, role: r.role })));
    if (page.length < 1000) return out;
  }
}
const live = (r: { rec: Rec }) => !r.rec.deleted_at;

const mapTimed = (s: Schedule, f: (iso: string) => string): Schedule => (s.kind === "timed" ? { kind: "timed", start: f(s.start), end: f(s.end) } : s);
const toWallIso = (tz: string) => (i: string) => toWall(new Date(i), tz).toISOString();
const fromWallIso = (tz: string) => (i: string) => fromWall(new Date(i), tz).toISOString();
const nowWall = (c: Ctx) => toWall(new Date(), c.tz);
const today = (c: Ctx): LocalDate => core.todayLocal(nowWall(c), c.settings.dayEndHour);
const iso = () => new Date().toISOString();
const uid = () => crypto.randomUUID();

// ---------- a snapshot of tasks, lists and tags ----------

type Snap = { tasks: Record<string, Task>; lists: Record<string, TaskList>; roles: Map<string, string>; tags: Record<string, Tag>; handles: Map<string, string> };

async function snapshot(c: Ctx): Promise<Snap> {
  const [t, l, g] = await Promise.all([rows(c, "tasks"), rows(c, "lists"), rows(c, "tags")]);
  const tasks: Record<string, Task> = {};
  for (const r of t) {
    const task = core.parseTask(r.rec);
    if (task) tasks[task.id] = { ...task, schedule: mapTimed(task.schedule, toWallIso(c.tz)) };
  }
  const lists: Record<string, TaskList> = {};
  const roles = new Map<string, string>();
  for (const r of l.filter(live)) {
    const list = core.parseList(r.rec);
    if (list) (lists[list.id] = list), roles.set(list.id, r.role);
  }
  const tags: Record<string, Tag> = {};
  for (const r of g.filter(live)) {
    const tag = core.parseTag(r.rec);
    if (tag) tags[tag.id] = tag;
  }
  const people = [...new Set(Object.values(tasks).flatMap((x) => (x.assigneeId ? [x.assigneeId] : [])))];
  const { data } = people.length ? await c.db.from("profiles").select("id, handle").in("id", people) : { data: [] };
  const handles = new Map((data ?? []).map((p: { id: string; handle: string }) => [p.id, p.handle]));
  return { tasks, lists, roles, tags, handles };
}

function view(s: Snap) {
  // As the app: tasks of a deleted list are gone with it.
  const shown = Object.fromEntries(Object.values(s.tasks).filter((t) => t.listId === core.INBOX_ID || s.lists[t.listId]).map((t) => [t.id, t]));
  const d = core.derive(shown, s.lists, core.EVERYTHING);
  const shape = (vm: TaskVM): AgentTask =>
    core.agentTask(vm.task, vm.schedule, { lists: s.lists, tags: s.tags, subtasks: d.childrenOf(vm.task.id).length, assignee: vm.task.assigneeId ? s.handles.get(vm.task.assigneeId) ?? null : null });
  return { d, shape };
}

/** A view-only list: the app drops writes to it, so an agent is refused (D358). */
const mayEdit = (s: Snap, listId: string) => s.roles.get(listId) !== "viewer";
const VIEW_ONLY = "This list is shared with you as view-only.";

function find(s: Snap, id: string): TaskVM {
  const { d } = view(s);
  const hit = d.byId.get(id);
  if (hit) return hit;
  const matches = id.length >= 4 ? d.vms.filter((v) => v.task.id.startsWith(id)) : [];
  if (matches.length === 1) return matches[0];
  if (matches.length) throw new AgentError(`Several tasks start with ${id}; use more of the id.`);
  const hits = Object.values(s.tasks).filter((t) => t.id === id || (id.length >= 4 && t.id.startsWith(id)));
  if (hits.length !== 1) throw new AgentError(`No task with id ${id}.`);
  const t = hits[0];
  if (t.deletedAt) throw new AgentError(`“${t.title}” is in the Trash; restore_task brings it back.`);
  if (t.recurrence) throw new AgentError(`“${t.title}” is a repeating series with no occurrences left.`);
  throw new AgentError(`“${t.title}” exists but isn't shown in any view.`);
}

const byName = (s: Snap, name: string) => Object.values(s.lists).find((l) => core.nameKey(l.name) === core.nameKey(name));
const listNames = (s: Snap) => Object.values(s.lists).map((l) => l.name);
const noList = (s: Snap, name: string) => new AgentError(`No list named “${name}”. Lists: ${listNames(s).join(", ")}.`);

function descendants(s: Snap, id: string): Task[] {
  const all = Object.values(s.tasks).filter((t) => !t.deletedAt);
  const out: Task[] = [];
  const walk = (pid: string, depth: number) => depth < 10 && all.filter((t) => t.parentId === pid).forEach((k) => (out.push(k), walk(k.id, depth + 1)));
  walk(id, 0);
  return out;
}

function depthOf(s: Snap, id: string): number {
  let d = 1;
  for (let t = s.tasks[id]; t?.parentId && d < 20; t = s.tasks[t.parentId]) d++;
  return d;
}

// ---------- writes ----------

/** A batch: one call is one batch in the change log, with the agent's reason (D371). */
type Batch = { id: string; reason: string | null };

/** Writes the columns of `next` that differ from `before` (all of them for a new task), so other fields keep their own edits. */
async function save(c: Ctx, s: Snap, b: Batch, next: Task) {
  const before = s.tasks[next.id];
  const unshift = (t: Task) => core.taskToRow({ ...t, schedule: mapTimed(t.schedule, fromWallIso(c.tz)) });
  const row = unshift(next);
  const old = before ? unshift(before) : null;
  const fields = old ? Object.fromEntries(Object.entries(row).filter(([k, v]) => JSON.stringify(old[k] ?? null) !== JSON.stringify(v ?? null))) : row;
  s.tasks[next.id] = next;
  if (!Object.keys(fields).length) return;
  const { error } = await c.db.rpc("server_write", { p_account: c.account, p_tbl: "tasks", p_id: next.id, p_fields: fields, p_source: c.via.source, p_batch: b.id, p_reason: b.reason });
  if (error) throw error;
}

/** Tag names to ids, creating the missing ones (as the app's ensureTags). */
async function ensureTags(c: Ctx, s: Snap, names: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const name of names) {
    const hit = Object.values(s.tags).find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (hit) {
      ids.push(hit.id);
      continue;
    }
    const id = uid();
    const { error } = await c.db.rpc("server_write", { p_account: c.account, p_tbl: "tags", p_id: id, p_fields: { id, name, color: null, deleted_at: null } });
    if (error) throw error;
    s.tags[id] = { id, name, color: null };
    ids.push(id);
  }
  return ids;
}

// ---------- reads ----------

/** Runs a synchronous domain callback under the caller's dayEndHour, resetting afterward so isolates never leak state. */
function withDayEndHour<T>(h: number, fn: () => T): T {
  core.setDayEndHour(h);
  try {
    return fn();
  } finally {
    core.setDayEndHour(0);
  }
}

function list(c: Ctx, s: Snap, r: Extract<AgentRequest, { op: "list" }>) {
  return withDayEndHour(c.settings.dayEndHour, () => {
    const { d, shape } = view(s);
    const pool = r.includeArchived ? d.vms : d.active;
    const key = r.view.toLowerCase();
    const day = today(c);
    let vms: TaskVM[];
    if ((core.SMART_LISTS as readonly string[]).includes(key)) vms = pool.filter((v) => core.inSmartList(key as core.SmartListId, v, day));
    else {
      const named = byName(s, r.view);
      if (named) vms = pool.filter((v) => v.task.status === "open" && v.task.listId === named.id);
      else {
        const f = core.parseFilter(r.view, nowWall(c), listNames(s), c.settings.weekStart);
        const ctx = { today: day, lists: s.lists, tags: s.tags, me: c.account };
        vms = pool.filter((v) => core.matchesFilter(v, f, ctx) && (f.status !== null || v.task.status === "open"));
      }
    }
    const sorted = core.sortVMs(vms, "date");
    return { view: r.view, total: sorted.length, tasks: sorted.slice(0, r.limit).map(shape) };
  });
}

function search(s: Snap, r: Extract<AgentRequest, { op: "search" }>) {
  const { d, shape } = view(s);
  const scored = (r.includeArchived ? d.vms : d.active).flatMap((v) => {
    if (r.status !== "all" && (r.status === "open") !== (v.task.status === "open")) return [];
    const sc = core.matchScore(v.task.title, r.text) ?? (core.matchScore(v.task.description, r.text) === null ? null : 9);
    return sc === null ? [] : [{ v, s: sc }];
  });
  scored.sort((a, b) => a.s - b.s || Number(b.v.task.status === "open") - Number(a.v.task.status === "open"));
  return { total: scored.length, tasks: scored.slice(0, r.limit).map((x) => shape(x.v)) };
}

function get(s: Snap, id: string) {
  const vm = find(s, id);
  const { d, shape } = view(s);
  return { task: shape(vm), subtasks: d.childrenOf(vm.task.id).map(shape) };
}

/** `get` with its attachments. ponytail: note images aren't fetched here yet; each is listed as skipped. */
function getTask(s: Snap, id: string) {
  const res = get(s, id);
  const refs = [...core.attachmentRefs([res.task, ...res.subtasks].map((t) => t.notes))].filter(core.isAttachmentName);
  return { ...res, attachments: refs.map((name) => ({ name, skipped: "offline" as const })) };
}

async function lists(c: Ctx, s: Snap) {
  const folders = await allFolders(c);
  const name = (id: string | null) => folders.find((f) => f.id === id)?.name ?? null;
  const all = Object.values(s.lists).sort((a, b) => a.sortOrder - b.sortOrder);
  const out = all.map((l) => ({ id: l.id, name: l.name, archived: l.archived, color: l.color, folder: name(l.folderId) }));
  return {
    lists: all.some((l) => l.id === core.INBOX_ID) ? out : [{ id: core.INBOX_ID, name: "Inbox", archived: false, color: null, folder: null }, ...out],
    folders: folders.map((f) => ({ id: f.id, name: f.name, parent: name(f.parentId) })),
  };
}

function trashed(s: Snap) {
  return Object.values(s.tasks).filter((t) => t.deletedAt).sort((a, b) => (b.deletedAt ?? "").localeCompare(a.deletedAt ?? ""));
}

function trash(s: Snap, limit: number) {
  const all = trashed(s);
  const shape = (t: Task) => ({ ...core.agentTask(t, t.schedule, { lists: s.lists, tags: s.tags, subtasks: all.filter((k) => k.parentId === t.id).length }), deletedAt: t.deletedAt });
  return { total: all.length, tasks: all.slice(0, limit).map(shape) };
}

// ---------- task writes ----------

/** The task fields an agent's patch changes (agentApi's patchOf). */
async function patchOf(c: Ctx, s: Snap, vm: TaskVM, p: TaskPatch): Promise<Partial<Task>> {
  if (p.assignee !== undefined) throw new AgentError("Assigning isn't available through the hosted server yet. Ask the user to assign it in the app.");
  const patch: Partial<Task> = {};
  if (p.title !== undefined) patch.title = p.title;
  if (p.description !== undefined) patch.description = p.description;
  if (p.priority !== undefined) patch.priority = p.priority;
  if (p.deadline !== undefined) patch.deadline = p.deadline;
  if (p.pinned !== undefined) patch.pinned = p.pinned;
  if (p.list !== undefined) {
    const l = byName(s, p.list);
    if (!l) throw noList(s, p.list);
    patch.listId = l.id;
  }
  const current = vm.task.recurrence ? vm.schedule : vm.task.schedule;
  let schedule = current;
  if (p.planned !== undefined) schedule = core.applyPlanned(schedule, p.planned);
  if (p.time !== undefined) {
    const day = core.scheduleDate(schedule) ?? today(c);
    const minutes = p.durationMin ?? (schedule.kind === "timed" ? core.durationMinutes(schedule) : vm.task.durationMin) ?? 60;
    schedule = core.timed(core.atLocalTime(day, p.time), minutes);
  } else if (p.durationMin !== undefined) {
    if (schedule.kind === "timed" && p.durationMin !== null) schedule = core.timed(new Date(schedule.start), p.durationMin);
    else if (schedule.kind === "timed") throw new AgentError("A time block's length can't be cleared; move the task off its time first.");
    else patch.durationMin = p.durationMin;
  }
  if (schedule !== current) patch.schedule = schedule;
  const kind = (patch.schedule ?? current).kind;
  if (p.repeat) {
    if (kind !== "day" && kind !== "timed") throw new AgentError("A repeating task needs a planned day: give date (and time) too.");
    patch.recurrence = { rule: p.repeat, exdates: [], tz: null };
    if (!core.nextOccurrence({ schedule: patch.schedule ?? current, recurrence: patch.recurrence })) throw new AgentError("That repeat rule has no occurrence from the task's start (its UNTIL or COUNT is already used up).");
  } else if (p.repeat === null) patch.recurrence = null;
  if (p.reminders !== undefined) {
    const bad = p.reminders.find((r) => (r.kind === "before" ? kind !== "timed" : kind !== "day"));
    if (bad) throw new AgentError(bad.kind === "before" ? "{minutes} reminders need a time block: give time too." : "{daysBefore, time} reminders need a planned day without a time.");
    patch.reminders = p.reminders;
  }
  if (p.checklist !== undefined) {
    const old = new Map(vm.task.checklist.map((i) => [i.title, i.done]));
    patch.checklist = p.checklist.map((title) => ({ id: uid(), title, done: old.get(title) ?? false }));
  }
  if (p.tags !== undefined) patch.tags = await ensureTags(c, s, p.tags);
  return patch;
}

async function add(c: Ctx, s: Snap, b: Batch, r: Extract<AgentRequest, { op: "add" }>) {
  const p = core.parseQuickAdd(r.text, nowWall(c), true, listNames(s));
  const notes: string[] = [];
  let listId = core.INBOX_ID;
  let parentId: string | null = null;
  if (r.parentId) {
    const parent = find(s, r.parentId).task;
    if (depthOf(s, parent.id) + 1 > core.MAX_SUBTASK_DEPTH) throw new AgentError(`Subtasks can only nest ${core.MAX_SUBTASK_DEPTH} levels deep.`);
    [listId, parentId] = [parent.listId, parent.id];
  } else {
    const named = r.list ? byName(s, r.list) : undefined;
    if (r.list && !named) throw noList(s, r.list);
    const token = p.listName ? byName(s, p.listName) : undefined;
    listId = token?.id ?? named?.id ?? core.INBOX_ID;
    if (p.listName && !token) notes.push(`No list named “${p.listName}”; added to ${s.lists[listId]?.name ?? "Inbox"}.`);
  }
  if (!mayEdit(s, listId)) throw new AgentError(VIEW_ONLY);
  const at = iso();
  const task: Task = {
    id: uid(), title: p.title, description: "", listId, parentId, sectionId: null, status: "open", priority: p.priority ?? 0,
    schedule: p.schedule, deadline: p.deadline, durationMin: p.durationMin, waiting: p.waiting, assigneeId: null, actualMin: null, study: { kind: "none" }, generatedFrom: null,
    recurrence: p.rule ? { rule: p.rule, exdates: [], tz: null } : null, recurrenceParentId: null, tags: await ensureTags(c, s, p.tags),
    checklist: [], reminders: [], sortOrder: -Date.now() / 1000, pinned: false, createdAt: at, updatedAt: at, completedAt: null, deletedAt: null,
  };
  if (!task.title.trim()) throw new AgentError("Nothing to add.");
  // Structured fields win over what the parser picked out of the text.
  const made = r.fields ? { ...task, ...(await patchOf(c, s, { task, schedule: task.schedule, date: null, key: null, blocked: false }, r.fields)) } : task;
  if (!mayEdit(s, made.listId)) throw new AgentError(VIEW_ONLY);
  await save(c, s, b, made);
  return { task: get(s, made.id).task, ...(notes.length ? { note: notes.join(" ") } : {}) };
}

/** Moves `task` under `parentId` (or to the top), refusing loops and too-deep nesting (the store's canParent). */
function moveUnder(s: Snap, task: Task, parentId: string | null, patch: Partial<Task>) {
  if (parentId === null) return void (task.parentId && (patch.parentId = null));
  const parent = find(s, parentId).task;
  if (parent.id === task.parentId) return;
  let loop = parent.id === task.id;
  for (let a: Task | undefined = parent, n = 0; a && n < 20 && !loop; a = a.parentId ? s.tasks[a.parentId] : undefined, n++) loop = a.id === task.id;
  const height = Math.max(0, ...descendants(s, task.id).map((d) => depthOf(s, d.id) - depthOf(s, task.id)));
  if (loop || depthOf(s, parent.id) + 1 + height > core.MAX_SUBTASK_DEPTH) {
    throw new AgentError(`Can't move “${task.title}” under “${parent.title}”: that would be a loop, or nest deeper than ${core.MAX_SUBTASK_DEPTH} levels.`);
  }
  patch.parentId = parent.id;
  patch.listId = parent.listId;
}

async function update(c: Ctx, s: Snap, b: Batch, r: Extract<AgentRequest, { op: "update" }>) {
  const vm = find(s, r.id);
  const t = vm.task;
  const patch = await patchOf(c, s, vm, r.patch);
  const key = t.recurrence ? core.effective(t)?.key ?? null : null;
  if (key && r.scope === "this" && patch.recurrence !== undefined) throw new AgentError('Changing how a task repeats needs scope "all" (or "following").');
  if (r.patch.parentId !== undefined) moveUnder(s, t, r.patch.parentId, patch);
  if (!mayEdit(s, t.listId) || (patch.listId && !mayEdit(s, patch.listId))) throw new AgentError(VIEW_ONLY);
  const at = iso();
  let shownId = t.id;
  if (key && r.scope === "this") {
    const { series, single } = core.detachOccurrence(t, key, uid(), at);
    const { recurrence: _r, ...rest } = patch;
    await save(c, s, b, series);
    await save(c, s, b, { ...single, ...rest, updatedAt: at });
    shownId = single.id;
  } else if (key && r.scope === "following") {
    const { head, tail } = core.splitSeries(t, key, uid(), at);
    const next: Task = { ...tail, ...patch, updatedAt: at };
    if (next.schedule.kind === "none" || next.schedule.kind === "someday") next.recurrence = null;
    if (head) await save(c, s, b, head);
    await save(c, s, b, head ? next : { ...next, id: t.id });
    shownId = head ? next.id : t.id;
  } else if (key && (patch.schedule?.kind === "none" || patch.schedule?.kind === "someday")) {
    await save(c, s, b, { ...t, ...patch, recurrence: null, updatedAt: at });
  } else if (key) {
    const base = { ...t, recurrence: patch.recurrence !== undefined ? patch.recurrence : t.recurrence };
    await save(c, s, b, { ...t, ...patch, ...(patch.schedule ? core.shiftSeries(base, key, patch.schedule) : {}), updatedAt: at });
  } else await save(c, s, b, { ...t, ...patch, updatedAt: at });
  // Subtasks follow their parent's list.
  if (patch.listId && patch.listId !== t.listId) for (const k of descendants(s, t.id)) await save(c, s, b, { ...k, listId: patch.listId, sectionId: null, updatedAt: at });
  return get(s, shownId);
}

async function finish(s: Snap, c: Ctx, b: Batch, id: string, to: "done" | "open", scope: "this" | "all" = "this") {
  const vm = find(s, id);
  const t = vm.task;
  if (!mayEdit(s, t.listId)) throw new AgentError(VIEW_ONLY);
  if (to === "done" && t.status !== "open") throw new AgentError(`“${t.title}” is already ${t.status === "done" ? "done" : "closed"}.`);
  if (to === "open" && t.status === "open") throw new AgentError(`“${t.title}” is already open.`);
  const at = iso();
  if (to === "open") {
    await save(c, s, b, { ...t, status: "open", completedAt: null, updatedAt: at });
    return get(s, t.id);
  }
  if (t.recurrence) {
    const key = vm.key ?? core.effective(t)?.key;
    if (!key) throw new AgentError(`“${t.title}” has no occurrence to complete.`);
    const { series, single } = core.detachOccurrence(t, key, uid(), at);
    const fresh = { ...series, checklist: series.checklist.map((i) => ({ ...i, done: false })) };
    // scope all ends the series with this occurrence; otherwise a series with none left goes to the Trash (setStatus).
    await save(c, s, b, scope === "all" ? { ...fresh, status: "done", completedAt: at } : core.effective(series) ? fresh : { ...series, deletedAt: at });
    await save(c, s, b, { ...single, status: "done", completedAt: at, updatedAt: at });
    return get(s, single.id);
  }
  await save(c, s, b, { ...t, status: "done", completedAt: at, updatedAt: at });
  for (const k of descendants(s, t.id).filter((x) => x.status === "open")) await save(c, s, b, { ...k, status: "done", completedAt: at, updatedAt: at });
  return get(s, t.id);
}

async function remove(c: Ctx, s: Snap, b: Batch, r: Extract<AgentRequest, { op: "delete" }>) {
  const vm = find(s, r.id);
  const t = vm.task;
  if (t.id !== r.id) throw new AgentError("Deleting needs the task's full id (from get_task or list_tasks), not a shortened one.");
  if (!mayEdit(s, t.listId)) throw new AgentError(VIEW_ONLY);
  const { d, shape } = view(s);
  const at = iso();
  const key = t.recurrence && r.scope !== "all" ? core.effective(t)?.key : null;
  if (t.recurrence && key) {
    const occurrence = shape(vm);
    if (r.scope === "this") await save(c, s, b, { ...t, recurrence: { ...t.recurrence, exdates: [...t.recurrence.exdates, key] }, updatedAt: at });
    else {
      const { head } = core.splitSeries(t, key, uid(), at);
      await save(c, s, b, head ?? { ...t, deletedAt: at, updatedAt: at });
    }
    const what = r.scope === "this" ? "that occurrence" : "that occurrence and the ones after it";
    return { deleted: occurrence, subtasks: [], note: `Removed ${what} of a repeating task; earlier ones stay. Pass scope: "all" to move the whole series to the Trash.` };
  }
  const kids = descendants(s, t.id);
  const subs = kids.flatMap((k) => (d.byId.get(k.id) ? [shape(d.byId.get(k.id) as TaskVM)] : []));
  if (subs.length && !r.withSubtasks) throw new AgentError(`“${t.title}” has ${subs.length} subtask${subs.length === 1 ? "" : "s"}. Pass withSubtasks: true to delete them too.`);
  const removed = shape(vm);
  for (const x of [...kids].reverse().concat(t)) await save(c, s, b, { ...x, deletedAt: at, updatedAt: at });
  return { deleted: removed, subtasks: subs, note: "Moved to the Trash; restore_task brings it back." };
}

async function restore(c: Ctx, s: Snap, b: Batch, id: string) {
  const all = trashed(s);
  const exact = all.find((t) => t.id === id);
  const hits = exact ? [exact] : id.length >= 4 ? all.filter((t) => t.id.startsWith(id)) : [];
  if (hits.length !== 1) throw new AgentError(hits.length ? `Several trashed tasks start with ${id}; use more of the id.` : `No task in the Trash with id ${id}.`);
  const t = hits[0];
  if (!mayEdit(s, t.listId)) throw new AgentError(VIEW_ONLY);
  const family = [t];
  const walk = (pid: string) => all.filter((k) => k.parentId === pid && k.deletedAt === t.deletedAt).forEach((k) => (family.push(k), walk(k.id)));
  walk(t.id);
  const at = iso();
  for (const x of family) await save(c, s, b, { ...x, deletedAt: null, updatedAt: at });
  return get(s, t.id);
}

// ---------- habits, calendar, plan, focus ----------

async function habitData(c: Ctx) {
  const [h, k] = await Promise.all([rows(c, "habits"), rows(c, "habit_checkins")]);
  const habits = h.filter(live).flatMap((r) => core.parseHabit(r.rec) ?? []).filter((x) => !x.archived).sort((a, b) => a.sortOrder - b.sortOrder);
  const values = new Map<string, Map<LocalDate, number>>();
  for (const r of k.filter(live)) {
    const ck = core.parseCheckin(r.rec);
    if (ck) values.set(ck.habitId, (values.get(ck.habitId) ?? new Map()).set(ck.date, ck.value));
  }
  const habitRow = (x: Habit, date: LocalDate) => {
    const v = values.get(x.id) ?? new Map<LocalDate, number>();
    const ws = c.settings.weekStart;
    const value = core.periodValue(x, v, date, ws);
    const streak = core.currentStreak(x, v, date, ws);
    return {
      id: x.id, name: x.name, kind: x.goal.kind, goal: core.goalLabel(x.goal), dueToday: core.isDueToday(x, v, date, ws), period: core.isWeeklyTotal(x) ? "week" : "day",
      value, target: core.targetOf(x), done: core.isBuild(x) ? core.isDone(x, value) : null, streak: `${streak.count} ${streak.unit}${streak.count === 1 ? "" : "s"}`,
    };
  };
  return { habits, values, habitRow };
}

async function checkin(c: Ctx, r: Extract<AgentRequest, { op: "checkin" }>) {
  const { habits, values, habitRow } = await habitData(c);
  const key = r.habit.toLowerCase();
  const hits = habits.filter((h) => h.id === key || h.name.toLowerCase() === key);
  const found = hits.length ? hits : key.length >= 4 ? habits.filter((h) => h.id.startsWith(key)) : [];
  if (found.length !== 1) throw new AgentError(found.length ? `Several habits match ${r.habit}; use the id.` : `No habit “${r.habit}”. Habits: ${habits.map((h) => h.name).join(", ") || "none"}.`);
  const h = found[0];
  const date = r.date ?? today(c);
  if (date > today(c)) throw new AgentError("Can't check in a future day.");
  const before = values.get(h.id)?.get(date) ?? 0;
  const raw = r.value ?? before + (r.delta ?? 1);
  const value = h.goal.kind === "once" ? Math.min(1, Math.max(0, raw)) : Math.max(0, raw);
  const { error } = await c.db.rpc("server_write", { p_account: c.account, p_tbl: "habit_checkins", p_id: `${h.id}|${date}`, p_fields: { habit_id: h.id, date, value, deleted_at: null } });
  if (error) throw error;
  values.set(h.id, (values.get(h.id) ?? new Map()).set(date, value));
  return { date, habit: habitRow(h, date), checkin: value };
}

async function events(c: Ctx, r: Extract<AgentRequest, { op: "events" }>) {
  const from = r.from ?? today(c);
  const to = r.to ?? core.addDaysLocal(from, 6);
  if (core.daysBetween(from, to) > 366) throw new AgentError("Ask for at most a year of events at a time.");
  const evs = (await rows(c, "calendar_events")).filter(live).flatMap((x) => core.parseEvent(x.rec) ?? [])
    .map((e: CalendarEvent) => ({ ...e, schedule: mapTimed(e.schedule, toWallIso(c.tz)) }));
  const items = core.calendarItems({ tasks: [], events: evs, colorOf: () => "", showCompleted: false }, from, to)
    .filter((i) => i.source === "event")
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || (a.start?.getTime() ?? 0) - (b.start?.getTime() ?? 0));
  const out = items.slice(0, r.limit).map((i) => ({
    id: i.id, title: i.title, date: i.startDate, endDate: i.endDate, allDay: i.allDay,
    start: i.start ? core.hhmm(i.start) : null, end: i.end ? core.hhmm(i.end) : null, repeats: i.recurring, readOnly: i.readOnly,
  }));
  return { from, to, total: items.length, events: out };
}

async function planBlocks(c: Ctx, s: Snap, r: Extract<AgentRequest, { op: "plan" }>) {
  const from = r.from ?? today(c);
  const to = r.to ?? core.addDaysLocal(from, 6);
  if (core.daysBetween(from, to) > 366) throw new AgentError("Ask for at most a year of blocks at a time.");
  const wall = (i: string) => toWall(new Date(i), c.tz);
  const blocks = core.currentBlocks((await rows(c, "plan_blocks")).filter(live).flatMap((x) => core.parsePlanBlock(x.rec) ?? []))
    .filter((b) => {
      const day = core.toLocalDate(wall(b.start));
      return day >= from && day <= to && s.tasks[b.taskId];
    });
  const out = blocks.slice(0, r.limit).map((b) => ({
    taskId: b.taskId, title: s.tasks[b.taskId].title, occurrence: b.occurrenceKey, chunk: b.chunk, chunks: b.chunks,
    date: core.toLocalDate(wall(b.start)), start: core.hhmm(wall(b.start)), end: core.hhmm(wall(b.end)), startAt: b.start, endAt: b.end,
  }));
  return { from, to, autoPlan: c.settings.autoPlan.on, total: blocks.length, blocks: out };
}

async function focus(c: Ctx) {
  const { data } = await c.db.from("focus_status").select("ends_at").eq("account_id", c.account).maybeSingle();
  const ends = typeof data?.ends_at === "string" ? data.ends_at : null;
  // The server only knows when a shared focus session ends, not its task or phase.
  return ends && Date.parse(ends) > Date.now() ? { status: "running", endsAt: ends, task: null } : { status: "idle", task: null };
}

// ---------- lists, folders, tags, habits and events ----------

type Row = Record<string, unknown>;
const ON_DEVICE = "Focus timers and planning run in the Momentum app on a device, not on the server. Ask the user to do it in the app, or use an agent connected to this computer.";

/** Writes a row of a table the tasks aren't in: the changed columns of `next` (all of them, with the tombstone cleared, for a new row). */
async function put(c: Ctx, tbl: string, id: string, next: Row, before: Row | null = null) {
  const fields = before ? Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(before[k] ?? null) !== JSON.stringify(v ?? null))) : { ...next, deleted_at: null };
  if (!Object.keys(fields).length) return;
  const { error } = await c.db.rpc("server_write", { p_account: c.account, p_tbl: tbl, p_id: id, p_fields: fields });
  if (error) throw error;
}
const tombstone = (c: Ctx, tbl: string, id: string) => put(c, tbl, id, { deleted_at: iso() }, {});

const allFolders = async (c: Ctx) => (await rows(c, "folders")).filter(live).flatMap((r) => core.parseFolder(r.rec) ?? []);
const allHabits = async (c: Ctx) => (await rows(c, "habits")).filter(live).flatMap((r) => core.parseHabit(r.rec) ?? []);

/** An event of the account, as the user's wall clock shows it. Subscription and linked events are the app's to change. */
async function eventFor(c: Ctx, ref: string) {
  const all = (await rows(c, "calendar_events")).filter(live).flatMap((x) => core.parseEvent(x.rec) ?? []);
  const e = core.resolveOne(all, ref, "event", (x) => x.title);
  if (e.source === "ics") throw new AgentError("This event comes from a calendar subscription and is read-only.");
  if (e.link) throw new AgentError("This event syncs with Google or Outlook; change it in the app.");
  return { event: { ...e, schedule: mapTimed(e.schedule, toWallIso(c.tz)) } as CalendarEvent, stored: e };
}
const eventRow = (c: Ctx, e: CalendarEvent) => core.eventToRow({ ...e, schedule: mapTimed(e.schedule, fromWallIso(c.tz)) });

function listFor(s: Snap, ref: string): TaskList {
  if (core.nameKey(ref) === "inbox" || ref.toLowerCase() === core.INBOX_ID) throw new AgentError("The Inbox can't be changed.");
  return core.resolveOne(Object.values(s.lists), ref, "list", (l) => l.name);
}
const tagFor = (s: Snap, ref: string) => core.resolveOne(Object.values(s.tags), ref, "tag", (t) => t.name);
function ownList(s: Snap, l: TaskList): TaskList {
  if (s.roles.get(l.id) !== "owner") throw new AgentError("This list is shared with you; only its owner can change it.");
  return l;
}

async function manage(c: Ctx, s: Snap | null, b: Batch, r: ManageRequest) {
  const folderFor = async (ref: string) => core.resolveOne(await allFolders(c), ref, "folder", (f) => f.name);
  const parent = async (ref: string | null) => (ref === null ? null : (await folderFor(ref)).id);
  const next = (items: readonly { sortOrder: number }[]) => (items.length ? Math.max(...items.map((i) => i.sortOrder)) + 1 : 0);
  const listOut = async (id: string) => (await lists(c, await snapshot(c))).lists.find((l) => l.id === id);
  switch (r.op) {
    case "createList": {
      const sn = s as Snap;
      const l: TaskList = { id: uid(), name: r.name, color: r.color, icon: null, folderId: await parent(r.folder), pinned: false, archived: false, tint: false, layout: "list", sortOrder: next(Object.values(sn.lists)) };
      await put(c, "lists", l.id, core.listToRow(l));
      return { list: await listOut(l.id) };
    }
    case "updateList": {
      const sn = s as Snap;
      const l = ownList(sn, listFor(sn, r.list));
      const n: TaskList = {
        ...l, ...(r.name !== undefined ? { name: r.name } : {}), ...(r.color !== undefined ? { color: r.color } : {}),
        ...(r.folder !== undefined ? { folderId: await parent(r.folder) } : {}), ...(r.archived !== undefined ? { archived: r.archived } : {}),
      };
      await put(c, "lists", l.id, core.listToRow(n), core.listToRow(l));
      return { list: await listOut(l.id) };
    }
    case "deleteList": {
      const sn = s as Snap;
      const l = ownList(sn, listFor(sn, r.list));
      const at = iso();
      // The tasks go to the Trash with it; the list's own row is removed.
      const mine = Object.values(sn.tasks).filter((t) => t.listId === l.id && !t.deletedAt);
      for (const t of mine) await save(c, sn, b, { ...t, deletedAt: at, updatedAt: at });
      await tombstone(c, "lists", l.id);
      return { removed: { id: l.id, name: l.name }, tasksRemoved: mine.length, note: "The list is gone and its tasks were moved to the Trash." };
    }
    case "createFolder": {
      const all = await allFolders(c);
      const p = await parent(r.parent);
      if (p && !core.canAddChild(Object.fromEntries(all.map((f) => [f.id, f])), p)) throw new AgentError("Folders can only nest 3 levels deep.");
      const f = { id: uid(), name: r.name, parentId: p, sortOrder: next(all.filter((x) => x.parentId === p)), collapsed: false };
      await put(c, "folders", f.id, core.folderToRow(f));
      return { folder: { id: f.id, name: f.name } };
    }
    case "renameFolder": {
      const f = await folderFor(r.folder);
      await put(c, "folders", f.id, core.folderToRow({ ...f, name: r.name }), core.folderToRow(f));
      return { folder: { id: f.id, name: r.name } };
    }
    case "deleteFolder": {
      const f = await folderFor(r.folder);
      // Lists and subfolders move up first, as removeFolder does.
      for (const k of (await allFolders(c)).filter((x) => x.parentId === f.id)) await put(c, "folders", k.id, core.folderToRow({ ...k, parentId: f.parentId }), core.folderToRow(k));
      for (const l of Object.values((s ?? (await snapshot(c))).lists).filter((x) => x.folderId === f.id)) await put(c, "lists", l.id, core.listToRow({ ...l, folderId: f.parentId }), core.listToRow(l));
      await tombstone(c, "folders", f.id);
      return { removed: { id: f.id, name: f.name }, note: "Its lists and subfolders moved up one level." };
    }
    case "updateTag": {
      const sn = s as Snap;
      const t = tagFor(sn, r.tag);
      if (r.name !== undefined && Object.values(sn.tags).some((o) => o.id !== t.id && o.name.toLowerCase() === r.name?.toLowerCase())) throw new AgentError(`A tag named “${r.name}” already exists.`);
      const n: Tag = { ...t, ...(r.name !== undefined ? { name: r.name } : {}), ...(r.color !== undefined ? { color: r.color } : {}) };
      await put(c, "tags", t.id, { id: n.id, name: n.name, color: n.color }, { id: t.id, name: t.name, color: t.color });
      return { tag: { id: n.id, name: n.name, color: n.color } };
    }
    case "deleteTag": {
      const sn = s as Snap;
      const t = tagFor(sn, r.tag);
      const at = iso();
      const on = Object.values(sn.tasks).filter((x) => x.tags.includes(t.id) && mayEdit(sn, x.listId));
      for (const x of on) await save(c, sn, b, { ...x, tags: x.tags.filter((id) => id !== t.id), updatedAt: at });
      await tombstone(c, "tags", t.id);
      return { removed: { id: t.id, name: t.name }, tasksChanged: on.length };
    }
    case "createHabit": {
      const all = await allHabits(c);
      const h: Habit = {
        icon: "check", color: "#5b5bd6", goal: { kind: "once" }, frequency: { kind: "daily" }, reminders: [], groupId: null, archived: false, startDate: today(c),
        ...r.fields, name: r.name, id: uid(), sortOrder: next(all), createdAt: iso(),
      };
      await put(c, "habits", h.id, core.habitToRow(h));
      return { habit: (await habitData(c)).habitRow(h, today(c)) };
    }
    case "updateHabit": {
      const h = core.resolveOne(await allHabits(c), r.habit, "habit", (x) => x.name);
      const n: Habit = { ...h, ...r.fields, ...(r.name !== undefined ? { name: r.name } : {}), ...(r.archived !== undefined ? { archived: r.archived } : {}) };
      core.checkHabit(n.goal, n.frequency);
      await put(c, "habits", h.id, core.habitToRow(n), core.habitToRow(h));
      return { habit: (await habitData(c)).habitRow(n, today(c)), archived: n.archived };
    }
    case "createEvent": {
      const at = iso();
      const e: CalendarEvent = {
        notes: "", spanDays: 1, color: null, recurrence: null, recurrenceParentId: null, source: "local", subscriptionId: null, countdown: null, pinned: false, deletedAt: null,
        id: uid(), title: r.fields.title, schedule: { kind: "day", date: r.fields.date }, createdAt: at, updatedAt: at, ...core.eventPatch(null, r.fields),
      };
      await put(c, "calendar_events", e.id, eventRow(c, e));
      return { event: core.agentEvent(e) };
    }
    case "updateEvent": {
      const { event: e, stored } = await eventFor(c, r.id);
      const n: CalendarEvent = { ...e, ...core.eventPatch(e, r.fields), updatedAt: iso() };
      await put(c, "calendar_events", e.id, eventRow(c, n), core.eventToRow(stored));
      return { event: core.agentEvent(n) };
    }
    case "deleteEvent": {
      const { event: e } = await eventFor(c, r.id);
      await put(c, "calendar_events", e.id, { deleted_at: iso() }, {});
      return { removed: core.agentEvent(e), note: e.recurrence ? "The whole series was removed." : "Removed." };
    }
    case "startFocus": case "stopFocus": case "autoPlan":
      throw new AgentError(ON_DEVICE);
  }
}

// ---------- one call ----------

/** What a change would touch, for the approval rules (D370). Only called once the grant has the scope. */
async function impactOf(c: Ctx, s: Snap | null, r: AgentRequest): Promise<core.Impact | undefined> {
  const n = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`;
  switch (r.op) {
    case "deleteList": {
      const l = listFor(s as Snap, r.list);
      const k = Object.values((s as Snap).tasks).filter((t) => t.listId === l.id && !t.deletedAt).length;
      return { touches: k, title: l.name, what: `Delete the list “${l.name}” and its ${n(k, "task")}` };
    }
    case "deleteTag": {
      const t = tagFor(s as Snap, r.tag);
      const k = Object.values((s as Snap).tasks).filter((x) => x.tags.includes(t.id) && !x.deletedAt).length;
      return { touches: k, title: t.name, what: `Delete the tag #${t.name} (on ${n(k, "task")})` };
    }
    case "deleteFolder": {
      const f = core.resolveOne(await allFolders(c), r.folder, "folder", (x) => x.name);
      return { touches: 1, title: f.name, what: `Delete the folder “${f.name}” (its lists move up)` };
    }
    case "deleteEvent": {
      const e = (await eventFor(c, r.id)).event;
      return { touches: 1, title: e.title, what: `Delete the event “${e.title}”${e.recurrence ? " and all its repeats" : ""}` };
    }
  }
  if (!s || (r.op !== "delete" && r.op !== "update" && r.op !== "complete")) return undefined;
  const t = find(s, r.id).task;
  return { touches: 1 + (r.op === "delete" && r.withSubtasks ? descendants(s, t.id).length : 0), title: t.title, series: !!t.recurrence };
}

const NEEDS_TASKS: ReadonlySet<string> = new Set(["list", "search", "get", "add", "update", "delete", "restore", "trash", "complete", "reopen", "lists", "tags", "plan", "createList", "updateList", "deleteList", "updateTag", "deleteTag"]);

/**
 * A request that asks first (D379): runs once the user approved this exact request on a device, else tells the
 * agent it waits (with the approval's id) or was declined. `agent_ask` files it and pings the devices.
 */
async function askFirst(c: Ctx, r: AgentRequest, summary: string) {
  const { data, error } = await c.db.rpc("agent_ask", { p_account: c.account, p_source: c.via.ask, p_grant: c.grant.id, p_name: c.grant.name, p_key: core.requestKey(c.grant.id, r), p_summary: summary });
  if (error?.message.includes("too_many_pending")) throw new AgentError("Too many requests are waiting for approval in Momentum. Answer or wait for them to expire, then try again.");
  if (error) throw new Error(`agent_ask: ${error.message}`);
  const row = (Array.isArray(data) ? data[0] : null) as { id?: string; status?: string } | null;
  if (row?.status === "approved") return;
  throw new AgentError((c.via.say ?? core.askMessage)(row?.status === "declined" ? "declined" : "pending", summary, row?.id ?? ""));
}

/** Runs one tool call for a grant. Throws AgentError for anything the agent got wrong or may not do. */
export async function runTool(c: Ctx, op: Exclude<AgentRequest["op"], "tools">, args: unknown): Promise<unknown> {
  const r = core.parseRequest(op, args);
  // Scopes first, so a refused agent learns nothing about the task; then what it would touch.
  const scoped = core.decide(c.grant, r);
  if (scoped.kind === "deny") throw new AgentError(core.denyMessage(scoped.missing));
  const s = NEEDS_TASKS.has(r.op) ? await snapshot(c) : null;
  const g = core.gate(core.decide(c.grant, r, await impactOf(c, s, r)));
  if (!g.run && !g.pending) throw new AgentError(g.message);
  if (!g.run && g.pending) await askFirst(c, r, g.pending);
  if (g.run && g.wouldAsk) console.info(`[agent] grant ${c.grant.id} would ask before: ${g.wouldAsk}`);
  const b: Batch = { id: uid().replace(/-/g, ""), reason: core.reasonOf(op, args) };
  const result = await dispatch(c, s, b, r);
  return s ? labelled(c, s, result) : result;
}

async function dispatch(c: Ctx, s: Snap | null, b: Batch, r: AgentRequest): Promise<unknown> {
  const need = () => s as Snap;
  switch (r.op) {
    case "list": return list(c, need(), r);
    case "search": return search(need(), r);
    case "get": return getTask(need(), r.id);
    case "lists": return lists(c, need());
    case "tags": return { tags: Object.values(need().tags).map((t) => ({ id: t.id, name: t.name, color: t.color })).sort((a, b) => a.name.localeCompare(b.name)) };
    case "trash": return trash(need(), r.limit);
    case "add": return add(c, need(), b, r);
    case "update": return update(c, need(), b, r);
    case "complete": return finish(need(), c, b, r.id, "done", r.scope);
    case "reopen": return finish(need(), c, b, r.id, "open");
    case "delete": return remove(c, need(), b, r);
    case "restore": return restore(c, need(), b, r.id);
    case "habits": {
      const { habits, habitRow } = await habitData(c);
      const date = today(c);
      return { date, habits: habits.map((h) => habitRow(h, date)) };
    }
    case "checkin": return checkin(c, r);
    case "events": return events(c, r);
    case "plan": return planBlocks(c, need(), r);
    case "doesntFit": return { autoPlan: c.settings.autoPlan.on, items: [], warnings: [], note: "Only the desktop app knows what its last replan couldn't place." };
    case "focus": return focus(c);
    case "tools": return { ops: core.toolOps(c.grant.scopes) };
    default: return manage(c, s, b, r);
  }
}

/** Each task in the result says whether the user wrote it, from its created entry (spec remote-mcp). */
async function labelled(c: Ctx, s: Snap, result: unknown) {
  const ids = new Set(core.taskIdsIn(result));
  if (!ids.size) return result;
  const { data, error } = await c.db.rpc("agent_task_activity", { p_account: c.account, p_task_ids: [...ids] });
  if (error) throw error;
  const made = ((data ?? []) as { id: string; data: Record<string, unknown> }[])
    .flatMap((r) => core.parseActivity({ ...r.data, id: r.id }) ?? []);
  return core.withOrigins(result, (id) => core.originLabel(made.filter((a) => a.taskId === id), s.tasks[id]?.createdAt ?? "", c.account));
}
