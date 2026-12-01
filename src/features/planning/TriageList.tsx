import { useEffect, useRef, useState } from "react";
import { formatMinutes, relativeDayLabel, taskMinutes, todayLocal } from "../../domain/dates";
import type { Triage } from "../../domain/planDay";
import type { TaskVM } from "../../domain/taskViews";
import { typing } from "../../lib/shortcuts";
import { useData } from "../../stores/data";

const KEYS: Record<string, Triage> = { k: "keep", t: "tomorrow", s: "someday", d: "drop" };
const LABEL: Record<Triage, string> = { keep: "Keep", tomorrow: "Tomorrow", someday: "Someday", drop: "Drop" };

/**
 * One row per task with a segmented Today / Tomorrow / Someday / Drop choice (Plan my day, Shut down). The choice
 * is only recorded here (`onChoose`); the caller applies it when the flow finishes. K T S D set the highlighted
 * row's choice, on the keyboard or after hovering or focusing a row, and move on to the next.
 */
export function TriageList({ items, options, choices, onChoose, keepLabel = "Keep", note }: { items: readonly TaskVM[]; options: readonly Triage[]; choices: ReadonlyMap<string, Triage>; onChoose: (vm: TaskVM, a: Triage) => void; keepLabel?: string; note?: (vm: TaskVM) => string }) {
  const lists = useData((s) => s.lists);
  const [curId, setCurId] = useState<string | null>(null);
  const root = useRef<HTMLUListElement>(null);
  const cur = items.find((vm) => vm.task.id === curId) ?? items[0];
  const today = todayLocal();
  const choose = (vm: TaskVM, a: Triage) => {
    onChoose(vm, a);
    const i = items.indexOf(vm);
    setCurId(items[i + 1]?.task.id ?? vm.task.id);
  };
  // Re-bound each render: the handler closes over the current row.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = KEYS[e.key.toLowerCase()];
      if (!cur || !a || !options.includes(a) || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      // Stacked dialogs (as in Dialog.tsx): only react when this list sits in the topmost dialog or menu.
      const top = [...document.querySelectorAll("[role=dialog], [role=menu]")].pop();
      if (top && top !== root.current?.closest("[role=dialog], [role=menu]")) return;
      e.preventDefault();
      choose(cur, a);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  return (
    <ul ref={root} className="flex flex-col gap-2.5">
      {items.map((vm) => {
        const t = vm.task;
        const min = taskMinutes({ schedule: vm.schedule, durationMin: t.durationMin });
        const sub = [lists[t.listId]?.name, min ? formatMinutes(min) : null, note?.(vm) ?? (vm.date ? relativeDayLabel(vm.date, today) : null)].filter(Boolean).join(" · ");
        return (
          <li
            key={`${t.id}:${vm.key ?? ""}`}
            onPointerEnter={() => setCurId(t.id)}
            onFocus={() => setCurId(t.id)}
            className={`flex items-center justify-between gap-3 rounded-card border py-2.5 pl-3.5 pr-2.5 max-[719px]:flex-col max-[719px]:items-stretch ${cur === vm ? "border-border-strong" : "border-border"}`}
          >
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate font-semibold">{t.title}</span>
              <span className="flex items-center gap-1.5 text-[length:var(--fs-sm)] text-fg-2">
                <span aria-hidden="true" className="h-[7px] w-[7px] shrink-0 rounded-[2px]" style={{ background: lists[t.listId]?.color ?? "var(--border-strong)" }} />
                <span className="truncate">{sub}</span>
              </span>
            </span>
            <span className="seg shrink-0" role="group" aria-label={`Move ${t.title}`}>
              {options.map((a) => (
                <button key={a} type="button" aria-pressed={choices.get(t.id) === a} aria-keyshortcuts={a === "keep" ? "K" : a[0].toUpperCase()} className={`seg-item ${choices.get(t.id) === a ? "is-on" : ""}`} onClick={() => choose(vm, a)}>
                  {a === "keep" ? keepLabel : LABEL[a]}
                </button>
              ))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
