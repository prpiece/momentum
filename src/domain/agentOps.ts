/*
 * What an AI agent may ask the running app to do (ADR 0007, D264). Pure: the main window's
 * `lib/agentApi.ts` runs the parsed ops through the same store actions as the UI.
 * The localhost API is a system boundary, so every argument is validated here and unknown fields are refused.
 */
import { atLocalTime, durationMinutes, hhmm, isLocalDate, moveToDate, scheduleDate, timed } from "./dates";
import { describeRule, isValidRule } from "./recurrence";
import { cleanReason } from "./changeHistory";
import { ACCENT_PRESETS } from "./color";
import { nameKey } from "./fuzzy";
import { isBuild, type HabitFrequency, type HabitGoal } from "./habits";
import type { FocusMode } from "./focus";
import { PRIORITY_LABEL, type CalendarEvent, type LocalDate, type Priority, type Reminder, type Schedule, type Tag, type Task, type TaskList } from "./types";

export class AgentError extends Error {}

/** A task as an agent sees it: plain words and ids, no internal fields. */
export type AgentTask = {
  id: string;
  title: string;
  notes: string;
  list: string;
  status: Task["status"];
  priority: "none" | "low" | "medium" | "high";
  /** `YYYY-MM-DD`, `someday`, or null. */
  planned: string | null;
  /** `HH:mm` when the task has a time block. */
  start: string | null;
  deadline: string | null;
  durationMin: number | null;
  tags: string[];
  subtasks: number;
  parentId: string | null;
  /** "Every week", "Daily"...: a repeating task shows its current occurrence, so deleting it needs a scope. */
  repeats: string | null;
  /** True for a repeating series (shown as its current occurrence) and for an occurrence detached from one. */
  isOccurrence: boolean;
  /** The id of the series this belongs to: its own id for the series, the parent series for a detached occurrence. */
  seriesId: string | null;
  /** Handle of the member responsible for it (shared lists only); null when nobody is, or the handle isn't known. */
  assignee: string | null;
  /** The task's list is archived: it is left out of list_tasks and search_tasks unless includeArchived is set. */
  archived: boolean;
};

export function agentTask(t: Task, schedule: Schedule, ctx: { lists: Record<string, TaskList>; tags: Record<string, Tag>; subtasks: number; assignee?: string | null }): AgentTask {
  return {
    id: t.id,
    title: t.title,
    notes: t.description,
    list: ctx.lists[t.listId]?.name ?? "Inbox",
    status: t.status,
    priority: PRIORITY_LABEL[t.priority].toLowerCase() as AgentTask["priority"],
    planned: schedule.kind === "someday" ? "someday" : scheduleDate(schedule),
    start: schedule.kind === "timed" ? hhmm(new Date(schedule.start)) : null,
    deadline: t.deadline,
    durationMin: schedule.kind === "timed" ? durationMinutes(schedule) : t.durationMin,
    tags: t.tags.flatMap((id) => ctx.tags[id]?.name ?? []),
    subtasks: ctx.subtasks,
    parentId: t.parentId,
    repeats: t.recurrence ? describeRule(t.recurrence.rule) : null,
    isOccurrence: !!t.recurrence || !!t.recurrenceParentId,
    seriesId: t.recurrence ? t.id : t.recurrenceParentId,
    assignee: ctx.assignee ?? null,
    archived: ctx.lists[t.listId]?.archived ?? false,
  };
}

