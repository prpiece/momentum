/*
 * Undo of a change-log entry (D371). Undo is a normal write: it goes through the task store as the user's own change
 * (source "you", reason "undo of <entry id>"), so validation, sync and the next entry follow, and the original entry
 * is marked undone. Redo is undoing that new entry. No UI yet.
 */
import * as repo from "../db/repo";
import { parseTask, taskToRow } from "../db/rows";
import { planUndo, type UndoPlan } from "../domain/changeHistory";
import { canEdit, deleteTasks, restoreTasks, updateTask, useData, withChangeSource } from "./data";

const running = new Set<string>();

/**
 * Undo one entry and return the plan it acted on (or why it didn't). `withNewer`: on a conflict, first undo the newer
 * changes to the same fields, newest first. A second call while one runs, or on an undone entry, does nothing.
 */
export async function undoChange(entryId: string, withNewer = false): Promise<UndoPlan> {
  if (running.has(entryId)) return { kind: "noop" };
  running.add(entryId);
  try {
    let plan = await undoOnce(entryId);
    if (plan.kind === "conflict" && withNewer) {
      for (const e of plan.newer) await undoChange(e.id);
      plan = await undoOnce(entryId);
    }
    return plan;
  } finally {
    running.delete(entryId);
  }
}

async function undoOnce(entryId: string): Promise<UndoPlan> {
  const { entry, entries } = await repo.loadUndoContext(entryId);
  if (!entry) return { kind: "gone" };
  const tasks = useData.getState().tasks;
  const task = tasks[entry.taskId];
  const plan = planUndo(entry, {
    task: task ? taskToRow(task) : null,
    entries,
    canEdit: !!task && canEdit(task.listId),
    hasChildren: Object.values(tasks).some((t) => t.parentId === entry.taskId && !t.deletedAt),
  });
  if (!task || (plan.kind !== "ok" && plan.kind !== "restore" && plan.kind !== "trash")) return plan;
  const restored = plan.kind === "ok" ? parseTask({ ...taskToRow(task), ...plan.fields }) : null;
  if (plan.kind === "ok" && !restored) return { kind: "gone" };
  withChangeSource({ source: { kind: "you" }, reason: `undo of ${entry.id}` }, () => {
    if (plan.kind === "restore") restoreTasks(plan.taskIds);
    else if (plan.kind === "trash") deleteTasks([entry.taskId]);
    else if (restored) updateTask(task.id, restored);
  });
  await repo.markUndone(entry.id, new Date().toISOString());
  return plan;
}
