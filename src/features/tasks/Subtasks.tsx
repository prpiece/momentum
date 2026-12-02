import { Trash2 } from "lucide-react";
import { TaskCheckbox } from "../../components/ui/TaskCheckbox";
import { MAX_SUBTASK_DEPTH, type Task } from "../../domain/types";
import { depthOf, reorderTask } from "../../stores/data";
import { openTask } from "../../stores/ui";
import { deleteTasks, toggleDone } from "./actions";
import { addField, InlineAdd } from "./InlineAdd";
import { useDerived } from "./selectors";
import { Reorderable, SortableItem } from "./Reorderable";

export function Subtasks({ task }: { task: Task }) {
  const derived = useDerived();
  const kids = derived.childrenOf(task.id);
  const canNest = depthOf(task.id) < MAX_SUBTASK_DEPTH;
  return (
    <section>
      <h3 className="t-label mb-1 mt-3 pl-0.5 text-muted">
        Subtasks {kids.length > 0 && <span className="tabular-nums">{kids.filter((k) => k.task.status !== "open").length}/{kids.length}</span>}
      </h3>
      <Reorderable ids={kids.map((k) => k.task.id)} onMove={(id, to) => reorderTask(id, to, kids.map((k) => k.task.id))}>
        {kids.map((k) => (
          <SortableItem key={k.task.id} id={k.task.id} label={k.task.title}>
            <TaskCheckbox status={k.task.status} priority={k.task.priority} onToggle={() => toggleDone(k.task.id, k.key)} label={`Complete ${k.task.title}`} size={16} />
            <button type="button" onClick={() => openTask(k.task.id, k.key)} className={`flex-1 truncate text-left text-[length:var(--fs-sm)] ${k.task.status !== "open" ? "text-muted line-through" : ""}`}>
              {k.task.title}
            </button>
            <button type="button" aria-label={`Delete ${k.task.title}`} title="Delete subtask" onClick={() => void deleteTasks([k.task.id], k.key)} className="btn btn-ghost icon-btn size-6 text-muted opacity-0 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100">
              <Trash2 size={14} strokeWidth={1.75} />
            </button>
          </SortableItem>
        ))}
      </Reorderable>
      {canNest ? (
        <InlineAdd defaults={{ parentId: task.id, listId: task.listId }} position="bottom" placeholder="+ Add subtask" label="Add subtask" className={addField} />
      ) : (
        <p className="mt-1 pl-0.5 text-[length:var(--fs-xs)] text-muted">Subtasks can nest up to {MAX_SUBTASK_DEPTH} levels.</p>
      )}
    </section>
  );
}
