/*
 * What a connected agent may do (D370, spec `agent-permissions`). Pure: the local agent API (lib/agentApi.ts),
 * the chat and webhook bot (supabase/functions/inbound, through the bundled core) and the MCP tool list all
 * decide here, so no path keeps its own table.
 */
import type { AgentRequest } from "./agentOps";

export type AgentScope = "read" | "add" | "write" | "calendar" | "delete";
export type Decision = { kind: "allow" } | { kind: "deny"; missing: AgentScope } | { kind: "ask"; summary: string };
export type AgentGrant = {
  id: string;
  name: string;
  kind: "local" | "remote" | "webhook";
  /** Normalised: every implied scope is present. */
  scopes: readonly AgentScope[];
  /** Deletes ask first. Bulk changes ask whatever this says. */
  confirmDelete: boolean;
};
export type Op = AgentRequest["op"];

const ORDER: readonly AgentScope[] = ["read", "add", "write", "calendar", "delete"];
/**
 * delete ⇒ write ⇒ add and read. `add` does not imply `read` (amends the spec): an add-only chat or a leaked
 * webhook secret must not read the user's tasks, as under D288. Calendar stands alone.
 */
const IMPLIES: Record<AgentScope, AgentScope[]> = { read: [], add: [], write: ["add", "read"], calendar: [], delete: ["write"] };

/** Scopes from an untrusted source (a server row, a file), closed under implication, in a fixed order. */
export function normaliseScopes(raw: unknown): AgentScope[] {
  const out = new Set<AgentScope>();
  const addWith = (s: AgentScope) => {
    if (out.has(s)) return;
    out.add(s);
    IMPLIES[s].forEach(addWith);
  };
  if (Array.isArray(raw)) for (const s of raw) if ((ORDER as readonly unknown[]).includes(s)) addWith(s as AgentScope);
  return ORDER.filter((s) => out.has(s));
}

/** The D288 permission as scopes: `full` keeps what it could do (read, write, delete with the confirmation on). */
export const legacyScopes = (p: "add" | "full"): AgentScope[] => normaliseScopes(p === "full" ? ["read", "write", "delete"] : ["add"]);

/** A connection row's scopes: its `scopes` column, else (an older server) its `permission`, else add-only. */
export function grantScopes(scopes: unknown, permission: unknown): AgentScope[] {
  return Array.isArray(scopes) ? normaliseScopes(scopes) : legacyScopes(permission === "full" ? "full" : "add");
}

/**
 * The token in agent.json (D264) is this grant. It keeps what it could do before per-agent tokens (D379),
 * calendar included (`list_events`), so an update breaks nothing. Its access can be changed like any other.
 */
export const THIS_COMPUTER_CLI: AgentGrant = {
  id: "cli", name: "This computer's CLI", kind: "local", scopes: normaliseScopes(["read", "write", "delete", "calendar"]), confirmDelete: true,
};

/** The scope each op needs; null for none. */
export const OP_SCOPE: Record<Op, AgentScope | null> = {
  list: "read", search: "read", get: "read", lists: "read", tags: "read", trash: "read", habits: "read", focus: "read",
  plan: "read", doesntFit: "read",
  add: "add",
  update: "write", complete: "write", reopen: "write", restore: "write", checkin: "write",
  createList: "write", updateList: "write", createFolder: "write", renameFolder: "write", updateTag: "write", createHabit: "write", updateHabit: "write",
  startFocus: "write", stopFocus: "write", autoPlan: "write",
  delete: "delete", deleteList: "delete", deleteFolder: "delete", deleteTag: "delete",
  events: "calendar", createEvent: "calendar", updateEvent: "calendar", deleteEvent: "calendar",
  tools: null,
};
/** A second scope an op needs: removing an event takes the calendar and the right to delete. */
const OP_ALSO: Partial<Record<Op, AgentScope>> = { deleteEvent: "delete" };
const needed = (op: Op): AgentScope[] => [OP_SCOPE[op], OP_ALSO[op]].flatMap((s) => s ?? []);
const opMissing = (scopes: readonly AgentScope[], op: Op) => needed(op).find((s) => !scopes.includes(s)) ?? null;

