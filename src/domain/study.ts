import { addDaysLocal, daysBetween, formatMinutes, wallIn } from "./dates";
import type { LocalDate, Task } from "./types";

/*
 * Study mode (PLAN D374, spec docs/specs/2026-11-27-roadmap/study-mode.md): an exam or assignment is an ordinary
 * task with a study plan; its study sessions are subtasks (`generatedFrom` the exam) with a Duration and a Deadline
 * and no Planned date, so the auto-plan places them. Pure: `planStudy` says which sessions should exist and
 * `reconcile` turns that into creates, updates and removals against the sessions that do.
 */

export const STUDY_MODES = ["exam", "assignment"] as const;
export type StudyMode = (typeof STUDY_MODES)[number];
export const STUDY_WEIGHTS = [1, 2, 3] as const; // normal, important, critical
export type StudyWeight = (typeof STUDY_WEIGHTS)[number];

/** Not a study task, or one with a plan. `targetMin` null: use the subject's default, else the plan can't be made. `leadDays` null: the setting. */
export type Study =
  | { kind: "none" }
  | {
      kind: "plan";
      mode: StudyMode;
      targetMin: number | null;
      weight: StudyWeight;
      leadDays: number | null;
      paused: boolean;
      /** Weekdays (0 = Sunday) this plan studies on; absent: every day with room. */
      days?: number[];
      /** Session length for this plan; absent: the setting. */
      sessionMin?: number;
    };
export type StudyPlanTask = Extract<Study, { kind: "plan" }>;
export const NO_STUDY: Study = { kind: "none" };

export type StudyPrefs = {
  sessionMin: number;
  minSessionMin: number;
  maxSessionMin: number;
  /** Study minutes per day across all subjects; sessions are the planner's `study` group. */
  dailyCapMin: number;
  /** The plan ends this many days before the exam or due date. */
  leadDays: number;
  /** Share of the minutes held back for review sessions on the last days. */
  reviewPct: number;
  /** Default target minutes by list (the subject). */
  subjectMin: Record<string, number>;
};

export const STUDY_DEFAULTS: StudyPrefs = { sessionMin: 45, minSessionMin: 25, maxSessionMin: 90, dailyCapMin: 240, leadDays: 1, reviewPct: 15, subjectMin: {} };
/** The planner's group name for every generated session, so one cap covers all subjects. */
export const STUDY_GROUP = "study";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const whole = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : null);

/** The `study` column (JSON text) or any stored value; anything that isn't a valid plan is "not a study task". */
export function parseStudy(raw: unknown): Study {
  let v = raw;
  if (typeof raw === "string") {
    try {
      v = JSON.parse(raw);
    } catch {
      return NO_STUDY;
    }
  }
  if (!isObj(v) || v.kind !== "plan") return NO_STUDY;
  const mode = STUDY_MODES.find((m) => m === v.mode);
  const weight = STUDY_WEIGHTS.find((w) => w === v.weight) ?? 2;
  if (!mode) return NO_STUDY;
  const days = Array.isArray(v.days) ? [...new Set(v.days.filter((d): d is number => whole(d, 0, 6) !== null))].sort() : null;
  const sessionMin = whole(v.sessionMin, 5, 240);
  return {
    kind: "plan", mode, targetMin: whole(v.targetMin, 1, 60_000), weight, leadDays: whole(v.leadDays, 0, 60), paused: v.paused === true,
    ...(days?.length ? { days } : {}), ...(sessionMin !== null ? { sessionMin } : {}),
  };
}

/** The exam or due date: its Deadline, else its Planned day (a timed one in `zone`). */
export function studyDay(t: Pick<Task, "deadline" | "schedule">, zone: string): LocalDate | null {
  if (t.deadline) return t.deadline;
  const s = t.schedule;
  return s.kind === "day" ? s.date : s.kind === "timed" ? wallIn(new Date(s.start), zone).toISOString().slice(0, 10) : null;
}

/** Minutes inside local `HH:mm` ranges; a range ending at or before its start crosses midnight. */
export function workingMinutes(ranges: readonly { start: string; end: string }[]): number {
  const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  return ranges.reduce((n, r) => n + (m(r.end) > m(r.start) ? m(r.end) - m(r.start) : 1440 - m(r.start) + m(r.end)), 0);
}

// ---------- what should exist ----------

