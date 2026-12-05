import { useDraggable } from "@dnd-kit/core";
import { CalendarDays, ChevronDown, Keyboard, Lightbulb, Megaphone, Mic, Smartphone, Sun, Trash2, Zap } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Keys } from "../../components/ui/Keys";
import { MenuItem, Popover, useMenu } from "../../components/ui/Popover";
import { TaskCheckbox } from "../../components/ui/TaskCheckbox";
import { createdEntries } from "../../db/repo";
import { addDaysLocal, relativeDayLabel, toLocalDate, todayLocal } from "../../domain/dates";
import { originLines } from "../../domain/inboxOrigin";
import { parseQuickAdd } from "../../domain/quickAdd";
import type { TaskVM } from "../../domain/taskViews";
import type { LocalDate, Task } from "../../domain/types";
import { rowKeys } from "../../lib/dnd";
import { canEdit, updateTask, useData } from "../../stores/data";
import { openSettingsPage, useSettings } from "../../stores/settings";
import { go, openContextMenu, openTask } from "../../stores/ui";
import { confirmShareMove } from "../friends/moveGuard";
import { deleteTasks, toggleDone } from "./actions";
import { openPlanStudying } from "./studyHook";
import { taskMenu } from "./taskMenu";

/** "CommandOrControl+Shift+A" as the keycaps' "Ctrl Shift A". */
const acceleratorKeys = (acc: string) => acc.split("+").map((p) => (/^(CommandOrControl|CmdOrCtrl|Control)$/i.test(p) ? "Ctrl" : p)).join(" ");

/** The date a task's own deadline or words point at, if it reads like a deadline. */
function deadlineHint(t: Task, names: readonly string[]): LocalDate | null {
  return t.deadline ?? parseQuickAdd(t.title, new Date(), true, names).deadline;
}

/** The origin line per open Inbox task ("From Discord"): only what the creation history records. */
export function useInboxOrigins(ids: readonly string[]): Record<string, string> {
  const key = ids.join(",");
  const [origins, setOrigins] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    void createdEntries(key ? key.split(",") : []).then((e) => live && setOrigins(originLines(e))).catch(() => undefined);
    return () => void (live = false);
  }, [key]);
  return origins;
}

/** The Inbox as cards (v2, mock 02): each open task with a Course and a Day picker and quick actions. */
export function InboxCards({ open, origins }: { open: TaskVM[]; origins: Record<string, string> }) {
  const lists = useData((s) => s.lists);
  const names = useMemo(() => Object.values(lists).map((l) => l.name), [lists]);
  return (
    <div className="flex min-h-0 flex-1 gap-8 overflow-y-auto px-[var(--gutter)] pb-24 pt-2 max-[1000px]:flex-col">
      <section className="flex min-w-0 flex-1 flex-col gap-3" role="list" aria-label="Inbox">
        {open.map((vm) => (
          <InboxCard key={vm.task.id} vm={vm} origin={origins[vm.task.id]} names={names} />
        ))}
        <p className="mt-1 text-[length:var(--fs-sm)] text-muted">Give each one a course and a day and it moves there. An empty Inbox means nothing got lost.</p>
      </section>
      <WaysIn />
    </div>
  );
}

