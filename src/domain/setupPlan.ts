/*
 * Onboarding's maths (mock 26, 27): what "Plan it" and "Plan my week" will do, before they do it. Pure.
 */
import { addDaysLocal } from "./dates";
import { occurrencesBetween } from "./recurrence";
import { parseQuickAdd } from "./quickAdd";
import { sessionize, type StudyMode, type StudyPrefs } from "./study";
import type { CalendarEvent, LocalDate } from "./types";

/** Hours of study each kind starts with ("About 9h of study for an exam"); the planner may adjust them. */
export const STUDY_TARGET_MIN: Record<StudyMode, number> = { exam: 540, assignment: 360 };
/** A task without a time gets this much ("2 have no time, so they get 30 minutes"). */
export const GUESS_MIN = 30;

export const hoursText = (min: number): string => {
  const h = Math.round((min / 60) * 10) / 10;
  return `${Number.isInteger(h) ? h : h.toFixed(1)}h`;
};

export type WeekTask = { title: string; durationMin: number; guessed: boolean; deadline: LocalDate | null };

/** One task per line, with the quick-add words ("3h", "45m", "fri") picked out. A day word is when it's due. */
export function parseWeekTasks(text: string, now: Date): WeekTask[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .flatMap((line) => {
      const p = parseQuickAdd(line, now, true, [], "typed", false);
      if (!p.title) return [];
      const deadline = p.deadline ?? (p.schedule.kind === "day" ? p.schedule.date : null);
      return [{ title: p.title, durationMin: p.durationMin ?? GUESS_MIN, guessed: p.durationMin === null, deadline }];
    });
}

/** "5 tasks · about 5h" and the line under it, or null for nothing typed yet. */
export function weekSummary(tasks: readonly WeekTask[]): { line: string; note: string | null } | null {
  if (!tasks.length) return null;
  const guessed = tasks.filter((t) => t.guessed).length;
  const due = tasks.filter((t) => t.deadline);
  const notes = [
    guessed ? `${guessed} ${guessed === 1 ? "has" : "have"} no time, so ${guessed === 1 ? "it gets" : "they get"} ${GUESS_MIN} minutes.` : "",
    due.length === 1 ? `“${due[0].title}” is due ${new Date(`${due[0].deadline}T12:00:00`).toLocaleDateString("en-US", { weekday: "long" })}.` : "",
  ].filter(Boolean);
  return { line: `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"} · about ${hoursText(tasks.reduce((n, t) => n + t.durationMin, 0))}`, note: notes.join(" ") || null };
}

/** The 14 days from tomorrow, and which of them get a session: spread evenly up to the day before `deadline`. */
export function studyPreview(mode: StudyMode, today: LocalDate, deadline: LocalDate | null, prefs: StudyPrefs): { totalMin: number; sessionMin: number; days: { date: LocalDate; session: boolean }[] } {
  const totalMin = STUDY_TARGET_MIN[mode];
  const days = Array.from({ length: 14 }, (_, i) => addDaysLocal(today, i + 1));
  const room = deadline ? days.filter((d) => d < deadline) : [];
  const n = Math.min(sessionize(totalMin, prefs).length, room.length);
  const hit = new Set(Array.from({ length: n }, (_, i) => room[Math.floor(((i + 0.5) * room.length) / n)]));
  return { totalMin, sessionMin: prefs.sessionMin, days: days.map((date) => ({ date, session: hit.has(date) })) };
}

export type BusyBlock = { day: number; startMin: number; endMin: number; title: string };

/** Timed events (repeats expanded) in the `days` days from `from`, as minutes into each day: onboarding's "already busy" grid. */
export function busyBlocks(events: readonly CalendarEvent[], from: Date, days: number): BusyBlock[] {
  const to = new Date(from.getTime() + days * 86_400_000);
  const out: BusyBlock[] = [];
  for (const e of events) {
    if (e.deletedAt) continue;
    const sched = e.recurrence && e.schedule.kind === "timed" ? occurrencesBetween(e, from, to).map((o) => o.schedule) : [e.schedule];
    for (const s of sched) {
      if (s.kind !== "timed") continue;
      const [a, b] = [new Date(s.start), new Date(s.end)];
      const day = Math.floor((new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime() - from.getTime()) / 86_400_000 + 0.5);
      if (day < 0 || day >= days) continue;
      const startMin = a.getHours() * 60 + a.getMinutes();
      out.push({ day, startMin, endMin: Math.min(24 * 60, startMin + Math.max(15, Math.round((b.getTime() - a.getTime()) / 60_000))), title: e.title });
    }
  }
  return out.sort((x, y) => x.day - y.day || x.startMin - y.startMin);
}
