/*
 * Auto-plan (PLAN D368, D369): the stored plan blocks, plus the last replan's unplaced list and warnings.
 * Blocks are synced rows (table plan_blocks); unplaced and warnings are derived and live in memory only.
 * `replan` rebuilds on demand; `startAutoReplan` adds the automatic triggers (PLAN D376): on launch and after a
 * task's Duration, Deadline, status or Planned date changes, coalesced, at most 6 a day, and never within 2 hours.
 */
import { inMyViews } from "../domain/assignee";
import { currentScope } from "./members";
import { create } from "zustand";
import * as repo from "../db/repo";
import { AUTO_PLAN_DEFAULTS, asPlanBlocks, autoPlan, currentBlocks, planInputs, splitKey, toRecords, type Plan, type PlanBlockRecord, type PlanInput, type PlanWarning, type Unplaced } from "../domain/autoPlan";
import { movedKeys, movedText } from "../domain/planMoves";
import { blockMoves, type BlockMove } from "../domain/dayPlan";
import type { Instant } from "../domain/types";
import { AUTO_REPLAN_LIMIT, FREEZE_MIN, canAutoRebuild, countRebuild, planInputsChanged, type RebuildCount } from "../domain/replanLimit";
import { todayLocal } from "../domain/dates";
import { STUDY_GROUP } from "../domain/study";
import type { Task } from "../domain/types";
import { useData } from "./data";
import { plannerMinutes } from "../domain/learnDurations";
import { useFocus } from "./focus";
import { serially, type KeepEdited } from "./keepEdited";
import { useSettings } from "./settings";
import { pushUndo } from "./undo";

type State = { blocks: Record<string, PlanBlockRecord>; unplaced: Unplaced[]; warnings: PlanWarning[] };

export const usePlan = create<State>(() => ({ blocks: {}, unplaced: [], warnings: [] }));
const byId = (bs: PlanBlockRecord[]) => Object.fromEntries(bs.map((b) => [b.id, b]));

async function load(keep: KeepEdited) {
  const then = usePlan.getState().blocks;
  const loaded = byId(await repo.loadPlanBlocks());
  usePlan.setState({ blocks: keep(loaded, then, usePlan.getState().blocks) });
  if (useData.getState().ready) prune(useData.getState().tasks);
}
export const hydratePlan = serially(load);

/**
 * Rebuilds the plan from the store's tasks and events, keeping still-valid blocks of the current plan, and
 * writes it under a new revision. Off (null) unless auto-plan is on. Runs in the device zone (planInputs).
 */
