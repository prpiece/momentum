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
  /** The planning action on a deadline: "Plan studying" when the week is only study, otherwise the neutral "Plan time". */
  plan: string;
  /** A planned piece of a deadline: "session" or "block". */
  session: string;
};

const STUDY: Vocab = { lists: "Courses", deadlines: "Deadlines", plan: "Plan time", session: "session" };
const WORK: Vocab = { lists: "Lists", deadlines: "Due soon", plan: "Plan time", session: "block" };

/** Not answered yet (null) reads like Working: nobody is called a student who didn't say so. */
export function vocab(fill: WeekFill | null): Vocab {
  return fill === "studying" ? { ...STUDY, plan: "Plan studying" } : fill === "both" ? STUDY : WORK;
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

/** True when `hours` are still what `fill` would set, so changing the answer may move them (the user hasn't edited them). */
export const followsFill = (hours: HourRange[][], fill: WeekFill | null): boolean => JSON.stringify(hours) === JSON.stringify(planningHours(fill ?? "working"));

const DAY_PHRASE = (hours: HourRange[][]): string => {
  const on = hours.map((d, i) => (d.length ? i : -1)).filter((i) => i >= 0);
  if (on.length === 7) return "every day";
  const monFirst = [1, 2, 3, 4, 5, 6, 0].filter((i) => on.includes(i));
  if (monFirst.join() === "1,2,3,4,5") return "Monday to Friday";
  if (monFirst.join() === "1,2,3,4,5,6") return "Monday to Saturday";
  return "on your chosen days";
};

/** The hours and days an answer plans in, as words: `{ start: "09:00", end: "17:00", days: "Monday to Friday" }`. */
export function fillHours(fill: WeekFill): { start: string; end: string; days: string } {
  const h = planningHours(fill);
  const r = h.find((d) => d.length)?.[0] ?? { start: "09:00", end: "17:00" };
  return { ...r, days: DAY_PHRASE(h) };
}

/** The note under "What fills your week" after a switch (mock 31). `movedHours`: planning hours followed the answer. */
export function fillSwitchNote(prev: WeekFill | null, next: WeekFill, movedHours: boolean): string {
  const [a, b] = [vocab(prev).lists, vocab(next).lists];
  const h = fillHours(next);
  const names = a !== b ? `${a} are now called ${b}` : "";
  const plan = movedHours ? `planning runs ${h.start}–${h.end}, ${h.days}` : "your planning hours stay as you set them";
  const body = names ? `${names}, and ${plan}` : plan[0].toUpperCase() + plan.slice(1);
  return `Switched to ${WEEK_FILL_LABEL[next]}. ${body}. Your tasks didn't change.`;
}

/** Onboarding's live preview caption (mock 23): what the answer changes. */
export function fillPreviewLine(fill: WeekFill): string {
  const h = fillHours(fill);
  const hours = `${h.start.replace(/^0/, "")}–${h.end.replace(/^0/, "")}, ${h.days}`;
  return fill === "studying" || fill === "both"
    ? `Lists are called Courses, deadlines get study sessions, and planning runs ${hours}.`
    : `Lists stay Lists, due dates get work blocks, and planning runs ${hours}.`;
}

/** The Sample data button's label: the sample week that fits the answer. */
export const sampleWeekLabel = (fill: WeekFill | null): string => (fill === "studying" || fill === "both" ? "Add a student week" : fill === "life" ? "Add a sample week" : "Add a work week");