export type Planned = { kind: "none" } | { kind: "someday" } | { kind: "day"; date: LocalDate };
/** Which occurrences an update to a recurring task changes. */
export type SeriesScope = "this" | "following" | "all";
export type TaskPatch = {
  title?: string;
  description?: string;
  priority?: Priority;
  list?: string;
  planned?: Planned;
  deadline?: LocalDate | null;
  durationMin?: number | null;
  tags?: string[];
  /** `HH:mm`: makes the task a time block on its planned day (today when it has none). */
  time?: string;
  pinned?: boolean;
  /** An RRULE body (`FREQ=WEEKLY;BYDAY=MO`), checked with `isValidRule`; null stops repeating. Needs a planned day. */
  repeat?: string | null;
  /** Replaces the reminders. */
  reminders?: Reminder[];
  /** Replaces the checklist by item titles; an item whose title is kept stays ticked. */
  checklist?: string[];
  /** `me` or a member's handle (checked against the list's share by the caller); null clears it. */
  assignee?: string | null;
  /** Move under this task (id or prefix), or null for top level. Update only. */
  parentId?: string | null;
};
export type HabitCheckin = { habit: string; date: LocalDate | null; delta: number | null; value: number | null };
export type AgentRequest =
  | { op: "list"; view: string; limit: number; includeArchived: boolean }
  | { op: "search"; text: string; limit: number; status: "open" | "done" | "all"; includeArchived: boolean }
  | { op: "get"; id: string }
  | { op: "add"; text: string; list: string | null; parentId: string | null; fields: TaskPatch | null }
  | { op: "update"; id: string; patch: TaskPatch; scope: SeriesScope }
  | { op: "delete"; id: string; withSubtasks: boolean; scope: SeriesScope }
  | { op: "restore"; id: string }
  | { op: "trash"; limit: number }
  | { op: "complete"; id: string; scope: "this" | "all" }
  | { op: "reopen"; id: string }
  | { op: "checkin" } & HabitCheckin
  | { op: "events"; from: LocalDate | null; to: LocalDate | null; limit: number }
  | { op: "plan"; from: LocalDate | null; to: LocalDate | null; limit: number }
  | { op: "habits" | "focus" | "doesntFit" }
  /** The ops the calling agent may use (D370), so the MCP server can list only those tools. */
  | { op: "tools" }
  | { op: "lists" | "tags" }
  | ManageRequest;

/** Lists, folders, tags, habits, events, focus and the plan: the app's other things an agent may manage. Names or ids name them. */
export type HabitFields = { color?: string; goal?: HabitGoal; frequency?: HabitFrequency };
export type EventFields = { title?: string; notes?: string; date?: LocalDate; time?: string | null; durationMin?: number; days?: number; color?: string | null; repeat?: string | null };
export type ManageRequest =
  | { op: "createList"; name: string; color: string | null; folder: string | null }
  | { op: "updateList"; list: string; name?: string; color?: string | null; folder?: string | null; archived?: boolean }
  | { op: "deleteList"; list: string }
  | { op: "createFolder"; name: string; parent: string | null }
  | { op: "renameFolder"; folder: string; name: string }
  | { op: "deleteFolder"; folder: string }
  | { op: "updateTag"; tag: string; name?: string; color?: string | null }
  | { op: "deleteTag"; tag: string }
  | { op: "createHabit"; name: string; fields: HabitFields }
  | { op: "updateHabit"; habit: string; name?: string; archived?: boolean; fields: HabitFields }
  | { op: "createEvent"; fields: EventFields & { title: string; date: LocalDate } }
  | { op: "updateEvent"; id: string; fields: EventFields }
  | { op: "deleteEvent"; id: string }
  | { op: "startFocus"; task: string | null; mode: FocusMode }
  | { op: "stopFocus" | "autoPlan" };

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const MAX_TITLE = 500;
const MAX_TEXT = 1000;
const MAX_NOTES = 50000;
const PRIORITY_WORDS: Record<string, Priority> = { none: 0, low: 1, medium: 2, med: 2, high: 3 };

type Args = Record<string, unknown>;

/** Control characters become spaces: a title is one line. */
const oneLine = (v: string) => v.replace(/[\u0000-\u001f\u007f]+/g, " ");
function capped(v: string, max: number, what: string) {
  if (v.length > max) throw new AgentError(`${what} is too long (${v.length} characters; the limit is ${max}).`);
  return v;
}

function only(args: Args, allowed: string[]) {
  const extra = Object.keys(args).filter((k) => !allowed.includes(k));
  if (extra.length) throw new AgentError(`Unknown field${extra.length > 1 ? "s" : ""}: ${extra.join(", ")}. Allowed: ${allowed.join(", ") || "none"}.`);
}

function str(args: Args, k: string, required: true): string;
function str(args: Args, k: string, required?: false): string | null;
function str(args: Args, k: string, required = false): string | null {
  const v = args[k];
  if (v === undefined || v === null) {
    if (required) throw new AgentError(`${k} is required.`);
    return null;
  }
  if (typeof v !== "string" || (required && !v.trim())) throw new AgentError(`${k} must be a${required ? " non-empty" : ""} string.`);
  return v;
}

