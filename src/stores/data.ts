import { create } from "zustand";
import { onWriteError } from "../db/client";
import * as repo from "../db/repo";
import { canAddChild, canNest, childFolders, folderDepth } from "../domain/folders";
import { after, before, reorder as reorderItems } from "../domain/order";
import { detachOccurrence, effective, missedKeys, shiftSeries, splitSeries } from "../domain/recurrence";
import { describeChange, diffFields, type ChangeSource } from "../domain/changeHistory";
import { waitLoops } from "../domain/waiting";
import { taskToRow } from "../db/rows";
import { serially, type KeepEdited } from "./keepEdited";
import { toast } from "./toast";
import { trackFirst } from "./analytics";
import {
  INBOX_ID,
  type CalendarEvent,
  type Schedule,
  MAX_SUBTASK_DEPTH,
  type Activity,
  type Folder,
  type Section,
  type Tag,
  type Task,
  type TaskList,
  type TaskStatus,
} from "../domain/types";

export type Scope = "this" | "following" | "all";

type ById<T> = Record<string, T>;
type State = {
  ready: boolean;
  tasks: ById<Task>;
  events: ById<CalendarEvent>;
  lists: ById<TaskList>;
  folders: ById<Folder>;
  sections: ById<Section>;
  tags: ById<Tag>;
};

export const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const byId = <T extends { id: string }>(xs: T[]): ById<T> => Object.fromEntries(xs.map((x) => [x.id, x]));

const INBOX: TaskList = {
  id: INBOX_ID,
  name: "Inbox",
  color: null,
  icon: null,
  folderId: null,
  pinned: false,
  archived: false,
  tint: false,
  layout: "list",
  sortOrder: -1,
};

export type NewTask = Partial<Omit<Task, "id" | "createdAt" | "updatedAt">> & { title: string };

export const useData = create<State>(() => ({ ready: false, tasks: {}, events: {}, lists: {}, folders: {}, sections: {}, tags: {} }));
const get = useData.getState;
const set = useData.setState;

// ---------- internals ----------

/** Whether the user may change a list (view-only shares say no). Plugged in by stores/social.ts; sync writes bypass it. */
let canEditList: (listId: string) => boolean = () => true;
export const setEditGuard = (fn: (listId: string) => boolean) => void (canEditList = fn);
const viewOnlyToast = () => toast("This list is shared with you as view-only.");
/** Quiet check for pickers: whether the user may change a list (no toast). */
export const canEdit = (listId: string) => canEditList(listId);
/** For UI paths that create (a new section) rather than change a row: true, or says why not. */
export function mayEdit(listId: string): boolean {
  if (!canEditList(listId)) viewOnlyToast();
  return canEditList(listId);
}

/**
 * Timed series remember the zone their start was written in (TIME-03). The start is always computed from the
 * device's wall clock when it changes, so stamp the device zone then (or when the series has no zone yet); a plain
 * edit elsewhere keeps the stored zone, so it doesn't re-read a series made in another zone.
 */
function stampTz<T extends Pick<Task, "schedule" | "recurrence">>(next: T, prev: T | undefined): T {
  const { recurrence: rec, schedule } = next;
  if (!rec || schedule.kind !== "timed") return next;
  const kept = prev?.schedule.kind === "timed" && prev.schedule.start === schedule.start ? prev.recurrence?.tz : null;
  const tz = kept || Intl.DateTimeFormat().resolvedOptions().timeZone;
  return tz === rec.tz ? next : { ...next, recurrence: { ...rec, tz } };
}

/** Who or what is changing tasks right now (D371). The user, unless an agent, a connection or replanning says otherwise. */
export type ChangeContext = { source: ChangeSource; batchId?: string; reason?: string | null };
let changeContext: ChangeContext = { source: { kind: "you" } };

/** Label every task change made inside `fn` (synchronously) with a source, and optionally one batch and a reason. */
export function withChangeSource<T>(ctx: ChangeContext, fn: () => T): T {
  const prev = changeContext;
  changeContext = ctx;
  try {
    return fn();
  } finally {
    changeContext = prev;
  }
}

/** One change-log entry per task that changed, in the current context. Sync never comes through here: its entries arrive with it. */
function entriesFor(changed: Task[]): Activity[] {
  const { source, batchId = uid(), reason = null } = changeContext;
  const at = now();
  return changed.flatMap((t) => {
    const prev = get().tasks[t.id];
    const changes = prev ? diffFields(taskToRow(prev), taskToRow(t)) : null;
    if (changes && !changes.length) return [];
    const { kind, detail } = describeChange(changes, (id) => get().lists[id]?.name ?? "");
    return [{ id: uid().replace(/-/g, ""), taskId: t.id, at, kind, detail, actorId: null, log: { source, batchId, changes: changes ?? [], reason, undoneAt: null } }];
  });
}

