import { useDroppable } from "@dnd-kit/core";
import { format } from "date-fns";
import { useRef, useState } from "react";
import { Popover } from "../../components/ui/Popover";
import { itemsOnDay, type CalItem } from "../../domain/calendar";
import { fromLocalDate, todayLocal } from "../../domain/dates";
import type { WeekStart } from "../../domain/types";
import { Chip } from "./Blocks";
import { CreatePopover, type Draft } from "./CreatePopover";

const VISIBLE = 3;

export function MonthView({ days, anchor, items, onViewDay }: { days: string[]; anchor: string; items: CalItem[]; weekStart: WeekStart; onViewDay: (d: string) => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const month = fromLocalDate(anchor).getMonth();
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <div className="flex min-h-[420px] min-w-[560px] flex-1 flex-col">
          <div className="sticky top-0 z-10 grid shrink-0 grid-cols-7 border-b border-border bg-surface">
            {days.slice(0, 7).map((d) => (
              <div key={d} className="flex min-w-0 items-center truncate px-2 pb-2 pt-2.5 text-[length:var(--fs-xs)] font-semibold uppercase tracking-[0.04em] text-muted">
                {format(fromLocalDate(d), "EEE")}
              </div>
            ))}
          </div>
          <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6">
            {days.map((d) => (
              <MonthCell
                key={d}
                day={d}
                inMonth={fromLocalDate(d).getMonth() === month}
                items={itemsOnDay(items, d)}
                onViewDay={onViewDay}
                onCreate={(a) => setDraft({ anchor: a, schedule: { kind: "day", date: d } })}
              />
            ))}
          </div>
        </div>
      </div>
      <footer className="flex shrink-0 flex-wrap gap-x-3 gap-y-1 border-t border-border px-3 py-2 text-[length:var(--fs-xs)] text-fg-2 min-[720px]:gap-x-5 min-[720px]:px-5 min-[720px]:py-2.5">
        {(
          [
            ["rounded-[4px] border border-dashed border-muted", "Study sessions, planned by Momentum"],
            ["rounded-[4px] border border-border-strong", "Deadline"],
            ["rounded-[4px] bg-fg", "Exam"],
            ["rounded-[4px] bg-surface-2", "Busy"],
          ] as const
        ).map(([swatch, label]) => (
          <span key={label} className="flex items-center gap-2">
            <span className={`h-3 w-[18px] ${swatch}`} />
            {label}
          </span>
        ))}
      </footer>
      {draft && <CreatePopover draft={draft} onClose={() => setDraft(null)} />}
    </div>
  );
}

function MonthCell(props: { day: string; inMonth: boolean; items: CalItem[]; onViewDay: (d: string) => void; onCreate: (a: { x: number; y: number }) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: `month:${props.day}`, data: { type: "slot", date: props.day, mode: "keepTime" } });
  const more = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const isToday = props.day === todayLocal();
  const hidden = props.items.length - VISIBLE;
  return (
    <div
      ref={setNodeRef}
      role="group"
      aria-label={format(fromLocalDate(props.day), "EEEE, MMMM d")}
      onClick={(e) => e.target === e.currentTarget && props.onCreate({ x: e.clientX, y: e.clientY })}
      className={`flex min-h-0 min-w-0 flex-col gap-0.5 overflow-hidden border-b border-border px-1 pt-1 [&:not(:nth-child(7n+1))]:border-l ${isOver ? "bg-accent-soft" : ""}`}
    >
      <button
        type="button"
        aria-label={`${format(fromLocalDate(props.day), "EEEE, MMMM d")}, ${props.items.length === 0 ? "no items" : props.items.length === 1 ? "1 item" : `${props.items.length} items`}`}
        aria-current={isToday ? "date" : undefined}
        onClick={() => props.onViewDay(props.day)}
        className={`ml-0.5 grid size-6 shrink-0 place-items-center self-start rounded-full text-[length:var(--fs-sm)] font-medium tabular-nums ${isToday ? "bg-fg font-semibold text-surface" : props.inMonth ? "text-fg hover:bg-surface-2" : "text-muted hover:bg-surface-2"}`}
      >
        {format(fromLocalDate(props.day), "d")}
      </button>
      {props.items.slice(0, VISIBLE).map((i) => (
        <Chip key={i.uid} item={i} scope={`month:${props.day}`} showTime />
      ))}
      {hidden > 0 && (
        <button ref={more} type="button" onClick={() => setOpen(true)} className="w-full truncate px-1.5 text-left text-[length:var(--fs-xs)] font-medium text-muted hover:text-fg">
          +{hidden} more
        </button>
      )}
      {open && (
        <Popover anchor={more} onClose={() => setOpen(false)} className="max-h-[min(60vh,420px)] w-64 overflow-y-auto p-2">
          <div className="mb-1.5 px-1 text-[length:var(--fs-sm)] font-semibold">{format(fromLocalDate(props.day), "EEEE, MMM d")}</div>
          <div className="space-y-0.5">
            {props.items.map((i) => (
              <Chip key={i.uid} item={i} scope={`more:${props.day}`} showTime />
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
}
