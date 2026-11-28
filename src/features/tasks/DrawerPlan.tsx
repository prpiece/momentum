import { useMemo } from "react";
import { currentBlocks } from "../../domain/autoPlan";
import { durationMinutes, formatMinutes, scheduleDate } from "../../domain/dates";
import { learnDurations, learnedFor, learnedLine } from "../../domain/learnDurations";
import { planLine } from "../../domain/planLine";
import type { Schedule, Task } from "../../domain/types";
import { useFocus } from "../../stores/focus";
import { usePlan } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { useData, updateTask } from "../../stores/data";
import { editTask } from "./actions";

/**
 * The auto-plan and learned-duration lines under a task's chips (D369, D373): the next plan block and how many more,
 * "Unlock to auto-plan" on a hand-placed task, and the learned Duration figure to accept or read.
 */
export function DrawerPlan({ task: t, shown, occurrenceKey }: { task: Task; shown: Schedule; occurrenceKey: string | null }) {
  const blocks = usePlan((s) => s.blocks);
  const timeFormat = useSettings((s) => s.settings.timeFormat);
  const planOn = useSettings((s) => s.settings.autoPlan.on);
  const learn = useSettings((s) => s.settings.learn);
  const tasks = useData((s) => s.tasks);
  const sessions = useFocus((s) => s.sessions);
  const line = useMemo(() => planLine(currentBlocks(Object.values(blocks)).filter((b) => b.taskId === t.id && b.occurrenceKey === (t.recurrence ? occurrenceKey : null)), new Date(), timeFormat), [blocks, t.id, t.recurrence, occurrenceKey, timeFormat]);
  const learning = useMemo(() => (learn.mode === "off" || !t.durationMin ? null : learnDurations(Object.values(tasks), Object.values(sessions), learn)), [tasks, sessions, learn, t.durationMin]);
  const learned = learning && t.durationMin ? learnedLine(t.durationMin, learnedFor(learning, t.listId, learn.useGlobal), learn.mode) : null;
  const handPlaced = planOn && t.status === "open" && shown.kind === "timed";
  const unlock = () => {
    const date = scheduleDate(shown);
    if (date) void editTask(t.id, { schedule: { kind: "day", date }, durationMin: t.durationMin ?? durationMinutes(shown) }, occurrenceKey);
  };
  if (!line && !learned && !handPlaced) return null;
  return (
    <div className="flex flex-col gap-1 pl-[30px] text-[length:var(--fs-sm)] text-muted">
      {(line || handPlaced) && (
        <p className="flex flex-wrap items-center gap-x-2">
          {line && <span className="tabular-nums">{line}</span>}
          {handPlaced && (
            <button type="button" onClick={unlock} className="rounded-xs text-accent-text hover:underline">
              Unlock to auto-plan
            </button>
          )}
        </p>
      )}
      {learned && (
        <p className="flex flex-wrap items-center gap-x-2">
          <span>{learned.text}</span>
          {learned.kind === "suggest" && (
            <button type="button" onClick={() => updateTask(t.id, { durationMin: learned.minutes })} className="rounded-xs text-accent-text hover:underline">
              Use {formatMinutes(learned.minutes)}
            </button>
          )}
        </p>
      )}
    </div>
  );
}
