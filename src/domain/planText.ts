import type { PlanWarning, Unplaced, UnplacedReason } from "./autoPlan";
import { formatMinutes, formatTime, relativeDayLabel, toLocalDate } from "./dates";
import type { Instant, LocalDate, Settings } from "./types";

/* Words for the "Doesn't fit" list and the plan's warnings (PLAN D376). Pure, so both apps say the same thing. */

export function reasonText(r: UnplacedReason, today: LocalDate, title: (key: string) => string): string {
  switch (r.kind) {
    case "noDuration": return "Needs a duration";
    case "deadlinePassed": return `Deadline passed (${relativeDayLabel(r.deadline, today)})`;
    case "noTimeBeforeDeadline": return `No free time before ${relativeDayLabel(r.deadline, today)}`;
    case "noFreeTime": return "No free time in the plan window";
    case "windowTooShort": return "Longer than your working hours allow";
    case "blocked": return `Blocked by ${title(r.by)}`;
  }
}

/** "Essay: 2h short. No free time before Fri". */
export const unplacedText = (u: Unplaced, today: LocalDate, title: (key: string) => string) =>
  `${u.missingMin ? `${formatMinutes(u.missingMin)} short. ` : ""}${reasonText(u.reason, today, title)}`;

export function warningText(w: PlanWarning, today: LocalDate, title: (key: string) => string): string {
  switch (w.kind) {
    case "dayOverCap": return `${relativeDayLabel(w.date, today)} is planned for ${formatMinutes(w.minutes)}, over your ${formatMinutes(w.cap)} limit`;
    case "late": return `${title(w.key)} is planned ${formatMinutes(w.lateMin)} after its deadline (${relativeDayLabel(w.deadline, today)})`;
    case "handPlacedOverlap": return `${title(w.key)} overlaps ${w.with === null ? "a calendar event" : title(w.with)}`;
  }
}

/** "9:00" for a block today, "Tue 9:00" otherwise: the time a plan block gives its task in Today and Upcoming. */
export function plannedWhen(b: { start: Instant }, today: LocalDate, timeFormat: Settings["timeFormat"]): string {
  const start = new Date(b.start);
  const day = toLocalDate(start);
  return day === today ? formatTime(start, timeFormat) : `${relativeDayLabel(day, today)} ${formatTime(start, timeFormat)}`;
}

/** Quick add's "Plan time for it" (v2, mock 04): an entry with a date and an hour or more of work reads as a deadline. */
export function deadlineHint(
  p: { schedule: { kind: string; date?: LocalDate; start?: Instant }; deadline: LocalDate | null; durationMin: number | null },
  today: LocalDate,
  timeFormat: Settings["timeFormat"],
  blockMin = 60,
): string | null {
  if (!p.durationMin || p.durationMin < 60) return null;
  const s = p.schedule;
  const due = p.deadline ? relativeDayLabel(p.deadline, today)
    : s.kind === "timed" && s.start ? `${relativeDayLabel(toLocalDate(new Date(s.start)), today)} ${formatTime(new Date(s.start), timeFormat)}`
    : s.kind === "day" && s.date ? relativeDayLabel(s.date, today)
    : null;
  if (!due) return null;
  const n = Math.ceil(p.durationMin / blockMin);
  return `Looks like a deadline. ${formatMinutes(p.durationMin)} in ${n} ${n === 1 ? "block" : "blocks"} before ${due}.`;
}
