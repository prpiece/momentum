import { autoPlan, type Busy, type HourRange, type Plan, type PlanInput } from "./autoPlan";
import { addDaysLocal, fromWall, wallIn } from "./dates";
import type { Instant, LocalDate } from "./types";

/*
 * "Doesn't fit" choices for Plan studying (v2 redesign, mock 14): each re-runs the planner with one more thing
 * allowed and says whether the exam's sessions then fit. Pure, like autoPlan: `now` and the zone are inputs.
 * Working hours are per weekday, so one extra date is that weekday's hours plus busy time on its other dates.
 */

export type ExtraSlot = { day: LocalDate; start: string; end: string };
export type Span = { start: Instant; end: Instant };

export type FitChoice =
  /** Study on a normally-off day (the first one before the deadline). */
  | { kind: "extraDay"; day: LocalDate; slots: ExtraSlot[]; plan: Plan; fits: boolean; used: Span | null }
  /** Stay later on two working days. */
  | { kind: "lateEvenings"; days: LocalDate[]; slots: ExtraSlot[]; plan: Plan; fits: boolean; used: Span | null }
  /** Let other exams' sessions move later (to their own last day); offered only when they still all fit. */
  | { kind: "moveOthers"; moved: string[]; plan: Plan; fits: boolean }
  /** Keep the plan as it is: `placed` of `total` sessions. */
  | { kind: "whatFits"; placed: number; total: number; plan: Plan };

const at = (date: LocalDate, hhmm: string, zone: string) => fromWall(new Date(`${date}T${hhmm}:00.000Z`), zone).getTime();
const dayIn = (ms: number, zone: string): LocalDate => wallIn(new Date(ms), zone).toISOString().slice(0, 10);
const weekday = (date: LocalDate) => new Date(`${date}T00:00:00.000Z`).getUTCDay();
const hm = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const iso = (ms: number) => new Date(ms).toISOString();
const inSlot = (b: Span, slots: readonly ExtraSlot[], zone: string) =>
  slots.some((x) => Date.parse(b.start) >= at(x.day, x.start, zone) && Date.parse(b.end) <= at(x.end <= x.start ? addDaysLocal(x.day, 1) : x.day, x.end, zone));

/** The input with `extra` time open: each slot's weekday gains the range, and that weekday's other dates get it as busy time. */
export function withExtraTime(input: PlanInput, extra: readonly ExtraSlot[]): PlanInput {
  const hours: HourRange[][] = input.settings.workingHours.map((r) => [...r]);
  const busy: Busy[] = [...input.busy];
  const today = dayIn(Date.parse(input.now), input.zone);
  for (const x of extra) hours[weekday(x.day)] = [...(hours[weekday(x.day)] ?? []), { start: x.start, end: x.end }];
  for (let i = -1; i <= input.settings.horizonDays; i++) {
    const d = addDaysLocal(today, i);
    for (const x of extra)
      if (weekday(x.day) === weekday(d) && !extra.some((y) => y.day === d && y.start === x.start))
        busy.push({ start: iso(at(d, x.start, input.zone)), end: iso(at(x.end <= x.start ? addDaysLocal(d, 1) : d, x.end, input.zone)), key: null });
  }
  return { ...input, settings: { ...input.settings, workingHours: hours }, busy };
}

/**
 * The choices for an exam whose sessions (`mine`) don't all fit. `lastDay` is the exam's last study day; `relax` gives
 * other exams' session keys the later day they may move to. `lateEnd` is how late an evening may run.
 */
