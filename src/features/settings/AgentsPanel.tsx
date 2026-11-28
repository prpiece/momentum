import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Switch } from "../../components/ui/Switch";
import { isTauri } from "../../db/client";
import { useSettingsDraft } from "../../stores/settingsDraft";
import { toast } from "../../stores/ui";
import { agentSnippets } from "../../domain/agentSetup";
import { copyText } from "../friends/attempt";

export type CliInfo = { cliPath: string; link: string; onPath: boolean };

/** Where the shipped CLI is (desktop only). */
export function useCliInfo() {
  const [info, setInfo] = useState<CliInfo | null>(null);
  useEffect(() => {
    if (!isTauri) return;
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke<CliInfo>("agent_cli_info")).then(setInfo, () => undefined);
  }, []);
  return info;
}

export function Snippet({ name, where, text }: { name: string; where: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!(await copyText(text))) return toast("Couldn't copy; select the text and copy it.");
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[length:var(--fs-sm)] font-medium">{name}</div>
          <div className="truncate text-[length:var(--fs-xs)] text-muted">{where}</div>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => void copy()}>
          {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-control bg-surface-2 px-3 py-2 font-[inherit] text-[length:var(--fs-xs)]">{text}</pre>
    </div>
  );
}

/** Settings → Connections → This computer's CLI: put `momentum` on PATH and set it up in an agent (D264). */
export function AgentsPanel() {
  const { draft, update } = useSettingsDraft();
  const info = useCliInfo();

  if (!isTauri) return <p className="text-sm text-muted">AI agents connect to the desktop app.</p>;
  const snippets = agentSnippets(draft.cliOnPath ? "momentum" : info?.cliPath || "momentum", info?.cliPath ?? "");
  return (
    <div className="space-y-4">
      <p className="text-[length:var(--fs-sm)] text-muted">
        Your own AI agent can read and change your tasks through Momentum while it runs. Nothing leaves this computer: the app listens on a private local port. These setups use this computer's CLI; to give an agent its own access, add it above. If Momentum is closed, the command starts it in the tray.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium">Add <code>momentum</code> to PATH</div>
          <div className="text-[length:var(--fs-xs)] text-muted">{draft.cliOnPath ? `Installed at ${info?.link ?? ""}.` : "Lets you run momentum add \"call mom by fri\" in any terminal."} Setting is per device.</div>
        </div>
        <Switch checked={draft.cliOnPath} onChange={(v) => update({ cliOnPath: v })} label="Add momentum to PATH" />
      </div>
      {info && !info.cliPath && <p className="text-[length:var(--fs-xs)] text-danger">The command line tool isn&apos;t installed next to this build of the app.</p>}
      <div className="space-y-4">
        {snippets.map((s) => (
          <Snippet key={s.name} {...s} />
        ))}
      </div>
    </div>
  );
}
