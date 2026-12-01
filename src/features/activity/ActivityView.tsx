import { History } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "../../components/ui/Dialog";
import { EmptyState } from "../../components/ui/EmptyState";
import { PageHead } from "../../components/ui/PageHead";
import { Segmented } from "../../components/ui/Segmented";
import { filterEntries, groupEntries, SOURCE_FILTERS, SOURCE_FILTER_LABEL, sourceName, undoText, type SourceFilter } from "../../domain/changeHistory";
import type { Activity } from "../../domain/types";
import { loadFeed, undoChange, undoEntries } from "../../stores/changeUndo";
import { useData } from "../../stores/data";
import { confirm, openTask, toast, useUi } from "../../stores/ui";
import { ActivityEntry } from "./ActivityEntry";

const FILTER_OPTIONS = SOURCE_FILTERS.map((value) => ({ value, label: SOURCE_FILTER_LABEL[value] }));

/** Activity (D371, D378): recent changes to tasks, newest first, grouped by source, each with Undo. */
export function ActivityView() {
  const tasks = useData((s) => s.tasks);
  const lists = useData((s) => s.lists);
  const link = useUi((s) => s.activityLink);
  const [feed, setFeed] = useState<Activity[]>([]);
  const [filter, setFilter] = useState<SourceFilter>("all");
  const reload = useCallback(() => void loadFeed().then(setFeed), []);
  useEffect(reload, [reload, tasks]);

  const groups = useMemo(() => groupEntries(filterEntries(feed, filter, link)), [feed, filter, link]);
  const listName = (id: string) => lists[id]?.name ?? "a removed list";

  const undoOne = async (id: string) => {
    let plan = await undoChange(id);
    if (plan.kind === "conflict") {
      const n = plan.newer.length;
      if (!(await confirm("A later change touched this", `${undoText(plan)}. Undo ${n === 1 ? "that change" : `those ${n} changes`} first?`, `Undo these ${n + 1} changes too`))) return;
      plan = await undoChange(id, true);
    }
    toast(undoText(plan));
    reload();
  };
  const undoGroup = async (ids: string[]) => {
    const n = await undoEntries(ids);
    toast(n === ids.length ? `Undid ${n} changes` : `Undid ${n} of ${ids.length} changes`);
    reload();
  };

  return (
    <div className="h-full overflow-y-auto px-[var(--gutter)] pb-10 pt-[26px]">
      <div className="mb-5">
        <PageHead title="Activity" sub="Recent changes to your tasks, and who or what made them. Kept for 90 days.">
          {link && (
            <Button variant="secondary" onClick={() => useUi.setState({ activityLink: null })}>
              Show all sources
            </Button>
          )}
        </PageHead>
      </div>
      {!link && (
        <div className="mb-5">
          <Segmented name="activity-source" label="Source" value={filter} options={FILTER_OPTIONS} onChange={setFilter} />
        </div>
      )}
      {!groups.length ? (
        <EmptyState icon={History} title="No changes here">
          {link ? "This Connection hasn't changed any tasks." : "Changes to your tasks show up here."}
        </EmptyState>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => {
            const undoable = g.entries.filter((e) => e.log && !e.log.undoneAt).map((e) => e.id);
            return (
              <section key={g.entries[0].id} className="card !p-0">
                <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-2">
                  <h3 className="t-label">
                    {g.source ? sourceName(g.source) : "Older app"}
                    {g.entries.length > 1 && ` · ${g.entries.length} changes`}
                  </h3>
                  {undoable.length > 1 && (
                    <Button variant="secondary" onClick={() => void undoGroup(undoable)}>
                      Undo all
                    </Button>
                  )}
                </header>
                <ul className="divide-y divide-border">
                  {g.entries.map((e) => (
                    <ActivityEntry
                      key={e.id}
                      entry={e}
                      title={tasks[e.taskId]?.title ?? "A removed task"}
                      listName={listName}
                      onOpen={() => tasks[e.taskId] && openTask(e.taskId)}
                      onUndo={() => void undoOne(e.id)}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