/** Put tasks in the store and persist them. The single write path for tasks; it refuses view-only lists (H11) and logs each change (D371). */
function commit(all: Task[]) {
  const kept = all.filter((t) => canEditList(t.listId) && canEditList(get().tasks[t.id]?.listId ?? t.listId));
  if (kept.length < all.length) viewOnlyToast();
  const changed = Object.values(byId(kept.map((t) => stampTz(t, get().tasks[t.id])))); // one write (and entry) per task
  if (!changed.length) return;
  const entries = entriesFor(changed);
  set((s) => ({ tasks: { ...s.tasks, ...byId(changed) } }));
  void repo.saveTasks(changed);
  if (entries.length) void repo.logEntries(entries);
}

/** Runs after events change: lib/sync/engine.ts plugs in the push to Google or Outlook (FEAT-01, D345). */
let onEvents: (changed: CalendarEvent[]) => void = () => undefined;
export const setEventHook = (fn: (changed: CalendarEvent[]) => void) => void (onEvents = fn);

export function commitEvents(all: CalendarEvent[]) {
  if (!all.length) return;
  const changed = all.map((e) => stampTz(e, get().events[e.id]));
  set((s) => ({ events: { ...s.events, ...byId(changed) } }));
  void repo.saveEvents(changed);
  onEvents(changed);
}

/** A copy split off a linked series is a new event on the same calendar: the provider doesn't have it yet. */
const newLink = (e: CalendarEvent): Pick<CalendarEvent, "link"> => (e.link ? { link: { ...e.link, externalId: null, etag: null, syncedAt: null } } : {});

const live = () => Object.values(get().tasks).filter((t) => !t.deletedAt);
const childrenOf = (id: string) => live().filter((t) => t.parentId === id);

function descendants(id: string): Task[] {
  const out: Task[] = [];
  const seen = new Set([id]); // a parent cycle (bad sync data) must not loop
  const walk = (pid: string) =>
    childrenOf(pid).forEach((c) => {
      if (seen.has(c.id)) return;
      seen.add(c.id);
      out.push(c);
      walk(c.id);
    });
  walk(id);
  return out;
}

export function depthOf(id: string | null): number {
  let d = 0;
  const seen = new Set<string>();
  for (let t = id ? get().tasks[id] : undefined; t?.parentId && !seen.has(t.id); t = get().tasks[t.parentId]) {
    seen.add(t.id);
    d++;
  }
  return id ? d + 1 : 0;
}

/** Whether `id` may sit under `parentId`: it exists and is live, no cycle, within MAX_SUBTASK_DEPTH. The one guard for every parent change (DATA-05). */
function canParent(id: string, parentId: string): boolean {
  const p = get().tasks[parentId];
  if (!p || p.deletedAt || parentId === id) return false;
  const seen = new Set<string>();
  for (let a: Task | undefined = p; a; a = a.parentId ? get().tasks[a.parentId] : undefined) {
    if (a.id === id) return false;
    if (seen.has(a.id)) break;
    seen.add(a.id);
  }
  const height = Math.max(0, ...descendants(id).map((d) => depthOf(d.id) - depthOf(id)));
  return depthOf(parentId) + 1 + height <= MAX_SUBTASK_DEPTH;
}

/**
 * HAB-19 / D330: setting a parent to waiting or someday copies that state onto its open subtasks, as part of the same
 * commit (one undo step). Each subtask stays editable on its own. Clearing it on the parent clears only the subtasks that
 * still carry the identical value. Nothing here runs when a subtask itself is edited.
 */
function inheritedByOpenSubtasks(was: Task, now: Task): Task[] {
  const wait = (w: Task["waiting"]) => JSON.stringify(w);
  const waitChanged = wait(was.waiting) !== wait(now.waiting);
  const somedayWas = was.schedule.kind === "someday";
  const somedayNow = now.schedule.kind === "someday";
  if (!waitChanged && somedayWas === somedayNow) return [];
  const all = get().tasks;
  const blocker = now.waiting?.kind === "task" ? now.waiting.taskId : null;
  const related = (id: string) => {
    // The blocker, its ancestors and its descendants can't wait on it (a task never waits on itself or its own descendant).
    for (let a = blocker ? all[blocker] : undefined, n = 0; a && n < 50; a = a.parentId ? all[a.parentId] : undefined, n++) if (a.id === id) return true;
    for (let a: Task | undefined = all[id], n = 0; a && n < 50; a = a.parentId ? all[a.parentId] : undefined, n++) if (a.id === blocker) return true;
    return false;
  };
  const out: Task[] = [];
  for (const d of descendants(was.id)) {
    if (d.status !== "open") continue;
    let next = d;
    if (waitChanged) {
      if (now.waiting && !related(d.id) && !waitLoops(d.id, now.waiting, all)) next = { ...next, waiting: now.waiting };
      else if (!now.waiting && wait(d.waiting) === wait(was.waiting)) next = { ...next, waiting: null };
    }
    if (somedayNow && !somedayWas) next = { ...next, schedule: { kind: "someday" }, recurrence: null };
    else if (somedayWas && !somedayNow && next.schedule.kind === "someday") next = { ...next, schedule: { kind: "none" } };
    if (next !== d) out.push({ ...next, updatedAt: now.updatedAt });
  }
  return out;
}

