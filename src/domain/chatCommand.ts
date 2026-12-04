/*
 * Slash commands in a shared list's chat (D403). Pure: parses what was typed and picks the task a command means.
 * The sender's own app runs the command through the same store actions as the UI, so its edit rules apply.
 */
import { matchTasks } from "./fuzzy";

export type ChatCommand =
  | { kind: "text"; text: string }
  | { kind: "add"; text: string }
  | { kind: "done"; query: string }
  | { kind: "assign"; query: string; who: string }
  | { kind: "help" }
  | { kind: "invalid"; reason: string };

export const CHAT_COMMANDS: readonly { usage: string; desc: string }[] = [
  { usage: "/add essay draft fri", desc: "add a task to this list (dates, priority and tags work as in quick add)" },
  { usage: "/done essay", desc: "complete the open task that matches" },
  { usage: "/assign essay @sam", desc: "assign it to a member (@me for yourself, @nobody to clear)" },
  { usage: "/help", desc: "list the commands" },
];

/** What a chat line is. A line starting with `//` is sent as text, without its first slash. */
export function parseChatCommand(input: string): ChatCommand {
  const s = input.trim();
  if (s.startsWith("//")) return { kind: "text", text: s.slice(1) };
  if (!s.startsWith("/")) return { kind: "text", text: s };
  const [, name = "", rest = ""] = /^\/(\S*)\s*([\s\S]*)$/.exec(s) ?? [];
  const arg = rest.trim();
  switch (name.toLowerCase()) {
    case "add":
      return arg ? { kind: "add", text: arg } : { kind: "invalid", reason: "Say what to add: /add essay fri" };
    case "done":
      return arg ? { kind: "done", query: arg } : { kind: "invalid", reason: "Say which task: /done essay" };
    case "assign": {
      const m = /^(.*\S)\s+@(\S+)$/.exec(arg);
      return m ? { kind: "assign", query: m[1], who: m[2] } : { kind: "invalid", reason: "Say which task and who: /assign essay @sam" };
    }
    case "help":
    case "":
      return { kind: "help" };
    default:
      return { kind: "invalid", reason: `No command /${name}. Try /help.` };
  }
}

export type TaskPick<T> = { kind: "one"; task: T } | { kind: "none" } | { kind: "many"; titles: string[] };

/** The one open task a command means: an exact title first, then the closest fuzzy match. */
export function pickTask<T extends { id: string; title: string }>(query: string, open: readonly T[]): TaskPick<T> {
  const q = query.trim().toLowerCase();
  const exact = open.filter((t) => t.title.trim().toLowerCase() === q);
  if (exact.length === 1) return { kind: "one", task: exact[0] };
  const found = matchTasks(query, open.map((t) => ({ ...t, today: false })));
  if (found.length === 1) return { kind: "one", task: open.find((t) => t.id === found[0].id)! };
  if (found.length > 1) return { kind: "many", titles: found.map((t) => t.title) };
  return { kind: "none" };
}
