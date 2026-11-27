/*
 * The people in each active share, with roles (assign-tasks spec, D366). In memory, like the social store it
 * follows: refreshed when `shares` changes. Offline, the last list stays.
 */
import { create } from "zustand";
import { sharesCoveringList } from "../domain/shareAccess";
import type { Person } from "../domain/assignee";
import { shareMembers, type Member } from "../lib/sync/social";
import { useData } from "./data";
import { useSocial } from "./social";

export const useMembers = create<{ byShare: Record<string, Member[]> }>(() => ({ byShare: {} }));

/** Reloads every active share's people. A share that fails keeps what it had. */
export async function loadMembers(): Promise<void> {
  const active = useSocial.getState().shares.filter((s) => s.status === "active");
  const got = await Promise.all(active.map((s) => shareMembers(s.shareId).then((m) => [s.shareId, m] as const, () => null)));
  const prev = useMembers.getState().byShare;
  useMembers.setState({ byShare: Object.fromEntries(active.map((s, i) => [s.shareId, got[i]?.[1] ?? prev[s.shareId] ?? []])) });
}

/** The people in the shares that cover a list; empty for a private list. */
export function peopleOf(listId: string): Person[] {
  const { lists, folders } = useData.getState();
  const list = lists[listId];
  if (!list) return [];
  const { byShare } = useMembers.getState();
  return sharesCoveringList(useSocial.getState().shares, folders, list).flatMap((s) => byShare[s.shareId] ?? []);
}

useSocial.subscribe((s, p) => {
  if (s.shares !== p.shares) void loadMembers();
});
