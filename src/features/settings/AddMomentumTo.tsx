import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { projectUrl, syncConfigured } from "../../lib/sync/supabase";
import { toast } from "../../stores/ui";

/** Steps per agent for the hosted server (PLAN D380). The address is the function's URL on this app's project. */
export function hostedSteps(address: string) {
  return [
    { name: "Claude", steps: ["Open Settings, Connectors, Add custom connector.", `Paste ${address} as the address.`, "Sign in to Momentum on the page that opens and choose what Claude can do."] },
    { name: "ChatGPT", steps: ["Open Settings, Connectors, and turn on developer mode.", `Create a connector and paste ${address} as the server address.`, "Sign in to Momentum on the page that opens and choose what ChatGPT can do."] },
    { name: "Cursor", steps: ["Open Settings, Tools and MCP, Add custom MCP.", `Add a server named momentum with the URL ${address}.`, "Sign in to Momentum on the page that opens and choose what Cursor can do."] },
  ];
}

/** Settings → AI agents: the hosted address and how to add it to an online agent. */
export function AddMomentumTo() {
  const [copied, setCopied] = useState(false);
  if (!syncConfigured) return null;
  const address = `${projectUrl}/functions/v1/mcp`;
  const copy = () =>
    navigator.clipboard.writeText(address).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => toast("Couldn't copy; select the text and copy it."),
    );
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium">Add Momentum to…</div>
          <div className="text-[length:var(--fs-xs)] text-muted">For agents that run online. Needs a Momentum account.</div>
        </div>
        <button type="button" className="btn btn-secondary" onClick={copy}>
          {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy address"}
        </button>
      </div>
      <code className="block overflow-x-auto rounded-control bg-surface-2 px-3 py-2 text-[length:var(--fs-xs)]">{address}</code>
      {hostedSteps(address).map((a) => (
        <div key={a.name}>
          <div className="text-[length:var(--fs-sm)] font-medium">{a.name}</div>
          <ol className="list-decimal pl-5 text-[length:var(--fs-xs)] text-muted">
            {a.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}