const siblings = (listId: string, parentId: string | null) =>
  live().filter((t) => t.listId === listId && t.parentId === parentId);

// ---------- hydrate ----------

async function load(keep: KeepEdited, purge = true) {
  reloadOnWriteError();
  const then = get();
  const ws = await repo.loadWorkspace(purge);
  const now = get();
  const lists = keep(byId(ws.lists), then.lists, now.lists);
  lists[INBOX_ID] ??= INBOX;
  set({
    ready: true,
    tasks: keep(byId(ws.tasks), then.tasks, now.tasks),
    events: keep(byId(ws.events), then.events, now.events),
    lists,
    folders: keep(byId(ws.folders), then.folders, now.folders),
    sections: keep(byId(ws.sections), then.sections, now.sections),
    tags: keep(byId(ws.tags), then.tags, now.tags),
  });
}
export const hydrate = serially(load);

// A write the database refused (UNIQUE, CHECK, disk full) must not leave the UI showing a state that will vanish at restart (DATA-11).
let reloading = false;
let listening = false; // registered by the first hydrate, which every app (and no mocked-client test) runs at startup
const reloadOnWriteError = () => {
  if (listening) return;
  listening = true;
  onWriteError(() => {
    if (reloading) return;
    reloading = true;
    void hydrate(false).finally(() => (reloading = false));
  });
};

/** Replace the whole store (used by the dev seed in browser mode and by JSON import). */
export function replaceAll(ws: repo.Workspace) {
  const lists = byId(ws.lists);
  lists[INBOX_ID] ??= INBOX;
  set({ ready: true, tasks: byId(ws.tasks), events: byId(ws.events), lists, folders: byId(ws.folders), sections: byId(ws.sections), tags: byId(ws.tags) });
}

// ---------- tasks ----------

export function addTask(input: NewTask, position: "top" | "bottom" = "top"): Task {
  const listId = input.listId ?? INBOX_ID;
  const parentId = input.parentId && canParent("", input.parentId) ? input.parentId : null;
  const sib = siblings(listId, parentId);
  const t: Task = {
    description: "",
    status: "open",
    priority: 0,
    schedule: { kind: "none" },
    deadline: null,
    durationMin: null,
    waiting: null, assigneeId: null, actualMin: null, study: { kind: "none" }, generatedFrom: null,
    recurrence: null,
    recurrenceParentId: null,
    // A subtask starts with its parent's tags (D267); later edits don't flow down.
    tags: parentId ? [...(get().tasks[parentId]?.tags ?? [])] : [],
    checklist: [],
    reminders: [],
    pinned: false,
    completedAt: null,
    deletedAt: null,
    ...input,
    listId,
    parentId,
    // A section belongs to one list: a `~List` token that moves the task elsewhere drops the view's section.
    sectionId: input.sectionId && get().sections[input.sectionId]?.listId === listId ? input.sectionId : null,
    sortOrder: input.sortOrder ?? (position === "top" ? before(sib) : after(sib)),
    id: uid(),
    createdAt: now(),
    updatedAt: now(),
  };
  if (t.schedule.kind === "none" || t.schedule.kind === "someday") t.recurrence = null;
  if (parentId && input.tags) t.tags = [...new Set([...(get().tasks[parentId]?.tags ?? []), ...input.tags])];
  commit([t]);
  // The account's first own task: sample tasks (the "Sample data" folder, lib/sampleData.ts, which imports this store) don't count.
  const { lists, folders, tasks } = get();
  const sample = (id: string) => folders[lists[id]?.folderId ?? ""]?.name === "Sample data";
  if (!sample(listId) && Object.values(tasks).every((x) => x.id === t.id || sample(x.listId))) trackFirst({ name: "task_first_added" });
  return t;
}

export function updateTask(id: string, patch: Partial<Task>) {
  const t = get().tasks[id];
  if (!t) return;
  if (patch.parentId && patch.parentId !== t.parentId && !canParent(id, patch.parentId)) patch = { ...patch, parentId: t.parentId };
  const next: Task = { ...t, ...patch, updatedAt: now() };
  if (next.schedule.kind === "none" || next.schedule.kind === "someday") next.recurrence = null;
  if (patch.waiting !== undefined && waitLoops(id, patch.waiting, get().tasks)) next.waiting = t.waiting;
  const changed = [next];
  changed.push(...inheritedByOpenSubtasks(t, next));
  if (patch.listId && patch.listId !== t.listId) {
    // Subtasks travel with their parent; a moved subtask leaves its parent behind.
    if (patch.parentId === undefined && t.parentId && get().tasks[t.parentId]?.listId !== patch.listId) next.parentId = null;
    next.sectionId = patch.sectionId ?? null;
    // Build on any inherited copy already in `changed`, so the move doesn't discard it (one write per subtask).
    for (const d of descendants(id)) {
      const i = changed.findIndex((c) => c.id === d.id);
      const moved = { ...(changed[i] ?? d), listId: patch.listId, sectionId: null, updatedAt: now() };
      if (i < 0) changed.push(moved);
      else changed[i] = moved;
    }
  }
  commit(changed);
}

