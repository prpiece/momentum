/*
 * Auto-plan (PLAN D368, D369): the stored plan blocks, plus the last replan's unplaced list and warnings.
 * Blocks are synced rows (table plan_blocks); unplaced and warnings are derived and live in memory only.
 * Nothing calls `replan` on its own yet: automatic triggers and the daily rebuild limit come with the UI.
 */
import { create } from "zustand";
import * as repo from "../db/repo";
import { AUTO_PLAN_DEFAULTS, asPlanBlocks, autoPlan, currentBlocks, planInputs, splitKey, toRecords, type Plan, type PlanBlockRecord, type PlanWarning, type Unplaced } from "../domain/autoPlan";
import { STUDY_GROUP } from "../domain/study";
import type { Task } from "../domain/types";
import { useData } from "./data";
import { plannerMinutes } from "../domain/learnDurations";
import { useFocus } from "./focus";
import { useSettings } from "./settings";

type State = { blocks: Record<string, PlanBlockRecord>; unplaced: Unplaced[]; warnings: PlanWarning[] };

export const usePlan = create<State>(() => ({ blocks: {}, unplaced: [], warnings: [] }));
const byId = (bs: PlanBlockRecord[]) => Object.fromEntries(bs.map((b) => [b.id, b]));

export async function hydratePlan() {
  usePlan.setState({ blocks: byId(await repo.loadPlanBlocks()) });
  if (useData.getState().ready) prune(useData.getState().tasks);
}

/**
 * Rebuilds the plan from the store's tasks and events, keeping still-valid blocks of the current plan, and
 * writes it under a new revision. Off (null) unless auto-plan is on. Runs in the device zone (planInputs).
 */
export async function replan(now = new Date().toISOString(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone): Promise<Plan | null> {
  const { autoPlan: prefs, calendar, learn } =useSettings.getState().settings;
  if (!prefs.on) return null;
  const { on: _on, ...rest } = prefs;
  const settings = { ...rest, horizonDays: AUTO_PLAN_DEFAULTS.horizonDays };
  const { tasks, events } = useData.getState();
  const previous = currentBlocks(Object.values(usePlan.getState().blocks));
  const sources = planInputs({ tasks: Object.values(tasks), events: Object.values(events), now, zone, horizonDays: settings.horizonDays, allDay: calendar.allDay, minutes: plannerMinutes(Object.values(tasks), Object.values(useFocus.getState().sessions), learn) });
  const plan = autoPlan({ now, zone, settings, ...sources, previous: asPlanBlocks(previous), groupCaps: { [STUDY_GROUP]: useSettings.getState().settings.study.dailyCapMin } });
  // Above every revision seen, and time-ordered, so two devices' replans rarely tie.
  const revision = Math.max(Date.parse(now), ...previous.map((b) => b.revision + 1));
  const records = toRecords(plan.blocks, (id) => !!tasks[id], revision);
  usePlan.setState({ blocks: byId(records), unplaced: plan.unplaced, warnings: plan.warnings });
  await repo.replacePlanBlocks(records, revision);
  return plan;
}

/** Drops the blocks (and unplaced entries) of tasks that are finished, trashed or gone, and of completed or skipped occurrences. */
function prune(tasks: Record<string, Task>) {
  const { blocks, unplaced } = usePlan.getState();
  const done = (t: Task | undefined, occurrence: string | null) =>
    !t || t.status !== "open" || !!t.deletedAt || (occurrence !== null && !!t.recurrence?.exdates.includes(occurrence));
  const gone = new Set(Object.values(blocks).filter((b) => done(tasks[b.taskId], b.occurrenceKey)).map((b) => b.id));
  const left = unplaced.filter((u) => !done(tasks[splitKey(u.key, (id) => !!tasks[id]).taskId], null));
  if (!gone.size && left.length === unplaced.length) return;
  usePlan.setState({ blocks: byId(Object.values(blocks).filter((b) => !gone.has(b.id))), unplaced: left });
  if (gone.size) void repo.deletePlanBlocks([...gone]);
}
useData.subscribe((s, prev) => {
  if (s.ready && s.tasks !== prev.tasks) prune(s.tasks);
});
