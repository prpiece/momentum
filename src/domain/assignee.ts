/*
 * Assignees (assign-tasks spec, D366). A task in a shared list can name one member who is responsible for it.
 * Pure: takes the people a share lists and the account id it is given.
 */
import { sharesCoveringList, type Role, type ShareLike } from "./shareAccess";
import type { SharedTasksMode, Task } from "./types";

/** A share member as these rules need them (lib/sync/social's Member fits). */
export type Person = { id: string; handle: string; displayName: string | null; role: Role; status: "invited" | "active" };
export type AssigneeFilter = "me" | "none";

const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };

/** Who a task may be assigned to: accepted editors and the owner, once each, best role winning across several shares. The server refuses anyone else (`bad_assignee`). */
export function assignable(people: readonly Person[]): Person[] {
  const best = new Map<string, Person>();
  for (const p of people) {
    const have = best.get(p.id);
    if (p.status === "active" && RANK[p.role] > RANK.viewer && (!have || RANK[p.role] > RANK[have.role])) best.set(p.id, p);
  }
  return [...best.values()];
}

/** The account id for "me" or a handle (with or without `@`); null when that person can't be assigned. */
export function findAssignee(who: string, me: string | null, people: readonly Person[]): string | null {
  const w = who.trim().replace(/^@/, "").toLowerCase();
  const ok = assignable(people);
  if (w === "me") return me && ok.some((p) => p.id === me) ? me : null;
  return ok.find((p) => p.handle.toLowerCase() === w)?.id ?? null;
}

/** The handle of whoever holds the task, or null when unassigned or unknown. */
export const handleOf = (id: string | null, people: readonly Person[]): string | null => (id ? people.find((p) => p.id === id)?.handle ?? null : null);

/** "Assigned to me" and "Unassigned" (selectors over tasks, never stored). */
export const matchesAssignee = (t: Pick<Task, "assigneeId">, f: AssigneeFilter, me: string | null): boolean =>
  f === "none" ? t.assigneeId === null : me !== null && t.assigneeId === me;

/** "Is this mine to schedule?" The auto-scheduler plans a task only for its assignee; an unassigned task goes to whoever is planning it. */
export const mineToSchedule = (t: Pick<Task, "assigneeId">, account: string | null): boolean => t.assigneeId === null || t.assigneeId === account;

/** Lists someone else shared with me, each with how its tasks reach my own views (D411). A list not in `foreign` is mine. */
export type MyScope = { me: string | null; foreign: ReadonlyMap<string, SharedTasksMode> };
export const EVERYTHING: MyScope = { me: null, foreign: new Map() };

/** Lists that only other people's active shares cover (a list I share stays mine), with their override or the default mode. */
export function myScope<S extends ShareLike & { ownerId: string }>(
  me: string | null,
  shares: readonly S[],
  lists: Readonly<Record<string, { id: string; folderId: string | null }>>,
  folders: Readonly<Record<string, { id: string; parentId: string | null }>>,
  pref: { mode: SharedTasksMode; lists: Readonly<Record<string, SharedTasksMode>> },
): MyScope {
  const foreign = new Map<string, SharedTasksMode>();
  for (const l of Object.values(lists)) {
    const covering = sharesCoveringList(shares, folders, l);
    if (covering.length > 0 && covering.every((s) => s.ownerId !== me)) foreign.set(l.id, pref.lists[l.id] ?? pref.mode);
  }
  return { me, foreign };
}

/**
 * The one rule for "does this task reach my Today, Upcoming, Calendar, Home, planning, stats and reminders" (D411).
 * My own lists always do; a list someone shared with me per its mode. The shared list's own page shows everything.
 */
export function inMyViews(t: Pick<Task, "listId" | "assigneeId">, s: MyScope): boolean {
  const mode = s.foreign.get(t.listId);
  return mode === undefined || mode === "all" || (mode === "assigned" && s.me !== null && t.assigneeId === s.me);
}
