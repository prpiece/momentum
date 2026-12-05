/*
 * Row <-> domain mapping. This is the DB trust boundary: rows are validated field by field,
 * bad JSON or values degrade to safe defaults, and a row that can't be a Task is dropped.
 * Pure (no Tauri imports) so it is unit-tested.
 */
import type { PlanBlockRecord } from "../domain/autoPlan";
import { isInstant, isLocalDate, isZone } from "../domain/dates";
import { isValidRule } from "../domain/recurrence";
import { cleanReason, parseChanges, parseSource } from "../domain/changeHistory";
import { isRecord, oneOf } from "../domain/settings";
import { parseStudy } from "../domain/study";
import { parseWaiting } from "../domain/waiting";
import {
  CAL_PROVIDERS,
  COUNTDOWN_MODES,
  LIST_LAYOUTS,
  ACTIVITY_KINDS,
  PRIORITIES,
  TASK_STATUSES,
  type Activity,
  type CalendarEvent,
  type ChecklistItem,
  type Folder,
  type Reminder,
  type Schedule,
  type Section,
  type Tag,
  type Task,
  type TaskList,
} from "../domain/types";

export type Row = Record<string, unknown>;

const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);
const zoneOrNull = (v: unknown) => (typeof v === "string" && isZone(v) ? v : null);
const optStr = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const bool = (v: unknown) => v === 1 || v === true;

function json(v: unknown): unknown {
  if (typeof v !== "string") return undefined;
  try {
    return JSON.parse(v);
  } catch {
    return undefined;
  }
}
const arr = (v: unknown): unknown[] => {
  const parsed = json(v);
  return Array.isArray(parsed) ? parsed : [];
};

function parseReminder(v: unknown): Reminder | null {
  if (!isRecord(v)) return null;
  if (v.kind === "before" && typeof v.minutes === "number" && v.minutes >= 0) return { kind: "before", minutes: v.minutes };
  if (v.kind === "dayOf" && typeof v.daysBefore === "number" && typeof v.time === "string" && /^\d{2}:\d{2}$/.test(v.time))
    return { kind: "dayOf", daysBefore: v.daysBefore, time: v.time };
  return null;
}

function parseChecklistItem(v: unknown): ChecklistItem | null {
  if (!isRecord(v) || typeof v.id !== "string" || typeof v.title !== "string") return null;
  return { id: v.id, title: v.title, done: v.done === true };
}

export function scheduleFromRow(r: Row): Schedule {
  if (isInstant(r.start_at) && isInstant(r.end_at)) return { kind: "timed", start: r.start_at, end: r.end_at };
  if (isLocalDate(r.due_date)) return { kind: "day", date: r.due_date };
  return bool(r.someday) ? { kind: "someday" } : { kind: "none" };
}

/** Whole minutes, 1 to 24 h; anything else is no duration. */
export const parseDuration = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 1 && v <= 1440 ? Math.round(v) : null;

export function parseTask(r: Row): Task | null {
  if (typeof r.id !== "string" || typeof r.list_id !== "string") return null;
  const schedule = scheduleFromRow(r);
  const rule = optStr(r.rrule);
  const now = new Date().toISOString();
  return {
    id: r.id,
    title: str(r.title),
    description: str(r.description),
    listId: r.list_id,
    parentId: optStr(r.parent_id),
    sectionId: optStr(r.section_id),
    status: oneOf(TASK_STATUSES, r.status) ? r.status : "open",
    priority: oneOf(PRIORITIES, r.priority) ? r.priority : 0,
    schedule,
    deadline: isLocalDate(r.deadline) ? r.deadline : null,
    durationMin: parseDuration(r.duration_min),
    // A task can't wait on itself (loops through other tasks are refused when a wait is set).
    waiting: ((w) => (w?.kind === "task" && w.taskId === r.id ? null : w))(parseWaiting(json(r.waiting))),
    assigneeId: optStr(r.assignee_id),
    actualMin: parseDuration(r.actual_min),
    study: parseStudy(r.study),
    generatedFrom: optStr(r.generated_from),
    recurrence:
      rule && (schedule.kind === "day" || schedule.kind === "timed") && isValidRule(rule)
        ? { rule, exdates: arr(r.exdates).filter((x): x is string => typeof x === "string"), tz: zoneOrNull(r.rrule_tz) }
        : null,
    recurrenceParentId: optStr(r.recurrence_parent_id),
    tags: arr(r.tags).filter((x): x is string => typeof x === "string"),
    checklist: arr(r.checklist)
      .map(parseChecklistItem)
      .filter((x): x is ChecklistItem => x !== null),
    reminders: arr(r.reminders)
      .map(parseReminder)
      .filter((x): x is Reminder => x !== null),
    sortOrder: num(r.sort_order),
    pinned: bool(r.pinned),
    createdAt: isInstant(r.created_at) ? r.created_at : now,
    updatedAt: isInstant(r.updated_at) ? r.updated_at : now,
    completedAt: isInstant(r.completed_at) ? r.completed_at : null,
    deletedAt: isInstant(r.deleted_at) ? r.deleted_at : null,
  };
}

