/*
 * Study mode (PLAN D374): turns exams and assignments into study-session subtasks and has the auto-plan place
 * them. The rules are in domain/study.ts. Nothing calls this on its own yet except quick-add; the triggers
 * (edit, session done, day rolled over, app open) come with the UI.
 */
import { create } from "zustand";
import { atLocalTime, addDaysLocal, todayLocal } from "../domain/dates";
import { applyChoice, fitChoices, type FitChoice } from "../domain/fitChoices";
import { catchUpSession, plannerShort, planStudy, reconcile, studyDay, summarizeSessions, wantsSessions, workingMinutes, type Study, type StudyPlanTask, type StudyTaskInput } from "../domain/study";
import type { Task } from "../domain/types";
import { addTask, deleteTasks, updateTask, useData, withChangeSource } from "./data";
import { currentPlanInput, replan, usePlan } from "./plan";
import { useSettings } from "./settings";

/** Per exam or assignment id. `short`: minutes the day cap or the days left can't hold; the planner's own "doesn't fit" is `plannerShort`. */
export type StudyOutcome = { short: Record<string, number>; needsTarget: string[]; carried: Record<string, number> };

const weekday = (date: string) => new Date(`${date}T00:00:00.000Z`).getUTCDay();

/**
 * Generates and reconciles every study task's sessions, then replans so they are placed. Finished and hand-placed
 * sessions stay; open ones are resized, moved to a new date, added or (soft) deleted. Safe to call again at any time.
 */
