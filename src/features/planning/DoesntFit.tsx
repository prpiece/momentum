import { useMemo } from "react";
import { doesntFit, splitKey } from "../../domain/autoPlan";
import { todayLocal } from "../../domain/dates";
import { unplacedText, warningText } from "../../domain/planText";
import { useData } from "../../stores/data";
import { usePlan } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { openTask } from "../../stores/ui";

/** Tasks the last plan couldn't place, each with why and the minutes missing, plus over-limit days (D376). Nothing when all fits or auto-plan is off. */
export function DoesntFit() {
  const on = useSettings((s) => s.settings.autoPlan.on);
  const unplaced = usePlan((s) => s.unplaced);
  const warnings = usePlan((s) => s.warnings);
  const tasks = useData((s) => s.tasks);
  const list = useMemo(() => doesntFit(unplaced), [unplaced]);
  if (!on || (!list.length && !warnings.length)) return null;
  const today = todayLocal();
  const idOf = (key: string) => splitKey(key, (id) => !!tasks[id]);
  const title = (key: string) => tasks[idOf(key).taskId]?.title ?? "A task";
  return (
    <section aria-label="Doesn't fit" className="flex flex-col gap-1">
      <h3 className="t-label text-muted">Doesn't fit</h3>
      <ul className="flex flex-col">
        {list.map((u) => (
          <li key={u.key}>
            <button type="button" onClick={() => openTask(idOf(u.key).taskId, idOf(u.key).occurrenceKey)} className="flex w-full min-w-0 flex-col rounded-control px-2 py-1 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent-text">
              <span className="truncate text-[length:var(--fs-sm)] font-medium">{title(u.key)}</span>
              <span className="text-[length:var(--fs-xs)] text-muted">{unplacedText(u, today, title)}</span>
            </button>
          </li>
        ))}
        {warnings.map((w, i) => (
          <li key={i} className="px-2 py-1 text-[length:var(--fs-xs)] text-fg-2">
            {warningText(w, today, title)}
          </li>
        ))}
      </ul>
    </section>
  );
}
