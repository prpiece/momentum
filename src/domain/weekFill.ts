import type { HourRange } from "./autoPlan";

/*
 * "What fills your week?" (PLAN D385, brief-students.md): onboarding's first question, changeable in Settings → General.
 * It changes only words, default planning hours, sample data and onboarding step 3, never features or data. Pure.
 */
export const WEEK_FILLS = ["studying", "working", "both", "life"] as const;
export type WeekFill = (typeof WEEK_FILLS)[number];

export const WEEK_FILL_LABEL: Record<WeekFill, string> = { studying: "Studying", working: "Working", both: "Both", life: "Mostly life" };

export type Vocab = {
  /** The sidebar group and the list page's crumb: "Courses" or "Lists". */
  lists: string;
  /** Today's card of deadlines: "Deadlines" or "Due soon". */
  deadlines: string;
  /** The planning action on a deadline: "Plan studying" or "Plan the work". */
  plan: string;
  /** A planned piece of a deadline: "session" or "block". */
  session: string;
};

const STUDY: Vocab = { lists: "Courses", deadlines: "Deadlines", plan: "Plan studying", session: "session" };
const WORK: Vocab = { lists: "Lists", deadlines: "Due soon", plan: "Plan the work", session: "block" };

/** Not answered yet (null) reads like Working: nobody is called a student who didn't say so. */
export function vocab(fill: WeekFill | null): Vocab {
  return fill === "studying" || fill === "both" ? STUDY : WORK;
}

const range = (start: string, end: string): HourRange[] => [{ start, end }];

/** The planning hours each answer starts with, Sunday first (index 0), as `AutoPlanSettings.workingHours`. */
export function planningHours(fill: WeekFill): HourRange[][] {
  const day = fill === "working" ? range("09:00", "17:00") : fill === "life" ? range("08:00", "20:00") : range("09:00", "21:00");
  const on = (i: number) => (fill === "working" ? i >= 1 && i <= 5 : fill === "studying" ? i >= 1 : true);
  return Array.from({ length: 7 }, (_, i) => (on(i) ? day : []));
}

/** "09:00–17:00, Mon–Fri": the planning hours in one line (24-hour, as the mock). */
export function planningHoursLabel(hours: HourRange[][]): string {
  const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday first
  const days = ORDER.filter((i) => hours[i]?.length);
  if (!days.length) return "No planning hours";
  const first = hours[days[0]][0];
  const same = days.every((i) => hours[i].length === 1 && hours[i][0].start === first.start && hours[i][0].end === first.end);
  const inARow = days.every((d, k) => k === 0 || ORDER.indexOf(d) === ORDER.indexOf(days[k - 1]) + 1);
  const run = days.length === 7 ? "every day" : inARow ? `${NAMES[days[0]]}–${NAMES[days[days.length - 1]]}` : days.map((d) => NAMES[d]).join(", ");
  return same ? `${first.start}–${first.end}, ${run}` : `Varies, ${run}`;
}
