import type { Activity, CalendarEvent, Folder, Section, Tag, Task, TaskList } from "../domain/types";
import { expiredEntries } from "../domain/changeHistory";
import { folderDepth } from "../domain/folders";
import { TRASH_DAYS } from "../domain/trash";
import { parseSubscription, subscriptionToRow, type CalendarSubscription } from "../domain/subscriptions";
import type { PlanBlockRecord } from "../domain/autoPlan";
import { select, selectAfterWrites, upsert, write } from "./client";
import {
  activityToRow,
  eventToRow,
  folderToRow,
  listToRow,
  parseActivity,
  parseAll,
  parseEvent,
  parseFolder,
  parseList,
  parsePlanBlock,
  parseSection,
  parseTag,
  parseTask,
  sectionToRow,
  tagToRow,
  planBlockToRow,
  taskToRow,
  type Row,
} from "./rows";

export type Workspace = {
  tasks: Task[];
  events: CalendarEvent[];
  lists: TaskList[];
  folders: Folder[];
  sections: Section[];
  tags: Tag[];
};

/** `purge`: drop old soft-deleted rows first (at launch; not when sync refreshes mid-session, which would end undo). */
export async function loadWorkspace(purge = true): Promise<Workspace> {
  // Soft-deleted events only exist to make undo cheap; tasks wait in the Trash.
  const cutoff = new Date(Date.now() - TRASH_DAYS * 86_400_000).toISOString();
  // A live subtask parked under an expired trashed parent is detached first: parent_id cascades and would delete it silently (DATA-04).
  if (purge) await write(["UPDATE tasks SET parent_id = NULL WHERE deleted_at IS NULL AND parent_id IN (SELECT id FROM tasks WHERE deleted_at IS NOT NULL AND deleted_at < $1)", [cutoff]], ["DELETE FROM tasks WHERE deleted_at IS NOT NULL AND deleted_at < $1", [cutoff]], ["DELETE FROM calendar_events WHERE deleted_at IS NOT NULL"]);
  // The workspace doesn't read the activity log, so its pruning needn't hold up startup (D386).
  if (purge) void pruneLog().catch(console.error);
  const [tasks, events, lists, folders, sections, tags] = await Promise.all(
    ["tasks", "calendar_events", "lists", "folders", "sections", "tags"].map((t) => selectAfterWrites<Row>(`SELECT * FROM ${t}`)),
  );
  return {
    tasks: parseAll(tasks, parseTask),
    events: parseAll(events, parseEvent),
    lists: parseAll(lists, parseList),
    folders: parseAll(folders, parseFolder),
    sections: parseAll(sections, parseSection),
    tags: parseAll(tags, parseTag),
  };
}

export const saveTasks = (tasks: Task[]) => write(...tasks.map((t) => upsert("tasks", taskToRow(t))));
export const purgeTasks = (ids: string[]) => write(...ids.map((id): [string, unknown[]] => ["DELETE FROM tasks WHERE id = $1", [id]]));
/** Series before their moved instances (recurrence_parent_id is a foreign key), whatever order the caller has them in. */
export const saveEvents = (events: CalendarEvent[]) => write(...[...events].sort((a, b) => Number(!!a.recurrenceParentId) - Number(!!b.recurrenceParentId)).map((e) => upsert("calendar_events", eventToRow(e))));
/** Calendar subscriptions (v1.3). `purge` clears removed ones first, as `loadWorkspace` does for events. */
export async function loadSubscriptions(purge = true): Promise<CalendarSubscription[]> {
  if (purge) await write(["DELETE FROM calendar_subscriptions WHERE deleted_at IS NOT NULL"]);
  return parseAll(await selectAfterWrites<Row>("SELECT * FROM calendar_subscriptions"), parseSubscription);
}
export const saveSubscription = (s: CalendarSubscription) => write(upsert("calendar_subscriptions", subscriptionToRow(s)));
export const saveList =(l: TaskList) => write(upsert("lists", listToRow(l)));
export const saveFolder = (f: Folder) => write(upsert("folders", folderToRow(f)));
export const saveSection = (s: Section) => write(upsert("sections", sectionToRow(s)));
export const saveTag = (t: Tag) => write(upsert("tags", tagToRow(t)));

const del = (table: string) => (id: string) => write([`DELETE FROM ${table} WHERE id = $1`, [id]]);
export const deleteList = del("lists");
export const deleteFolder = del("folders");
export const deleteSection = del("sections");
export const deleteTag = del("tags");

// ---------- change log (D371) ----------

export const logEntries = (entries: Activity[]) => write(...entries.map((a) => upsert("task_activity", activityToRow(a))));

