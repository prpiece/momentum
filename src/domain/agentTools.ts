/*
 * The MCP tool list both servers send (PLAN D372): the local stdio server in cli/ embeds the same JSON file, and
 * the hosted `mcp` Edge Function bundles this module. Also what every result starts with and how each task says
 * who wrote it, so an agent can tell the user's words from someone else's. Pure.
 */
import shared from "./agentTools.json";
import { OP_SCOPE, TOOL_OP, missingScope, type AgentScope } from "./agentPermissions";

export type ToolDef = { name: string; description: string; inputSchema: Record<string, unknown>; annotations?: Record<string, unknown> };

export const AGENT_INSTRUCTIONS: string = shared.instructions;
/** The first text block of every tool result, error or not. */
export const DATA_NOTICE: string = shared.notice;
export const AGENT_TOOLS: readonly ToolDef[] = shared.tools;

/** The tools a grant may call, for `tools/list`. Every call is still decided on its own. */
export const toolsFor = (scopes: readonly AgentScope[]): ToolDef[] =>
  AGENT_TOOLS.filter((t) => {
    const op = TOOL_OP[t.name];
    return op !== undefined && !missingScope(scopes, OP_SCOPE[op]);
  });

export type Origin = "you" | "outside";

/** The keys of an agent result that hold tasks (AgentTask objects or lists of them). */
const TASK_KEYS = ["task", "tasks", "subtasks", "deleted"] as const;
const isTask = (v: unknown): v is { id: string } => typeof v === "object" && v !== null && typeof (v as { id?: unknown }).id === "string";

function eachTask(result: unknown, f: (t: { id: string }) => void) {
  if (typeof result !== "object" || result === null) return;
  for (const k of TASK_KEYS) {
    const v = (result as Record<string, unknown>)[k];
    for (const t of Array.isArray(v) ? v : [v]) if (isTask(t)) f(t);
  }
}

/** The ids of the tasks in a result. */
export function taskIdsIn(result: unknown): string[] {
  const ids: string[] = [];
  eachTask(result, (t) => ids.push(t.id));
  return ids;
}

/** The result with each task's `origin` set. */
export function withOrigins<T>(result: T, origin: (taskId: string) => Origin): T {
  eachTask(result, (t) => Object.assign(t, { origin: origin(t.id) }));
  return result;
}
