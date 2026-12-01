import { Button } from "../../components/ui/Dialog";
import { ago, fieldLabel, kindText, showValue } from "../../domain/changeHistory";
import type { Activity } from "../../domain/types";

/** One change of one task (D378): the task, what happened, each field's before → after. Entries from older apps are plain text with no Undo. */
export function ActivityEntry({ entry, title, listName, onOpen, onUndo }: {
  entry: Activity;
  title: string;
  listName: (id: string) => string;
  onOpen: () => void;
  onUndo: () => void;
}) {
  const log = entry.log;
  return (
    <li className="flex items-start gap-3 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <button type="button" onClick={onOpen} className="min-w-0 truncate rounded-xs text-left hover:underline focus-visible:outline-2 focus-visible:outline-accent-text">
            {title}
          </button>
          <span className="shrink-0 text-[length:var(--fs-sm)] text-muted tabular-nums">{ago(entry.at)}</span>
        </div>
        {log ? (
          <>
            <div className="text-[length:var(--fs-sm)] text-muted">
              {kindText(entry.kind)}
              {log.undoneAt && " · Undone"}
              {log.reason && ` · “${log.reason}”`}
            </div>
            {log.changes.length > 0 && entry.kind !== "created" && (
              <ul className="mt-1 space-y-0.5 text-[length:var(--fs-sm)]">
                {log.changes.slice(0, 6).map((c) => (
                  <li key={c.field} className="break-words">
                    <span className="text-muted">{fieldLabel(c.field)}: </span>
                    {showValue(c.field, c.before, listName)} <span className="text-muted">→</span> {showValue(c.field, c.after, listName)}
                  </li>
                ))}
                {log.changes.length > 6 && <li className="text-muted">and {log.changes.length - 6} more</li>}
              </ul>
            )}
          </>
        ) : (
          <div className="text-[length:var(--fs-sm)] text-muted">
            {kindText(entry.kind)} {entry.detail}
          </div>
        )}
      </div>
      {log && !log.undoneAt && (
        <Button variant="secondary" onClick={onUndo} className="btn-sm">
          Undo
        </Button>
      )}
    </li>
  );
}
