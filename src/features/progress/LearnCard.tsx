import { useMemo } from "react";
import { formatMinutes } from "../../domain/dates";
import { feedingPoints, learnDurations } from "../../domain/learnDurations";
import { useData } from "../../stores/data";
import { useFocus } from "../../stores/focus";
import { useMyTasks } from "../../stores/members";
import { useSettings } from "../../stores/settings";

/** How far off the user's Durations usually are, per list, from the finished tasks behind it (D373). Excluding a task has no storage yet. */
export function LearnCard() {
  const tasks = useMyTasks();
  const lists = useData((s) => s.lists);
  const sessions = useFocus((s) => s.sessions);
  const resetAt = useSettings((s) => s.settings.learn.resetAt);
  const rows = useMemo(() => {
    const all = Object.values(tasks);
    const sess = Object.values(sessions);
    const { byList } = learnDurations(all, sess, { resetAt });
    return Object.entries(byList).flatMap(([listId, l]) => (l.kind === "learned" ? [{ listId, l, fed: feedingPoints(all, sess, listId, resetAt) }] : []));
  }, [tasks, sessions, resetAt]);
  if (rows.length === 0) return null;
  return (
    <section className="card" aria-label="Estimate accuracy by list">
      <div className="card-h flex-wrap justify-start gap-x-3">
        <h3>Estimate accuracy</h3>
        <span className="text-[length:var(--fs-sm)] text-muted">by list, from your latest finished tasks</span>
      </div>
      <ul className="flex flex-col gap-2.5">
        {rows.map(({ listId, l, fed }) => (
          <li key={listId} className="text-[length:var(--fs-sm)]">
            <details>
              <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-x-3 rounded-control focus-visible:outline-2 focus-visible:outline-accent-text">
                <span className="font-medium">{lists[listId]?.name ?? "Deleted list"}</span>
                <span className="tabular-nums text-fg-2">
                  {Math.abs(l.factor - 1) < 0.05 ? "About right" : l.factor > 1 ? `Takes ${Math.round((l.factor - 1) * 100)}% longer` : `Takes ${Math.round((1 - l.factor) * 100)}% less`} · {l.count} tasks
                </span>
              </summary>
              <ul className="mt-2 flex flex-col gap-1 border-l border-border pl-3">
                {fed.map((p) => (
                  <li key={p.taskId} className="flex justify-between gap-3 tabular-nums">
                    <span className="min-w-0 truncate">{tasks[p.taskId]?.title}</span>
                    <span className="shrink-0 text-muted">
                      {formatMinutes(p.estimate)} planned, {formatMinutes(p.actual)} took
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