export async function planStudying(now = new Date().toISOString(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone): Promise<StudyOutcome> {
  const { study: prefs, autoPlan } = useSettings.getState().settings;
  const tasks = useData.getState().tasks;
  const today = todayLocal(new Date(now));
  const sessions = new Map<string, Task[]>();
  for (const t of Object.values(tasks)) if (t.generatedFrom) sessions.set(t.generatedFrom, [...(sessions.get(t.generatedFrom) ?? []), t]);
  const summary = new Map([...sessions].map(([id, ts]) => [id, summarizeSessions(ts, today, zone)]));

  const inputs: StudyTaskInput[] = [];
  for (const t of Object.values(tasks)) {
    if (!wantsSessions(t)) continue;
    const s = summary.get(t.id);
    inputs.push({ id: t.id, listId: t.listId, plan: t.study, day: studyDay(t, zone), doneMin: s?.doneMin ?? 0, heldMin: s?.heldMin ?? 0 });
  }
  const result = planStudy({ today, tasks: inputs, prefs, room: (day) => workingMinutes(autoPlan.workingHours[weekday(day)] ?? []) });

  // Every exam with sessions, so one that no longer wants any (paused, done, deleted, no date) has its open ones removed.
  withChangeSource({ source: { kind: "replan" }, reason: "Study plan" }, () => {
    for (const id of new Set([...summary.keys(), ...inputs.map((i) => i.id)])) {
      const exam = tasks[id];
      const auto = summary.get(id)?.auto ?? [];
      const changes = reconcile({ id, listId: exam?.listId ?? "", title: exam?.title ?? "" }, auto, result.wanted.filter((w) => w.taskId === id));
      for (const c of changes.create) addTask(c, "bottom");
      for (const u of changes.update) updateTask(u.id, u.patch);
      if (changes.remove.length) deleteTasks(changes.remove);
    }
  });
  await replan(now, zone);
  return { short: result.short, needsTarget: result.needsTarget, carried: Object.fromEntries([...summary].filter(([, s]) => s.carriedMin > 0).map(([id, s]) => [id, s.carriedMin])) };
}

// ---------- the Plan studying dialog (v2 redesign, mocks 12–14) ----------

export type FitUndo = { timed: string[]; deadlines: { id: string; deadline: string | null }[] };

/** Where the dialog is: picking a deadline, the form, or a result. `before` is the task's plan before Place, for Undo. */
export type PlanStudyingStep =
  | { kind: "closed" }
  | { kind: "pick" }
  | { kind: "form"; taskId: string }
  | { kind: "placed"; taskId: string; before: Study; fitUndo?: FitUndo }
  | { kind: "doesntFit"; taskId: string; before: Study; shortMin: number };

export const usePlanStudying = create<{ step: PlanStudyingStep }>(() => ({ step: { kind: "closed" } }));
const setStep = (step: PlanStudyingStep) => usePlanStudying.setState({ step });

/** Opens Plan studying for a deadline; with no task it asks which one first. Course pages, Today and quick add call this. */
export const openPlanStudying = (taskId?: string) => setStep(taskId ? { kind: "form", taskId } : { kind: "pick" });
export const closePlanStudying = () => setStep({ kind: "closed" });

/** Minutes of the exam's work that the study split or the planner couldn't place. */
function shortOf(taskId: string, outcome: StudyOutcome): number {
  return (outcome.short[taskId] ?? 0) + (plannerShort(usePlan.getState().unplaced, useData.getState().tasks)[taskId] ?? 0);
}

/** Saves the plan on the task, generates and places its sessions, and shows Placed or Doesn't fit. */
export async function placeStudyPlan(taskId: string, plan: StudyPlanTask) {
  const before = useData.getState().tasks[taskId]?.study ?? { kind: "none" };
  updateTask(taskId, { study: plan });
  const shortMin = shortOf(taskId, await planStudying());
  setStep(shortMin > 0 ? { kind: "doesntFit", taskId, before, shortMin } : { kind: "placed", taskId, before });
}

/** Undo on Placed: the task's plan goes back to what it was, reverting any `chooseFit` placements/deadlines and reconciling open sessions. */
export async function undoStudyPlan(taskId: string, before: Study) {
  const cur = usePlanStudying.getState().step;
  const fitUndo = cur.kind === "placed" && cur.taskId === taskId ? cur.fitUndo : undefined;
  withChangeSource({ source: { kind: "replan" }, reason: "Undo study plan" }, () => {
    if (fitUndo) {
      for (const id of fitUndo.timed) updateTask(id, { schedule: { kind: "none" } });
      for (const d of fitUndo.deadlines) updateTask(d.id, { deadline: d.deadline });
    }
    updateTask(taskId, { study: before });
  });
  closePlanStudying();
  await planStudying();
}

/** The exam's sessions as planner keys, and other exams' sessions with the last day they may move to. */
function sessionKeys(taskId: string) {
  const { tasks } = useData.getState();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const prefs = useSettings.getState().settings.study;
  const mine = new Set<string>();
  const relax: Record<string, string> = {};
  for (const t of Object.values(tasks)) {
    if (!t.generatedFrom || t.status !== "open" || t.deletedAt || t.schedule.kind !== "none") continue;
    if (t.generatedFrom === taskId) mine.add(t.id);
    else {
      const exam = tasks[t.generatedFrom];
      const day = exam && exam.study.kind === "plan" ? studyDay(exam, zone) : null;
      if (exam && exam.study.kind === "plan" && day) relax[t.id] = addDaysLocal(day, -(exam.study.leadDays ?? prefs.leadDays));
    }
  }
  const exam = tasks[taskId];
  const day = exam ? studyDay(exam, zone) : null;
  const lastDay = day && exam?.study.kind === "plan" ? addDaysLocal(day, -(exam.study.leadDays ?? prefs.leadDays)) : (day ?? todayLocal());
  return { mine, relax, lastDay, zone };
}

/** The ways to make room for an exam that doesn't fit, each re-planned (a preview; nothing is saved). */
export function studyFitChoices(taskId: string): FitChoice[] {
  const { mine, relax, lastDay } = sessionKeys(taskId);
  return fitChoices(currentPlanInput(), mine, lastDay, relax);
}

/** Makes a choice stick: hand-places the sessions it put in the extra time and gives moved sessions their new day, then re-plans. */
export async function chooseFit(taskId: string, choice: FitChoice) {
  const prevStep = usePlanStudying.getState().step;
  const before = prevStep.kind === "doesntFit" && prevStep.taskId === taskId ? prevStep.before : (useData.getState().tasks[taskId]?.study ?? { kind: "none" });
  const { mine, zone } = sessionKeys(taskId);
  const changes = applyChoice(choice, mine, zone);
  const tasks = useData.getState().tasks;
  const fitUndo: FitUndo = {
    timed: changes.timed.map((t) => t.key),
    deadlines: changes.deadlines.map((d) => ({ id: d.key, deadline: tasks[d.key]?.deadline ?? null })),
  };
  withChangeSource({ source: { kind: "replan" }, reason: "Study plan" }, () => {
    for (const t of changes.timed) updateTask(t.key, { schedule: { kind: "timed", start: t.start, end: t.end } });
    for (const d of changes.deadlines) updateTask(d.key, { deadline: d.date });
  });
  await replan();
  setStep({ kind: "placed", taskId, before, fitUndo });
}

/** "Add a catch-up session": one more session of the usual length, today if today's working time still holds it, else tomorrow. */
export async function addCatchUp(examId: string, now = new Date()) {
  const exam = useData.getState().tasks[examId];
  if (!exam) return;
  const { study, autoPlan } = useSettings.getState().settings;
  const minutes = exam.study.kind === "plan" ? (exam.study.sessionMin ?? study.sessionMin) : study.sessionMin;
  const today = todayLocal(now);
  const ranges = autoPlan.workingHours[now.getDay()] ?? [];
  const fitsToday = ranges.some((r) => r.end > r.start && atLocalTime(today, r.end).getTime() - Math.max(now.getTime(), atLocalTime(today, r.start).getTime()) >= minutes * 60_000);
  addTask(catchUpSession(exam, minutes, fitsToday ? today : addDaysLocal(today, 1)), "bottom");
  await planStudying();
}
