import { useMemo, useState } from "react";
import { Button, Dialog } from "../../components/ui/Dialog";
import { waiting } from "../../domain/agentApprovals";
import { answerLocal, useAgentAccess } from "../../stores/agentAccess";
import { answerRemoteApproval, useSocial } from "../../stores/social";
import { toast } from "../../stores/toast";
import { useNow } from "../focus/FocusView";
import * as api from "../../lib/sync/social";

type Ask = { id: string; name: string; summary: string; until: number; answer: (approve: boolean) => unknown };

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}`;

/**
 * An agent's or a chat's request that waits for the user (D379): local ones from this computer's agents, remote ones
 * from the server. One at a time, oldest first. "Later" hides it here; it still expires after ten minutes.
 */
export function ApprovalDialog() {
  const local = useAgentAccess((s) => s.approvals);
  const remote = useSocial((s) => s.approvals);
  const [later, setLater] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const now = useNow(local.length + remote.length > 0);
  const asks = useMemo((): Ask[] => {
    const mine = waiting(local, now).map((a) => ({ id: a.id, name: a.name, summary: a.summary, until: a.until, answer: (ok: boolean) => answerLocal(a.id, ok) }));
    const theirs = remote.map((a) => ({
      id: a.id, name: a.name, summary: a.summary, until: Date.parse(a.expiresAt),
      answer: (ok: boolean) => answerRemoteApproval(a.id, ok).catch((e) => toast(e instanceof api.SocialError ? e.message : "Couldn't answer the request.")),
    }));
    return [...mine, ...theirs].filter((a) => a.until > now && !later.includes(a.id));
  }, [local, remote, now, later]);
  const ask = asks[0];
  if (!ask) return null;
  const reply = async (ok: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await ask.answer(ok);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog label="Approve a request" onClose={() => setLater((l) => [...l, ask.id])} width="max-w-sm" modal>
      <div className="p-5">
        <h2 className="t-heading">{ask.name} asks to</h2>
        <p className="mt-2 font-medium">{ask.summary}</p>
        <p className="mt-2 text-[length:var(--fs-sm)] text-muted">
          Approve to let it run this once. It has to try again within ten minutes. <span className="tabular-nums">Expires in {clock(ask.until - now)}.</span>
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => setLater((l) => [...l, ask.id])}>
            Later
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void reply(false)}>
            Decline
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void reply(true)}>
            Approve
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
