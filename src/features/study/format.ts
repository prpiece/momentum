import { format } from "date-fns";
import { dateOrder, fromLocalDate } from "../../domain/dates";
import type { LocalDate } from "../../domain/types";

/** "Tue 22 Dec" (or "Tue Dec 22" with month-first dates). */
export const dayLabel = (d: LocalDate | Date) => format(typeof d === "string" ? fromLocalDate(d) : d, dateOrder() === "mdy" ? "EEE MMM d" : "EEE d MMM");

/** "in 21 days", "tomorrow", "today", "2 days ago". */
export function inDays(n: number): string {
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}