/** Ids are lowercase UUIDs; agents sometimes shout them. */
const idOf = (args: Args) => str(args, "id", true).trim().toLowerCase();

function limitOf(args: Args): number {
  const v = args.limit;
  if (v === undefined || v === null) return DEFAULT_LIMIT;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1) throw new AgentError("limit must be a positive integer.");
  return Math.min(v, MAX_LIMIT);
}

function scopeOf(args: Args): SeriesScope {
  const scope = args.scope ?? "this";
  if (scope !== "this" && scope !== "following" && scope !== "all") throw new AgentError('scope must be "this", "following" or "all".');
  return scope;
}

function statusOf(args: Args): "open" | "done" | "all" {
  const v = args.status ?? "all";
  if (v !== "open" && v !== "done" && v !== "all") throw new AgentError('status must be "open", "done" or "all".');
  return v;
}

function flag(args: Args, k: string): boolean {
  const v = args[k] ?? false;
  if (typeof v !== "boolean") throw new AgentError(`${k} must be true or false.`);
  return v;
}

function dayOf(args: Args, k: string): LocalDate | null {
  const v = args[k];
  if (v === undefined || v === null || v === "") return null;
  if (!isLocalDate(v)) throw new AgentError(`${k} must be YYYY-MM-DD.`);
  return v;
}

function planned(v: unknown): Planned {
  if (v === "none" || v === null || v === "") return { kind: "none" };
  if (v === "someday") return { kind: "someday" };
  if (isLocalDate(v)) return { kind: "day", date: v };
  throw new AgentError('date must be YYYY-MM-DD, "someday" or "none".');
}

const MAX_CHECKLIST = 100;
const MAX_REMINDERS = 10;

/** `[{minutes: 10}]` (before a timed task starts) and `[{daysBefore: 1, time: "09:00"}]` (a day task, at a time N days before). */
function remindersOf(v: unknown): Reminder[] {
  const bad = () => new AgentError('reminders must be a list of {minutes} (before a time block) or {daysBefore, time: "HH:mm"} (before a day task), at most 10; [] clears them.');
  if (!Array.isArray(v) || v.length > MAX_REMINDERS) throw bad();
  return v.map((r): Reminder => {
    if (typeof r !== "object" || r === null || Array.isArray(r)) throw bad();
    const o = r as Args;
    const whole = (x: unknown, max: number) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= max;
    if (Object.keys(o).length === 1 && whole(o.minutes, 60 * 24 * 30)) return { kind: "before", minutes: o.minutes as number };
    if (Object.keys(o).length === 2 && whole(o.daysBefore, 365) && typeof o.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(o.time)) return { kind: "dayOf", daysBefore: o.daysBefore as number, time: o.time };
    throw bad();
  });
}

/** Validates an update's fields. Anything outside the allow-list is refused rather than ignored. */
export function parsePatch(args: Args): TaskPatch {
  only(args, ["id", "scope", "title", "description", "priority", "list", "date", "time", "deadline", "durationMin", "tags", "pinned", "repeat", "reminders", "checklist", "parentId", "assignee"]);
  const p = patchFields(args);
  if ("parentId" in args) {
    const v = args.parentId;
    if (v === null || v === "" || v === "none") p.parentId = null;
    else if (typeof v === "string") p.parentId = v.trim().toLowerCase();
    else throw new AgentError('parentId must be a task id or "none".');
  }
  if (Object.keys(p).length === 0) throw new AgentError("Nothing to update: give at least one field.");
  return p;
}

