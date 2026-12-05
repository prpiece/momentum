import { useMemo } from "react";
import { formatMinutes } from "../../domain/dates";
import { useFocus } from "../../stores/focus";
import { actualMinutes, actualVsEstimate } from "../../domain/timeReport";

/** Actual focus time from the task's sessions (FEAT-11); compact in the Length row, full comparison in `title`. */
export function ActualTime({ taskId, estimate }: { taskId: string; estimate: number | null }) {
  const sessions = useFocus((s) => s.sessions);
  const actual = useMemo(() => actualMinutes(Object.values(sessions), taskId), [sessions, taskId]);
  if (actual === null) return null;
  const full = actualVsEstimate(actual, estimate) ?? undefined;
  return (
    <span title={full} className="block truncate whitespace-nowrap tabular-nums">
      Actual {formatMinutes(actual)}
    </span>
  );
}
