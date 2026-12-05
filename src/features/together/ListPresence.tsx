import { useEffect, useMemo } from "react";
import { peerColor } from "../../domain/presence";
import { useSync } from "../../lib/sync/engine";
import { useListPeople, useMembers } from "../../stores/members";
import type { Member } from "../../lib/sync/social";
import { watchChat } from "./chat";
import { joinList, usePresence } from "./presence";

const MAX = 4;

/** A person's face (or initial) with their presence colour as a ring. */
export function PeerAvatar({ person, size = 24 }: { person: Pick<Member, "id" | "handle" | "displayName" | "avatar">; size?: number }) {
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, outline: `2px solid ${peerColor(person.id)}`, fontSize: size * 0.42 }}
      className="grid shrink-0 place-items-center rounded-full bg-surface-2 font-semibold uppercase outline-offset-1"
    >
      {person.avatar ? <img src={person.avatar} alt="" className="size-full rounded-full object-cover" /> : (person.displayName || person.handle).slice(0, 1)}
    </span>
  );
}

/** Joins a shared list's live channel and follows its chat while it is open, and shows who else is here (D401, D403). Renders nothing for a private list. */
export function ListPresence({ listId }: { listId: string }) {
  const me = useSync((s) => s.account);
  const { shared, people } = useListPeople(listId);
  useEffect(() => (shared && me ? joinList(listId, me) : undefined), [shared, me, listId]);
  useEffect(() => (shared && me ? watchChat(listId) : undefined), [shared, me, listId]);
  const peers = usePresence((s) => (s.listId === listId ? s.peers : null));
  const here = useMemo(() => (peers ? people.filter((p, i) => p.id in peers && people.findIndex((q) => q.id === p.id) === i) : []), [peers, people]);
  if (here.length === 0) return null;
  const names = here.map((p) => p.displayName || `@${p.handle}`).join(", ");
  return (
    <div role="status" aria-label={`Also here: ${names}`} title={`Also here: ${names}`} className="mr-1.5 flex items-center">
      {here.slice(0, MAX).map((p) => (
        <span key={p.id} className="-ml-1 first:ml-0">
          <PeerAvatar person={p} />
        </span>
      ))}
      {here.length > MAX && <span className="t-count ml-1.5 text-[length:var(--fs-sm)] text-fg-2">+{here.length - MAX}</span>}
    </div>
  );
}

/** Ring and name tag on a task someone else has open. */
export function useTaskPeers(taskId: string): { color: string; label: string } | null {
  const ids = usePresence((s) => s.byTask[taskId]);
  const byShare = useMembers((s) => s.byShare);
  return useMemo(() => {
    if (!ids || ids.length === 0) return null;
    let first: Member | undefined;
    for (const members of Object.values(byShare)) {
      first = members.find((p) => p.id === ids[0]);
      if (first) break;
    }
    const name = first ? first.displayName?.split(" ")[0] || `@${first.handle}` : "Someone";
    return { color: peerColor(ids[0]), label: ids.length > 1 ? `${name} +${ids.length - 1}` : name };
  }, [ids, byShare]);
}
