import { useMemo } from "react";
import { studyLine } from "../../domain/study";
import type { Task } from "../../domain/types";
import { updateTask, useData } from "../../stores/data";
import { planStudying } from "../../stores/study";

/** "Plan studying" on an exam or assignment (D374): turns the generated study sessions on or off and shows their progress. */
export function StudyControl({ task: t }: { task: Task }) {
  const tasks = useData((s) => s.tasks);
  const sessions = useMemo(() => Object.values(tasks).filter((x) => x.generatedFrom === t.id), [tasks, t.id]);
  if (t.study.kind !== "plan") return null;
  const plan = t.study;
  const on = !plan.paused;
  const toggle = () => {
    updateTask(t.id, { study: { ...plan, paused: on } });
    void planStudying();
  };
  const progress = studyLine(sessions, plan.targetMin);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-[30px] text-[length:var(--fs-sm)] text-muted">
      <button type="button" role="switch" aria-checked={on} onClick={toggle} className={`btn btn-ghost btn-sm ${on ? "is-on text-accent-text" : ""}`}>
        Plan studying: {on ? "On" : "Off"}
      </button>
      {progress && <span className="tabular-nums">{progress}</span>}
    </div>
  );
}
