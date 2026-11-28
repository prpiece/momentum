/*
 * Study mode (PLAN D374): turns exams and assignments into study-session subtasks and has the auto-plan place
 * them. The rules are in domain/study.ts. Nothing calls this on its own yet except quick-add; the triggers
 * (edit, session done, day rolled over, app open) come with the UI.
 */
import { todayLocal } from "../domain/dates";
import { planStudy, reconcile, studyDay, summarizeSessions, wantsSessions, workingMinutes, type StudyTaskInput } from "../domain/study";
import type { Task } from "../domain/types";
import { addTask, deleteTasks, updateTask, useData, withChangeSource } from "./data";
import { replan } from "./plan";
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
