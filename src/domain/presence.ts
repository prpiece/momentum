/*
 * Live presence in a shared list (D401): who else has it open, and which task each of them has open. Pure: turns
 * a Realtime presence state into peers, and gives each person a stable colour.
 */

/** List colours, reused for people: a 1px-ish ring and a name tag, never a fill behind text other than the tag. */
const PEER_VARS = ["l-blue", "l-coral", "l-green", "l-amber", "l-violet", "l-teal"] as const;

/** The same colour for the same account on every screen. */
export function peerColor(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `var(--${PEER_VARS[h % PEER_VARS.length]})`;
}

/** Other people in the channel: account id → the task they have open (null: just the list). Malformed entries are dropped. */
export function peersFrom(state: Readonly<Record<string, readonly unknown[]>>, me: string): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [id, metas] of Object.entries(state)) {
    if (id === me || !Array.isArray(metas) || metas.length === 0) continue;
    // A person with the list open twice (two windows) counts once, with their latest task.
    const last = metas[metas.length - 1] as { taskId?: unknown } | null;
    out[id] = last && typeof last.taskId === "string" && last.taskId ? last.taskId : null;
  }
  return out;
}

/** Task id → the people who have it open, in a stable order. */
export function peersByTask(peers: Readonly<Record<string, string | null>>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const id of Object.keys(peers).sort()) {
    const t = peers[id];
    if (t) (out[t] ??= []).push(id);
  }
  return out;
}