export function fitChoices(input: PlanInput, mine: ReadonlySet<string>, lastDay: LocalDate, relax: Readonly<Record<string, LocalDate>>, lateEnd = "22:30"): FitChoice[] {
  const base = autoPlan(input);
  const fits = (p: Plan) => !p.unplaced.some((u) => mine.has(u.key));
  const today = dayIn(Date.parse(input.now), input.zone);
  const hours = input.settings.workingHours;
  const days: LocalDate[] = [];
  for (let d = today; d <= lastDay && days.length < input.settings.horizonDays; d = addDaysLocal(d, 1)) days.push(d);
  const inSlots = (p: Plan, slots: readonly ExtraSlot[]): Span | null => {
    const bs = p.blocks.filter((b) => mine.has(b.key) && inSlot(b, slots, input.zone));
    return bs.length ? { start: bs.map((b) => b.start).sort()[0], end: bs.map((b) => b.end).sort().reverse()[0] } : null;
  };
  const out: FitChoice[] = [];

  // A normally-off day, with the hours of the user's most common working day.
  const off = days.find((d) => !(hours[weekday(d)] ?? []).length);
  const usual = hours.filter((r) => r.length).sort((a, b) => hours.filter((x) => JSON.stringify(x) === JSON.stringify(b)).length - hours.filter((x) => JSON.stringify(x) === JSON.stringify(a)).length)[0];
  if (off && usual) {
    const slots = usual.map((r) => ({ day: off, ...r }));
    const plan = autoPlan(withExtraTime(input, slots));
    out.push({ kind: "extraDay", day: off, slots, plan, fits: fits(plan), used: inSlots(plan, slots) });
  }

  // The last two working days before the deadline whose hours end early enough to stay later.
  const late = days
    .filter((d) => (hours[weekday(d)] ?? []).length)
    .map((d) => ({ day: d, end: [...hours[weekday(d)]].sort((a, b) => hm(b.end) - hm(a.end))[0].end }))
    .filter((x) => hm(x.end) > hm("00:00") && hm(lateEnd) - hm(x.end) >= 30)
    .slice(-2);
  if (late.length === 2) {
    const slots = late.map((x) => ({ day: x.day, start: x.end, end: lateEnd }));
    const plan = autoPlan(withExtraTime(input, slots));
    out.push({ kind: "lateEvenings", days: late.map((x) => x.day), slots, plan, fits: fits(plan), used: inSlots(plan, slots) });
  }

  // Other exams' sessions may move as late as their own last day.
  const keys = Object.keys(relax).filter((k) => input.items.some((it) => it.key === k));
  if (keys.length) {
    const plan = autoPlan({
      ...input,
      items: input.items.map((it) => (relax[it.key] ? { ...it, deadline: relax[it.key] } : it)),
      previous: input.previous.filter((b) => !relax[b.key]),
    });
    const others = !plan.unplaced.some((u) => relax[u.key]);
    const first = (p: Plan, k: string) => p.blocks.find((b) => b.key === k)?.start ?? "";
    const moved = keys.filter((k) => first(plan, k) > first(base, k)).sort();
    if (others && moved.length) out.push({ kind: "moveOthers", moved, plan, fits: fits(plan) });
  }

  const total = [...mine].filter((k) => input.items.some((it) => it.key === k)).length;
  out.push({ kind: "whatFits", placed: total - base.unplaced.filter((u) => mine.has(u.key)).length, total, plan: base });
  return out;
}

export type ChoiceChanges = { timed: { key: string; start: Instant; end: Instant }[]; deadlines: { key: string; date: LocalDate }[] };

/**
 * What choosing makes stick, since the planner has no one-off hours: the exam's sessions placed in the extra time
 * (all of them, for "move others") become hand-placed, and moved sessions of other exams get their new day as deadline.
 * Only single-block sessions are hand-placed; a split one stays the planner's.
 */
export function applyChoice(c: FitChoice, mine: ReadonlySet<string>, zone: string): ChoiceChanges {
  const out: ChoiceChanges = { timed: [], deadlines: [] };
  if (c.kind === "whatFits") return out;
  const single = (key: string) => c.plan.blocks.filter((b) => b.key === key).length === 1;
  const inUsed = (b: Span) => c.kind === "moveOthers" || inSlot(b, c.slots, zone);
  for (const b of c.plan.blocks) if (mine.has(b.key) && single(b.key) && inUsed(b)) out.timed.push({ key: b.key, start: b.start, end: b.end });
  if (c.kind === "moveOthers")
    for (const k of c.moved) {
      const last = c.plan.blocks.filter((b) => b.key === k).map((b) => b.end).sort().reverse()[0];
      if (last) out.deadlines.push({ key: k, date: dayIn(Date.parse(last) - 1, zone) });
    }
  return out;
}