export function taskToRow(t: Task): Row {
  const s = t.schedule;
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    list_id: t.listId,
    parent_id: t.parentId,
    section_id: t.sectionId,
    status: t.status,
    priority: t.priority,
    due_date: s.kind === "day" ? s.date : null,
    start_at: s.kind === "timed" ? s.start : null,
    end_at: s.kind === "timed" ? s.end : null,
    someday: s.kind === "someday" ? 1 : 0,
    deadline: t.deadline,
    duration_min: t.durationMin,
    waiting: t.waiting ? JSON.stringify(t.waiting) : null,
    assignee_id: t.assigneeId,
    actual_min: t.actualMin,
    study: t.study.kind === "none" ? null : JSON.stringify(t.study),
    generated_from: t.generatedFrom,
    rrule: t.recurrence?.rule ?? null,
    exdates: JSON.stringify(t.recurrence?.exdates ?? []),
    rrule_tz: t.recurrence?.tz ?? null,
    recurrence_parent_id: t.recurrenceParentId,
    tags: JSON.stringify(t.tags),
    checklist: JSON.stringify(t.checklist),
    reminders: JSON.stringify(t.reminders),
    sort_order: t.sortOrder,
    pinned: t.pinned ? 1 : 0,
    created_at: t.createdAt,
    updated_at: t.updatedAt,
    completed_at: t.completedAt,
    deleted_at: t.deletedAt,
  };
}

export function parseList(r: Row): TaskList | null {
  if (typeof r.id !== "string") return null;
  return {
    id: r.id,
    name: str(r.name, "Untitled"),
    color: optStr(r.color),
    icon: optStr(r.emoji),
    folderId: optStr(r.folder_id),
    pinned: bool(r.pinned),
    archived: bool(r.archived),
    tint: bool(r.tint),
    layout: oneOf(LIST_LAYOUTS, r.layout) ? r.layout : "list",
    sortOrder: num(r.sort_order),
  };
}

export const listToRow = (l: TaskList): Row => ({
  id: l.id,
  name: l.name,
  color: l.color,
  emoji: l.icon,
  folder_id: l.folderId,
  pinned: l.pinned ? 1 : 0,
  archived: l.archived ? 1 : 0,
  tint: l.tint ? 1 : 0,
  layout: l.layout,
  sort_order: l.sortOrder,
});

export const parseFolder = (r: Row): Folder | null =>
  typeof r.id === "string"
    ? { id: r.id, name: str(r.name, "Folder"), parentId: optStr(r.parent_id), sortOrder: num(r.sort_order), collapsed: bool(r.collapsed) }
    : null;
export const folderToRow = (f: Folder): Row => ({
  id: f.id,
  name: f.name,
  parent_id: f.parentId,
  sort_order: f.sortOrder,
  collapsed: f.collapsed ? 1 : 0,
});

export const parseSection = (r: Row): Section | null =>
  typeof r.id === "string" && typeof r.list_id === "string"
    ? { id: r.id, listId: r.list_id, name: str(r.name, "Section"), sortOrder: num(r.sort_order) }
    : null;
export const sectionToRow = (s: Section): Row => ({ id: s.id, list_id: s.listId, name: s.name, sort_order: s.sortOrder });

export const parseTag = (r: Row): Tag | null =>
  typeof r.id === "string" && typeof r.name === "string" ? { id: r.id, name: r.name, color: optStr(r.color) } : null;
export const tagToRow = (t: Tag): Row => ({ id: t.id, name: t.name, color: t.color });

/**
 * A change-log entry (D371). The new fields are checked one by one: an entry written by an older app, or one whose
 * source or changes don't parse, keeps its one-line text and has no `log` (read-only, no Undo).
 */
export function parseActivity(r: Row): Activity | null {
  if (!((typeof r.id === "string" || typeof r.id === "number") && typeof r.task_id === "string" && isInstant(r.at) && oneOf(ACTIVITY_KINDS, r.kind))) return null;
  const source = parseSource(r.source);
  const changes = parseChanges(r.changes);
  const batchId = optStr(r.batch_id);
  return {
    id: String(r.id),
    taskId: r.task_id,
    at: r.at,
    kind: r.kind,
    detail: str(r.detail),
    actorId: optStr(r.actor_id),
    log: source && changes && batchId ? { source, batchId, changes, reason: cleanReason(r.reason), undoneAt: isInstant(r.undone_at) ? r.undone_at : null } : null,
  };
}
/** `actor_id` is the server's to set, so it isn't written. */
export const activityToRow = (a: Activity): Row => ({
  id: a.id,
  task_id: a.taskId,
  at: a.at,
  kind: a.kind,
  detail: a.detail,
  source: a.log ? JSON.stringify(a.log.source) : null,
  batch_id: a.log?.batchId ?? null,
  changes: a.log ? JSON.stringify(a.log.changes) : null,
  reason: a.log?.reason ?? null,
  undone_at: a.log?.undoneAt ?? null,
});

