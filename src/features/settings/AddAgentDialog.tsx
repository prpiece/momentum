import { useState } from "react";
import { Button, Dialog } from "../../components/ui/Dialog";
import { agentSnippets } from "../../domain/agentSetup";
import { addLocalAgent } from "../../stores/agentAccess";
import { useSettingsDraft } from "../../stores/settingsDraft";
import { toast } from "../../stores/ui";
import { AccessPicker, type Access } from "./AccessPicker";
import { Snippet, useCliInfo } from "./AgentsPanel";

/** "Add an agent on this computer" (D379): a name and what it may do, then its own key and setup, shown once. */
export function AddAgentDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [access, setAccess] = useState<Access>({ scopes: ["read"], confirmDelete: true });
  const [made, setMade] = useState<{ name: string; token: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { draft } = useSettingsDraft();
  const info = useCliInfo();

  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const { grant, token } = await addLocalAgent(name, access.scopes, access.confirmDelete);
      setMade({ name: grant.name, token });
    } catch (e) {
      console.error(e);
      toast("Couldn't add the agent.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog label="Add an agent on this computer" onClose={onClose} width="max-w-lg" modal={!!made}>
      <div className="space-y-4 p-5">
        <h2 className="t-heading">{made ? `Set up ${made.name}` : "Add an agent on this computer"}</h2>
        {made ? (
          <>
            <p className="text-fg-2">This is the only time its key is shown. Copy a setup now; if you lose it, revoke the agent and add it again.</p>
            <div className="max-h-[50vh] space-y-4 overflow-y-auto">
              {agentSnippets(draft.cliOnPath ? "momentum" : info?.cliPath || "momentum", info?.cliPath ?? "", made.token).map((s) => (
                <Snippet key={s.name} {...s} />
              ))}
            </div>
            <div className="flex justify-end">
              <Button variant="primary" onClick={onClose}>
                Done
              </Button>
            </div>
          </>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <label className="block space-y-1.5">
              <span className="text-[length:var(--fs-sm)] font-medium">Name</span>
              <input className="input w-full" value={name} maxLength={100} placeholder="Claude, Cursor…" onChange={(e) => setName(e.target.value)} />
            </label>
            <AccessPicker name="the new agent" kind="local" access={access} onChange={setAccess} />
            <p className="text-[length:var(--fs-xs)] text-muted">It reaches Momentum only while the app runs on this computer, and you can change or revoke it any time.</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={busy || !name.trim()}>
                Add agent
              </Button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
