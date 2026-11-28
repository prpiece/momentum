import { formatTime, relativeDayLabel, todayLocal } from "./dates";
import type { PlanBlockRecord } from "./autoPlan";

/**
 * The task details line for a task's stored plan blocks (D369): "Planned Tue 9:00-10:30, 2 more blocks".
 * Names the next block that hasn't ended; null when there are none. Local time, like every other day label.
 */
export function planLine(blocks: readonly PlanBlockRecord[], now: Date, timeFormat: "12h" | "24h"): string | null {
  const next = blocks.filter((b) => Date.parse(b.end) > now.getTime()).sort((a, b) => a.start.localeCompare(b.start));
  if (!next.length) return null;
  const [first, ...rest] = next;
  const start = new Date(first.start);
  const text = `Planned ${relativeDayLabel(todayLocal(start, 0), todayLocal(now, 0))} ${formatTime(start, timeFormat)}-${formatTime(new Date(first.end), timeFormat)}`;
  return rest.length ? `${text}, ${rest.length} more ${rest.length === 1 ? "block" : "blocks"}` : text;
}
