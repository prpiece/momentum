import { format } from "date-fns";
import { useEffect, useState } from "react";
import { loadActivity } from "../../db/repo";
import { type Activity, type Task } from "../../domain/types";
import { entrySource, planUndo } from "../../domain/changeHistory";
import { taskToRow } from "../../db/rows";
import { useSync } from "../../lib/sync/engine";
import { undoChange } from "../../stores/changeUndo";
import { canEdit } from "../../stores/data";
import { useMembers } from "../../stores/members";

const ACTIVITY_TEXT: Record<Activity["kind"], string> = {
  created: "Created",
  completed: "Completed",
  reopened: "Reopened",
  wont_do: "Marked won't do",
  moved: "Moved to",
  scheduled: "Rescheduled",
  priority: "Priority set to",
  renamed: "Renamed to",
  restored: "Restored:",
  deleted: "Moved to the Trash",
  notes: "Notes edited",
  tags: "Tags changed",
  section: "Section changed",
  edited: "Edited",
};

export function ActivityLog({ task }: { task: Task }) {
  const [items, setItems] = useState<Activity[]>([]);
  const [undone, setUndone] = useState(0);
  const me = useSync((s) => s.account);
  const byShare = useMembers((s) => s.byShare);
  const handleFor = (id: string) => Object.values(byShare).flat().find((p) => p.id === id)?.handle ?? null;
  useEffect(() => {
    let live = true;
    void loadActivity(task.id).then((a) => live && setItems(a));
    return () => void (live = false);
  }, [task.id, task.updatedAt, undone]);
  // Undo shows only where `undoChange` would succeed (a plain field change, nothing newer on those fields).
  const canUndo = (a: Activity) => planUndo(a, { task: taskToRow(task), entries: items, canEdit: canEdit(task.listId), hasChildren: false }).kind === "ok";
  const undo = async (a: Activity) => {
    await undoChange(a.id);
    setUndone((n) => n + 1);
  };
  return (
    <section aria-label="Activity">
      <ul className="space-y-1 pl-0.5 text-[length:var(--fs-sm)] text-muted">
        {items.filter((a) => a.kind !== "created").map((a) => (
          <li key={a.id}>
            <span className="tabular-nums">{format(new Date(a.at), "MMM d, HH:mm")}</span> · {ACTIVITY_TEXT[a.kind]} {a.detail}
            {entrySource(a, me, handleFor) && <> · {entrySource(a, me, handleFor)}</>}
            {a.log?.undoneAt && " · Undone"}
            {canUndo(a) && (
              <button type="button" onClick={() => void undo(a)} className="ml-2 rounded-xs text-accent-text hover:underline">
                Undo
              </button>
            )}
          </li>
        ))}
        <li>
          <span className="tabular-nums">{format(new Date(task.createdAt), "MMM d, HH:mm")}</span> · Created
        </li>
      </ul>
    </section>
  );
}
