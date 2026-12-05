import { useDraggable, useDroppable } from "@dnd-kit/core";
import { CalendarDays, Clock, Play } from "lucide-react";
import { useMemo } from "react";
import { TaskCheckbox } from "../../components/ui/TaskCheckbox";
import type { CalItem } from "../../domain/calendar";
import { formatMinutes, formatTime, relativeDayLabel, todayLocal } from "../../domain/dates";
import { freeLabel, type DayEntry } from "../../domain/dayPlan";
import type { Task } from "../../domain/types";
import { vocab } from "../../domain/weekFill";
import { startFocus } from "../../stores/focus";
import { useData } from "../../stores/data";
import { useSettings } from "../../stores/settings";
import { go, openContextMenu, openEvent, openTask } from "../../stores/ui";
import { toggleDone } from "../tasks/actions";
import { blockKeys } from "../calendar/Blocks";
import { taskMenu } from "../tasks/taskMenu";

/** The day as a timeline (mock 00): 84px time column, a rail with dots, events grey, work bordered, the NOW block in ink. */
export function DayTimeline({ entries }: { entries: DayEntry[] }) {
  const timeFormat = useSettings((s) => s.settings.timeFormat);
  const tasks = useData((s) => s.tasks);
  const studySession = useMemo(() => {
    const groups = new Map<string, Task[]>();
    for (const x of Object.values(tasks)) {
      if (!x.generatedFrom || x.deletedAt || x.status === "wont_do") continue;
      const list = groups.get(x.generatedFrom);
      if (list) list.push(x);
      else groups.set(x.generatedFrom, [x]);
    }
    const out = new Map<string, { index: number; total: number }>();
    for (const list of groups.values()) {
      list.sort((a, b) => (a.deadline ?? "").localeCompare(b.deadline ?? "") || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
      for (let i = 0; i < list.length; i++) out.set(list[i].id, { index: i + 1, total: list.length });
    }
    return out;
  }, [tasks]);
  const t = (d: Date) => formatTime(d, timeFormat);
  return (
    <div role="list" aria-label="Today's plan" className="flex flex-col">
      {entries.map((e) => {
        const now = e.kind === "item" && e.now;
        const start = e.kind === "item" ? e.item.start! : e.start;
        const key = e.kind === "item" ? e.item.uid : `free:${e.start.toISOString()}`;
        return (
          <Row key={key} dropId={key} start={start} className="grid grid-cols-[84px_20px_minmax(0,1fr)] items-stretch max-[719px]:grid-cols-[52px_16px_minmax(0,1fr)]">
            <div className={`text-[12.5px] tabular-nums ${now ? "pt-5 font-semibold text-fg" : e.kind === "free" ? "pt-2 text-muted" : "pt-3.5 text-muted"}`}>{t(start)}</div>
            <div aria-hidden className="relative flex justify-center">
              <span className="absolute inset-y-0 w-px bg-border" />
              <span
                className={`relative rounded-full shadow-[0_0_0_3px_var(--surface)] ${now ? "mt-[22px] size-[9px] bg-accent" : e.kind === "free" ? "mt-3 size-[7px]" : "mt-[18px] size-[7px] bg-border-strong"}`}
              />
            </div>
            <div className="py-1 pl-1.5">
              {e.kind === "free" ? (
                <div className="px-3.5 py-1.5 text-[12.5px] text-muted tabular-nums">{freeLabel(e.minutes)}</div>
              ) : e.item.source === "event" ? (
                <EventBlock item={e.item} time={`${t(e.item.start!)}–${t(e.item.end!)}`} />
              ) : (
                <WorkBlock
                  item={e.item}
                  now={e.now}
                  time={`${t(e.item.start!)}–${t(e.item.end!)}`}
                  sessionInfo={studySession.get(e.item.plan?.taskId ?? e.item.id)}
                />
              )}
            </div>
          </Row>
        );
      })}
    </div>
  );
}

/** A timeline row is a drop target: dropping an item on it moves that item to the row's start time. */
function Row({ dropId, start, className, children }: { dropId: string; start: Date; className: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `today-row:${dropId}`, data: { type: "slot", date: todayLocal(), mode: "time", at: start.toISOString() } });
  return (
    <div ref={setNodeRef} role="listitem" className={`${className} ${isOver ? "bg-accent-soft" : ""}`}>
      {children}
    </div>
  );
}

