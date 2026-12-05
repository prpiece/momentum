import { Crosshair, ListFilter, Settings2, Sparkles, Zap } from "lucide-react";
import { format } from "date-fns";
import { useMemo, useState } from "react";
import { ListGlyph } from "../../components/ui/AppIcon";
import { EmptyState } from "../../components/ui/EmptyState";
import { PageHead } from "../../components/ui/PageHead";
import { Tip } from "../../components/ui/Tip";
import { ToolbarActions } from "../../components/ui/Toolbar";
import { MenuItem, MenuLabel, MenuSeparator, Popover, useMenu } from "../../components/ui/Popover";
import { formatMinutes, todayLocal } from "../../domain/dates";
import type { GroupBy, ListLayout, SortBy } from "../../domain/types";
import { useSync } from "../../lib/sync/engine";
import { isEmptyFilter, matchesFilter, parseFilter } from "../../domain/filter";
import { doneWindowDays, hiddenAsOld, plannedMinutes, sortVMs, toVM, topLevelIn } from "../../domain/taskViews";
import { updateList, useData } from "../../stores/data";
import { useSocial } from "../../stores/social";
import { canEdit } from "../../domain/shareAccess";
import { useSettings } from "../../stores/settings";
import { vocab } from "../../domain/weekFill";
import { openPlanning, setImport, useUi } from "../../stores/ui";
import { MatrixView } from "../matrix/MatrixView";
import { setViewOptions, viewOptionsOf } from "./viewOptions";
import { BulkBar } from "./BulkBar";
import { CourseCrumb, CourseStats } from "./CoursePage";
import { InboxCards, useInboxOrigins } from "./InboxView";
import { originSummary } from "../../domain/inboxOrigin";
import { openPlanStudying } from "./studyHook";
import { FilterBar } from "./FilterBar";
import { ListPresence } from "../together/ListPresence";
import { ChatPanel } from "../together/ChatPanel";
import { KanbanView } from "./KanbanView";
import { ListDialogButton } from "./ListDialog";
import { OneThing } from "./OneThing";
import { QuickAdd } from "./QuickAdd";
import { useDerived } from "./selectors";
import { TaskListView } from "./TaskListView";
import { TimelineView } from "./TimelineView";
import type { TaskViewSpec } from "./viewSpec";

/** What a view shows: a list's own layout, or Matrix (D164, D193). Board needs sections, so only lists offer it. */
type Mode = ListLayout | "matrix";
const MODES: { id: Mode; label: string; desc: string; keys?: string }[] = [
  { id: "list", label: "List", desc: "tasks in a single column" },
  { id: "kanban", label: "Board", desc: "tasks in columns by group" },
  { id: "timeline", label: "Timeline", desc: "tasks on a date strip" },
  { id: "matrix", label: "Matrix", desc: "sort by urgency and importance", keys: "G M" },
];
const GROUPS: { id: GroupBy; label: string }[] = [
  { id: "none", label: "None" },
  { id: "date", label: "Date" },
  { id: "priority", label: "Priority" },
  { id: "list", label: "List" },
  { id: "tag", label: "Tag" },
];
const SORTS: { id: SortBy; label: string }[] = [
  { id: "manual", label: "Manual" },
  { id: "date", label: "Date" },
  { id: "priority", label: "Priority" },
  { id: "created", label: "Newest first" },
  { id: "title", label: "Title" },
];

