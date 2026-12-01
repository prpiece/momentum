import { CloudOff } from "lucide-react";
import { useEffect, useState } from "react";
import { useSync } from "../../lib/sync/engine";

/**
 * A bar above the page while sync is offline (mock 18, PLAN D385): nothing is lost, and it says so.
 * OK hides it until the next time the connection drops. Renders nothing when signed out or online.
 */
export function OfflineBar() {
  const offline = useSync((s) => s.status.kind === "offline");
  const pending = useSync((s) => s.health.pending);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!offline) setSeen(false);
  }, [offline]);
  if (!offline || seen) return null;
  return (
    <div role="status" className="mx-4 mt-3 flex shrink-0 items-start gap-2.5 rounded-card border border-border bg-surface-2 py-3 pl-3.5 pr-3 max-[719px]:mx-3">
      <CloudOff size={16} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0 text-fg-2" />
      <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <span className="font-semibold">You’re offline.</span>
        <span className="leading-[1.45] text-fg-2">
          Everything still works. Changes stay on this device and sync when you’re back.
          {pending > 0 && <span className="tabular-nums text-muted"> {pending} waiting.</span>}
        </span>
      </span>
      <button type="button" className="btn btn-secondary btn-sm shrink-0" onClick={() => setSeen(true)}>
        OK
      </button>
    </div>
  );
}
