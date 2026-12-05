import { originOf, type ChangeSource } from "./changeHistory";
import type { Activity } from "./types";

/**
 * Where an Inbox task came from, as the card says it ("From Discord"), or null when it was made by the user or
 * nothing records otherwise. Only the created entry's source counts: phone and voice captures aren't recorded, so
 * they are never claimed (PLAN D386).
 */
export function originText(source: ChangeSource): string | null {
  switch (source.kind) {
    case "you":
    case "replan":
      return null;
    case "friend": return `From @${source.handle}`;
    case "agent": return "From an agent";
    case "connection": return `From ${{ discord: "Discord", slack: "Slack", telegram: "Telegram", webhook: "a webhook" }[source.platform]}`;
    case "calendar-sync": return `From ${source.provider === "google" ? "Google Calendar" : "Outlook"}`;
    case "inbound": return "Sent to you";
  }
}

/** The origin line per task id, for tasks that have one. Tasks with no created entry say nothing. */
export function originLines(created: readonly Activity[]): Record<string, string> {
  const out: Record<string, string> = {};
  const byTask = new Map<string, Activity[]>();
  for (const a of created) {
    let arr = byTask.get(a.taskId);
    if (!arr) byTask.set(a.taskId, (arr = []));
    arr.push(a);
  }
  for (const [id, entries] of byTask) {
    if (!entries.some((e) => e.log)) continue;
    const text = originText(originOf(entries));
    if (text) out[id] = text;
  }
  return out;
}

/** "1 from Discord, 2 from an agent": the page's sub line, from the origin lines of the open tasks. */
export function originSummary(lines: Readonly<Record<string, string>>, ids: readonly string[]): string | null {
  const counts = new Map<string, number>();
  for (const id of ids) if (lines[id]) counts.set(lines[id].replace(/^From /, ""), (counts.get(lines[id].replace(/^From /, "")) ?? 0) + 1);
  const parts = [...counts].map(([who, n]) => `${n} from ${who}`);
  return parts.length ? parts.join(", ") : null;
}