/** The planner's input from the stores as they are now (what `replan` runs), for previews such as "Doesn't fit" choices. */
export function currentPlanInput(now = new Date().toISOString(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone): PlanInput {
  const { autoPlan: prefs, calendar, learn, study } = useSettings.getState().settings;
  const { on: _on, ...rest } = prefs;
  const settings = { ...rest, horizonDays: AUTO_PLAN_DEFAULTS.horizonDays };
  const { tasks, events } = useData.getState();
  // Only what reaches my own views gets planned or blocks my time (D411).
  const scope = currentScope();
  const previous = currentBlocks(Object.values(usePlan.getState().blocks));
  const sources = planInputs({ tasks: Object.values(tasks).filter((t) => inMyViews(t, scope)), events: Object.values(events), now, zone, horizonDays: settings.horizonDays, allDay: calendar.allDay, minutes: plannerMinutes(Object.values(tasks), Object.values(useFocus.getState().sessions), learn) });
  return { now, zone, settings, ...sources, previous: asPlanBlocks(previous), groupCaps: { [STUDY_GROUP]: study.dailyCapMin }, freezeMin: FREEZE_MIN };
}

export async function replan(now = new Date().toISOString(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone, why: string | null = null): Promise<Plan | null> {
  clearTimeout(timer);
  if (!useSettings.getState().settings.autoPlan.on) return null;
  const { tasks } = useData.getState();
  const previous = currentBlocks(Object.values(usePlan.getState().blocks));
  const plan = autoPlan(currentPlanInput(now, zone));
  // Above every revision seen, and time-ordered, so two devices' replans rarely tie.
  const revision = Math.max(Date.parse(now), ...previous.map((b) => b.revision + 1));
  const records = toRecords(plan.blocks, (id) => !!tasks[id], revision);
  usePlan.setState({ blocks: byId(records), unplaced: plan.unplaced, warnings: plan.warnings });
  await repo.replacePlanBlocks(records, revision);
  if (why) announceMoves(previous, records, tasks, now, why);
  return plan;
}

/** The last re-plan that moved blocks, for Today's corner note (v2: "Re-planned at 13:10. 2 blocks moved."). */
export type MoveNote = { at: Instant; moves: BlockMove[]; undo: () => void };
export const useMoveNote = create<{ note: MoveNote | null }>(() => ({ note: null }));
export const dismissMoveNote = () => useMoveNote.setState({ note: null });
let noteShown = false;
/** Today calls this while it's on screen: it shows the note itself, so no toast. */
export const setMoveNoteShown = (on: boolean) => void (noteShown = on);

/**
 * What moved, with Undo (and Ctrl+Z) putting the old blocks back. On Today it is the corner note; elsewhere the
 * toast says it in words.
 */
function announceMoves(before: PlanBlockRecord[], after: PlanBlockRecord[], tasks: Record<string, Task>, now: string, why: string) {
  const keys = movedKeys(before, after, now);
  if (!keys.length) return;
  const title = (key: string) => tasks[splitKey(key, (id) => !!tasks[id]).taskId]?.title ?? "A task";
  const revert = () => {
    dismissMoveNote();
    void restoreBlocks(before);
  };
  pushUndo(movedText(keys.map(title), why), revert, noteShown);
  useMoveNote.setState({ note: { at: now, moves: blockMoves(before, after, keys, now), undo: revert } });
}

const blockDone = (t: Task | undefined, occurrence: string | null) =>
  !t || t.status !== "open" || !!t.deletedAt || (occurrence !== null && !!t.recurrence?.exdates.includes(occurrence));

async function restoreBlocks(old: PlanBlockRecord[]) {
  clearTimeout(timer);
  const { tasks } = useData.getState();
  const revision = Math.max(Date.now(), ...Object.values(usePlan.getState().blocks).map((b) => b.revision + 1));
  const records = old.filter((b) => !blockDone(tasks[b.taskId], b.occurrenceKey)).map((b) => ({ ...b, revision }));
  usePlan.setState({ blocks: byId(records), unplaced: [], warnings: [] });
  await repo.replacePlanBlocks(records, revision);
}

/** Removes a task's blocks (one occurrence's, for a repeating task): it was placed by hand, or finished. */
export function dropBlocks(taskId: string, occurrenceKey: string | null) {
  const { blocks } = usePlan.getState();
  const gone = Object.values(blocks).filter((b) => b.taskId === taskId && b.occurrenceKey === occurrenceKey);
  if (!gone.length) return;
  usePlan.setState({ blocks: byId(Object.values(blocks).filter((b) => !gone.includes(b))) });
  void repo.deletePlanBlocks(gone.map((b) => b.id));
}

// ---------- automatic rebuilds ----------

// ponytail: the count lives in memory, so a restart resets it (shared code has no storage of its own); persist it in settings if restarts defeat the limit.
let rebuilds: RebuildCount | null = null;
const count = () => void (rebuilds = countRebuild(rebuilds, todayLocal()));

/** "Re-plan now": always runs, and counts toward today's rebuilds. */
export async function replanNow() {
  count();
  return replan(undefined, undefined, "you re-planned");
}

const COALESCE_MS = 3000;
let timer: ReturnType<typeof setTimeout> | undefined;
let why = "";
/** An automatic rebuild: waits for a quiet moment, then runs once, unless today's limit is used up. Several requests make one. */
export function requestReplan(reason: string, delayMs = COALESCE_MS) {
  why = reason;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!useSettings.getState().settings.autoPlan.on || !canAutoRebuild(rebuilds, todayLocal(), AUTO_REPLAN_LIMIT)) return;
    count();
    void replan(undefined, undefined, why);
  }, delayMs);
}

/** Call once after the stores hydrate: a rebuild on launch, then one after plan-relevant task changes. */
export function startAutoReplan() {
  const launch = () => requestReplan("the plan was out of date", 500);
  if (useData.getState().ready) launch();
  else {
    const off = useData.subscribe((s) => s.ready && (off(), launch()));
  }
  useData.subscribe((s, prev) => {
    if (s.ready && prev.ready && s.tasks !== prev.tasks && planInputsChanged(prev.tasks, s.tasks)) requestReplan("a task changed");
  });
}

/** Drops the blocks (and unplaced entries) of tasks that are finished, trashed or gone, and of completed or skipped occurrences. */
function prune(tasks: Record<string, Task>) {
  const { blocks, unplaced } = usePlan.getState();
  const gone = new Set(Object.values(blocks).filter((b) => blockDone(tasks[b.taskId], b.occurrenceKey)).map((b) => b.id));
  const left = unplaced.filter((u) => {
    const { taskId, occurrenceKey } = splitKey(u.key, (id) => !!tasks[id]);
    return !blockDone(tasks[taskId], occurrenceKey);
  });
  if (!gone.size && left.length === unplaced.length) return;
  usePlan.setState({ blocks: byId(Object.values(blocks).filter((b) => !gone.has(b.id))), unplaced: left });
  if (gone.size) void repo.deletePlanBlocks([...gone]);
}
useData.subscribe((s, prev) => {
  if (s.ready && s.tasks !== prev.tasks) prune(s.tasks);
});