export async function loadActivity(taskId: string): Promise<Activity[]> {
  const rows = await selectAfterWrites<Row>("SELECT * FROM task_activity WHERE task_id = $1 ORDER BY at DESC LIMIT 100", [taskId]);
  return parseAll(rows, parseActivity);
}

/** The newest entries across all tasks: the Activity view (D378). */
export async function loadRecentActivity(limit = 300): Promise<Activity[]> {
  return parseAll(await selectAfterWrites<Row>("SELECT * FROM task_activity ORDER BY at DESC LIMIT $1", [limit]), parseActivity);
}

/** The created entries of these tasks: who made each (an agent result's `origin`, D372). */
export async function createdEntries(taskIds: string[]): Promise<Activity[]> {
  if (!taskIds.length) return [];
  const marks = taskIds.map((_, i) => `$${i + 1}`).join(", ");
  return parseAll(await selectAfterWrites<Row>(`SELECT * FROM task_activity WHERE kind = 'created' AND task_id IN (${marks})`, taskIds), parseActivity);
}

/** One entry, with every entry of its task and of the batches that task was in: what undo planning reads. */
export async function loadUndoContext(entryId: string): Promise<{ entry: Activity | null; entries: Activity[] }> {
  const [entry] = parseAll(await selectAfterWrites<Row>("SELECT * FROM task_activity WHERE id = $1", [entryId]), parseActivity);
  if (!entry) return { entry: null, entries: [] };
  const rows = await selectAfterWrites<Row>(
    "SELECT * FROM task_activity WHERE task_id = $1 OR batch_id IN (SELECT batch_id FROM task_activity WHERE task_id = $1 AND batch_id IS NOT NULL)",
    [entry.taskId],
  );
  return { entry, entries: parseAll(rows, parseActivity) };
}

/** Marks an entry undone once; the update syncs, so every device shows it. */
export const markUndone = (id: string, at: string) => write(["UPDATE task_activity SET undone_at = $2 WHERE id = $1 AND undone_at IS NULL", [id, at]]);

/** Drops entries past 90 days and past 5,000. The delete trigger's tombstone makes every device drop them too. */
async function pruneLog() {
  const ids = expiredEntries(await select<{ id: string; at: string }>("SELECT id, at FROM task_activity"), new Date());
  if (ids.length) await write(["DELETE FROM task_activity WHERE id IN (SELECT value FROM json_each($1))", [JSON.stringify(ids)]]);
}

// ---------- plan blocks (D369) ----------

export const loadPlanBlocks = async () => parseAll(await selectAfterWrites<Row>("SELECT * FROM plan_blocks"), parsePlanBlock);
/**
 * Writes a replan: its blocks under their revision first, then drops every block of an older revision. Readers show
 * only the highest revision (`currentBlocks`), so a stop between the statements never shows a mix.
 */
export const replacePlanBlocks = (blocks: PlanBlockRecord[], revision: number) =>
  write(...blocks.map((b) => upsert("plan_blocks", planBlockToRow(b))), ["DELETE FROM plan_blocks WHERE revision < $1", [revision]]);
export const deletePlanBlocks = (ids: string[]) => write(...ids.map((id): [string, unknown[]] => ["DELETE FROM plan_blocks WHERE id = $1", [id]]));

/** Upsert a whole workspace, parents before children so foreign keys hold. */
export function saveWorkspace(ws: Workspace) {
  const byId = new Map(ws.tasks.map((t) => [t.id, t]));
  // Bounded walk: a corrupt import with a parent cycle must not hang.
  const depth = (t: Task, n = 0): number => {
    const parent = t.parentId ? byId.get(t.parentId) : undefined;
    return parent && n < 50 ? depth(parent, n + 1) : n;
  };
  const byFolder = Object.fromEntries(ws.folders.map((f) => [f.id, f]));
  const tasks = [...ws.tasks].sort((a, b) => depth(a) - depth(b) || Number(!!a.recurrenceParentId) - Number(!!b.recurrenceParentId));
  return write(
    ...[...ws.folders].sort((a, b) => folderDepth(byFolder, a.id) - folderDepth(byFolder, b.id)).map((f) => upsert("folders", folderToRow(f))),
    ...ws.lists.map((l) => upsert("lists", listToRow(l))),
    ...ws.sections.map((s) => upsert("sections", sectionToRow(s))),
    ...ws.tags.map((t) => upsert("tags", tagToRow(t))),
    ...tasks.map((t) => upsert("tasks", taskToRow(t))),
    ...[...ws.events].sort((a, b) => Number(!!a.recurrenceParentId) - Number(!!b.recurrenceParentId)).map((e) => upsert("calendar_events", eventToRow(e))),
  );
}