/** When a recurring series has no remaining occurrences, soft-delete it and detach any live subtasks so they aren't cascade-purged. */
function exhaustedRecurring(series: Task, at: string): Task[] {
  const detached = childrenOf(series.id).map((c) => ({ ...c, parentId: null, updatedAt: at }));
  return [{ ...series, deletedAt: at, updatedAt: at }, ...detached];
}

/**
 * Complete / reopen / won't-do. For a recurring task this handles the current (or given)
 * occurrence: it is detached as its own finished task and the series moves on.
 */
export function setStatus(id: string, status: TaskStatus, occurrenceKey?: string | null) {
  const t = get().tasks[id];
  if (!t) return;
  const finished = status !== "open";
  const finishOccurrence = (r: Task, key: string): Task[] => {
    const at = now();
    const { series, single } = detachOccurrence(r, key, uid(), at);
    const done: Task = { ...single, status, completedAt: at };
    // The finished copy keeps what was ticked; the series starts its next occurrence with an unticked checklist (FEAT-13).
    const fresh = { ...series, checklist: series.checklist.map((i) => ({ ...i, done: false })) };
    return [...(effective(series) ? [fresh] : exhaustedRecurring(series, at)), done];
  };
  if (t.recurrence && finished) {
    const key = occurrenceKey ?? effective(t)?.key;
    if (key) commit(finishOccurrence(t, key));
    return;
  }
  // Subtasks are part of their parent: finishing it finishes the open ones too (D58). Reopening doesn't reopen them.
  // A recurring subtask finishes only its current occurrence, like a top-level series.
  const kids = finished
    ? descendants(id).filter((d) => d.status === "open").flatMap((d) => {
        const key = d.recurrence ? effective(d)?.key : null;
        return d.recurrence ? (key ? finishOccurrence(d, key) : []) : [{ ...d, status, completedAt: now(), updatedAt: now() }];
      })
    : [];
  commit([{ ...t, status, completedAt: finished ? now() : null, updatedAt: now() }, ...kids]);
}

/** Soft-delete tasks and their subtasks. Returns the affected ids for undo. */
export function deleteTasks(ids: string[]): string[] {
  const all = new Map<string, Task>();
  for (const id of ids) {
    const t = get().tasks[id];
    if (!t) continue;
    all.set(id, t);
    descendants(id).forEach((d) => all.set(d.id, d));
  }
  const at = now();
  commit([...all.values()].map((t) => ({ ...t, deletedAt: at })));
  return [...all.keys()];
}

/** Restore tasks, and any trashed ancestors, so a restored subtask never hangs under a hidden parent. */
export function restoreTasks(ids: string[]) {
  const all = new Map<string, Task>();
  for (const id of ids) {
    const seen = new Set<string>();
    for (let t: Task | undefined = get().tasks[id]; t && !seen.has(t.id); t = t.parentId ? get().tasks[t.parentId] : undefined) {
      seen.add(t.id);
      if (t.id === id || t.deletedAt) all.set(t.id, t);
    }
  }
  const at = now();
  commit([...all.values()].map((t) => ({ ...t, deletedAt: null, updatedAt: at })));
}

/** Permanently drop trashed tasks (Trash: Delete forever), with their trashed subtasks (detaching any live children). */
export function purgeTasks(ids: string[]) {
  const tasks = get().tasks;
  const existing = ids.filter((id) => !!tasks[id]);
  const allowed = existing.filter((id) => canEditList(tasks[id].listId));
  if (allowed.length < existing.length) viewOnlyToast();
  if (!allowed.length) return;
  const allowedSet = new Set(allowed);
  const gone = new Set<string>();
  const detach: Task[] = [];
  const at = now();
  const walk = (id: string) => {
    if (gone.has(id)) return;
    gone.add(id);
    for (const c of Object.values(tasks)) {
      if (c.parentId !== id) continue;
      if (c.deletedAt || allowedSet.has(c.id)) walk(c.id);
      else detach.push({ ...c, parentId: null, updatedAt: at });
    }
  };
  allowed.forEach(walk);
  if (detach.length) commit(detach);
  set((s) => ({ tasks: Object.fromEntries(Object.entries(s.tasks).filter(([k]) => !gone.has(k))) }));
  void repo.purgeTasks([...gone]);
}

export function duplicateTask(id: string): Task | null {
  const t = get().tasks[id];
  if (!t) return null;
  const copy = (src: Task, parentId: string | null, sortOrder: number, title = src.title): Task => {
    const c = addTask({ ...src, parentId, title, status: "open", completedAt: null, sortOrder });
    childrenOf(src.id).forEach((k) => copy(k, c.id, k.sortOrder));
    return c;
  };
  // Just after the original: halfway to the next sibling, so repeated copies keep distinct orders (DATA-08).
  const next = siblings(t.listId, t.parentId).filter((x) => x.sortOrder > t.sortOrder).reduce((m, x) => Math.min(m, x.sortOrder), Infinity);
  return copy(t, t.parentId, Number.isFinite(next) ? (t.sortOrder + next) / 2 : t.sortOrder + 1, `${t.title} (copy)`);
}