export type StudyTaskInput = {
  id: string;
  listId: string;
  plan: StudyPlanTask;
  /** The exam or due date; null: no date, no plan. */
  day: LocalDate | null;
  /** Minutes of finished sessions. */
  doneMin: number;
  /** Minutes of open sessions the user placed by hand (today or later): already planned, so not generated again. */
  heldMin: number;
};

/** One session that should exist: `minutes` on `day` (its Deadline), or a review session. */
export type Wanted = { taskId: string; day: LocalDate; minutes: number; review: boolean };

export type StudyResult = {
  wanted: Wanted[];
  /** Minutes the days' room can't hold, by task. Only tasks with some are listed. */
  short: Record<string, number>;
  /** Plans with no target and no default for their subject: they can't be made until the user gives hours. */
  needsTarget: string[];
};

const FIVE = 5;
const weekdayOf = (d: LocalDate) => new Date(`${d}T00:00:00.000Z`).getUTCDay();
const floor5 = (n: number) => Math.floor(n / FIVE) * FIVE;
/** The days a plan spreads over: today to its last day, at most this many days back from the last day. */
const WINDOW_DAYS = 28; // ponytail: a plan more than four weeks out starts four weeks before its end; the planner's horizon is 14 days anyway.

type Slot = { study: number; review: number };

/**
 * Which sessions an exam (or assignment) needs now. Demand is target minus finished minutes (minus hand-placed
 * ones still ahead): a missed session's minutes are still in the demand, so they roll into the days that remain.
 * Days ramp up gently toward the end, with `reviewPct` held back for the last two days. Each day's `room` is
 * shared by all tasks; when tasks ask for more than a day holds it splits by weight and nearness, and what no
 * day can take is reported as short. The planner still decides what really fits (its "doesn't fit" list).
 */
