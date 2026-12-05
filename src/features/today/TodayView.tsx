import { format } from "date-fns";
import { Crosshair, Eye, GraduationCap, LayoutGrid, ListFilter, MoreHorizontal, Printer, RefreshCw, Sunrise } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { PageHead } from "../../components/ui/PageHead";
import { MenuItem, MenuLabel, MenuSeparator, Popover, useMenu } from "../../components/ui/Popover";
import { currentBlocks } from "../../domain/autoPlan";
import { calendarItems, planItems } from "../../domain/calendar";
import { formatTime, fromLocalDate, toLocalDate, todayLocal } from "../../domain/dates";
import { dayLoad, dayShape, dayTimeline, freeWorkingMinutes } from "../../domain/dayPlan";
import { isEmptyFilter, matchesFilter, parseFilter } from "../../domain/filter";
import { hiddenAsOld, toVM } from "../../domain/taskViews";
import type { SortBy } from "../../domain/types";
import { vocab } from "../../domain/weekFill";
import { keyLabel } from "../../lib/platform";
import { useSync } from "../../lib/sync/engine";
import { useData } from "../../stores/data";
import { replanNow, usePlan } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { openPlanStudying } from "../../stores/study";
import { openPlanning, useUi } from "../../stores/ui";
import { GettingStartedCard } from "../help/GettingStartedCard";
import { MatrixView } from "../matrix/MatrixView";
import { BulkBar } from "../tasks/BulkBar";
import { FilterBar } from "../tasks/FilterBar";
import { OneThing } from "../tasks/OneThing";
import { QuickAdd } from "../tasks/QuickAdd";
import { useDerived } from "../tasks/selectors";
import { TaskListView } from "../tasks/TaskListView";
import { setViewOptions, viewOptionsOf } from "../tasks/viewOptions";
import type { TaskViewSpec } from "../tasks/viewSpec";
import { DayTimeline } from "./DayTimeline";
import { EmptyDay, OverloadedDay } from "./DayStates";
import { DeadlinesCard } from "./DeadlinesCard";
import { HabitsCard } from "./HabitsCard";
import { ReplanNote } from "./ReplanNote";

const SORTS: { id: SortBy; label: string }[] = [
  { id: "manual", label: "Manual" },
  { id: "date", label: "Date" },
  { id: "priority", label: "Priority" },
  { id: "created", label: "Newest first" },
  { id: "title", label: "Title" },
];

/** A minute clock, so NOW and the free gaps move on their own. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/**
 * Today as the day's plan (v2, mocks 00, 01, 29): the timeline of events, plan blocks and timed tasks with NOW and
 * the free gaps; the rest of today's tasks below it as the usual list (reorder, keys, overdue, completed); Deadlines and
 * Habits on the right. One thing mode replaces the plan; it, Show completed, sort, print and Plan my day are in the menu.
 */