export function moveTasks(ids: string[], listId: string, sectionId: string | null = null) {
  // A subtask whose ancestor is also moving travels with it; moving it on its own would detach it (UI-10).
  const picked = new Set(ids);
  const hasPickedAncestor = (id: string) => {
    for (let p = get().tasks[id]?.parentId, n = 0; p && n < 50; p = get().tasks[p]?.parentId, n++) if (picked.has(p)) return true;
    return false;
  };
  for (const id of ids) if (!hasPickedAncestor(id)) updateTask(id, { listId, sectionId });
}

/** Drag reorder among siblings (already sorted for display). */
export function reorderTask(id: string, toIndex: number, siblingIds: string[]) {
  const items = siblingIds.map((sid) => get().tasks[sid]).filter((t): t is Task => !!t);
  commit(
    reorderItems(items, id, toIndex)
      .map((c) => {
        const t = get().tasks[c.id];
        return t && { ...t, sortOrder: c.sortOrder, updatedAt: now() };
      })
      .filter((t): t is Task => !!t),
  );
}

/** Make `id` a subtask of `parentId` (or top-level). Refuses cycles and the depth limit. */
export function setParent(id: string, parentId: string | null): boolean {
  const t = get().tasks[id];
  if (!t) return false;
  if (parentId) {
    if (!canParent(id, parentId)) return false;
    const p = get().tasks[parentId];
    updateTask(id, { parentId, listId: p.listId, sortOrder: after(childrenOf(parentId)) });
    return true;
  }
  updateTask(id, { parentId: null });
  return true;
}

// ---------- recurring scope edits ----------

/** Apply `patch` to one occurrence, this-and-following, or the whole series. */
export function editOccurrence(id: string, key: string, scope: Scope, patch: Partial<Task>) {
  const t = get().tasks[id];
  if (!t?.recurrence) return updateTask(id, patch);
  const at = now();
  if (scope === "this") {
    const { series, single } = detachOccurrence(t, key, uid(), at);
    const { recurrence: _r, ...rest } = patch;
    const nextSingle: Task = { ...single, ...rest };
    if (nextSingle.parentId && nextSingle.parentId !== single.parentId && !canParent(single.id, nextSingle.parentId)) nextSingle.parentId = single.parentId;
    if (rest.waiting !== undefined && waitLoops(single.id, rest.waiting, get().tasks)) nextSingle.waiting = single.waiting;
    commit([series, nextSingle]);
    return;
  }
  if (scope === "following") {
    const { head, tail } = splitSeries(t, key, uid(), at);
    const tailBase = { ...tail, recurrence: patch.recurrence !== undefined ? patch.recurrence : tail.recurrence };
    const shifted = patch.schedule && patch.schedule.kind !== "none" && patch.schedule.kind !== "someday" ? shiftSeries(tailBase, key, patch.schedule) : {};
    const tailNext: Task = { ...tail, ...patch, ...shifted, updatedAt: at };
    if (tailNext.schedule.kind === "none" || tailNext.schedule.kind === "someday") tailNext.recurrence = null;
    if (tailNext.parentId && tailNext.parentId !== tail.parentId && !canParent(tailNext.id, tailNext.parentId)) tailNext.parentId = tail.parentId;
    if (patch.waiting !== undefined && waitLoops(tailNext.id, patch.waiting, get().tasks)) tailNext.waiting = tail.waiting;
    if (!head) {
      commit([{ ...tailNext, id: t.id }]);
      return;
    }
    if (!effective(head)) {
      const movedKids = childrenOf(t.id).map((c) => ({ ...c, parentId: tailNext.id, listId: tailNext.listId, updatedAt: at }));
      commit([{ ...head, deletedAt: at, updatedAt: at }, tailNext, ...movedKids]);
      return;
    }
    commit([head, tailNext]);
    return;
  }
  // Unscheduling the whole series ends it as a single undated task.
  if (patch.schedule?.kind === "none" || patch.schedule?.kind === "someday") return updateTask(id, { ...patch, recurrence: null });
  const base = { ...t, recurrence: patch.recurrence !== undefined ? patch.recurrence : t.recurrence };
  updateTask(id, { ...patch, ...(patch.schedule ? shiftSeries(base, key, patch.schedule) : {}) });
}

export function deleteOccurrence(id: string, key: string, scope: Scope): string[] {
  const t = get().tasks[id];
  if (!t?.recurrence || scope === "all") return deleteTasks([id]);
  const at = now();
  if (scope === "this") {
    const next: Task = { ...t, recurrence: { ...t.recurrence, exdates: [...t.recurrence.exdates, key] }, updatedAt: at };
    commit(effective(next) ? [next] : exhaustedRecurring(next, at));
    return [];
  }
  const { head } = splitSeries(t, key, uid(), at);
  if (!head) return deleteTasks([id]);
  commit(effective(head) ? [head] : exhaustedRecurring(head, at));
  return [];
}