export function planStudy(input: { today: LocalDate; tasks: readonly StudyTaskInput[]; prefs: StudyPrefs; room: (day: LocalDate) => number }): StudyResult {
  const { today, prefs, room } = input;
  const wanted: Wanted[] = [];
  const short: Record<string, number> = {};
  const needsTarget: string[] = [];
  const left = new Map<LocalDate, number>();
  const roomOf = (d: LocalDate) => {
    if (!left.has(d)) left.set(d, Math.max(0, Math.min(prefs.dailyCapMin, room(d))));
    return left.get(d)!;
  };

  type Job = { t: StudyTaskInput; day: LocalDate; demand: number; days: LocalDate[]; slots: Map<LocalDate, Slot> };
  const jobs: Job[] = [];
  for (const t of [...input.tasks].sort((a, b) => a.id.localeCompare(b.id))) {
    const target = t.plan.targetMin ?? prefs.subjectMin[t.listId] ?? null;
    if (target === null) {
      needsTarget.push(t.id);
      continue;
    }
    if (t.plan.paused || t.day === null || t.day < today) continue;
    const demand = Math.max(0, target - t.doneMin - t.heldMin);
    const last = addDaysLocal(t.day, -(t.plan.leadDays ?? prefs.leadDays));
    const first = last < today ? null : addDaysLocal(last, -(WINDOW_DAYS - 1)) > today ? addDaysLocal(last, -(WINDOW_DAYS - 1)) : today;
    const allowed = t.plan.days;
    const days = first === null ? [] : Array.from({ length: daysBetween(first, last) + 1 }, (_, i) => addDaysLocal(first, i)).filter((d) => !allowed || allowed.includes(weekdayOf(d)));
    if (demand > 0) jobs.push({ t, day: t.day, demand, days, slots: new Map() });
    if (demand > 0 && !days.length) short[t.id] = demand;
  }

  // 1. What each task would like per day: a ramp, with the review share on the last two days.
  for (const j of jobs.filter((x) => x.days.length)) {
    const n = j.days.length;
    const review = n < 2 ? 0 : floor5((j.demand * prefs.reviewPct) / 100);
    const study = j.demand - review;
    const ramp = j.days.map((_, i) => 1 + (n > 1 ? (0.5 * i) / (n - 1) : 0));
    const total = ramp.reduce((a, b) => a + b, 0);
    const per = ramp.map((w) => floor5((study * w) / total));
    // What flooring dropped goes back five minutes at a time, latest day first, so no day takes it all.
    let rest = study - per.reduce((a, b) => a + b, 0);
    for (let i = n - 1; rest >= FIVE; i = (i + n - 1) % n, rest -= FIVE) per[i] += FIVE;
    per[n - 1] += rest;
    const tail = j.days.slice(-Math.min(2, n));
    const revEach = floor5(review / tail.length);
    j.days.forEach((d, i) => j.slots.set(d, { study: per[i], review: 0 }));
    tail.forEach((d, i) => (j.slots.get(d)!.review = i === tail.length - 1 ? review - revEach * (tail.length - 1) : revEach));
  }

  // 2. A day that is asked for more than it holds splits by weight and nearness (closer exams weigh more).
  const share = (j: Job) => j.t.plan.weight / (1 + daysBetween(today, j.day));
  const allDays = [...new Set(jobs.flatMap((j) => j.days))].sort();
  for (const d of allDays) {
    const asks = jobs.filter((j) => j.slots.has(d));
    const ask = (j: Job) => j.slots.get(d)!.study + j.slots.get(d)!.review;
    const cap = roomOf(d);
    const sum = asks.reduce((n, j) => n + ask(j), 0);
    if (sum > cap) {
      const weights = asks.reduce((n, j) => n + share(j), 0);
      let given = 0;
      for (const j of asks) {
        const s = j.slots.get(d)!;
        const grant = Math.min(ask(j), floor5((cap * share(j)) / weights));
        const rev = Math.min(s.review, grant);
        s.review = rev;
        s.study = grant - rev;
        given += grant;
      }
      left.set(d, cap - given);
    } else left.set(d, cap - sum);
  }

  // 3. Spill what a cap cut into days that still have room: heavier, nearer tasks first, earliest day first.
  for (const j of [...jobs.filter((x) => x.days.length)].sort((a, b) => b.t.plan.weight - a.t.plan.weight || a.day.localeCompare(b.day) || a.t.id.localeCompare(b.t.id))) {
    let more = j.demand - [...j.slots.values()].reduce((n, s) => n + s.study + s.review, 0);
    for (const d of j.days) {
      if (more <= 0) break;
      const add = Math.min(more, left.get(d) ?? 0);
      if (add <= 0) continue;
      j.slots.get(d)!.study += add;
      left.set(d, (left.get(d) ?? 0) - add);
      more -= add;
    }
    if (more > 0) short[j.t.id] = more;
  }

  // 4. Cut each day into sessions.
  for (const j of jobs)
    for (const [day, s] of [...j.slots].sort(([a], [b]) => a.localeCompare(b))) {
      const p = j.t.plan.sessionMin
        ? { ...prefs, sessionMin: j.t.plan.sessionMin, minSessionMin: Math.min(prefs.minSessionMin, j.t.plan.sessionMin), maxSessionMin: Math.max(prefs.maxSessionMin, j.t.plan.sessionMin) }
        : prefs;
      for (const minutes of sessionize(s.study, p)) wanted.push({ taskId: j.t.id, day, minutes, review: false });
      for (const minutes of sessionize(s.review, p)) wanted.push({ taskId: j.t.id, day, minutes, review: true });
    }
  return { wanted, short, needsTarget };
}

/** One day's minutes as sessions near the preferred length, none above the maximum. A leftover below the minimum stays one short session. */
export function sessionize(total: number, p: StudyPrefs): number[] {
  if (total <= 0) return [];
  let n = Math.max(Math.ceil(total / p.maxSessionMin), Math.round(total / p.sessionMin), 1);
  while (n > 1 && total / n < p.minSessionMin) n--;
  const each = floor5(total / n);
  return Array.from({ length: n }, (_, i) => (i === 0 ? total - each * (n - 1) : each));
}

// ---------- what exists ----------

/** An open session with no Planned date: the plan's own to move, resize or remove. A planned one is the user's. */
const isAuto = (t: Task) => t.status === "open" && !t.deletedAt && t.schedule.kind === "none";

export type SessionSummary = {
  auto: Task[];
  doneMin: number;
  heldMin: number;
  /** Minutes of open sessions whose last day passed unfinished: what rolled forward. */
  carriedMin: number;
};

