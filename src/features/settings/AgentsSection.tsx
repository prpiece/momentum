import { useCallback, useEffect, useState } from "react";
import { accessLabel, CLI_GRANT } from "../../domain/agentPermissions";
import { isTauri } from "../../db/client";
import { useSync } from "../../lib/sync/engine";
import * as api from "../../lib/sync/social";
import { revokeLocalAgent, updateLocalAgent, useAgentAccess } from "../../stores/agentAccess";
import { toast } from "../../stores/toast";
import { confirm } from "../../stores/ui";
import { AccessPicker } from "./AccessPicker";
import { AddAgentDialog } from "./AddAgentDialog";
import { AddMomentumTo } from "./AddMomentumTo";
import { AgentsPanel } from "./AgentsPanel";
import { ConnectionRow, lastUsedLabel } from "./ConnectionRow";

const fail = (e: unknown, fallback: string) => toast(e instanceof api.SocialError ? e.message : fallback);

function LocalAgents() {
  const grants = useAgentAccess((s) => s.grants);
  const [adding, setAdding] = useState(false);
  const revoke = async (id: string, name: string) => {
    if (!(await confirm(`Revoke ${name}?`, "Its next call is refused. To connect it again, add it again.", "Revoke"))) return;
    revokeLocalAgent(id);
  };
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">On this computer</span>
        {isTauri && (
          <button type="button" className="btn btn-secondary" onClick={() => setAdding(true)}>
            Add an agent on this computer
          </button>
        )}
      </div>
      {!isTauri ? (
        <p className="mt-1 text-[length:var(--fs-sm)] text-muted">Agents on this computer connect to the desktop app.</p>
      ) : grants.length ? (
        <ul className="mt-1 divide-y divide-border">
          {grants.map((g) => (
            <ConnectionRow key={g.id} name={g.name} detail={`${g.id === CLI_GRANT.id ? "The momentum command" : "Agent on this computer"} · ${accessLabel(g.scopes)} · ${lastUsedLabel(g.lastUsedAt)}`} sourceId={g.id} onRename={(name) => updateLocalAgent(g.id, { name })} onRevoke={() => void revoke(g.id, g.name)}>
              <AccessPicker name={g.name} kind="local" access={g} onChange={(a) => updateLocalAgent(g.id, a)} />
            </ConnectionRow>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[length:var(--fs-sm)] text-muted">No agents on this computer.</p>
      )}
      {adding && <AddAgentDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

function RemoteAgents() {
  const [agents, setAgents] = useState<api.RemoteAgent[] | "loading" | "error">("loading");
  const load = useCallback(() => {
    void api.myAgents().then(setAgents, () => setAgents("error"));
  }, []);
  useEffect(load, [load]);
  const act = async (fn: () => Promise<void>, fallback: string) => {
    try {
      await fn();
    } catch (e) {
      fail(e, fallback);
    }
    load();
  };
  const revoke = async (a: api.RemoteAgent) => {
    if (await confirm(`Disconnect ${a.name}?`, "Its next call is refused. To use it again, connect it again from the agent.", "Disconnect")) void act(() => api.revokeAgent(a.id), "Couldn't disconnect it.");
  };
  return (
    <div>
      <span className="font-medium">Signed in to your account</span>
      {Array.isArray(agents) && agents.length ? (
        <ul className="mt-1 divide-y divide-border">
          {agents.map((a) => (
            <ConnectionRow key={a.id} name={a.name} detail={`${a.clientName && a.clientName !== a.name ? `${a.clientName} · ` : ""}${accessLabel(a.scopes)} · ${lastUsedLabel(a.lastUsedAt)}`} sourceId={a.id} onRename={(name) => void act(() => api.renameAgent(a.id, name), "Couldn't rename it.")} onRevoke={() => void revoke(a)} revokeLabel="Disconnect">
              <p className="mb-3 text-[length:var(--fs-xs)] text-muted">You can give it less access here. For more, connect it again.</p>
              <AccessPicker name={a.name} kind="remote" access={a} max={a.scopes} onChange={(next) => void act(() => api.narrowAgent(a.id, next.scopes), "Couldn't change what it can do.")} />
            </ConnectionRow>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[length:var(--fs-sm)] text-muted">
          {agents === "loading" ? "Loading…" : agents === "error" ? "Couldn't load the agents signed in to your account." : "No agents have signed in to your account."}
        </p>
      )}
      <div className="mt-3">
        <AddMomentumTo />
      </div>
    </div>
  );
}

/** Settings → Connections → Agents (D379): every agent with what it may do, on this computer and on the account. */
export function AgentsSection() {
  const account = useSync((s) => s.account);
  return (
    <div className="space-y-4">
      <div>
        <span className="font-medium">Agents</span>
        <p className="mt-1 text-[length:var(--fs-sm)] text-muted">Each agent has its own access. Deleting, and changes to more than five tasks, wait for your approval here or on your phone.</p>
      </div>
      <LocalAgents />
      {account && <RemoteAgents />}
      {isTauri && (
        <details className="group">
          <summary className="cursor-default rounded-control font-medium focus-visible:outline-2 focus-visible:outline-accent-text">Set up this computer's CLI</summary>
          <div className="mt-3">
            <AgentsPanel />
          </div>
        </details>
      )}
    </div>
  );
}
