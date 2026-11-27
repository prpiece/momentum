/*
 * Assignees (assign-tasks spec, D366). A task in a shared list can name one member who is responsible for it.
 * Pure: takes the people a share lists and the account id it is given.
 */
import type { Role } from "./shareAccess";
import type { Task } from "./types";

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
