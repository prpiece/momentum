/*
 * The people in each active share, with roles (assign-tasks spec, D366). In memory, like the social store it
 * follows: refreshed when `shares` changes. Offline, the last list stays.
 */
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { useSync } from "../lib/sync/engine";
import { sharesCoveringList } from "../domain/shareAccess";
import { inMyViews, myScope, type MyScope, type Person } from "../domain/assignee";
import type { Task } from "../domain/types";
import { shareMembers, type Member } from "../lib/sync/social";
import { useData } from "./data";
import { useSettings } from "./settings";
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

/** Whether a list is under an active share, and who it lists (everyone, viewers included). Loads the people once when shared. */
export function useListPeople(listId: string): { shared: boolean; people: Member[] } {
  const shares = useSocial((s) => s.shares);
  const lists = useData((s) => s.lists);
  const folders = useData((s) => s.folders);
  const byShare = useMembers((s) => s.byShare);
  const covering = useMemo(() => (lists[listId] ? sharesCoveringList(shares.filter((s) => s.status === "active"), folders, lists[listId]) : []), [shares, lists, folders, listId]);
  const shared = covering.length > 0;
  useEffect(() => {
    if (shared) void loadMembers();
  }, [shared]);
  return { shared, people: useMemo(() => covering.flatMap((s) => byShare[s.shareId] ?? []), [covering, byShare]) };
}

let scopeMemo: { key: readonly unknown[]; out: MyScope } | null = null;

/** Whose tasks reach my own views (D411), stable while its inputs are: pass it to `derive`. */
export function currentScope(): MyScope {
  const me = useSync.getState().account;
  const { shares } = useSocial.getState();
  const { lists, folders } = useData.getState();
  const pref = useSettings.getState().settings.sharedTasks;
  const key = [me, shares, lists, folders, pref];
  const m = scopeMemo;
  if (m && key.every((k, i) => k === m.key[i])) return m.out;
  scopeMemo = { key, out: myScope(me, shares, lists, folders, pref) };
  return scopeMemo.out;
}

/** `currentScope` as a hook: re-renders when any of its inputs change. */
export function useScope(): MyScope {
  useSync((s) => s.account);
  useSocial((s) => s.shares);
  useData((s) => s.lists);
  useData((s) => s.folders);
  useSettings((s) => s.settings.sharedTasks);
  return currentScope();
}

/** The tasks that reach my own views (D411), for views that read the task map rather than `derive`: stats, deadlines, review. */
export function useMyTasks(): Record<string, Task> {
  const tasks = useData((s) => s.tasks);
  const scope = useScope();
  return useMemo(() => (scope.foreign.size ? Object.fromEntries(Object.entries(tasks).filter(([, t]) => inMyViews(t, scope))) : tasks), [tasks, scope]);
}

/** "You" for your own account id, the handle for another member, null when unassigned or not known yet. */
export function useAssigneeLabel(id: string | null): string | null {
  const me = useSync((s) => s.account);
  const handle = useMembers((s) => (id && id !== me ? Object.values(s.byShare).flat().find((p) => p.id === id)?.handle ?? null : null));
  return id && id === me ? "You" : handle;
}

useSocial.subscribe((s, p) => {
  if (s.shares !== p.shares) void loadMembers();
});
