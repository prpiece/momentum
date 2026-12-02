import { Hourglass } from "lucide-react";
import { useMemo } from "react";
import { type Task } from "../../domain/types";
import { useData } from "../../stores/data";
import { openTask } from "../../stores/ui";
import { blockedBy } from "../../domain/waiting";

/** Open tasks waiting on this one (FEAT-21); finishing it frees them. */
export function Blocking({ task }: { task: Task }) {
  const tasks = useData((s) => s.tasks);
  const waiters = useMemo(() => blockedBy(task.id, tasks), [task.id, tasks]);
  if (!waiters.length) return null;
  return (
    <section>
      <h3 className="t-label mb-1 mt-3 pl-0.5 text-muted">
        Blocking <span className="tabular-nums">{waiters.length}</span>
      </h3>
      <ul className="space-y-0.5">
        {waiters.map((w) => (
          <li key={w.id}>
            <button type="button" onClick={() => openTask(w.id)} className="flex h-[var(--row-compact)] w-full items-center gap-2 rounded-control px-2 text-left text-[length:var(--fs-sm)] hover:bg-surface-2">
              <Hourglass size={14} strokeWidth={1.75} className="shrink-0 text-muted" />
              <span className="truncate">{w.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