function EventBlock({ item, time }: { item: CalItem; time: string }) {
  return (
    <button type="button" onClick={() => openEvent(item.id, item.key)} className="flex w-full items-center gap-2.5 rounded-card bg-surface-2 px-3.5 py-2.5 text-left hover:bg-bg">
      <CalendarDays size={15} strokeWidth={1.75} className="shrink-0 text-muted" />
      <span className="min-w-0 flex-1 truncate font-medium text-fg-2">{item.title}</span>
      <span className="shrink-0 text-[12.5px] text-muted tabular-nums">{time}</span>
    </button>
  );
}

/** "Session 7 of 12" for a study session, the plan chunk for a split task, else when it's due. */
function metaOf(task: Task, item: CalItem, sessionInfo: { index: number; total: number } | undefined, session: string): string | null {
  if (task.generatedFrom && sessionInfo) {
    const word = session[0].toUpperCase() + session.slice(1);
    return `${word} ${sessionInfo.index} of ${sessionInfo.total}`;
  }
  const chunk = item.title.match(/ (\d+)\/(\d+)$/);
  const parts = [chunk ? `Block ${chunk[1]} of ${chunk[2]}` : null, task.deadline ? `Due ${relativeDayLabel(task.deadline, todayLocal())}` : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

function WorkBlock({ item, now, time, sessionInfo }: { item: CalItem; now: boolean; time: string; sessionInfo?: { index: number; total: number } }) {
  const taskId = item.plan?.taskId ?? item.id;
  const key = item.plan ? item.plan.occurrenceKey : item.key;
  const task = useData((s) => s.tasks[taskId]);
  const list = useData((s) => (task ? s.lists[task.listId] : undefined));
  const fill = useSettings((s) => s.settings.weekFill);
  const today = todayLocal();
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: `today-plan:${item.uid}`, data: item.plan ? { type: "block", id: item.id, key: item.key, edge: null, source: "plan" } : { type: "task", id: taskId, key, container: "today-plan", date: today } });
  if (!task) return null;
  const done = task.status !== "open";
  const minutes = Math.round((item.end!.getTime() - item.start!.getTime()) / 60_000);
  const meta = metaOf(task, item, sessionInfo, vocab(fill).session);
  const title = item.plan ? task.title : item.title;
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-task-id={task.id}
      onClick={() => openTask(task.id, key)}
      onContextMenu={(e) => openContextMenu(e, taskMenu(task.id, key))}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.altKey) return blockKeys(item, undefined)(e); // Alt+Arrows nudge the time, as on the calendar
        if (e.key === "Enter") openTask(task.id, key);
        if (e.key === " ") {
          e.preventDefault();
          toggleDone(task.id, key);
        }
      }}
      className={`flex cursor-default flex-col gap-2 rounded-card border bg-surface outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--accent-text)] ${now ? "border-fg px-4 pb-4 pt-3.5" : "border-border px-3.5 py-3 hover:border-border-strong"} ${isDragging ? "opacity-40" : ""}`}
    >
      {now && <span className="text-[11.5px] font-semibold tracking-[0.01em] text-accent-text tabular-nums">Now · {time}</span>}
      <div className="flex items-center gap-3">
        <TaskCheckbox status={task.status} priority={task.priority} onToggle={() => toggleDone(task.id, key)} label={`Complete ${task.title}`} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={`truncate tracking-[-0.01em] ${now ? "text-[15.5px] font-semibold" : "font-medium"} ${done ? "text-muted line-through" : "text-fg"}`}>{title}</span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 text-[12.5px] text-fg-2">
            {list && (
              <span className="inline-flex min-w-0 items-center gap-1.5">
                {list.color && <span aria-hidden className="size-[7px] shrink-0 rounded-[2px]" style={{ background: list.color }} />}
                <span className="truncate">{list.name}</span>
              </span>
            )}
            {meta && (
              <>
                <span aria-hidden className="text-border-strong">·</span>
                <span className="tabular-nums">{meta}</span>
              </>
            )}
            {!now && (
              <>
                <span aria-hidden className="text-border-strong">·</span>
                <span className="tabular-nums">{time}</span>
              </>
            )}
            <span aria-hidden className="text-border-strong">·</span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Clock size={13} strokeWidth={1.75} className="text-muted" />
              {formatMinutes(minutes)}
            </span>
          </span>
        </div>
        {now && !done && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              startFocus("pomodoro", task.id);
              go("focus");
            }}
            className="btn btn-primary h-9 shrink-0"
          >
            <Play size={14} fill="currentColor" /> Start focus
          </button>
        )}
      </div>
    </div>
  );
}