// ---------- calendar events ----------

export type NewEvent = Partial<Omit<CalendarEvent, "id" | "createdAt" | "updatedAt">> & { title: string; schedule: Schedule };

export function addEvent(input: NewEvent): CalendarEvent {
  const e: CalendarEvent = {
    notes: "",
    spanDays: 1,
    color: null,
    recurrence: null,
    recurrenceParentId: null,
    source: "local",
    subscriptionId: null,
    countdown: null,
    pinned: false,
    deletedAt: null,
    ...input,
    id: uid(),
    createdAt: now(),
    updatedAt: now(),
  };
  commitEvents([e]);
  return e;
}

export function updateEvent(id: string, patch: Partial<CalendarEvent>) {
  const e = get().events[id];
  if (e) commitEvents([{ ...e, ...patch, updatedAt: now() }]);
}

export function deleteEvents(ids: string[]) {
  const at = now();
  commitEvents(ids.map((id) => get().events[id]).filter((e): e is CalendarEvent => !!e).map((e) => ({ ...e, deletedAt: at })));
}

export function editEventOccurrence(id: string, key: string, scope: Scope, patch: Partial<CalendarEvent>) {
  const e = get().events[id];
  if (!e?.recurrence) return updateEvent(id, patch);
  if (scope === "this") {
    const { series, single } = detachOccurrence(e, key, uid(), now());
    return commitEvents([series, { ...single, ...patch, recurrence: null, ...newLink(e) }]);
  }
  if (scope === "following") {
    const { head, tail } = splitSeries(e, key, uid(), now());
    return commitEvents(head ? [head, { ...tail, ...patch, ...newLink(e) }] : [{ ...tail, ...patch, id: e.id }]);
  }
  const base = { ...e, recurrence: patch.recurrence !== undefined ? patch.recurrence : e.recurrence };
  updateEvent(id, { ...patch, ...(patch.schedule ? shiftSeries(base, key, patch.schedule) : {}) });
}

export function deleteEventOccurrence(id: string, key: string, scope: Scope) {
  const e = get().events[id];
  if (!e?.recurrence || scope === "all") return deleteEvents([id]);
  if (scope === "this") return commitEvents([{ ...e, recurrence: { ...e.recurrence, exdates: [...e.recurrence.exdates, key] }, updatedAt: now() }]);
  const { head } = splitSeries(e, key, uid(), now());
  if (head) commitEvents([head]);
  else deleteEvents([id]);
}

// ---------- lists, folders, sections, tags ----------

export function addList(name: string, folderId: string | null = null): TaskList {
  const l: TaskList = { ...INBOX, id: uid(), name, folderId, sortOrder: after(Object.values(get().lists)) };
  set((s) => ({ lists: { ...s.lists, [l.id]: l } }));
  void repo.saveList(l);
  return l;
}

const PERSONAL_LIST_KEYS = new Set<string>(["layout", "pinned", "archived", "tint", "sortOrder"]);

export function updateList(id: string, patch: Partial<TaskList>) {
  const l = get().lists[id];
  if (!l) return;
  if (!canEditList(id) && Object.keys(patch).some((k) => !PERSONAL_LIST_KEYS.has(k))) return viewOnlyToast();
  const next = { ...l, ...patch };
  set((s) => ({ lists: { ...s.lists, [id]: next } }));
  void repo.saveList(next);
}

/** Deletes the list and (via FK cascade) its tasks. */
export function removeList(id: string) {
  if (id === INBOX_ID) return;
  if (!canEditList(id)) return viewOnlyToast();
  set((s) => {
    const { [id]: _gone, ...lists } = s.lists;
    // parent_id cascades in the DB: a subtask in another list goes with its parent, and so do the list's sections.
    const gone = new Set(Object.values(s.tasks).filter((t) => t.listId === id).map((t) => t.id));
    for (let grew = true; grew; ) {
      grew = false;
      for (const t of Object.values(s.tasks)) if (t.parentId && gone.has(t.parentId) && !gone.has(t.id) && gone.add(t.id)) grew = true;
    }
    const tasks = Object.fromEntries(Object.entries(s.tasks).filter(([k]) => !gone.has(k)));
    const sections = Object.fromEntries(Object.entries(s.sections).filter(([, x]) => x.listId !== id));
    return { lists, tasks, sections };
  });
  void repo.deleteList(id);
}

/** A subfolder past the depth cap is refused (returns null). */
export function addFolder(name: string, parentId: string | null = null): Folder | null {
  if (parentId && !canAddChild(get().folders, parentId)) return null;
  const f: Folder = { id: uid(), name, parentId, sortOrder: after(childFolders(get().folders, parentId)), collapsed: false };
  set((s) => ({ folders: { ...s.folders, [f.id]: f } }));
  void repo.saveFolder(f);
  return f;
}