/** Sorts an exam's sessions into what the plan owns, what is finished and what the user placed by hand. */
export function summarizeSessions(sessions: readonly Task[], today: LocalDate, zone: string): SessionSummary {
  const live = sessions.filter((t) => !t.deletedAt);
  const auto = live.filter(isAuto).sort((a, b) => (a.deadline ?? "").localeCompare(b.deadline ?? "") || (b.durationMin ?? 0) - (a.durationMin ?? 0) || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const mins = (t: Task) => (t.schedule.kind === "timed" ? Math.round((Date.parse(t.schedule.end) - Date.parse(t.schedule.start)) / 60_000) : (t.durationMin ?? 0));
  return {
    auto,
    doneMin: live.filter((t) => t.status === "done").reduce((n, t) => n + (t.durationMin ?? 0), 0),
    heldMin: live.filter((t) => t.status === "open" && t.schedule.kind !== "none" && t.schedule.kind !== "someday" && (studyDay(t, zone) ?? "") >= today).reduce((n, t) => n + mins(t), 0),
    carriedMin: auto.filter((t) => (t.deadline ?? today) < today).reduce((n, t) => n + (t.durationMin ?? 0), 0),
  };
}

/** The progress line on an exam: "2 of 6 sessions done, 1h 30m of 5h". Null before any session exists. */
export function studyLine(sessions: readonly Task[], targetMin: number | null): string | null {
  const live = sessions.filter((t) => !t.deletedAt && t.status !== "wont_do");
  if (!live.length) return null;
  const done = live.filter((t) => t.status === "done");
  const mins = done.reduce((n, t) => n + (t.durationMin ?? 0), 0);
  return `${done.length} of ${live.length} sessions done${targetMin ? `, ${formatMinutes(mins)} of ${formatMinutes(targetMin)}` : ""}`;
}

export type NewSession = { title: string; listId: string; parentId: string; generatedFrom: string; durationMin: number; deadline: LocalDate };
export type SessionChanges = { create: NewSession[]; update: { id: string; patch: { durationMin: number; deadline: LocalDate } }[]; remove: string[] };

/**
 * Makes the open generated sessions match `wanted`, in day order, longest first (the order the sessions are listed in, which is what makes a second run a no-op): resizes and re-dates the ones that differ
 * (keeping their title and notes), adds what's missing, removes the surplus. Finished, hand-placed and
 * trashed sessions are never touched, and a second run with the same inputs changes nothing.
 */
export function reconcile(exam: { id: string; listId: string; title: string }, auto: readonly Task[], wanted: readonly Wanted[]): SessionChanges {
  const want = [...wanted].sort((a, b) => a.day.localeCompare(b.day) || b.minutes - a.minutes);
  const out: SessionChanges = { create: [], update: [], remove: [] };
  want.forEach((w, i) => {
    const have = auto[i];
    if (!have) out.create.push({ title: `${w.review ? "Review" : "Study"}: ${exam.title}`, listId: exam.listId, parentId: exam.id, generatedFrom: exam.id, durationMin: w.minutes, deadline: w.day });
    else if (have.durationMin !== w.minutes || have.deadline !== w.day) out.update.push({ id: have.id, patch: { durationMin: w.minutes, deadline: w.day } });
  });
  out.remove = auto.slice(want.length).map((t) => t.id);
  return out;
}

/** Whether a task wants sessions now: an open, live task with an unpaused plan. Otherwise its open sessions go (finished ones stay). */
export const wantsSessions = (t: Task | undefined): t is Task & { study: StudyPlanTask } => !!t && t.study.kind === "plan" && t.status === "open" && !t.deletedAt && !t.study.paused;

/** Minutes each exam's sessions are still short after the planner ran: its "doesn't fit" entries, by the exam that made them. */
export function plannerShort(unplaced: readonly { key: string; missingMin: number | null }[], tasks: Readonly<Record<string, Task>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const u of unplaced) {
    const from = tasks[u.key]?.generatedFrom;
    if (from && u.missingMin) out[from] = (out[from] ?? 0) + u.missingMin;
  }
  return out;
}

/**
 * One-tap catch-up for an exam that's behind: one extra session planned for `day` (today, or tomorrow when today's
 * working time is over). A Planned day makes it the user's, so the plan counts it as held and spreads the rest around it.
 */
export function catchUpSession(exam: Pick<Task, "id" | "listId" | "title">, minutes: number, day: LocalDate): NewSession & { schedule: { kind: "day"; date: LocalDate } } {
  return { title: `Catch-up: ${exam.title}`, listId: exam.listId, parentId: exam.id, generatedFrom: exam.id, durationMin: minutes, deadline: day, schedule: { kind: "day", date: day } };
}