export function parseEvent(r: Row): CalendarEvent | null {
  if (typeof r.id !== "string") return null;
  const schedule: Schedule =
    isInstant(r.start_at) && isInstant(r.end_at)
      ? { kind: "timed", start: r.start_at, end: r.end_at }
      : isLocalDate(r.start_date)
        ? { kind: "day", date: r.start_date }
        : { kind: "none" };
  if (schedule.kind === "none") return null;
  const rule = optStr(r.rrule);
  const now = new Date().toISOString();
  return {
    id: r.id,
    title: str(r.title),
    notes: str(r.notes),
    schedule,
    spanDays: Math.max(1, Math.round(num(r.span_days, 1))),
    color: optStr(r.color),
    recurrence: rule && isValidRule(rule) ? { rule, exdates: arr(r.exdates).filter((x): x is string => typeof x === "string"), tz: zoneOrNull(r.rrule_tz) } : null,
    recurrenceParentId: optStr(r.recurrence_parent_id),
    source: r.source === "ics" ? "ics" : "local",
    subscriptionId: r.source === "ics" ? optStr(r.subscription_id) : null,
    countdown: schedule.kind === "day" && oneOf(COUNTDOWN_MODES, r.countdown) ? r.countdown : null,
    pinned: bool(r.pinned),
    ...(oneOf(CAL_PROVIDERS, r.provider) && optStr(r.external_calendar_id)
      ? {
          link: {
            provider: r.provider,
            calendarId: str(r.external_calendar_id),
            externalId: optStr(r.external_id),
            etag: optStr(r.etag),
            syncedAt: isInstant(r.ext_synced_at) ? r.ext_synced_at : null,
          },
        }
      : {}),
    createdAt: isInstant(r.created_at) ? r.created_at : now,
    updatedAt: isInstant(r.updated_at) ? r.updated_at : now,
    deletedAt: isInstant(r.deleted_at) ? r.deleted_at : null,
  };
}

export function eventToRow(e: CalendarEvent): Row {
  const s = e.schedule;
  return {
    id: e.id,
    title: e.title,
    notes: e.notes,
    start_date: s.kind === "day" ? s.date : null,
    span_days: e.spanDays,
    start_at: s.kind === "timed" ? s.start : null,
    end_at: s.kind === "timed" ? s.end : null,
    color: e.color,
    rrule: e.recurrence?.rule ?? null,
    exdates: JSON.stringify(e.recurrence?.exdates ?? []),
    rrule_tz: e.recurrence?.tz ?? null,
    recurrence_parent_id: e.recurrenceParentId,
    source: e.source,
    subscription_id: e.subscriptionId,
    countdown: e.countdown,
    pinned: e.pinned ? 1 : 0,
    provider: e.link?.provider ?? null,
    external_calendar_id: e.link?.calendarId ?? null,
    external_id: e.link?.externalId ?? null,
    etag: e.link?.etag ?? null,
    ext_synced_at: e.link?.syncedAt ?? null,
    created_at: e.createdAt,
    updated_at: e.updatedAt,
    deleted_at: e.deletedAt,
  };
}

/** A plan block row (D369). Anything that can't be a block (bad times, chunk out of range) is dropped. */
export function parsePlanBlock(r: Row): PlanBlockRecord | null {
  const int = (v: unknown, min: number) => (typeof v === "number" && Number.isInteger(v) && v >= min ? v : null);
  const [chunk, chunks, revision] = [int(r.chunk, 1), int(r.chunks, 1), int(r.revision, 0)];
  if (typeof r.id !== "string" || typeof r.task_id !== "string" || !r.task_id || chunk === null || chunks === null || revision === null || chunk > chunks) return null;
  if (!isInstant(r.start_at) || !isInstant(r.end_at) || Date.parse(r.end_at) <= Date.parse(r.start_at)) return null;
  return { id: r.id, taskId: r.task_id, occurrenceKey: optStr(r.occurrence_key), chunk, chunks, start: r.start_at, end: r.end_at, revision };
}

export const planBlockToRow = (b: PlanBlockRecord): Row => ({
  id: b.id,
  task_id: b.taskId,
  occurrence_key: b.occurrenceKey,
  chunk: b.chunk,
  chunks: b.chunks,
  start_at: b.start,
  end_at: b.end,
  revision: b.revision,
});

export const parseAll = <T>(rows: Row[], parse: (r: Row) => T | null): T[] =>
  rows.map(parse).filter((x): x is T => x !== null);