function InboxCard({ vm, origin, names }: { vm: TaskVM; origin?: string; names: readonly string[] }) {
  const t = vm.task;
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: `inbox:${t.id}`, data: { type: "task", id: t.id, key: vm.key, container: "inbox", date: undefined } });
  const hint = useMemo(() => deadlineHint(t, names), [t, names]);
  const today = todayLocal();
  const day = t.schedule.kind === "day" ? t.schedule.date : t.schedule.kind === "timed" ? toLocalDate(new Date(t.schedule.start)) : null;
  const list = useData((s) => s.lists[t.listId]);
  const course = list && list.id !== "inbox" ? list : null;
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      role="listitem"
      data-task-id={t.id}
      onKeyDown={rowKeys(() => openTask(t.id, vm.key), listeners?.onKeyDown)}
      onContextMenu={(e) => openContextMenu(e, taskMenu(t.id, vm.key))}
      className={`flex flex-col gap-3 rounded-card border border-border bg-surface px-4 py-3.5 outline-none focus-visible:ring-2 focus-visible:ring-accent-text ${isDragging ? "opacity-40" : ""}`}
    >
      <div className="flex items-start gap-3">
        <span className="mt-px">
          <TaskCheckbox status={t.status} priority={t.priority} onToggle={() => toggleDone(t.id, vm.key)} label={`Complete ${t.title}`} size={20} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <button type="button" onClick={() => openTask(t.id, vm.key)} className="rounded-xs text-left text-[length:var(--fs-base)] font-semibold">
            {t.title || <span className="text-muted">Untitled</span>}
          </button>
          {origin && (
            <span className="flex items-center gap-1.5 text-[length:var(--fs-sm)] text-fg-2">
              <Megaphone size={14} strokeWidth={1.75} aria-hidden /> {origin}
            </span>
          )}
        </div>
        <button type="button" aria-label={`Delete ${t.title}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => void deleteTasks([t.id], vm.key)} className="btn btn-ghost icon-btn size-7 text-muted hover:text-danger">
          <Trash2 size={16} strokeWidth={1.75} />
        </button>
      </div>
      {hint && (
        <div className="ml-8 flex items-center gap-2 rounded-control bg-surface-2 px-3 py-2 text-[length:var(--fs-sm)] text-fg-2">
          <Lightbulb size={14} strokeWidth={1.75} aria-hidden /> Reads like a deadline: {relativeDayLabel(hint, today)}.
        </div>
      )}
      <div className="ml-8 flex flex-wrap items-center gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
        <CoursePicker task={t} course={course} />
        <DayPicker task={t} day={day} />
        {hint ? (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              if (!t.deadline) updateTask(t.id, { deadline: hint });
              openPlanStudying(t.id);
            }}
          >
            <Zap size={14} strokeWidth={1.75} /> Plan study time
          </button>
        ) : (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => updateTask(t.id, { schedule: { kind: "day", date: today } })}>
            <Sun size={14} strokeWidth={1.75} /> Do today
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-sm text-fg-2" onClick={() => updateTask(t.id, { schedule: { kind: "someday" } })}>
          Someday
        </button>
      </div>
    </div>
  );
}

function CoursePicker({ task: t, course }: { task: Task; course: { name: string; color: string | null } | null }) {
  const m = useMenu();
  const lists = useData((s) => s.lists);
  const choices = useMemo(() => Object.values(lists).filter((l) => l.id !== "inbox" && !l.archived && canEdit(l.id)).sort((a, b) => a.sortOrder - b.sortOrder), [lists]);
  return (
    <>
      <button ref={m.anchor} type="button" aria-haspopup="menu" aria-expanded={m.open} aria-label={`Course: ${course?.name ?? "none"}`} onClick={m.toggle} className={`btn btn-secondary btn-sm ${course ? "" : "text-muted"}`}>
        <span className="size-[7px] rounded-[2px]" style={{ background: course?.color ?? "transparent", border: course?.color ? undefined : "1px solid var(--border-strong)" }} />
        <span className="max-w-40 truncate">{course?.name ?? "Course"}</span> <ChevronDown size={14} strokeWidth={1.75} />
      </button>
      {m.open && (
        <Popover anchor={m.anchor} onClose={m.close}>
          <div role="menu" className="max-h-64 min-w-48 overflow-y-auto">
            {choices.length === 0 && <p className="px-3 py-2 text-[length:var(--fs-sm)] text-muted">Nothing to file it under yet.</p>}
            {choices.map((l) => (
              <MenuItem key={l.id} onSelect={() => (m.close(), void confirmShareMove("list", l.id, "this task", t.listId).then((ok) => ok && updateTask(t.id, { listId: l.id })))}>
                {l.name}
              </MenuItem>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}

function DayPicker({ task: t, day }: { task: Task; day: LocalDate | null }) {
  const m = useMenu();
  const today = todayLocal();
  const set = (date: LocalDate) => (m.close(), updateTask(t.id, { schedule: { kind: "day", date } }));
  return (
    <>
      <button ref={m.anchor} type="button" aria-haspopup="menu" aria-expanded={m.open} aria-label={`Day: ${day ? relativeDayLabel(day, today) : "none"}`} onClick={m.toggle} className={`btn btn-secondary btn-sm ${day ? "" : "text-muted"}`}>
        <CalendarDays size={14} strokeWidth={1.75} /> {day ? relativeDayLabel(day, today) : "Day"} <ChevronDown size={14} strokeWidth={1.75} />
      </button>
      {m.open && (
        <Popover anchor={m.anchor} onClose={m.close}>
          <div role="menu" className="min-w-48">
            <MenuItem onSelect={() => set(today)}>Today</MenuItem>
            <MenuItem onSelect={() => set(addDaysLocal(today, 1))}>Tomorrow</MenuItem>
            <MenuItem onSelect={() => set(addDaysLocal(today, 7))}>Next week</MenuItem>
          </div>
          <label className="flex items-center gap-2 border-t border-border px-3 py-2 text-[length:var(--fs-sm)] text-fg-2">
            Pick a date
            <input type="date" className="input h-7" min={today} onChange={(e) => e.target.value && set(e.target.value)} />
          </label>
        </Popover>
      )}
    </>
  );
}

/** How things get into the Inbox: the real shortcuts from Settings, then where the rest is set up. */
function WaysIn() {
  const quick = useSettings((s) => s.settings.quickAddShortcut);
  const voice = useSettings((s) => s.settings.voiceShortcut);
  const rows: { icon: typeof Keyboard; label: string; keys?: string; text?: string; onClick?: () => void }[] = [
    { icon: Keyboard, label: "Quick add", keys: acceleratorKeys(quick) },
    { icon: Mic, label: "Voice", keys: acceleratorKeys(voice) },
    { icon: Smartphone, label: "Phone widget", text: "iOS · Android" },
    { icon: Megaphone, label: "Webhook", text: "Settings", onClick: () => (openSettingsPage("settings-connections"), go("settings")) },
  ];
  return (
    <aside className="flex w-[260px] shrink-0 flex-col gap-2.5 max-[1000px]:w-full" aria-label="Ways in">
      <h2 className="text-[length:var(--fs-sm)] font-semibold text-fg-2">Ways in</h2>
      <div className="flex flex-col overflow-hidden rounded-card border border-border">
        {rows.map((r, i) => {
          const body = (
            <>
              <r.icon size={16} strokeWidth={1.75} className="text-fg-2" aria-hidden />
              <span className="flex-1 text-left">{r.label}</span>
              {r.keys ? <Keys keys={r.keys} /> : <span className="kbd">{r.text}</span>}
            </>
          );
          const cls = `flex items-center gap-2.5 px-3 py-2.5 text-[length:var(--fs-sm)] ${i ? "border-t border-border" : ""}`;
          return r.onClick ? (
            <button key={r.label} type="button" onClick={r.onClick} className={`${cls} hover:bg-surface-2`}>
              {body}
            </button>
          ) : (
            <div key={r.label} className={cls}>
              {body}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
