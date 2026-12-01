import { AppIcon } from "../../components/ui/AppIcon";
import { rectSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { format, startOfWeek } from "date-fns";
import { ArchiveRestore, ChevronLeft, MoreHorizontal, Plus, Target, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState } from "../../components/ui/EmptyState";
import { PageHead } from "../../components/ui/PageHead";
import { addDaysLocal, fromLocalDate, toLocalDate, todayLocal } from "../../domain/dates";
import { bestStreak, currentStreak, daysSinceSlip, dropHabitOn, frequencyLabel, homeGroup, isBuild, isDone, isDoneOn, isDueToday, isPausedOn, isScheduled, isWeeklyTotal, periodValue, unitOf, type CheckinMap, type Habit } from "../../domain/habits";
import { onDrop, SORT_TRANSITION } from "../../lib/dnd";
import { removeGroup, reorderHabit, updateHabit, useHabits, valuesOf } from "../../stores/habits";
import { useSettings } from "../../stores/settings";
import { confirm, openContextMenu, openMenuAt } from "../../stores/ui";
import { confirmRemoveHabit, habitMenu } from "./habitMenu";
import { addPaletteSource } from "../shell/CommandPalette";
import { CheckinButton, fmt } from "./CheckinButton";
import { cellTitle, HabitDetail } from "./HabitDetail";
import { HabitDialog } from "./HabitDialog";
import { HabitReview } from "./HabitReview";
import { NoteButton } from "./NoteButton";
import { matchScore } from "../../domain/taskViews";
import { go } from "../../stores/ui";
import type { WeekStart } from "../../domain/types";

// Drop a habit row on another to reorder (and adopt that row's group).
/** Alt+Up / Alt+Down: the keyboard way to reorder a habit within its group. */
function nudgeHabit(id: string, by: -1 | 1) {
  const { habits, groups } = useHabits.getState();
  const h = habits[id];
  if (!h) return;
  const home = homeGroup(new Set(Object.keys(groups)));
  const sibs = Object.values(habits).filter((x) => home(x) === home(h) && !x.archived).sort((a, b) => a.sortOrder - b.sortOrder);
  const to = sibs.findIndex((x) => x.id === id) + by;
  if (to >= 0 && to < sibs.length) reorderHabit(id, to, sibs.map((x) => x.id));
}

onDrop("habit", (drag, drop) => {
  if (drag.type !== "habit" || drag.id === drop.id) return;
  const { habits, groups } = useHabits.getState();
  const r = dropHabitOn(Object.values(habits), new Set(Object.keys(groups)), drag.id, drop.id);
  if (!r) return;
  if (habits[drag.id]?.groupId !== r.groupId) updateHabit(drag.id, { groupId: r.groupId });
  for (const c of r.changes) updateHabit(c.id, { sortOrder: c.sortOrder });
});

addPaletteSource((q) =>
  Object.values(useHabits.getState().habits)
    .filter((h) => matchScore(h.name, q) !== null)
    .map((h) => ({ id: `habit-${h.id}`, group: "Habits", label: h.name, icon: <AppIcon name={h.icon} size={16} color={h.color} />, run: () => go("habits") })),
);

export function HabitsView() {
  const habitMap = useHabits((s) => s.habits);
  const groupMap = useHabits((s) => s.groups);
  const [selected, setSelected] = useState<{ id: string; day?: string } | null>(null);
  const [tab, setTab] = useState<"habits" | "review">("habits");
  const [dialog, setDialog] = useState<{ habit?: Habit } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const today = todayLocal();

  const habits = useMemo(() => Object.values(habitMap).sort((a, b) => a.sortOrder - b.sortOrder), [habitMap]);
  const active = habits.filter((h) => !h.archived);
  const archived = habits.filter((h) => h.archived);
  const groups = useMemo(() => {
    const gs = Object.values(groupMap).sort((a, b) => a.sortOrder - b.sortOrder);
    return [{ id: null, name: "" }, ...gs].map((g) => ({ ...g, items: active.filter((h) => h.groupId === g.id || (g.id === null && h.groupId !== null && !groupMap[h.groupId])) }));
  }, [groupMap, active]);
  const checkins = useHabits((s) => s.checkins);
  const ws = useSettings((s) => s.settings.weekStart);
  const dueToday = active.filter((h) => isDueToday(h, valuesOf(checkins[h.id]), today, ws));
  const doneToday = dueToday.filter((h) => isDoneOn(h, valuesOf(checkins[h.id]), today, ws)).length;
  const best = active.reduce<{ name: string; count: number; unit: string } | null>((b, h) => {
    const s = currentStreak(h, valuesOf(checkins[h.id]), today, ws);
    return s.count > (b?.count ?? 0) ? { name: h.name, count: s.count, unit: s.unit } : b;
  }, null);
  const sub = `${doneToday} of ${dueToday.length} done today${best ? ` · best streak: ${best.name}, ${days(best.count, best.unit)}` : ""}`;
  const current = selected && habitMap[selected.id];

  if (!habits.length)
    return (
      <>
        <EmptyState icon={Target} title="Build a habit">
          <p>Track daily routines, counts like glasses of water, or amounts like km run.</p>
          <button type="button" onClick={() => setDialog({})} className="btn btn-secondary mt-2">
            New habit
          </button>
        </EmptyState>
        {dialog && <HabitDialog onClose={() => setDialog(null)} />}
      </>
    );

  return (
    <div className="flex h-full min-h-0 flex-col gap-6 overflow-y-auto px-[var(--gutter)] pb-8 pt-[26px]">
      {current ? (
        <>
          <button type="button" onClick={() => setSelected(null)} className="btn btn-ghost btn-sm -mb-3 self-start text-fg-2">
            <ChevronLeft size={15} strokeWidth={1.75} /> Habits
          </button>
          <div className="min-h-0 flex-1">
            <HabitDetail key={`${current.id}:${selected.day ?? ""}`} habit={current} day={selected.day} onEdit={() => setDialog({ habit: current })} />
          </div>
        </>
      ) : (
        <>
          <PageHead title="Habits" sub={sub}>
            <div role="tablist" className="seg">
              {(["habits", "review"] as const).map((t) => (
                <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)} className={`seg-item capitalize ${tab === t ? "is-on" : ""}`}>
                  {t}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setDialog({})} className="btn btn-primary ml-1.5">
              <Plus size={16} strokeWidth={1.75} /> New habit
            </button>
          </PageHead>
          {tab === "review" ? (
            <HabitReview habits={active} />
          ) : (
            <>
              <SortableContext items={groups.flatMap((g) => g.items).map((h) => `habit:${h.id}`)} strategy={rectSortingStrategy}>
                {groups.map(
                  (g, i) =>
                    (g.items.length > 0 || i === 0) && (
                      <section key={g.id ?? "none"}>
                        {g.name && <GroupHeader id={g.id} name={g.name} />}
                        <ul className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
                          {g.items.map((h) => (
                            <HabitCard key={h.id} habit={h} today={today} onOpen={(day) => setSelected({ id: h.id, day })} onEdit={() => setDialog({ habit: h })} />
                          ))}
                          {i === 0 && (
                            <li className="flex">
                              <button type="button" onClick={() => setDialog({})} className="flex min-h-[200px] w-full flex-col items-center justify-center gap-2.5 rounded-card border border-dashed border-border-strong text-fg-2 hover:bg-surface-2">
                                <span className="grid size-9 place-items-center rounded-control border border-border">
                                  <Plus size={16} strokeWidth={1.75} />
                                </span>
                                <span className="flex flex-col items-center gap-0.5">
                                  <span className="font-semibold text-fg">Add a habit</span>
                                  <span className="text-[length:var(--fs-sm)]">Build, limit or quit something</span>
                                </span>
                              </button>
                            </li>
                          )}
                        </ul>
                      </section>
                    ),
                )}
              </SortableContext>
              {archived.length > 0 && (
                <div>
                  <button type="button" onClick={() => setShowArchived(!showArchived)} className="text-xs text-muted hover:text-fg">
                    {showArchived ? "Hide" : "Show"} archived · {archived.length}
                  </button>
                  {showArchived && (
                    <ul className="mt-1 max-w-md space-y-0.5 opacity-70">
                      {archived.map((h) => (
                        <li key={h.id} onContextMenu={(e) => openContextMenu(e, habitMenu(h, today))} className="group flex items-center gap-2 rounded-control px-2 py-1.5 text-sm hover:bg-surface-2">
                          <AppIcon name={h.icon} size={15} color={h.color} />
                          <span className="flex-1 truncate">{h.name}</span>
                          <button type="button" aria-label="Unarchive" onClick={() => updateHabit(h.id, { archived: false })} className="btn btn-ghost btn-sm icon-btn text-muted">
                            <ArchiveRestore size={14} />
                          </button>
                          <button type="button" aria-label={`Delete ${h.name}`} onClick={() => void confirmRemoveHabit(h)} className="btn btn-ghost btn-sm icon-btn text-muted hover:text-danger">
                            <Trash2 size={14} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
      {dialog && <HabitDialog habit={dialog.habit} onClose={() => setDialog(null)} />}
    </div>
  );
}

function GroupHeader({ id, name }: { id: string | null; name: string }) {
  return (
    <div className="group/g t-label flex items-center px-0.5 pb-2 text-muted">
      <span className="flex-1">{name}</span>
      {id && (
        <button
          type="button"
          aria-label={`Delete group ${name}`}
          onClick={async () => (await confirm(`Delete group “${name}”?`, "Its habits stay; they just leave the group.")) && removeGroup(id)}
          className="opacity-0 hover:text-danger focus-visible:opacity-100 group-hover/g:opacity-100"
        >
          <Trash2 size={12} />
        </button>
      )}
    </div>
  );
}

const KIND: Record<Habit["goal"]["kind"], string> = { once: "Build", count: "Build", amount: "Build", limit: "Limit", quit: "Quit" };
/** "glasses" → "glass", "runs" → "run". */
const singular = (w: string) => w.replace(/(ss|sh|ch|x)es$/, "$1").replace(/([^s])s$/, "$1");
const days = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** What a card says in its big number, the line beside it, its footer line, and its action. */
function cardText(h: Habit, values: CheckinMap, today: string, ws: WeekStart) {
  const unit = unitOf(h);
  const shown = periodValue(h, values, today, ws);
  const cur = currentStreak(h, values, today, ws);
  const bestRun = bestStreak(h, values, today, ws);
  const foot = h.frequency.kind === "daily" ? `Best run ${days(bestRun.count, bestRun.unit)}` : frequencyLabel(h.frequency);
  const g = h.goal;
  const period = isWeeklyTotal(h) ? "this week" : "today";
  switch (g.kind) {
    case "once":
      return { big: String(cur.count), line: `${cur.unit}${cur.count === 1 ? "" : "s"} in a row`, foot, act: isDone(h, values.get(today)) ? "Done" : "Check in" };
    case "count":
      return { big: fmt(shown), line: `of ${fmt(g.target)} ${unit} ${period}`, foot, act: `+1 ${singular(unit)}` };
    case "amount":
      return { big: fmt(shown), line: `of ${fmt(g.target)} ${unit} ${period}`, foot, act: `Log ${unit}` };
    case "limit": {
      const left = g.cap - shown;
      return { big: `${fmt(shown)} ${unit}`, line: `of ${fmt(g.cap)} ${unit} today`, foot: left >= 0 ? `${fmt(left)} ${unit} left today` : `${fmt(-left)} ${unit} over`, act: `Log ${unit}` };
    }
    case "quit": {
      const since = daysSinceSlip(h, values, today);
      return { big: String(since?.days ?? 0), line: "days clean", foot: h.reminders[0] ? `Checks in at ${h.reminders[0]}` : foot, act: "I slipped" };
    }
  }
}

/** One habit: name and kind, the day's number, this week's dots, and a footer with the one action. Opens the detail. */
function HabitCard({ habit: h, today, onOpen, onEdit }: { habit: Habit; today: string; onOpen: (day?: string) => void; onEdit: () => void }) {
  const records = useHabits((s) => s.checkins[h.id]);
  const ws = useSettings((s) => s.settings.weekStart);
  const values = valuesOf(records);
  const { setNodeRef, attributes, listeners, transform, transition, isDragging, isOver } = useSortable({ id: `habit:${h.id}`, data: { type: "habit", id: h.id }, transition: SORT_TRANSITION });
  const scheduled = isScheduled({ ...h, startDate: today < h.startDate ? today : h.startDate }, today) || h.frequency.kind === "perWeek";
  const t = cardText(h, values, today, ws);
  const start = toLocalDate(startOfWeek(fromLocalDate(today), { weekStartsOn: ws }));
  const week = Array.from({ length: 7 }, (_, i) => addDaysLocal(start, i));
  const build = isBuild(h);
  return (
    <li
      ref={setNodeRef}
      style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined, transition }}
      {...attributes}
      {...listeners}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) (e.preventDefault(), nudgeHabit(h.id, e.key === "ArrowUp" ? -1 : 1));
        else listeners?.onKeyDown?.(e);
      }}
      onContextMenu={(e) => openContextMenu(e, habitMenu(h, today, onEdit))}
      className={`group relative flex min-h-[200px] flex-col rounded-card border border-border bg-surface p-5 ${isOver && !isDragging ? "ring-2 ring-accent-text" : ""} ${isDragging ? "opacity-40" : ""} ${scheduled ? "" : "opacity-60"}`}
    >
      <div className="flex items-center justify-between gap-2.5">
        <button type="button" onClick={() => onOpen()} onPointerDown={(e) => e.stopPropagation()} className="min-w-0 truncate text-left text-[length:var(--fs-lg)] font-semibold tracking-[-0.01em] hover:underline">
          {h.name}
        </button>
        <span className="flex shrink-0 items-center gap-0.5" onPointerDown={(e) => e.stopPropagation()}>
          <NoteButton habit={h} date={today} />
          <button type="button" aria-label={`${h.name} options`} onClick={(e) => openMenuAt(e.currentTarget, habitMenu(h, today, onEdit))} className="btn btn-ghost btn-sm icon-btn text-muted opacity-0 focus-visible:opacity-100 group-hover:opacity-100">
            <MoreHorizontal size={16} strokeWidth={1.75} />
          </button>
          <span className="chip">{KIND[h.goal.kind]}</span>
        </span>
      </div>
      <div className="mt-4 flex items-baseline gap-1.5">
        <span className="t-stat text-[length:var(--fs-xl)] tabular-nums">{t.big}</span>
        <span className="text-fg-2">{t.line}</span>
      </div>
      <div className="flex-1" />
      <div className="mt-4 grid grid-cols-7 gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
        {week.map((d) => {
          const v = values.get(d);
          const isToday = d === today;
          const future = d > today;
          const counts = !future && d >= h.startDate && isScheduled(h, d);
          const met = isDone(h, v) || (h.frequency.kind === "perWeek" && !!v);
          const bad = counts && !build && !met;
          // Build: filled once met, pale when missed. Limit/quit: filled while fine (today waits for the day to end), red when over.
          const fill = bad ? "bg-danger" : counts && met && (build || !isToday) ? "bg-fg" : counts && !isToday ? "bg-surface-2" : "";
          return (
            <button key={d} type="button" disabled={future} onClick={() => onOpen(d)} title={cellTitle(h, d, v)} aria-label={cellTitle(h, d, v)} className={`flex flex-col items-center gap-1.5 text-[length:var(--fs-xs)] disabled:cursor-default ${isToday ? "font-semibold text-fg" : "font-medium text-muted"}`}>
              <span className={`size-[22px] rounded-full border ${fill} ${fill ? "border-transparent" : isToday ? "border-fg" : "border-border"}`} />
              {format(fromLocalDate(d), "EEEEE")}
            </button>
          );
        })}
      </div>
      <div className="mt-4 flex items-center justify-between gap-2.5 border-t border-border pt-3.5" onPointerDown={(e) => e.stopPropagation()}>
        <span className="min-w-0 truncate text-[length:var(--fs-sm)] text-muted">{t.foot}</span>
        {scheduled ? <CheckinButton habit={h} date={today} label={t.act} /> : <span className="text-[length:var(--fs-sm)] text-muted">{isPausedOn(h, today) ? "Paused" : "Rest"}</span>}
      </div>
    </li>
  );
}
