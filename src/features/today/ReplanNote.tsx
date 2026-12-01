import { X } from "lucide-react";
import { useEffect } from "react";
import { splitKey } from "../../domain/autoPlan";
import { formatTime, toLocalDate } from "../../domain/dates";
import { replannedLine } from "../../domain/dayPlan";
import { useData } from "../../stores/data";
import { dismissMoveNote, setMoveNoteShown, useMoveNote } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { go, setCalAnchor } from "../../stores/ui";
import { dayLabel } from "../study/format";

/** The note in Today's corner after a re-plan moved blocks (18-states): what moved where, Undo, Show me. No reason text. */
export function ReplanNote() {
  const note = useMoveNote((s) => s.note);
  const tasks = useData((s) => s.tasks);
  const lists = useData((s) => s.lists);
  const timeFormat = useSettings((s) => s.settings.timeFormat);
  useEffect(() => {
    setMoveNoteShown(true);
    return () => setMoveNoteShown(false);
  }, []);
  if (!note) return null;
  const t = (iso: string) => formatTime(new Date(iso), timeFormat);
  const sameDay = (a: string, b: string) => toLocalDate(new Date(a)) === toLocalDate(new Date(b));
  return (
    <div role="status" className="layer anim-rise fixed bottom-4 right-4 z-40 flex w-[340px] max-w-[calc(100vw-32px)] flex-col gap-2.5 rounded-card border border-border bg-raised p-3.5 shadow-float max-[719px]:bottom-20">
      <div className="flex items-start gap-2">
        <span className="flex-1 font-[650]">{replannedLine(t(note.at), note.moves.length)}</span>
        <button type="button" aria-label="Dismiss" onClick={dismissMoveNote} className="btn btn-ghost btn-sm icon-btn -mr-1.5 -mt-1">
          <X size={14} />
        </button>
      </div>
      <div className="flex flex-col gap-1 text-[12.5px]">
        {note.moves.slice(0, 4).map((m) => {
          const task = tasks[splitKey(m.key, (id) => !!tasks[id]).taskId];
          const color = task ? lists[task.listId]?.color : null;
          return (
            <span key={m.key} className="flex items-center gap-2">
              <span aria-hidden className={`size-[7px] shrink-0 rounded-[2px] ${color ? "" : "bg-muted"}`} style={color ? { background: color } : undefined} />
              <span className="min-w-0 flex-1 truncate">{task?.title ?? "A task"}</span>
              <span className="shrink-0 text-fg-2 tabular-nums">
                {m.to === null ? "not placed" : sameDay(m.from, m.to) ? `${t(m.from)} → ${t(m.to)}` : `→ ${dayLabel(new Date(m.to))}`}
              </span>
            </span>
          );
        })}
      </div>
      <div className="flex justify-end gap-1.5">
        <button type="button" onClick={note.undo} className="btn btn-ghost btn-sm text-fg-2">
          Undo
        </button>
        <button
          type="button"
          onClick={() => {
            const first = note.moves.find((m) => m.to)?.to;
            if (first) setCalAnchor(toLocalDate(new Date(first)));
            dismissMoveNote();
            go("calendar");
          }}
          className="btn btn-secondary btn-sm"
        >
          Show me
        </button>
      </div>
    </div>
  );
}
