import { calendarDefault, calendarOf, type AllDay } from "./autoPlan";
import type { CalendarEvent, CalProvider } from "./types";

export type CalendarChoice = { id: string; name: string; /** What an all-day event does here when the user hasn't chosen. */ fallback: AllDay };

const PROVIDER_NAME: Record<CalProvider, string> = { google: "Google Calendar", microsoft: "Outlook" };

/**
 * Every calendar whose all-day events the planner reads (D369 `calendar.allDay` keys): Momentum's own, each
 * subscription, each connected provider calendar, and any calendar that only shows up on events (named by its
 * provider while the account list is unavailable, e.g. offline).
 */
export function calendarChoices(
  events: Iterable<CalendarEvent>,
  subs: readonly { id: string; name: string }[],
  linked: readonly { provider: CalProvider; calendars: readonly { id: string; name: string }[] }[],
): CalendarChoice[] {
  const names = new Map<string, string>([["local", "Momentum"]]);
  for (const s of subs) names.set(`sub:${s.id}`, s.name);
  for (const a of linked) for (const c of a.calendars) names.set(`${a.provider}:${c.id}`, c.name);
  for (const e of events) {
    const id = calendarOf(e);
    if (!e.deletedAt && !names.has(id)) names.set(id, e.link ? PROVIDER_NAME[e.link.provider] : id);
  }
  return [...names].map(([id, name]) => ({ id, name, fallback: calendarDefault(id.split(":").slice(1).join(":")) }));
}
