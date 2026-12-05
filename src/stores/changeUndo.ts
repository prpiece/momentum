/*
 * Undo of a change-log entry (D371). Undo is a normal write: it goes through the task store as the user's own change
 * (source "you", reason "undo of <entry id>"), so validation, sync and the next entry follow, and the original entry
 * is marked undone. Redo is undoing that new entry. No UI yet.
 */
import { failedWrites, selectAfterWrites } from "../db/client";
import * as repo from "../db/repo";
import { parseTask, taskToRow } from "../db/rows";
import { attribute, planUndo, type UndoPlan } from "../domain/changeHistory";
import type { Activity } from "../domain/types";
import { useSync } from "../lib/sync/engine";
import { useMembers } from "./members";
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
      for (const e of plan.newer) {
        const r = await undoChange(e.id);
        if (r.kind !== "ok" && r.kind !== "restore" && r.kind !== "trash" && r.kind !== "noop") return r;
      }
      plan = await undoOnce(entryId);
    }
    return plan;
  } finally {
    running.delete(entryId);
  }
}

/** The Activity view's entries (D378): newest first, another account's edits read as that friend (handle from the members cache). */
export async function loadFeed(): Promise<Activity[]> {
  const people = Object.values(useMembers.getState().byShare).flat();
  return attribute(await repo.loadRecentActivity(), useSync.getState().account, (id) => people.find((p) => p.id === id)?.handle ?? null);
}

/** Undo these entries, newest first (so a later change never blocks an earlier one). Returns how many were undone. */
export async function undoEntries(ids: string[]): Promise<number> {
  let done = 0;
  for (const id of ids) if (["ok", "restore", "trash"].includes((await undoChange(id)).kind)) done++;
  return done;
}

async function undoOnce(entryId: string): Promise<UndoPlan> {
  const { entry, entries } = await repo.loadUndoContext(entryId);
  if (!entry) return { kind: "gone" };
  const { tasks, lists, sections } = useData.getState();
  const task = tasks[entry.taskId];
  const plan = planUndo(entry, {
    task: task ? taskToRow(task) : null,
    entries,
    canEdit: !!task && canEdit(task.listId),
    hasChildren: Object.values(tasks).some((t) => t.parentId === entry.taskId && !t.deletedAt),
  });
  if (!task || (plan.kind !== "ok" && plan.kind !== "restore" && plan.kind !== "trash")) return plan;
  const restored = plan.kind === "ok" ? parseTask({ ...taskToRow(task), ...plan.fields }) : null;
  if (plan.kind === "ok") {
    if (!restored) return { kind: "gone" };
    if (!lists[restored.listId]) return { kind: "gone" };
    if (restored.parentId && (!tasks[restored.parentId] || tasks[restored.parentId].deletedAt || restored.parentId === task.id)) return { kind: "gone" };
    if (restored.sectionId && !sections[restored.sectionId]) return { kind: "gone" };
  }
  try {
    await failedWrites(async () => {
      withChangeSource({ source: { kind: "you" }, reason: `undo of ${entry.id}` }, () => {
        if (plan.kind === "restore") restoreTasks(plan.taskIds);
        else if (plan.kind === "trash") deleteTasks([entry.taskId]);
        else if (restored) updateTask(task.id, restored);
      });
      await selectAfterWrites("SELECT 1");
    });
  } catch {
    return { kind: "gone" };
  }
  await repo.markUndone(entry.id, new Date().toISOString());
  return plan;
}