/** The MCP tools (cli/src/main.rs `tool_op`) and the op each runs. */
export const TOOL_OP: Record<string, Exclude<Op, "tools">> = {
  list_tasks: "list", search_tasks: "search", get_task: "get", add_task: "add", update_task: "update", complete_task: "complete",
  reopen_task: "reopen", delete_task: "delete", restore_task: "restore", list_trash: "trash", list_habits: "habits", list_lists: "lists",
  list_tags: "tags", check_in_habit: "checkin", list_events: "events", focus_status: "focus", list_plan_blocks: "plan", list_doesnt_fit: "doesntFit",
  create_list: "createList", update_list: "updateList", delete_list: "deleteList", create_folder: "createFolder", rename_folder: "renameFolder",
  delete_folder: "deleteFolder", update_tag: "updateTag", delete_tag: "deleteTag", create_habit: "createHabit", update_habit: "updateHabit",
  log_habit: "checkin", create_event: "createEvent", update_event: "updateEvent", delete_event: "deleteEvent", start_focus: "startFocus",
  stop_focus: "stopFocus", run_auto_plan: "autoPlan",
};

/** The scope each chat and webhook command needs (supabase/functions/inbound/bot.ts). */
export const CHAT_COMMAND_SCOPE = {
  add: OP_SCOPE.add,
  today: OP_SCOPE.list, week: OP_SCOPE.list, overdue: OP_SCOPE.list, inbox: OP_SCOPE.list, waiting: OP_SCOPE.list, list: OP_SCOPE.list,
  search: OP_SCOPE.search, view: OP_SCOPE.get, trash: OP_SCOPE.trash, habits: OP_SCOPE.habits, focus: OP_SCOPE.focus,
  update: OP_SCOPE.update, snooze: OP_SCOPE.update, move: OP_SCOPE.update, deadline: OP_SCOPE.update, done: OP_SCOPE.complete,
  reopen: OP_SCOPE.reopen, restore: OP_SCOPE.restore, habit: OP_SCOPE.checkin,
  // Sending a task to a friend was a full-access command (D288).
  send: "write",
  delete: OP_SCOPE.delete,
  help: null, start: null,
} as const satisfies Record<string, AgentScope | null>;

/** The scope `need` that `scopes` lacks, or null. */
export const missingScope = (scopes: readonly AgentScope[], need: AgentScope | null): AgentScope | null => (need && !scopes.includes(need) ? need : null);

/** The ops a grant may use, for the tool list. The list only helps the agent: every call is still decided. */
export const toolOps = (scopes: readonly AgentScope[]): Op[] => [...new Set(Object.values(TOOL_OP))].filter((op) => !opMissing(scopes, op));
/** Whether a grant may run `tool`'s op, for the tool list. */
export const mayUse = (scopes: readonly AgentScope[], op: Op) => !opMissing(scopes, op);

/** More tasks than this in one request asks first (spec default). */
export const BULK_LIMIT = 5;
/** What a request would touch, for the bulk rule and the approval text. */
export type Impact = { touches: number; title: string; series?: boolean; /** What approving it means, when it takes more than the one thing named (a list and its tasks). */ what?: string };
export type Action = { op: Op; scope?: "this" | "following" | "all"; withSubtasks?: boolean };

const VERB: Partial<Record<Op, string>> = { delete: "Delete", complete: "Complete" };
/** Ops that remove a whole list, folder, tag or event: they ask when deletes ask, and always when they take more than BULK_LIMIT tasks with them. */
const REMOVES: ReadonlySet<Op> = new Set(["deleteList", "deleteFolder", "deleteTag", "deleteEvent"]);

/** Allow, deny (naming the missing scope) or ask (with what the user would approve). */
export function decide(grant: Pick<AgentGrant, "scopes" | "confirmDelete">, action: Action, impact: Impact = { touches: 1, title: "this task" }): Decision {
  const need = OP_SCOPE[action.op];
  const missing = opMissing(grant.scopes, action.op);
  if (missing) return { kind: "deny", missing };
  if (REMOVES.has(action.op)) return grant.confirmDelete || impact.touches > BULK_LIMIT ? { kind: "ask", summary: impact.what ?? `Delete “${impact.title}”` } : { kind: "allow" };
  if (need === null || need === "read" || need === "calendar") return { kind: "allow" };
  const verb = VERB[action.op] ?? "Change";
  const wide = impact.series && (action.scope === "all" || action.scope === "following");
  if (wide) return { kind: "ask", summary: action.scope === "all" ? `${verb} every occurrence of “${impact.title}”` : `${verb} “${impact.title}” from this occurrence on` };
  if (impact.touches > BULK_LIMIT) {
    const n = impact.touches - 1;
    return { kind: "ask", summary: `${verb} “${impact.title}” and its ${n} subtask${n === 1 ? "" : "s"}` };
  }
  if (action.op === "delete" && grant.confirmDelete) return { kind: "ask", summary: `Delete “${impact.title}”` };
  return { kind: "allow" };
}

