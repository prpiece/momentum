import { useEffect, useState } from "react";
import { type Task } from "../../domain/types";
import { ensureTags, updateTask } from "../../stores/data";
import { useSettings } from "../../stores/settings";
import { editTask } from "./actions";
import { parseQuickAdd, tokenPatch, type ParsedTask } from "../../domain/quickAdd";
import { listByName, listNames } from "../../stores/quickAddSubmit";

/** The title field. Typing tokens over a task's title offers to apply them (FEAT-07); the typed title is saved as is first, so nothing is lost. */
export function TitleInput({ task, occurrenceKey }: { task: Task; occurrenceKey: string | null }) {
  const [v, setV] = useState(task.title);
  const [offer, setOffer] = useState<ParsedTask | null>(null);
  const smartParse = useSettings((s) => s.settings.smartParse);
  useEffect(() => setV(task.title), [task.title]);
  const commit = () => {
    const title = v.trim();
    if (!title || title === task.title) return;
    updateTask(task.id, { title });
    const p = smartParse ? parseQuickAdd(title, new Date(), true, listNames()) : null;
    setOffer(p && p.chips.length ? p : null);
  };
  const apply = () => {
    if (!offer) return;
    const patch = tokenPatch(offer, task, { tagIds: ensureTags, listId: (n) => listByName(n)?.id });
    setOffer(null);
    void editTask(task.id, patch, occurrenceKey);
  };
  return (
    <div className="min-w-0 flex-1">
      <textarea
      aria-label="Title"
      value={v}
      rows={1}
      onChange={(e) => setV(e.target.value.replace(/\n/g, ""))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className={`field-sizing-content min-h-8 w-full resize-none rounded-xs bg-transparent text-[length:var(--fs-xl)] font-semibold leading-[var(--lh-xl)] outline-none focus-visible:ring-2 focus-visible:ring-accent-text ${task.status !== "open" ? "text-muted line-through" : ""}`}
      />
      {offer && (
        <div role="group" aria-label="Apply tokens from the title" className="mt-1 flex flex-wrap items-center gap-1.5 text-[length:var(--fs-sm)]">
          <button type="button" onClick={apply} className="chip bg-accent-soft">
            Apply: {offer.chips.map((c) => c.text).join(", ")}
          </button>
          <button type="button" onClick={() => setOffer(null)} className="chip text-muted">
            Keep as text
          </button>
        </div>
      )}
    </div>
  );
}
