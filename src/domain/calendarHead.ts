import { format, getWeek } from "date-fns";
import type { CalItem } from "./calendar";
import { fromLocalDate } from "./dates";
import type { CalView, LocalDate, WeekStart } from "./types";

/** Open tasks dated in the month of `anchor` (a month view's "5 deadlines"). */
export function deadlinesInMonth(items: CalItem[], anchor: LocalDate): number {
  const month = anchor.slice(0, 7);
  return items.filter((i) => i.source === "task" && i.allDay && !i.done && i.startDate.slice(0, 7) === month).length;
}

/** The calendar PageHead's title and grey line: "December 2026" over "Week 49 · 30 Nov – 6 Dec" (PLAN D385). */
export function calendarHead(view: CalView, days: LocalDate[], anchor: LocalDate, weekStart: WeekStart, deadlines: number): { title: string; sub: string } {
  const a = fromLocalDate(days[0]);
  const b = fromLocalDate(days[days.length - 1]);
  const mid = fromLocalDate(view === "month" ? anchor : days[Math.floor(days.length / 2)]);
  const title = format(mid, "MMMM yyyy");
  const range = days.length === 1 ? format(a, "EEEE d MMM") : `${format(a, "d MMM")} – ${format(b, "d MMM")}`;
  if (view === "month") return { title, sub: deadlines === 0 ? "No deadlines" : `${deadlines} ${deadlines === 1 ? "deadline" : "deadlines"}` };
  if (view === "week" && days.length === 7) return { title, sub: `Week ${getWeek(a, { weekStartsOn: weekStart })} · ${range}` };
  return { title, sub: range };
}