export function TaskView({ spec }: { spec: TaskViewSpec }) {
  const derived = useDerived();
  const today = todayLocal();
  const settings = useSettings((s) => s.settings);
  const list = useData((s) => (spec.list ? s.lists[spec.list.id] : undefined));
  const lists = useData((s) => s.lists);
  const folders = useData((s) => s.folders);
  const shares = useSocial((s) => s.shares);
  const viewOnly = !!list && !canEdit(list.id, { [list.id]: list }, folders, shares);
  const tags = useData((s) => s.tags);
  const account = useSync((s) => s.account);
  const query = useUi((s) => s.filters[spec.id] ?? "");
  const adhoc = useMemo(() => parseFilter(query, new Date(), Object.values(lists).map((l) => l.name), settings.weekStart), [query, lists, settings.weekStart]);
  const options = viewOptionsOf(spec.id, settings.viewOptions);
  const setOptions = (o: Parameters<typeof setViewOptions>[1]) => setViewOptions(spec.id, o);
  const layout: Mode = options.mode === "matrix" ? "matrix" : list ? list.layout : options.mode;
  const setMode = (m: Mode) => {
    if (m === "matrix" || !list) return setOptions({ mode: m === "kanban" ? "list" : m });
    updateList(list.id, { layout: m });
    setOptions({ mode: "list" });
  };
  // A view whose own filter picks a status (a saved "done" filter), or a typed `done`, ignores the toggle.
  const showDone = settings.showCompleted || !spec.splitCompleted || adhoc.status !== null;
  // A typed status filter (`done`) searches all of history; otherwise each view keeps its own window.
  const hideAfter = adhoc.status !== null ? null : doneWindowDays(spec.id);
  const menu = useMenu();
  const [deadlinesOnly, setDeadlinesOnly] = useState(false);

  const source = spec.list ? derived.vms : derived.active;
  const vms = useMemo(
    () =>
      source.filter(
        (v) =>
          (showDone || v.task.status === "open") &&
          !hiddenAsOld(v.task, today, hideAfter) &&
          spec.filter(v, today) &&
          (spec.id !== "upcoming" || !deadlinesOnly || !!v.task.deadline) &&
          (isEmptyFilter(adhoc) || matchesFilter(v, adhoc, { today, lists, tags, me: account })),
      ),
    [source, spec, today, adhoc, lists, tags, account, showDone, hideAfter, deadlinesOnly],
  );
  const isCourse = !!list && list.id !== "inbox";
  const hasSections = useData((s) => !!list && Object.values(s.sections).some((x) => x.listId === list.id));
  const words = vocab(settings.weekFill);
  // Inbox cards (v2): open top-level tasks in the view's own order, with where each came from.
  const inboxOpen = useMemo(() => (spec.id === "inbox" ? sortVMs(topLevelIn(vms.filter((v) => v.task.status === "open")), options.sortBy, settings.manualOrder.inbox) : []), [spec.id, vms, options.sortBy, settings.manualOrder]);
  const origins = useInboxOrigins(useMemo(() => inboxOpen.map((v) => v.task.id), [inboxOpen]));
  const inboxCards = spec.id === "inbox" && layout === "list" && options.groupBy === "none";
  const openCount = vms.filter((v) => v.task.status === "open").length;
  const planned = spec.id === "today" ? plannedMinutes(vms) : 0;
  const oneThing = spec.id === "today" && settings.oneThing.on;
  const toggleOneThing = () => useSettings.getState().update({ oneThing: { ...settings.oneThing, on: !settings.oneThing.on } });
  const upcomingDeadlines = spec.id === "upcoming" ? vms.filter((v) => v.task.status === "open" && v.task.deadline).length : 0;
  // List mode reads as a page (880px, centred); Board, Timeline and Matrix use the full width (D198).
  const page = layout === "list" ? "mx-auto w-full max-w-[var(--content-max)]" : "w-full";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={`${page} px-[var(--gutter)] pb-5 pt-2`}>
        {isCourse && list && <CourseCrumb list={list} />}
        <PageHead
          title={layout === "matrix" && !list ? "This week, by urgent and important" : spec.title}
          lead={isCourse && list?.color ? <span aria-hidden className="size-3 shrink-0 rounded-[4px]" style={{ background: list.color }} /> : list?.icon && list.id !== "inbox" ? <ListGlyph icon={list.icon} color={list.color} size={20} /> : undefined}
          sub={
            <span className="tabular-nums">
              {spec.id === "today" && `${format(new Date(), "EEEE d MMMM")} · `}
              {layout === "matrix" && !list ? (
                "Drag between boxes. Do and Schedule feed the auto-plan first."
              ) : spec.id === "inbox" ? (
                <>
                  <span key={openCount} className="anim-count">{openCount}</span> to sort
                  {originSummary(origins, inboxOpen.map((v) => v.task.id)) && ` · ${originSummary(origins, inboxOpen.map((v) => v.task.id))}`}
                </>
              ) : spec.id === "upcoming" ? (
                <>Next 7 days · {openCount} {openCount === 1 ? "task" : "tasks"} · {upcomingDeadlines} {upcomingDeadlines === 1 ? "deadline" : "deadlines"}</>
              ) : (
                <>
                  <span key={openCount} className="anim-count">{openCount}</span> open
                  {planned > 0 && ` · ${formatMinutes(planned)} planned`}
                </>
              )}
            </span>
          }
        >
          {list && list.id !== "inbox" && <ListPresence listId={list.id} />}
          <FilterBar view={spec.id} />
        </PageHead>
      </div>
      <ToolbarActions>
        <div data-tour="toolbar" className="flex items-center gap-1.5">
        <div role="radiogroup" aria-label="View mode" className="seg">
          {MODES.filter((m) => m.id !== "kanban" || list).map((l) => (
            <Tip key={l.id} label={l.label} desc={l.desc} keys={l.keys}>
              <button type="button" role="radio" aria-checked={layout === l.id} aria-label={`${l.label}: ${l.desc}`} onClick={() => setMode(l.id)} className={`seg-item ${layout === l.id ? "is-on" : ""}`}>
                {l.label}
              </button>
            </Tip>
          ))}
        </div>
        {spec.id === "upcoming" && (
          <div role="group" aria-label="Show" className="seg">
            {[false, true].map((only) => (
              <button key={String(only)} type="button" aria-pressed={deadlinesOnly === only} onClick={() => setDeadlinesOnly(only)} className={`seg-item ${deadlinesOnly === only ? "is-on" : ""}`}>
                {only ? "Deadlines only" : "Everything"}
              </button>
            ))}
          </div>
        )}
        {spec.id === "today" && (
          <Tip label="One thing" desc="show only the next task">
            <button type="button" aria-pressed={oneThing} onClick={toggleOneThing} className={`btn btn-ghost ${oneThing ? "is-on text-accent-text" : ""}`}>
              <Crosshair size={16} strokeWidth={1.75} /> <span className="@max-[44rem]/tb:sr-only">One thing</span>
            </button>
          </Tip>
        )}
        {layout === "list" && (
          <button ref={menu.anchor} type="button" title="Sort and group" onClick={menu.toggle} aria-haspopup="menu" aria-expanded={menu.open} className="btn btn-ghost">
            <ListFilter size={16} strokeWidth={1.75} />
            <span className="@max-[44rem]/tb:sr-only">{options.groupBy !== "none" ? `Group: ${GROUPS.find((g) => g.id === options.groupBy)?.label}` : `Sort: ${SORTS.find((s) => s.id === options.sortBy)?.label}`}</span>
          </button>
        )}
        {menu.open && (
          <Popover anchor={menu.anchor} onClose={menu.close} align="end">
            <MenuLabel>Group by</MenuLabel>
            {GROUPS.map((g) => (
              <MenuItem key={g.id} active={options.groupBy === g.id} onSelect={() => setOptions({ groupBy: g.id })}>
                {g.label}
              </MenuItem>
            ))}
            <MenuSeparator />
            <MenuLabel>Sort by</MenuLabel>
            {SORTS.map((s) => (
              <MenuItem key={s.id} active={options.sortBy === s.id} onSelect={() => setOptions({ sortBy: s.id })}>
                {s.label}
              </MenuItem>
            ))}
            <MenuSeparator />
            <MenuItem onSelect={() => (setImport(true), menu.close())}>Import tasks…</MenuItem>
          </Popover>
        )}
        {list && list.id !== "inbox" && !viewOnly && (
          <ListDialogButton list={list}>
            <Settings2 size={16} strokeWidth={1.75} />
          </ListDialogButton>
        )}
        {isCourse && (
          <button type="button" className="btn btn-primary" onClick={() => openPlanStudying()}>
            <Zap size={16} strokeWidth={1.75} /> {words.plan}
          </button>
        )}
        {spec.id === "inbox" && openCount > 0 && (
          <button type="button" className="btn btn-primary" onClick={() => openPlanning("plan")}>
            <Sparkles size={16} strokeWidth={1.75} /> Sort with Plan my day
          </button>
        )}
        </div>
      </ToolbarActions>
      {isCourse && list && (layout === "list" || layout === "kanban") && (
        <div className={`${page} px-[var(--gutter)] pb-4`}>
          <CourseStats list={list} />
        </div>
      )}
      {viewOnly && (
        <p className={`${page} px-[var(--gutter)] pb-3 text-[length:var(--fs-sm)] text-muted`}>View only. This list is shared with you, so you can look but not change it.</p>
      )}

      {spec.canAdd && !viewOnly && layout !== "kanban" && layout !== "matrix" && (
        <div data-tour="quickadd" className={`${page} px-[var(--gutter)] pb-3`}>
          <QuickAdd
            defaults={spec.defaults(today)}
            isVisible={(t) => {
              const vm = toVM(t);
              return !!vm && spec.filter(vm, today);
            }}
          />
        </div>
      )}

      {oneThing ? (
        <OneThing vms={vms} />
      ) : vms.length === 0 && !(layout === "matrix" && !query && !viewOnly) && !(layout === "kanban" && list && !query && !viewOnly) && !(hasSections && !query && spec.id !== "inbox" && layout === "list") ? (
        <EmptyState icon={spec.icon} title={query ? "No matches" : (EMPTY[spec.id]?.[0] ?? "Nothing here yet")}>
          {query ? "No task in this view matches the filter." : (EMPTY[spec.id]?.[1] ?? "Add a task above. Try “Plan trip next friday #travel”.")}
        </EmptyState>
      ) : layout === "kanban" && list ? (
        <KanbanView list={list} vms={vms} />
      ) : layout === "matrix" ? (
        <MatrixView vms={vms} defaults={spec.defaults(today)} />
      ) : layout === "timeline" ? (
        <TimelineView vms={vms} />
      ) : inboxCards ? (
        <InboxCards open={inboxOpen} origins={origins} />
      ) : (
        <TaskListView spec={spec} vms={vms} derived={derived} options={options} />
      )}
      <BulkBar />
      {list && list.id !== "inbox" && <ChatPanel listId={list.id} />}
    </div>
  );
}

const EMPTY: Record<string, [string, string]> = {
  today: ["A clear day", "Nothing planned for today. Add something above, or enjoy the quiet."],
  inbox: ["Inbox zero", "An empty Inbox means nothing got lost. New captures from quick add, voice and your connections land here."],
  upcoming: ["Nothing coming up", "Tasks with a future date show up here. Ones you add here are planned for tomorrow."],
  someday: ["Nothing for someday", "Tasks you mean to do one day, with no date yet. Add “someday” to a task to put it here."],
  waiting: ["Not waiting on anything", "Tasks waiting for someone or another task. Try “Contract waiting @sam fri”."],
};
