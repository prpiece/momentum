/*
 * Agents on this computer and their pending approvals (D379). The grants are this machine's (never synced): kept in
 * sync_state as JSON with only each token's SHA-256, and handed to the localhost server, which authenticates each
 * request to a grant id. Approvals live in memory; the main window's dialog answers them.
 */
import { create } from "zustand";
import { answer, ask, type Approval } from "../domain/agentApprovals";
import { CLI_GRANT, normaliseScopes, parseLocalGrants, type AgentScope, type LocalGrant } from "../domain/agentPermissions";
import { setLocalState, state } from "../lib/sync/engine";
import { uid } from "./data";

export type AgentAccess = { grants: LocalGrant[]; approvals: Approval[] };
export const useAgentAccess = create<AgentAccess>(() => ({ grants: [CLI_GRANT], approvals: [] }));

const KEY = "agent_grants";
/** Where the token hashes go (desktop: the localhost server, through `agent_tokens`). */
let sink: (hashes: Record<string, string>) => void = () => undefined;
export function setTokenSink(fn: typeof sink) {
  sink = fn;
  sink(hashesOf(useAgentAccess.getState().grants));
}
const hashesOf = (grants: LocalGrant[]) => Object.fromEntries(grants.flatMap((g) => (g.hash ? [[g.hash, g.id]] : [])));

function save(grants: LocalGrant[]) {
  useAgentAccess.setState({ grants });
  sink(hashesOf(grants));
  void setLocalState(KEY, JSON.stringify(grants)).catch((e) => console.error("Couldn't save agent grants", e));
}

export async function loadAgentGrants() {
  const raw = await state(KEY).catch(() => null);
  let stored: unknown = null;
  try {
    stored = raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.error("Stored agent grants are corrupt; starting with none", e);
  }
  const grants = parseLocalGrants(stored);
  useAgentAccess.setState({ grants });
  sink(hashesOf(grants));
}

export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A new agent on this computer. Returns its token, which is never stored: show it once. */
export async function addLocalAgent(name: string, scopes: readonly AgentScope[], confirmDelete = true): Promise<{ grant: LocalGrant; token: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  const grant: LocalGrant = { id: uid(), name: name.trim().slice(0, 100) || "Agent", kind: "local", scopes: normaliseScopes(scopes), confirmDelete, hash: await sha256Hex(token), createdAt: new Date().toISOString(), lastUsedAt: null };
  save([...useAgentAccess.getState().grants, grant]);
  return { grant, token };
}

export function updateLocalAgent(id: string, patch: Partial<Pick<LocalGrant, "name" | "scopes" | "confirmDelete">>) {
  save(useAgentAccess.getState().grants.map((g) => (g.id === id ? { ...g, ...patch, ...(patch.scopes ? { scopes: normaliseScopes(patch.scopes) } : {}), ...(patch.name !== undefined ? { name: patch.name.trim().slice(0, 100) || g.name } : {}) } : g)));
}

/** Its token stops working on the next call: the hash leaves the server. */
export const revokeLocalAgent = (id: string) => save(useAgentAccess.getState().grants.filter((g) => g.id !== id));

export const localGrant = (id: string): LocalGrant | undefined => useAgentAccess.getState().grants.find((g) => g.id === id);

/** Last used, saved at most once a minute per agent. */
export function touchLocalAgent(id: string, now = Date.now()) {
  const g = localGrant(id);
  if (!g || (g.lastUsedAt && now - Date.parse(g.lastUsedAt) < 60_000)) return;
  save(useAgentAccess.getState().grants.map((x) => (x.id === id ? { ...x, lastUsedAt: new Date(now).toISOString() } : x)));
}

/** One asking request: run (the approval is used up), still pending, or declined. */
export function askLocal(grant: { id: string; name: string }, key: string, summary: string, now = Date.now()) {
  const r = ask(useAgentAccess.getState().approvals, { id: uid(), key, grantId: grant.id, name: grant.name, summary }, now);
  useAgentAccess.setState({ approvals: r.book });
  return r;
}

export const answerLocal = (id: string, approve: boolean, now = Date.now()) => useAgentAccess.setState((s) => ({ approvals: answer(s.approvals, id, approve, now) }));
