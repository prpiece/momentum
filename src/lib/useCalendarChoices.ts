import { useEffect, useMemo, useState } from "react";
import { calendarChoices } from "../domain/calendarChoices";
import { useData } from "../stores/data";
import { useSubscriptions } from "../stores/subscriptions";
import * as api from "./sync/calendar";

/** The calendars the planner reads all-day events from. Connected accounts load when signed in; without them the rest still lists. */
export function useCalendarChoices() {
  const events = useData((s) => s.events);
  const subs = useSubscriptions((s) => s.subs);
  const [linked, setLinked] = useState<api.CalendarAccount[]>([]);
  useEffect(() => void api.calendarAccounts().then(setLinked, () => undefined), []);
  return useMemo(() => calendarChoices(Object.values(events), Object.values(subs), linked), [events, subs, linked]);
}
