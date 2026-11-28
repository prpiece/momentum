import { blockKey, type PlanBlockRecord } from "./autoPlan";
import { sourceName } from "./changeHistory";
import type { Instant } from "./types";

/*
 * "What moved and why" after a rebuild (PLAN D376, spec story 35). Plan blocks aren't task edits, so the change
 * log has nothing to summarise; this diffs the blocks and words the result like `whatMovedAndWhy`.
 */

/** Plan keys (task id, or task id and occurrence) that had a block still ahead of `now` which the new plan no longer has as it was. */
export function movedKeys(before: readonly PlanBlockRecord[], after: readonly PlanBlockRecord[], now: Instant): string[] {
  const kept = new Set(after.map((b) => `${blockKey(b)}|${b.start}|${b.end}`));
  return [...new Set(before.filter((b) => b.end > now && !kept.has(`${blockKey(b)}|${b.start}|${b.end}`)).map(blockKey))].sort();
}

/** "Replanning moved Report and Essay: you asked", or a count past two tasks. */
export function movedText(titles: readonly string[], reason: string): string {
  const who = titles.length <= 2 ? titles.join(" and ") : `${titles.length} tasks`;
  return `${sourceName({ kind: "replan" })} moved ${who}: ${reason}`;
}