export function updateFolder(id: string, patch: Partial<Folder>) {
  const f = get().folders[id];
  if (!f) return;
  const next = { ...f, ...patch };
  set((s) => ({ folders: { ...s.folders, [id]: next } }));
  void repo.saveFolder(next);
}

/** Re-parent a folder (with its subtree); refuses cycles and depth overflow. Returns whether it moved. */
export function moveFolder(id: string, parentId: string | null): boolean {
  const f = get().folders[id];
  if (!f || f.parentId === parentId || !canNest(get().folders, id, parentId)) return false;
  const next = { ...f, parentId, sortOrder: after(childFolders(get().folders, parentId)) };
  set((s) => ({ folders: { ...s.folders, [id]: next } }));
  void repo.saveFolder(next);
  return true;
}

/** Child lists and folders move up one level, into the deleted folder's parent. */
export function removeFolder(id: string) {
  const { folders: allFolders, lists: allLists } = get();
  const up = allFolders[id]?.parentId ?? null;
  const kids = childFolders(allFolders, id).map((c) => ({ ...c, parentId: up }));
  const lists = Object.values(allLists).filter((l) => l.folderId === id).map((l) => ({ ...l, folderId: up }));
  set((s) => {
    const { [id]: _gone, ...folders } = s.folders;
    return {
      folders: { ...folders, ...Object.fromEntries(kids.map((k) => [k.id, k])) },
      lists: { ...s.lists, ...Object.fromEntries(lists.map((l) => [l.id, l])) },
    };
  });
  // Rows move out before the delete so ON DELETE SET NULL never fires on them.
  kids.forEach((k) => void repo.saveFolder(k));
  lists.forEach((l) => void repo.saveList(l));
  void repo.deleteFolder(id);
}

export function addSection(listId: string, name: string): Section {
  const sec: Section = {
    id: uid(),
    listId,
    name,
    sortOrder: after(Object.values(get().sections).filter((x) => x.listId === listId)),
  };
  set((s) => ({ sections: { ...s.sections, [sec.id]: sec } }));
  void repo.saveSection(sec);
  return sec;
}

export function updateSection(id: string, patch: Partial<Section>) {
  const sec = get().sections[id];
  if (!sec) return;
  if (!canEditList(sec.listId)) return viewOnlyToast();
  const next = { ...sec, ...patch };
  set((s) => ({ sections: { ...s.sections, [id]: next } }));
  void repo.saveSection(next);
}

/** Move a section to `toIndex` among its list's sections (one sortOrder write). */
export function moveSection(id: string, toIndex: number) {
  const sec = get().sections[id];
  if (!sec) return;
  const siblings = Object.values(get().sections).filter((x) => x.listId === sec.listId);
  for (const o of reorderItems(siblings, id, toIndex)) updateSection(o.id, { sortOrder: o.sortOrder });
}

export function removeSection(id: string) {
  const sec = get().sections[id];
  if (sec && !canEditList(sec.listId)) return viewOnlyToast();
  set((s) => {
    const { [id]: _gone, ...sections } = s.sections;
    const tasks = Object.fromEntries(
      Object.entries(s.tasks).map(([k, t]) => [k, t.sectionId === id ? { ...t, sectionId: null } : t]),
    );
    return { sections, tasks };
  });
  void repo.deleteSection(id);
}

/** Resolve tag names (case-insensitive) to ids, creating missing tags. */
export function ensureTags(names: string[]): string[] {
  const existing = Object.values(get().tags);
  return names.map((name) => {
    const hit = existing.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (hit) return hit.id;
    const tag: Tag = { id: uid(), name, color: null };
    existing.push(tag);
    set((s) => ({ tags: { ...s.tags, [tag.id]: tag } }));
    void repo.saveTag(tag);
    return tag.id;
  });
}

/** Returns false (with a toast) when the new name is another tag's name, in any case: tags.name is UNIQUE NOCASE (DATA-02). */
export function updateTag(id: string, patch: Partial<Tag>): boolean {
  const t = get().tags[id];
  if (!t) return false;
  const name = patch.name?.toLowerCase();
  if (name !== undefined && Object.values(get().tags).some((o) => o.id !== id && o.name.toLowerCase() === name)) {
    toast(`A tag named “${patch.name}” already exists.`);
    return false;
  }
  const next = { ...t, ...patch };
  set((s) => ({ tags: { ...s.tags, [id]: next } }));
  void repo.saveTag(next);
  return true;
}

export function removeTag(id: string) {
  const referencing = Object.values(get().tasks).filter((t) => t.tags.includes(id));
  if (referencing.some((t) => !canEditList(t.listId))) return viewOnlyToast();
  commit(referencing.map((t) => ({ ...t, tags: t.tags.filter((x) => x !== id) })));
  set((s) => {
    const { [id]: _gone, ...tags } = s.tags;
    return { tags };
  });
  void repo.deleteTag(id);
}