/**
 * On since D379: an `ask` waits for the user's approval (local: the main window's dialog; remote and chat: the
 * server's `agent_ask`). Off, an `ask` runs as D287 allowed and is only noted. `deny` is enforced either way.
 */
export const APPROVALS_LIVE = true;

const CAN: Record<AgentScope, string> = { read: "read your tasks", add: "add tasks", write: "change tasks", calendar: "see your calendar", delete: "delete tasks" };
export const denyMessage = (missing: AgentScope) => `This connection can't ${CAN[missing]}. To allow it, change what it may do in Settings → Connections.`;

export type Gate = { run: true; wouldAsk: string | null } | { run: false; message: string; pending?: string };

/** What an enforcement point does with a decision. */
export function gate(d: Decision, live: boolean = APPROVALS_LIVE): Gate {
  switch (d.kind) {
    case "allow": return { run: true, wouldAsk: null };
    case "deny": return { run: false, message: denyMessage(d.missing) };
    case "ask": return live ? { run: false, pending: d.summary, message: `Waiting for approval in Momentum: ${d.summary}. Ask the user to approve it, then retry the same call.` } : { run: true, wouldAsk: d.summary };
  }
}

// ---------- the access picker (Settings → Connections, D379) ----------

/** The picker's presets. Calendar and Delete are toggles beside them. */
export type Level = "read" | "add" | "edit";
export const LEVELS: readonly { value: Level; label: string }[] = [
  { value: "read", label: "Read only" },
  { value: "add", label: "Add tasks" },
  { value: "edit", label: "Edit tasks" },
];
export const levelOf = (scopes: readonly AgentScope[]): Level => (scopes.includes("write") ? "edit" : scopes.includes("add") ? "add" : "read");

/**
 * `scopes` moved to `level`, keeping Calendar, and Delete while editing. An agent that adds also reads; a chat or
 * webhook that adds reads nothing, since a leaked secret must not read tasks (D370).
 */
export function withLevel(scopes: readonly AgentScope[], level: Level, kind: AgentGrant["kind"]): AgentScope[] {
  const base: AgentScope[] = level === "edit" ? ["write"] : level === "read" ? ["read"] : kind === "webhook" ? ["add"] : ["read", "add"];
  return normaliseScopes([...base, ...scopes.filter((s) => s === "calendar" || (s === "delete" && level === "edit"))]);
}
/** One toggle flipped. Delete on brings editing with it. */
export const withToggle = (scopes: readonly AgentScope[], s: "calendar" | "delete", on: boolean): AgentScope[] =>
  normaliseScopes(on ? [...scopes, s] : scopes.filter((x) => x !== s));
/** True when `next` gives nothing beyond `current` (remote agents can only be narrowed, D372). */
export const narrower = (next: readonly AgentScope[], current: readonly AgentScope[]) => next.every((s) => current.includes(s));

/** A grant's access in a few words, for lists. */
export function accessLabel(scopes: readonly AgentScope[]): string {
  const parts = [scopes.includes("read") || scopes.includes("add") ? (LEVELS.find((l) => l.value === levelOf(scopes))?.label ?? "") : "", scopes.includes("calendar") ? "calendar" : "", scopes.includes("delete") ? "delete" : ""].filter(Boolean);
  const text = parts.join(", ");
  return text ? text[0].toUpperCase() + text.slice(1) : "No access";
}

// ---------- grants on this computer (D379) ----------

/** An agent on this computer. `hash` is its token's SHA-256 (hex); null for the agent.json token. */
export type LocalGrant = AgentGrant & { kind: "local"; hash: string | null; createdAt: string; lastUsedAt: string | null };

export const CLI_GRANT: LocalGrant = { ...THIS_COMPUTER_CLI, kind: "local", hash: null, createdAt: "", lastUsedAt: null };

/** Local grants from storage (a boundary). Nothing stored yet: just the CLI's. */
export function parseLocalGrants(raw: unknown): LocalGrant[] {
  if (!Array.isArray(raw)) return [CLI_GRANT];
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  return raw.flatMap((r): LocalGrant[] => {
    if (!r || typeof r !== "object") return [];
    const o = r as Record<string, unknown>;
    const id = str(o.id), name = str(o.name), hash = str(o.hash);
    if (!id || !name || (id !== CLI_GRANT.id && !(hash && /^[0-9a-f]{64}$/.test(hash)))) return [];
    return [{ id, name: name.slice(0, 100), kind: "local", scopes: normaliseScopes(o.scopes), confirmDelete: o.confirmDelete !== false, hash: id === CLI_GRANT.id ? null : hash, createdAt: str(o.createdAt) ?? "", lastUsedAt: str(o.lastUsedAt) }];
  });
}