/** The task fields shared by add and update. */
function patchFields(args: Args): TaskPatch {
  const p: TaskPatch = {};
  if ("time" in args) {
    const v = args.time;
    if (typeof v !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new AgentError("time must be HH:mm (24-hour).");
    p.time = v;
  }
  if ("pinned" in args) p.pinned = flag(args, "pinned");
  if ("repeat" in args) {
    const v = args.repeat;
    if (v === null || v === "" || v === "none") p.repeat = null;
    else if (typeof v === "string" && isValidRule(v.trim().replace(/^RRULE:/i, ""))) p.repeat = v.trim().replace(/^RRULE:/i, "");
    else throw new AgentError('repeat must be an RRULE such as "FREQ=WEEKLY;BYDAY=MO,WE" (daily or slower), or "none".');
  }
  if ("reminders" in args) p.reminders = remindersOf(args.reminders);
  if ("checklist" in args) {
    const v = args.checklist;
    if (!Array.isArray(v) || v.length > MAX_CHECKLIST || v.some((x) => typeof x !== "string" || !oneLine(x).trim())) throw new AgentError(`checklist must be a list of at most ${MAX_CHECKLIST} non-empty item titles.`);
    p.checklist = v.map((x: string) => capped(oneLine(x).trim(), MAX_TITLE, "checklist item"));
  }
  if ("assignee" in args) {
    const v = args.assignee;
    if (v === null || v === "" || (typeof v === "string" && /^(none|unassigned)$/i.test(v.trim()))) p.assignee = null;
    else if (typeof v === "string" && v.trim().length <= 64) p.assignee = v.trim();
    else throw new AgentError('assignee must be "me", a member\'s handle, or "none".');
  }
  if ("title" in args) p.title = capped(oneLine(str(args, "title", true)).trim(), MAX_TITLE, "title");
  if ("description" in args) p.description = capped(str(args, "description") ?? "", MAX_NOTES, "description");
  if ("priority" in args) {
    const v = args.priority;
    const n = typeof v === "string" ? (/^\d$/.test(v) ? Number(v) : PRIORITY_WORDS[v.toLowerCase()]) : v;
    if (typeof n !== "number" || !(n in PRIORITY_LABEL)) throw new AgentError("priority must be none, low, medium or high.");
    p.priority = n as Priority;
  }
  if ("list" in args) p.list = str(args, "list", true).trim();
  if ("date" in args) p.planned = planned(args.date);
  if (p.planned && p.planned.kind !== "day" && p.time) throw new AgentError('time needs a day: use a YYYY-MM-DD date (or leave date out), not "none" or "someday".');
  if ("deadline" in args) {
    const v = args.deadline;
    if (v === null || v === "" || v === "none") p.deadline = null;
    else if (isLocalDate(v)) p.deadline = v;
    else throw new AgentError('deadline must be YYYY-MM-DD or "none".');
  }
  if ("durationMin" in args) {
    const v = args.durationMin;
    if (v === null || v === 0 || v === "none") p.durationMin = null;
    else if (typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 24 * 60) p.durationMin = v;
    else throw new AgentError("durationMin must be whole minutes between 1 and 1440, or none.");
  }
  if ("tags" in args) {
    const v = args.tags;
    const names = Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x.trim().replace(/^#/, "") : "")) : [];
    if (!Array.isArray(v) || names.some((n) => !n || /[#\s\u0000-\u001f\u200b-\u200f\u2060\ufeff]/.test(n))) throw new AgentError("tags must be a list of single-word names.");
    // "work" and "Work" are one tag.
    p.tags = names.filter((n, i) => names.findIndex((m) => m.toLowerCase() === n.toLowerCase()) === i);
  }
  return p;
}

/** Ops that change tasks: they take an optional `reason` for the change log (D371), shown as the agent's own words. */
const REASON_OPS: ReadonlySet<unknown> = new Set(["add", "update", "delete", "restore", "complete", "reopen", "deleteList", "deleteTag"]);

/** The agent's short reason for a write, or null. */
export function reasonOf(op: unknown, raw: unknown): string | null {
  if (!REASON_OPS.has(op) || typeof raw !== "object" || raw === null || !("reason" in raw)) return null;
  if (raw.reason !== null && raw.reason !== undefined && typeof raw.reason !== "string") throw new AgentError("reason must be text.");
  return cleanReason(raw.reason);
}

export function parseRequest(op: unknown, raw: unknown): AgentRequest {
  if (raw !== undefined && raw !== null && (typeof raw !== "object" || Array.isArray(raw))) throw new AgentError("args must be an object.");
  const all = (raw ?? {}) as Args;
  const { reason: _reason, ...rest } = all;
  const args = REASON_OPS.has(op) ? rest : all;
  switch (op) {
    case "list":
      only(args, ["view", "limit", "includeArchived"]);
      return { op, view: str(args, "view")?.trim() || "today", limit: limitOf(args), includeArchived: flag(args, "includeArchived") };
    case "search":
      only(args, ["text", "limit", "status", "includeArchived"]);
      return { op, text: str(args, "text", true).trim(), limit: limitOf(args), status: statusOf(args), includeArchived: flag(args, "includeArchived") };
    case "get":
    case "reopen":
      only(args, ["id"]);
      return { op, id: idOf(args) };
    case "complete": {
      only(args, ["id", "scope"]);
      // "following" is the same as "all": a series ends from here on.
      const scope = args.scope ?? "this";
      if (scope !== "this" && scope !== "all" && scope !== "following") throw new AgentError('scope must be "this" or "all".');
      return { op, id: idOf(args), scope: scope === "this" ? "this" : "all" };
    }
    case "add": {
      only(args, ["text", "list", "parentId", "date", "time", "deadline", "durationMin", "priority", "tags", "assignee"]);
      const list = str(args, "list")?.trim() || null;
      const parentId = str(args, "parentId")?.trim().toLowerCase() || null;
      if (list && parentId) throw new AgentError("Give list or parentId, not both: a subtask is in its parent's list.");
      // Structured fields win over what the parser picks out of the text, so an agent need not rely on the grammar.
      const fields = patchFields(args);
      delete fields.list; // add has its own list handling
      return { op, text: capped(oneLine(str(args, "text", true)).trim(), MAX_TEXT, "text"), list, parentId, fields: Object.keys(fields).length ? fields : null };
    }
    case "update": {
      const scope = scopeOf(args);
      return { op, id: idOf(args), patch: parsePatch(args), scope };
    }
    case "delete": {
      only(args, ["id", "withSubtasks", "scope"]);
      const w = args.withSubtasks ?? false;
      if (typeof w !== "boolean") throw new AgentError("withSubtasks must be true or false.");
      return { op, id: idOf(args), withSubtasks: w, scope: scopeOf(args) };
    }
    case "restore":
      only(args, ["id"]);
      return { op, id: idOf(args) };
    case "trash":
      only(args, ["limit"]);
      return { op, limit: limitOf(args) };
    case "checkin": {
      only(args, ["habit", "date", "delta", "value"]);
      const int = (k: string) => {
        const v = args[k];
        if (v === undefined || v === null) return null;
        if (typeof v !== "number" || !Number.isInteger(v) || Math.abs(v) > 100000) throw new AgentError(`${k} must be a whole number.`);
        return v;
      };
      const [delta, value] = [int("delta"), int("value")];
      if (delta !== null && value !== null) throw new AgentError("Give delta or value, not both.");
      if (value !== null && value < 0) throw new AgentError("value can't be negative.");
      return { op, habit: str(args, "habit", true).trim(), date: dayOf(args, "date"), delta, value };
    }
    case "events":
    case "plan": {
      only(args, ["from", "to", "limit"]);
      const [from, to] = [dayOf(args, "from"), dayOf(args, "to")];
      if (from && to && to < from) throw new AgentError("to is before from.");
      return { op, from, to, limit: limitOf(args) };
    }
    case "habits":
    case "focus":
    case "doesntFit":
    case "tools":
    case "lists":
    case "tags":
      only(args, []);
      return { op };
    default:
      return parseManage(op, args);
  }
}

// ---------- managing lists, folders, tags, habits, events, focus and the plan ----------

const PRESETS: Record<string, string> = Object.fromEntries(ACCENT_PRESETS.map((p) => [p.name.toLowerCase(), p.hex]));
const MAX_NAME = 100;
const isObj = (v: unknown): v is Args => typeof v === "object" && v !== null && !Array.isArray(v);

/** `color` as a preset name (indigo, ocean, ...): its hex, null for "none", undefined when absent. */
function colorOf(args: Args): string | null | undefined {
  if (!("color" in args)) return undefined;
  const v = args.color;
  if (v === null || v === "" || v === "none") return null;
  const key = typeof v === "string" ? v.trim().toLowerCase() : "";
  const hex = key && Object.prototype.hasOwnProperty.call(PRESETS, key) ? PRESETS[key] : undefined;
  if (!hex) throw new AgentError(`color must be one of ${Object.keys(PRESETS).join(", ")}, or none.`);
  return hex;
}

function nameOf(args: Args, k: string): string {
  const v = capped(oneLine(str(args, k, true)).trim(), MAX_NAME, k);
  if (!v) throw new AgentError(`${k} can't be empty.`);
  return v;
}
const refOf = (args: Args, k: string) => str(args, k, true).trim();
/** A reference that may be absent, or "none" for no value (a list's folder). */
const optRef = (args: Args, k: string): string | null | undefined => (!(k in args) ? undefined : args[k] === null || args[k] === "" || args[k] === "none" ? null : refOf(args, k));
const keyed = (items: Args, allowed: string[], what: string) => {
  const extra = Object.keys(items).filter((k) => !allowed.includes(k));
  if (extra.length) throw new AgentError(`${what} has unknown field${extra.length > 1 ? "s" : ""}: ${extra.join(", ")}.`);
};

/** The one item `ref` names: an id, an id prefix (4+ characters) or a name (case, accents and spaces ignored). */
export function resolveOne<T extends { id: string }>(items: readonly T[], ref: string, what: string, name: (t: T) => string): T {
  const want = ref.trim();
  const exact = items.filter((i) => i.id === want.toLowerCase() || nameKey(name(i)) === nameKey(want));
  const hits = exact.length ? exact : want.length >= 4 ? items.filter((i) => i.id.startsWith(want.toLowerCase())) : [];
  if (hits.length === 1) return hits[0];
  throw new AgentError(hits.length ? `Several ${what}s match “${ref}”; use the id.` : `No ${what} “${ref}”. ${what[0].toUpperCase()}${what.slice(1)}s: ${items.map(name).join(", ") || "none"}.`);
}

export function goalOf(v: unknown): HabitGoal {
  const bad = () => new AgentError('goal must be {kind:"once"}, {kind:"quit"}, {kind:"count"|"amount", target, unit?, period?:"day"|"week"} or {kind:"limit", cap, unit?}.');
  if (!isObj(v)) throw bad();
  const unit = v.unit === undefined ? "" : typeof v.unit === "string" ? oneLine(v.unit).trim().slice(0, 20) : null;
  const num = (x: unknown, min: number) => (typeof x === "number" && Number.isFinite(x) && x >= min && x <= 1e6 ? x : null);
  switch (v.kind) {
    case "once": case "quit": keyed(v, ["kind"], "goal"); return { kind: v.kind };
    case "count": case "amount": {
      keyed(v, ["kind", "target", "unit", "period"], "goal");
      const target = num(v.target, 0.000001);
      const period = v.period ?? "day";
      if (target === null || unit === null || (period !== "day" && period !== "week")) throw bad();
      return { kind: v.kind, target, unit, period };
    }
    case "limit": {
      keyed(v, ["kind", "cap", "unit"], "goal");
      const cap = num(v.cap, 0);
      if (cap === null || unit === null) throw bad();
      return { kind: "limit", cap, unit };
    }
    default: throw bad();
  }
}

export function frequencyOf(v: unknown): HabitFrequency {
  const bad = () => new AgentError('frequency must be {kind:"daily"}, {kind:"weekdays", days:[0-6, 0 is Sunday]} or {kind:"perWeek", count:1-7}.');
  if (!isObj(v)) throw bad();
  if (v.kind === "daily") return keyed(v, ["kind"], "frequency"), { kind: "daily" };
  if (v.kind === "weekdays") {
    keyed(v, ["kind", "days"], "frequency");
    if (!Array.isArray(v.days) || !v.days.length || v.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw bad();
    return { kind: "weekdays", days: [...new Set(v.days as number[])].sort() };
  }
  if (v.kind === "perWeek") {
    keyed(v, ["kind", "count"], "frequency");
    if (typeof v.count !== "number" || !Number.isInteger(v.count) || v.count < 1 || v.count > 7) throw bad();
    return { kind: "perWeek", count: v.count };
  }
  throw bad();
}

/** "x per week" needs a target to reach, so quit and limit habits are daily or on set days (the row parser would turn it into daily). */
export function checkHabit(goal: HabitGoal, frequency: HabitFrequency) {
  if (frequency.kind === "perWeek" && !isBuild({ goal })) throw new AgentError("A quit or limit habit can't be perWeek: use daily or weekdays.");
}

function habitFields(args: Args): HabitFields {
  const f: HabitFields = {};
  const c = colorOf(args);
  if (c === null) throw new AgentError("A habit needs a color: pick one of the presets.");
  if (c !== undefined) f.color = c;
  if ("goal" in args) f.goal = goalOf(args.goal);
  if ("frequency" in args) f.frequency = frequencyOf(args.frequency);
  return f;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
function eventFields(args: Args): EventFields {
  const f: EventFields = {};
  if ("title" in args) f.title = capped(oneLine(str(args, "title", true)).trim(), MAX_TITLE, "title");
  if ("notes" in args) f.notes = capped(str(args, "notes") ?? "", MAX_NOTES, "notes");
  if ("date" in args) {
    if (!isLocalDate(args.date)) throw new AgentError("date must be YYYY-MM-DD.");
    f.date = args.date;
  }
  if ("time" in args) {
    const v = args.time;
    if (v === null || v === "" || v === "none") f.time = null;
    else if (typeof v === "string" && HHMM.test(v)) f.time = v;
    else throw new AgentError('time must be HH:mm (24-hour), or "none" for an all-day event.');
  }
  for (const [k, max] of [["durationMin", 1440], ["days", 366]] as const) {
    if (!(k in args)) continue;
    const v = args[k];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > max) throw new AgentError(`${k} must be a whole number between 1 and ${max}.`);
    f[k] = v;
  }
  const c = colorOf(args);
  if (c !== undefined) f.color = c;
  if ("repeat" in args) {
    const v = args.repeat;
    if (v === null || v === "" || v === "none") f.repeat = null;
    else if (typeof v === "string" && isValidRule(v.trim().replace(/^RRULE:/i, ""))) f.repeat = v.trim().replace(/^RRULE:/i, "");
    else throw new AgentError('repeat must be an RRULE such as "FREQ=WEEKLY;BYDAY=MO", or "none".');
  }
  return f;
}

/** The event's fields after `f` (a new event when `cur` is null). A time block keeps its time and length unless told otherwise. */
export function eventPatch(cur: CalendarEvent | null, f: EventFields): Partial<CalendarEvent> {
  const patch: Partial<CalendarEvent> = {};
  if (f.title !== undefined) patch.title = f.title;
  if (f.notes !== undefined) patch.notes = f.notes;
  if (f.color !== undefined) patch.color = f.color;
  if (f.repeat !== undefined) patch.recurrence = f.repeat === null ? null : { rule: f.repeat, exdates: [], tz: null };
  if (["date", "time", "durationMin", "days"].some((k) => k in f)) {
    const s = cur?.schedule;
    const date = f.date ?? (s ? scheduleDate(s) : null);
    if (!date) throw new AgentError("date is required.");
    const time = f.time !== undefined ? f.time : s?.kind === "timed" ? hhmm(new Date(s.start)) : null;
    if (time) {
      if (f.days !== undefined && f.days > 1) throw new AgentError("days is for all-day events; a time block has a start time and durationMin.");
      patch.schedule = timed(atLocalTime(date, time), f.durationMin ?? (s?.kind === "timed" ? durationMinutes(s) : null) ?? 60);
      patch.spanDays = 1;
      patch.countdown = null;
    } else {
      if (f.durationMin !== undefined) throw new AgentError("durationMin needs a time; give time too.");
      patch.schedule = { kind: "day", date };
      patch.spanDays = f.days ?? cur?.spanDays ?? 1;
    }
  }
  return patch;
}

/** An event as an agent sees it. */
export function agentEvent(e: CalendarEvent) {
  const s = e.schedule;
  return {
    id: e.id, title: e.title, notes: e.notes, date: scheduleDate(s), days: e.spanDays, allDay: s.kind !== "timed",
    start: s.kind === "timed" ? hhmm(new Date(s.start)) : null, end: s.kind === "timed" ? hhmm(new Date(s.end)) : null,
    repeats: e.recurrence ? describeRule(e.recurrence.rule) : null, color: e.color,
  };
}

function parseManage(op: unknown, args: Args): AgentRequest {
  const one = (allowed: string[]) => only(args, allowed);
  switch (op) {
    case "createList": {
      one(["name", "color", "folder"]);
      return { op, name: nameOf(args, "name"), color: colorOf(args) ?? null, folder: optRef(args, "folder") ?? null };
    }
    case "updateList": {
      one(["list", "name", "color", "folder", "archived"]);
      const r: Extract<ManageRequest, { op: "updateList" }> = { op, list: refOf(args, "list") };
      if ("name" in args) r.name = nameOf(args, "name");
      if ("color" in args) r.color = colorOf(args);
      if ("folder" in args) r.folder = optRef(args, "folder");
      if ("archived" in args) r.archived = flag(args, "archived");
      if (Object.keys(r).length === 2) throw new AgentError("Nothing to update: give name, color, folder or archived.");
      return r;
    }
    case "deleteList": one(["list"]); return { op, list: refOf(args, "list") };
    case "createFolder": one(["name", "parent"]); return { op, name: nameOf(args, "name"), parent: optRef(args, "parent") ?? null };
    case "renameFolder": one(["folder", "name"]); return { op, folder: refOf(args, "folder"), name: nameOf(args, "name") };
    case "deleteFolder": one(["folder"]); return { op, folder: refOf(args, "folder") };
    case "updateTag": {
      one(["tag", "name", "color"]);
      const r: Extract<ManageRequest, { op: "updateTag" }> = { op, tag: refOf(args, "tag").replace(/^#/, "") };
      if ("name" in args) {
        const n = refOf(args, "name").replace(/^#/, "");
        if (!n || /[#\s\u0000-\u001f\u200b-\u200f\u2060\ufeff]/.test(n) || n.length > 50) throw new AgentError("name must be a single word.");
        r.name = n;
      }
      if ("color" in args) r.color = colorOf(args);
      if (Object.keys(r).length === 2) throw new AgentError("Nothing to update: give name or color.");
      return r;
    }
    case "deleteTag": one(["tag"]); return { op, tag: refOf(args, "tag").replace(/^#/, "") };
    case "createHabit": {
      one(["name", "color", "goal", "frequency"]);
      const fields = habitFields(args);
      checkHabit(fields.goal ?? { kind: "once" }, fields.frequency ?? { kind: "daily" });
      return { op, name: nameOf(args, "name"), fields };
    }
    case "updateHabit": {
      one(["habit", "name", "color", "goal", "frequency", "archived"]);
      const r: Extract<ManageRequest, { op: "updateHabit" }> = { op, habit: refOf(args, "habit"), fields: habitFields(args) };
      if ("name" in args) r.name = nameOf(args, "name");
      if ("archived" in args) r.archived = flag(args, "archived");
      if (Object.keys(r).length === 3 && !Object.keys(r.fields).length) throw new AgentError("Nothing to update: give name, color, goal, frequency or archived.");
      return r;
    }
    case "createEvent": {
      one(["title", "notes", "date", "time", "durationMin", "days", "color", "repeat"]);
      const fields = eventFields(args);
      if (!fields.title || !fields.date) throw new AgentError("title and date are required.");
      eventPatch(null, fields); // refuses a bad combination now
      return { op, fields: { ...fields, title: fields.title, date: fields.date } };
    }
    case "updateEvent": {
      one(["id", "title", "notes", "date", "time", "durationMin", "days", "color", "repeat"]);
      const { id: _id, ...rest } = args;
      const fields = eventFields(rest);
      if (!Object.keys(fields).length) throw new AgentError("Nothing to update: give at least one field.");
      return { op, id: idOf(args), fields };
    }
    case "deleteEvent": one(["id"]); return { op, id: idOf(args) };
    case "startFocus": {
      one(["task", "mode"]);
      const mode = args.mode ?? "pomodoro";
      if (mode !== "pomodoro" && mode !== "stopwatch") throw new AgentError('mode must be "pomodoro" or "stopwatch".');
      return { op, task: str(args, "task")?.trim().toLowerCase() || null, mode };
    }
    case "stopFocus": case "autoPlan": one([]); return { op };
    default:
      throw new AgentError(`Unknown operation: ${String(op)}.`);
  }
}

/** The schedule after a planned-date change: a time block keeps its time and length; an undated task gets a day, never a time. */
export function applyPlanned(current: Schedule, p: Planned): Schedule {
  if (p.kind !== "day") return p;
  return current.kind === "none" || current.kind === "someday" ? p : moveToDate(current, p.date);
}