/** "Skip to today" (TIME-20): exclude every missed occurrence before `today` in one write. Returns how many. */
export function skipMissed(id: string, today: string): number {
  const t = get().tasks[id];
  const keys = t ? missedKeys(t, today) : [];
  if (t?.recurrence && keys.length) {
    const at = now();
    const next: Task = { ...t, recurrence: { ...t.recurrence, exdates: [...new Set([...t.recurrence.exdates, ...keys])] }, updatedAt: at };
    commit(effective(next) ? [next] : exhaustedRecurring(next, at));
  }
  return keys.length;
}

// ---------- undo ----------

/**
 * Structural deletes (list, folder, section, tag) don't go through `commit`, so `undoable` can't revert them.
 * Run `fn`, and return a function that puts back every list/folder/section/tag/task row it removed or changed (DATA-15).
 */
export function undoableStructure(fn: () => void): () => void {
  const was = get();
  fn();
  return () => {
    const cur = get();
    const diff = <T,>(a: ById<T>, b: ById<T>) => Object.values(a).filter((x) => b[(x as { id: string }).id] !== x);
    const folders = diff(was.folders, cur.folders);
    const lists = diff(was.lists, cur.lists);
    const sections = diff(was.sections, cur.sections);
    const tags = diff(was.tags, cur.tags);
    const tasks = diff(was.tasks, cur.tasks);
    const mergedFolders = { ...cur.folders, ...byId(folders) };
    set({
      folders: mergedFolders,
      lists: { ...cur.lists, ...byId(lists) },
      sections: { ...cur.sections, ...byId(sections) },
      tags: { ...cur.tags, ...byId(tags) },
      tasks: { ...cur.tasks, ...byId(tasks) },
    });
    // Parents before children, so foreign keys hold.
    const byTask = new Map(tasks.map((t) => [t.id, t]));
    const taskDepth = (t: Task, n = 0): number => {
      const parent = t.parentId ? byTask.get(t.parentId) : undefined;
      return parent && n < 50 ? taskDepth(parent, n + 1) : n;
    };
    [...folders].sort((a, b) => folderDepth(mergedFolders, a.id) - folderDepth(mergedFolders, b.id)).forEach((f) => void repo.saveFolder(f));
    tags.forEach((x) => void repo.saveTag(x));
    lists.forEach((l) => void repo.saveList(l));
    sections.forEach((x) => void repo.saveSection(x));
    if (tasks.length) void repo.saveTasks([...tasks].sort((a, b) => taskDepth(a) - taskDepth(b) || Number(!!a.recurrenceParentId) - Number(!!b.recurrenceParentId)));
  };
}

/**
 * Run `fn` and return a function that reverts only the fields `fn` changed
 * (restoring old field values with fresh `updatedAt`, soft-deleting rows it created, skipping purged rows,
 * and sanitizing FKs if referenced lists/parents/sections were deleted meanwhile).
 */
export function undoable(fn: () => void): () => void {
  const before = { tasks: get().tasks, events: get().events };
  fn();
  const after = { tasks: get().tasks, events: get().events };
  const touched = <T,>(a: ById<T>, b: ById<T>) => Object.keys(b).filter((id) => b[id] !== a[id]);
  const tasks = touched(before.tasks, after.tasks);
  const events = touched(before.events, after.events);
  const revertFields = <T extends Record<string, unknown>>(cur: T, prev: T, next: T, at: string): T => {
    const out: Record<string, unknown> = { ...cur, updatedAt: at };
    for (const k of Object.keys(prev)) {
      if (k === "updatedAt") continue;
      if (prev[k] !== next[k]) out[k] = prev[k];
    }
    return out as T;
  };
  return () => {
    const cur = get();
    const at = now();
    const restoredTasks: Task[] = [];
    for (const id of tasks) {
      const prev = before.tasks[id];
      const liveCur = cur.tasks[id];
      if (!prev) {
        if (liveCur) restoredTasks.push({ ...liveCur, deletedAt: at, updatedAt: at });
        continue;
      }
      // Never resurrect a task that was permanently purged from Trash.
      if (!liveCur) continue;
      const merged = revertFields(liveCur, prev, after.tasks[id], at);
      const listId = cur.lists[merged.listId] ? merged.listId : INBOX_ID;
      const sectionId = merged.sectionId && cur.sections[merged.sectionId]?.listId === listId ? merged.sectionId : null;
      const parentId = merged.parentId && merged.parentId !== id && cur.tasks[merged.parentId] && !cur.tasks[merged.parentId].deletedAt ? merged.parentId : null;
      restoredTasks.push({ ...merged, listId, sectionId, parentId });
    }
    const restoredEvents: CalendarEvent[] = [];
    for (const id of events) {
      const prev = before.events[id];
      const liveCur = cur.events[id];
      if (!prev) {
        if (liveCur) restoredEvents.push({ ...liveCur, deletedAt: at, updatedAt: at });
        continue;
      }
      if (!liveCur) continue;
      restoredEvents.push(revertFields(liveCur, prev, after.events[id], at));
    }
    commit(restoredTasks);
    commitEvents(restoredEvents);
  };
}