export function TodayView({ spec }: { spec: TaskViewSpec }) {
  const derived = useDerived();
  const now = useNow();
  const today = todayLocal(now);
  const settings = useSettings((s) => s.settings);
  const lists = useData((s) => s.lists);
  const tags = useData((s) => s.tags);
  const tasks = useData((s) => s.tasks);
  const events = useData((s) => s.events);
  const blocks = usePlan((s) => s.blocks);
  const query = useUi((s) => s.filters[spec.id] ?? "");
  const adhoc = useMemo(() => parseFilter(query, new Date(), Object.values(lists).map((l) => l.name), settings.weekStart), [query, lists, settings.weekStart, today]);
  const options = viewOptionsOf(spec.id, settings.viewOptions);
  const menu = useMenu();
  const oneThing = settings.oneThing.on;
  const matrix = options.mode === "matrix";
  const filtered = !isEmptyFilter(adhoc);

  const vms = useMemo(
    () =>
      derived.active.filter(
        (v) => (settings.showCompleted || v.task.status === "open") && !hiddenAsOld(v.task, today, 0) && spec.filter(v, today) && (!filtered || matchesFilter(v, adhoc, { today, lists, tags, me: useSync.getState().account })),
      ),
    [derived, settings.showCompleted, today, spec, filtered, adhoc, lists, tags],
  );

  const plan = useMemo(() => currentBlocks(Object.values(blocks)), [blocks]);
  const { entries, anytime, load } = useMemo(() => {
    const shown = new Set(vms.map((v) => v.task.id));
    const colorOf = (t: { listId: string }) => lists[t.listId]?.color ?? "var(--muted)";
    const todays = plan.filter((b) => tasks[b.taskId]?.status === "open" && (!filtered || shown.has(b.taskId)) && toLocalDate(new Date(b.start)) <= today && toLocalDate(new Date(b.end)) >= today);
    const items = [
      ...calendarItems({ tasks: vms, events: filtered ? [] : Object.values(events), colorOf, showCompleted: true }, today, today),
      ...planItems(todays, tasks, colorOf),
    ];
    const entries = dayTimeline(items, today, now);
    const onLine = new Set(entries.flatMap((e) => (e.kind === "item" && e.item.source !== "event" ? [e.item.plan?.taskId ?? e.item.id] : [])));
    const anytime = vms.filter((v) => !onLine.has(v.task.id));
    const busy = items.filter((i) => i.source === "event" && !i.allDay && i.start && i.end).map((i) => ({ start: i.start!, end: i.end! }));
    const work = [
      ...entries.flatMap((e) => (e.kind === "item" && e.item.source !== "event" && !e.item.done ? [{ id: e.item.plan?.taskId ?? e.item.id, minutes: Math.round((e.item.end!.getTime() - e.item.start!.getTime()) / 60_000), due: tasks[e.item.plan?.taskId ?? e.item.id]?.deadline ?? null }] : [])),
      ...anytime.filter((v) => v.task.status === "open" && v.task.durationMin && !v.task.generatedFrom).map((v) => ({ id: v.task.id, minutes: v.task.durationMin ?? 0, due: v.task.deadline })),
    ];
    // Merge an item's chunks so "move" names each task once.
    const merged = [...work.reduce((m, w) => m.set(w.id, { ...w, minutes: (m.get(w.id)?.minutes ?? 0) + w.minutes }), new Map<string, (typeof work)[number]>()).values()];
    const hours = settings.autoPlan.workingHours[fromLocalDate(today).getDay()] ?? [];
    return { entries, anytime, load: hours.length ? dayLoad(merged, freeWorkingMinutes(hours, today, busy)) : null };
  }, [vms, plan, tasks, events, lists, filtered, today, now, settings.autoPlan.workingHours]);

  const shape = dayShape(entries);
  const timeFormat = settings.timeFormat;
  const plannedAt = settings.autoPlan.on && plan.length ? new Date(Math.max(...plan.map((b) => b.revision))) : null;
  const sub = [format(now, "EEEE d MMMM"), shape.blocks ? `${shape.blocks} ${shape.blocks === 1 ? "block" : "blocks"}` : null, shape.lastEnd ? `last ends ${formatTime(shape.lastEnd, timeFormat)}` : null].filter(Boolean).join(" · ");
  const empty = !filtered && !entries.length && !anytime.length;
  const overloaded = load && load.overMin > 0 && !oneThing ? load : null;
  const toggle = (patch: Partial<typeof settings>) => useSettings.getState().update(patch);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-[var(--gutter)] pb-[18px] pt-2">
        <PageHead title={spec.title} sub={sub}>
          <div data-tour="toolbar" className="flex items-center gap-1.5">
            <FilterBar view={spec.id} />
            {matrix && (
              <button type="button" onClick={() => setViewOptions(spec.id, { mode: "list" })} className="btn btn-secondary">
                Back to Today
              </button>
            )}
            {plannedAt && <span className="mr-1.5 text-[12.5px] text-muted tabular-nums max-[719px]:hidden">Planned at {formatTime(plannedAt, timeFormat)}</span>}
            {settings.autoPlan.on && (
              <button type="button" onClick={() => void replanNow()} className="btn btn-ghost text-fg-2" title={`Re-plan now (${keyLabel("Ctrl R")})`}>
                <RefreshCw size={15} strokeWidth={1.75} /> <span className="max-[719px]:sr-only">Re-plan</span>
              </button>
            )}
            <button ref={menu.anchor} type="button" aria-label="More for Today" aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle} className="btn btn-ghost btn-sm icon-btn text-fg-2">
              <MoreHorizontal size={16} strokeWidth={1.75} />
            </button>
          </div>
          {menu.open && (
            <Popover anchor={menu.anchor} onClose={menu.close} align="end">
              <MenuItem icon={<LayoutGrid size={16} />} active={matrix} hint="G M" onSelect={() => (setViewOptions(spec.id, { mode: matrix ? "list" : "matrix" }), menu.close())}>
                Matrix
              </MenuItem>
              <MenuItem icon={<Crosshair size={16} />} active={oneThing} onSelect={() => (toggle({ oneThing: { ...settings.oneThing, on: !oneThing } }), menu.close())}>
                One thing
              </MenuItem>
              <MenuItem icon={<Eye size={16} />} active={settings.showCompleted} onSelect={() => (toggle({ showCompleted: !settings.showCompleted }), menu.close())}>
                Show completed
              </MenuItem>
              <MenuItem icon={<Sunrise size={16} />} hint="Ctrl Shift P" onSelect={() => (openPlanning("plan"), menu.close())}>
                Plan my day
              </MenuItem>
              <MenuItem icon={<GraduationCap size={16} />} onSelect={() => (openPlanStudying(), menu.close())}>
                {vocab(settings.weekFill).plan}…
              </MenuItem>
              <MenuItem icon={<Printer size={16} />} onSelect={() => (menu.close(), setTimeout(() => window.print(), 100))}>
                Print
              </MenuItem>
              <MenuSeparator />
              <MenuLabel>
                <span className="inline-flex items-center gap-1">
                  <ListFilter size={12} /> Sort the rest by
                </span>
              </MenuLabel>
              {SORTS.map((s) => (
                <MenuItem key={s.id} active={options.sortBy === s.id && options.groupBy === "none"} onSelect={() => setViewOptions(spec.id, { sortBy: s.id, groupBy: "none" })}>
                  {s.label}
                </MenuItem>
              ))}
              <MenuItem active={options.groupBy === "date"} onSelect={() => setViewOptions(spec.id, { groupBy: options.groupBy === "date" ? "none" : "date" })}>
                Group by date
              </MenuItem>
            </Popover>
          )}
        </PageHead>
      </div>

      <div data-tour="quickadd" className="px-[var(--gutter)] pb-[18px]">
        <QuickAdd
          voice
          defaults={spec.defaults(today)}
          placeholder="Add a task or deadline… “Lab report Fri 5pm 2h #chem”"
          isVisible={(t) => {
            const vm = toVM(t);
            return !!vm && spec.filter(vm, today);
          }}
        />
      </div>

      {oneThing ? (
        <OneThing vms={vms} />
      ) : matrix ? (
        <div className="min-h-0 flex-1">
          <MatrixView vms={vms} defaults={spec.defaults(today)} />
        </div>
      ) : (
        <div className="flex gap-9 px-[var(--gutter)] pb-24 max-[1023px]:flex-col max-[1023px]:gap-6">
          <section aria-label="Today's plan" className="flex min-w-0 flex-1 flex-col">
            {overloaded && <OverloadedDay load={overloaded} vms={vms} />}
            {empty ? (
              <EmptyDay />
            ) : (
              <>
                {entries.length > 0 && <DayTimeline entries={entries} />}
                {anytime.length > 0 && (
                  <div className={entries.length ? "mt-4" : ""}>
                    {entries.length > 0 && <h2 className="t-label px-1 pb-1 text-muted">Anytime today</h2>}
                    {/* Rows reach 8px past the column so their checkboxes line up with the add bar, as on the other lists. */}
                    <div className="-mx-2 flex max-h-[65vh] min-h-0 flex-col">
                      <TaskListView spec={spec} vms={anytime} derived={derived} options={options} flush />
                    </div>
                  </div>
                )}
                {filtered && !entries.length && !anytime.length && <p className="py-10 text-center text-fg-2">No task today matches the filter.</p>}
              </>
            )}
            <div className="mt-6">
              <GettingStartedCard />
            </div>
          </section>
          <aside aria-label="Deadlines and habits" className="flex w-[288px] shrink-0 flex-col gap-2.5 max-[1023px]:w-full">
            <DeadlinesCard />
            <HabitsCard />
          </aside>
        </div>
      )}
      <ReplanNote />
      <BulkBar />
    </div>
  );
}
