import { useDraggable } from "@dnd-kit/core";
import { Check, PanelRightOpen, Repeat, Trash2 } from "lucide-react";
import { memo, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { minutesInDay, nudgedSchedule, resizedSchedule, type CalItem, type Placed } from "../../domain/calendar";
import { formatTime } from "../../domain/dates";
import type { Schedule } from "../../domain/types";
import { announce } from "../../lib/announce";
import { justDragged, markDragged } from "../../lib/dnd";
import { useData } from "../../stores/data";
import { useSettings } from "../../stores/settings";
import { go, openContextMenu, openEvent, openTask, type MenuEntry } from "../../stores/ui";
import { toggleDone } from "../tasks/actions";
import { taskMenu } from "../tasks/taskMenu";
import { HOUR_PX, minuteAt } from "./calendarActions";
import { applySchedule, currentSchedule, deleteEvent } from "../../stores/schedule";
import { PROVIDER_NAME, ProviderMark } from "./ProviderMark";

export function openItem(item: CalItem) {
  if (justDragged()) return;
  if (item.plan) openTask(item.plan.taskId, item.plan.occurrenceKey);
  else if (item.source === "task") openTask(item.id, item.key);
  else if (item.source === "event") openEvent(item.id, item.key);
  else go(item.source === "habit" ? "habits" : "focus");
}

function itemMenu(item: CalItem): MenuEntry[] {
  if (item.plan) return taskMenu(item.plan.taskId, item.plan.occurrenceKey);
  if (item.source === "task") return taskMenu(item.id, item.key);
  if (item.source !== "event") return [];
  return [
    { label: "Open event", icon: <PanelRightOpen size={14} />, run: () => openEvent(item.id, item.key) },
    ...(item.readOnly ? [] : ["sep" as const, { label: "Delete event", icon: <Trash2 size={14} />, danger: true, run: () => void deleteEvent(item.id, item.key) }]),
  ];
}

/** Right-click handler for any calendar item (blocks, chips, agenda rows). */
export const onItemMenu = (item: CalItem) => (e: React.MouseEvent) => {
  const items = itemMenu(item);
  if (items.length) openContextMenu(e, items);
};

// One shared minute clock for "happening now" (a block checks it on render; one timer for all).
const clock = { subs: new Set<() => void>(), id: 0 };
function subscribeMinute(fn: () => void) {
  clock.subs.add(fn);
  if (clock.subs.size === 1) clock.id = window.setInterval(() => clock.subs.forEach((f) => f()), 60_000);
  return () => {
    clock.subs.delete(fn);
    if (!clock.subs.size) window.clearInterval(clock.id);
  };
}
const minuteNow = () => Math.floor(Date.now() / 60_000);
const useMinute = () => useSyncExternalStore(subscribeMinute, minuteNow);

/**
 * The v2 look (mock 06/07): events and other records are quiet grey, work Momentum planned is dashed in its course
 * colour, what you dated yourself is a plain bordered card, and what is on right now has the ink border. Colour is
 * only the 6px dot (and the dashed border of a plan block); a deadline that is an exam is the one ink fill.
 */
function look(item: CalItem, minute: number, exam: boolean) {
  if (item.source === "event" || item.source === "habit" || item.source === "focus") return { box: "bg-surface-2 border-transparent", style: {}, dot: "var(--border-strong)", text: "text-fg-2" };
  if (exam) return { box: "bg-fg border-fg", style: {}, dot: item.color, text: "text-surface" };
  const now = !item.done && item.start && item.end && item.start.getTime() <= minute * 60_000 && minute * 60_000 < item.end.getTime();
  if (now) return { box: "bg-surface border-fg", style: {}, dot: item.color, text: "text-fg" };
  if (item.source === "plan") return { box: "bg-surface border-dashed", style: { borderColor: item.color }, dot: item.color, text: "text-fg" };
  return { box: "bg-surface border-border-strong", style: {}, dot: item.color, text: "text-fg" };
}

const Dot = ({ color }: { color: string }) => <span className="size-1.5 shrink-0 self-center rounded-[2px]" style={{ background: color }} />;

function useBlockDrag(item: CalItem, scope: string) {
  return useDraggable({
    id: `block:${item.uid}:${scope}`,
    data: { type: "block", id: item.id, key: item.key, edge: null, source: item.source === "task" || item.source === "plan" ? item.source : "event" },
    disabled: item.readOnly,
  });
}

/**
 * Keyboard path for a block or chip (FEAT-15): Enter opens it; Alt+Arrows move it (up/down by 15 minutes,
 * left/right by a day), Alt+Shift+Up/Down resizes it; Space still picks it up with dnd-kit's keyboard sensor.
 */
const ARROWS = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" } as const;
export function blockKeys(item: CalItem, dragKeys: Function | undefined) {
  return (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter") return openItem(item);
    const dir = e.altKey && !e.ctrlKey && !e.metaKey ? ARROWS[e.key as keyof typeof ARROWS] : undefined;
    if (!dir) return dragKeys?.(e);
    e.preventDefault();
    if (item.readOnly) return;
    const ref = { source: item.source, id: item.id, key: item.key };
    const current = currentSchedule(ref);
    const next = nudgedSchedule(current, dir, e.shiftKey);
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    void applySchedule(ref, next).then(() => announce(`${item.title} ${e.shiftKey ? "resized" : "moved"}`));
  };
}

function DoneCheck({ item }: { item: CalItem }) {
  if (item.source !== "task") return null;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={item.done}
      aria-label={`Complete ${item.title}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.detail > 1) return; // the second click of a double click would undo the first
        toggleDone(item.id, item.key);
      }}
      className={`check size-3.5 shrink-0 [&>svg]:size-2.5${item.done ? "" : (["", "p-low", "p-med", "p-high"][item.priority] ?? "")}`}
    >
      <Check strokeWidth={3} />
    </button>
  );
}

/** A timed block in a day column: drag to move, drag the top/bottom edge to resize. */
export const TimeBlock = memo(function TimeBlock({ placed, day }: { placed: Placed; day: string }) {
  const { item, col, cols } = placed;
  const timeFormat = useSettings((s) => s.settings.timeFormat);
  const density = useSettings((s) => s.settings.calendar.density);
  const { setNodeRef, attributes, listeners, isDragging } = useBlockDrag(item, day);
  const [preview, setPreview] = useState<{ top: number; bottom: number } | null>(null);
  const endResize = useRef<(() => void) | null>(null);
  useEffect(() => () => endResize.current?.(), []);
  const minute = useMinute();
  const l = look(item, minute, false);
  const px = HOUR_PX[density] / 60;
  const top = preview?.top ?? placed.top;
  const bottom = preview?.bottom ?? placed.bottom;
  const height = (bottom - top) * px;

  const startResize = (edge: "start" | "end") => (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (item.readOnly || !item.start || !item.end) return;
    endResize.current?.();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const schedule: Schedule = { kind: "timed", start: item.start.toISOString(), end: item.end.toISOString() };
    let next: Schedule = schedule;
    const move = (ev: PointerEvent) => {
      const m = minuteAt(day, ev.clientY);
      if (m === null) return;
      next = resizedSchedule(schedule, edge, m, day);
      if (next.kind !== "timed") return;
      setPreview({
        top: edge === "start" ? minutesInDay(new Date(next.start), day) : placed.top,
        bottom: edge === "end" ? minutesInDay(new Date(next.end), day) : placed.bottom,
      });
    };
    const cleanup = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
      el.removeEventListener("lostpointercapture", cancel);
      endResize.current = null;
    };
    // A cancelled resize drops the preview and changes nothing.
    const cancel = () => {
      cleanup();
      setPreview(null);
    };
    const up = () => {
      markDragged();
      cleanup();
      setPreview(null);
      if (next !== schedule) void applySchedule(item, next);
    };
    endResize.current = cleanup;
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
    el.addEventListener("lostpointercapture", cancel);
  };

  // Title first: it wraps to the block's height; the time line shows once there is room for both.
  const meta = height >= 44;
  const lines = Math.max(1, Math.floor((height - 10 - (meta ? 18 : 0)) / 16));
  const label = item.start && item.end ? `${formatTime(item.start, timeFormat)} – ${formatTime(item.end, timeFormat)}` : "";
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => openItem(item)}
      onContextMenu={onItemMenu(item)}
      onKeyDown={blockKeys(item, listeners?.onKeyDown)}
      aria-label={`${item.source === "plan" ? "Plan block, " : ""}${item.title}, ${label}${item.provider ? `, ${PROVIDER_NAME[item.provider]}` : ""}`}
      className={`group @container absolute overflow-hidden rounded-control border ${cols >= 4 ? "px-1" : "px-[7px]"} py-[5px] text-[length:var(--fs-xs)] leading-[1.3] transition-opacity duration-[var(--dur)] hover:z-10 ${l.box} ${l.text} ${
        item.readOnly ? "cursor-default" : "cursor-grab"
      } ${isDragging ? "opacity-30" : ""} ${item.done ? "opacity-60" : ""} ${preview ? "z-20 ring-2 ring-accent-text" : ""}`}
      style={{
        top: top * px,
        height: Math.max(height, 14),
        left: `calc(${(col / cols) * 100}% + 1px)`,
        width: `max(24px, calc(${100 / cols}% - ${cols >= 4 ? 2 : 4}px))`,
        ...l.style,
      }}
    >
      {!item.readOnly && item.source !== "plan" && (
        <div onPointerDown={startResize("start")} className="absolute inset-x-0 top-0 h-1.5 cursor-ns-resize" aria-hidden="true" />
      )}
      <div className="flex items-start gap-1.5">
        <span
          className={`min-w-0 flex-1 break-words font-semibold ${item.done ? "line-through" : ""}`}
          style={{ display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: lines, overflow: "hidden" }}
        >
          {item.title}
        </span>
        {item.recurring && <Repeat size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-fg-2" />}
        <ProviderMark provider={item.provider} />
        <span className="hidden @min-[5rem]:block">
          <DoneCheck item={item} />
        </span>
      </div>
      {meta && (
        <div className="mt-0.5 flex items-center gap-[5px] tabular-nums text-muted">
          <Dot color={l.dot} />
          <span className="truncate">{preview ? "…" : label}</span>
        </div>
      )}
      {!item.readOnly && item.source !== "plan" && (
        <div onPointerDown={startResize("end")} className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize" aria-hidden="true" />
      )}
    </div>
  );
});

/** Compact pill for all-day rows, month cells and popovers. */
export const Chip = memo(function Chip({ item, scope, showTime }: { item: CalItem; scope: string; showTime?: boolean }) {
  const timeFormat = useSettings((s) => s.settings.timeFormat);
  const { setNodeRef, attributes, listeners, isDragging } = useBlockDrag(item, scope);
  const study = useData((s) => (item.source === "task" ? s.tasks[item.id]?.study : undefined));
  const exam = study?.kind === "plan" && study.mode === "exam";
  const l = look(item, useMinute(), exam);
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => openItem(item)}
      onContextMenu={onItemMenu(item)}
      onKeyDown={blockKeys(item, listeners?.onKeyDown)}
      title={item.title}
      className={`@container flex h-[22px] min-w-0 shrink-0 items-center gap-[5px] overflow-hidden rounded-[6px] border px-1.5 text-[length:var(--fs-xs)] leading-none ${l.box} ${l.text} ${item.readOnly ? "" : "cursor-grab"} ${
        isDragging ? "opacity-30" : ""
      } ${item.done ? "opacity-60" : ""}`}
      style={l.style}
    >
      <Dot color={l.dot} />
      {showTime && item.start && <span className="shrink-0 tabular-nums text-muted">{formatTime(item.start, timeFormat)}</span>}
      <span className={`min-w-0 flex-1 truncate font-medium ${item.done ? "line-through" : ""}`}>{item.title}</span>
      <ProviderMark provider={item.provider} />
      {/* A narrow chip gives its room to the title (D206). */}
      <span className="hidden @min-[6rem]:contents">
        <DoneCheck item={item} />
      </span>
    </div>
  );
});
