import { useMemo } from "react";
import { todayLocal } from "../../domain/dates";
import { isDoneOn, isDueToday } from "../../domain/habits";
import { useHabits, valuesOf } from "../../stores/habits";
import { useSettings } from "../../stores/settings";
import { go, openContextMenu } from "../../stores/ui";
import { CheckinButton } from "../habits/CheckinButton";
import { habitMenu } from "../habits/habitMenu";

/** Today's habits (mock 00): "2 of 4 today" and a two-column grid of check-ins. */
export function HabitsCard() {
  const habits = useHabits((s) => s.habits);
  const checkins = useHabits((s) => s.checkins);
  const ws = useSettings((s) => s.settings.weekStart);
  const today = todayLocal();
  const due = useMemo(
    () => Object.values(habits).filter((h) => isDueToday(h, valuesOf(checkins[h.id]), today, ws)).sort((a, b) => a.sortOrder - b.sortOrder),
    [habits, checkins, today, ws],
  );
  if (!due.length) return null;
  const done = due.filter((h) => isDoneOn(h, valuesOf(checkins[h.id]), today, ws)).length;
  return (
    <section aria-label="Today's habits" className="mt-1.5 flex flex-col gap-2.5 border-t border-bg pt-3.5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[length:var(--fs-base)] font-semibold">Habits</h2>
        <span className="text-[12.5px] text-fg-2 tabular-nums">
          {done} of {due.length} today
        </span>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {due.map((h) => {
          const isDone = isDoneOn(h, valuesOf(checkins[h.id]), today, ws);
          return (
            <div key={h.id} onContextMenu={(e) => openContextMenu(e, habitMenu(h, today))} className="flex h-9 min-w-0 items-center gap-2 rounded-[10px] border border-border bg-surface px-2.5">
              <CheckinButton habit={h} date={today} size={18} />
              <button type="button" onClick={() => go("habits")} className={`min-w-0 truncate rounded-xs text-left text-[length:var(--fs-sm)] hover:underline ${isDone ? "text-muted" : "text-fg"}`}>
                {h.name}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
