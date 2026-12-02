import { useMemo } from "react";
import { useFocus } from "../../stores/focus";
import { actualMinutes, actualVsEstimate } from "../../domain/timeReport";

/** "Actual 45m vs estimate 30m" from the task's focus sessions (FEAT-11); nothing until it has some. */
export function ActualTime({ taskId, estimate }: { taskId: string; estimate: number | null }) {
  const sessions = useFocus((s) => s.sessions);
  const text = useMemo(() => actualVsEstimate(actualMinutes(Object.values(sessions), taskId), estimate), [sessions, taskId, estimate]);
  return text ? <span className="tabular-nums">{text}</span> : null;
}
