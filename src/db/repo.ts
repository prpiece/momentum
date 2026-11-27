import type { Activity, ActivityKind, CalendarEvent, Folder, Section, Tag, Task, TaskList } from "../domain/types";
import { folderDepth } from "../domain/folders";
import { TRASH_DAYS } from "../domain/trash";
import { parseSubscription, subscriptionToRow, type CalendarSubscription } from "../domain/subscriptions";
import type { PlanBlockRecord } from "../domain/autoPlan";
import { select, selectAfterWrites, upsert, write } from "./client";
import {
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
  return parseAll(await select<Row>("SELECT * FROM calendar_subscriptions"), parseSubscription);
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

export const logActivity = (taskId: string, kind: ActivityKind, detail = "") =>
  write([
    "INSERT INTO task_activity (task_id, at, kind, detail) VALUES ($1, $2, $3, $4)",
    [taskId, new Date().toISOString(), kind, detail],
  ]);

export async function loadActivity(taskId: string): Promise<Activity[]> {
  const rows = await select<Row>("SELECT * FROM task_activity WHERE task_id = $1 ORDER BY at DESC LIMIT 100", [taskId]);
  return parseAll(rows, parseActivity);
}

// ---------- plan blocks (D369) ----------

export const loadPlanBlocks = async () => parseAll(await select<Row>("SELECT * FROM plan_blocks"), parsePlanBlock);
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
