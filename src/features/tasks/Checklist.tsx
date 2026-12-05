import { arrayMove } from "@dnd-kit/sortable";
import { Check, X } from "lucide-react";
import { useState } from "react";
import { type Task } from "../../domain/types";
import { uid, updateTask } from "../../stores/data";
import { addField } from "./InlineAdd";
import { Reorderable, SortableItem } from "./Reorderable";

export function Checklist({ task }: { task: Task }) {
  const [draft, setDraft] = useState("");
  const items = task.checklist;
  const set = (checklist: Task["checklist"]) => updateTask(task.id, { checklist });
  return (
    <section>
      <h3 className="t-label mb-1 mt-3 pl-0.5 text-muted">
        Checklist {items.length > 0 && <span className="tabular-nums">{items.filter((i) => i.done).length}/{items.length}</span>}
      </h3>
      <Reorderable ids={items.map((i) => i.id)} onMove={(id, to) => set(arrayMove(items, items.findIndex((i) => i.id === id), to))}>
        {items.map((it) => (
          <SortableItem key={it.id} id={it.id} label={it.title}>
            <button
              type="button"
              role="checkbox"
              aria-checked={it.done}
              aria-label={it.title}
              onClick={(e) => e.detail < 2 && set(items.map((x) => (x.id === it.id ? { ...x, done: !x.done } : x)))}
              className="check sm"
            >
              <Check strokeWidth={2.75} />
            </button>
            <input
              key={it.title}
              defaultValue={it.title}
              onBlur={(e) => (e.target.value.trim() ? e.target.value !== it.title : ((e.target.value = it.title), false)) && set(items.map((x) => (x.id === it.id ? { ...x, title: e.target.value } : x)))}
              className={`h-7 flex-1 rounded-xs bg-transparent text-[length:var(--fs-sm)] outline-none focus-visible:ring-2 focus-visible:ring-accent-text ${it.done ? "text-muted line-through" : ""}`}
              aria-label="Checklist item"
            />
            <button type="button" aria-label="Remove item" onClick={() => set(items.filter((x) => x.id !== it.id))} className="btn btn-ghost icon-btn size-6 text-muted opacity-0 focus-visible:opacity-100 group-hover:opacity-100">
              <X size={14} strokeWidth={1.75} />
            </button>
          </SortableItem>
        ))}
      </Reorderable>
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && draft.trim()) {
            set([...items, { id: uid(), title: draft.trim(), done: false }]);
            setDraft("");
          }
        }}
        placeholder="+ Add item"
        aria-label="Add checklist item"
        className={addField}
      />
    </section>
  );
}
