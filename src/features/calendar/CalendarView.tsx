import { Tip } from "../../components/ui/Tip";
import { ChevronDown, ChevronLeft, ChevronRight, PanelRight, SlidersHorizontal, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MenuItem, MenuLabel, MenuSeparator, Popover, useMenu } from "../../components/ui/Popover";
import { Switch } from "../../components/ui/Switch";
import { PageHead } from "../../components/ui/PageHead";
import { dayRange, stepAnchor, viewDays } from "../../domain/calendar";
import { calendarHead, deadlinesInMonth } from "../../domain/calendarHead";
import { addDaysLocal, todayLocal } from "../../domain/dates";
import { CAL_VIEWS, type CalView, type CalendarSettings } from "../../domain/types";
import { useViewKeys } from "../../lib/shortcuts";
import { replanNow } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { setCalAnchor, setCalSpan, useUi } from "../../stores/ui";
import { AgendaView } from "./AgendaView";
import { DayBrief } from "./DayBrief";
import { MonthView } from "./MonthView";
import { SidePanel } from "./SidePanel";
import { TimeGrid } from "./TimeGrid";
import { useCalendarItems } from "./useCalendarItems";
import "./calendarActions";

const LABEL: Record<CalView, [string, string]> = {
  day: ["Day", "D"],
  "5day": ["5 days", "X"],
  week: ["Week", "W"],
  month: ["Month", "M"],
  agenda: ["Agenda", "A"],
};
const KEY_VIEW: Record<string, CalView> = { d: "day", x: "5day", w: "week", m: "month", a: "agenda" };
const NARROW_QUERY = "(max-width: 899px)";

function useIsNarrow() {
  const [narrow, setNarrow] = useState(() => (typeof window !== "undefined" ? window.matchMedia(NARROW_QUERY).matches : false));
  useEffect(() => {
    const mql = window.matchMedia(NARROW_QUERY);
    const onChange = (e: MediaQueryListEvent) => setNarrow(e.matches);
    setNarrow(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);
  return narrow;
}

export function CalendarView() {
  const settings = useSettings((s) => s.settings);
  const update = useSettings((s) => s.update);
  const cal = settings.calendar;
  const anchor = useUi((s) => s.calAnchor);
  const span = useUi((s) => s.calSpan);
  const setCal = useCallback(
    (patch: Partial<CalendarSettings>) => {
      if (patch.view) setCalSpan(null);
      update({ calendar: { ...useSettings.getState().settings.calendar, ...patch } });
    },
    [update],
  );
  const view = cal.view;
  // A day range dragged out on the mini month overrides the view's own range (Google Calendar style).
  const days = useMemo(() => (span ? dayRange(anchor, span) : viewDays(view, anchor, settings.weekStart)), [span, view, anchor, settings.weekStart]);
  const step = useCallback((from: string, dir: 1 | -1) => (span ? addDaysLocal(from, span * dir) : stepAnchor(view, from, dir)), [span, view]);
  const items = useCalendarItems(days[0], days[days.length - 1]);
  const head = useMemo(() => calendarHead(span ? "5day" : view, days, anchor, settings.weekStart, deadlinesInMonth(items, anchor)), [span, view, days, anchor, settings.weekStart, items]);
  const options = useMenu();
  const viewMenu = useMenu();
  const isNarrow = useIsNarrow();
  const [narrowPanelOpen, setNarrowPanelOpen] = useState(false);
  useEffect(() => {
    if (!isNarrow) setNarrowPanelOpen(false);
  }, [isNarrow]);
  const panelOpen = isNarrow ? narrowPanelOpen : cal.arrangeOpen;
  const togglePanel = () => (isNarrow ? setNarrowPanelOpen((o) => !o) : setCal({ arrangeOpen: !cal.arrangeOpen }));
  const closePanel = useCallback(() => {
    if (isNarrow) setNarrowPanelOpen(false);
    else setCal({ arrangeOpen: false });
  }, [isNarrow, setCal]);

  useViewKeys(
    useCallback(
      (e: KeyboardEvent) => {
        const k = e.key.toLowerCase();
        if (KEY_VIEW[k]) return setCal({ view: KEY_VIEW[k] }), true;
        if (k === "t") return setCalAnchor(todayLocal()), true;
        if (e.key === "ArrowLeft") return setCalAnchor(step(useUi.getState().calAnchor, -1)), true;
        if (e.key === "ArrowRight") return setCalAnchor(step(useUi.getState().calAnchor, 1)), true;
        return false;
      },
      [step, setCal],
    ),
  );

  const openDay = (d: string) => {
    setCalAnchor(d);
    setCal({ view: "day" });
  };

  return (
    <div className="relative flex h-full min-h-0 overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="shrink-0 px-[var(--gutter)] pb-4 pt-2 max-[719px]:pb-2.5 max-[719px]:pt-1">
          <PageHead title={head.title} sub={head.sub}>
            {settings.autoPlan.on && (
              <button type="button" onClick={() => void replanNow()} className="btn btn-ghost shrink-0 whitespace-nowrap" title="Plan the unplanned work now">
                Re-plan
              </button>
            )}
            {span && (
              <button type="button" onClick={() => setCalSpan(null)} title="Back to the selected view" aria-pressed="true" className="anim-pop btn btn-ghost btn-sm shrink-0 max-[959px]:hidden">
                {span} days <X size={14} strokeWidth={1.75} />
              </button>
            )}
            <div role="radiogroup" aria-label="Calendar view" className="seg shrink-0 max-[959px]:hidden">
              {CAL_VIEWS.filter((v) => v !== "5day" || (!span && view === "5day")).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={!span && view === v}
                  title={`${LABEL[v][0]} (${LABEL[v][1]})`}
                  onClick={() => setCal({ view: v })}
                  className={`seg-item ${!span && view === v ? "is-on" : ""}`}
                >
                  {LABEL[v][0]}
                </button>
              ))}
            </div>
            {/* Narrow windows: the views collapse to one menu button (it also shows a dragged day span). */}
            <button ref={viewMenu.anchor} type="button" aria-label="Calendar view" aria-haspopup="menu" aria-expanded={viewMenu.open} onClick={viewMenu.toggle} className="btn btn-secondary shrink-0 whitespace-nowrap min-[960px]:hidden">
              {span ? `${span} days` : LABEL[view][0]} <ChevronDown size={14} strokeWidth={1.75} />
            </button>
            {viewMenu.open && (
              <Popover anchor={viewMenu.anchor} onClose={viewMenu.close} align="end">
                {CAL_VIEWS.map((v) => (
                  <MenuItem key={v} active={!span && view === v} onSelect={() => (setCal({ view: v }), viewMenu.close())}>
                    {LABEL[v][0]}
                  </MenuItem>
                ))}
              </Popover>
            )}
            <div className="flex shrink-0 items-center overflow-hidden rounded-[9px] border border-border bg-surface min-[720px]:ml-1">
              <Tip label="Previous (←)">
                <button type="button" aria-label="Previous" onClick={() => setCalAnchor(step(anchor, -1))} className="grid h-[30px] w-8 place-items-center hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent-text">
                  <ChevronLeft size={16} strokeWidth={1.75} />
                </button>
              </Tip>
              <button type="button" onClick={() => setCalAnchor(todayLocal())} className="h-[30px] border-x border-border px-2.5 font-medium hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent-text" title="Today (T)">
                Today
              </button>
              <Tip label="Next (→)">
                <button type="button" aria-label="Next" onClick={() => setCalAnchor(step(anchor, 1))} className="grid h-[30px] w-8 place-items-center hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent-text">
                  <ChevronRight size={16} strokeWidth={1.75} />
                </button>
              </Tip>
            </div>
            <Tip label="View options">
              <button ref={options.anchor} type="button" aria-label="View options" aria-haspopup="dialog" aria-expanded={options.open} onClick={options.toggle} className="btn btn-ghost icon-btn shrink-0">
                <SlidersHorizontal size={16} strokeWidth={1.75} />
              </button>
            </Tip>
            <Tip label="Not planned yet">
              <button type="button" aria-label="Arrange tasks panel" aria-pressed={panelOpen} onClick={togglePanel} className={`btn btn-ghost icon-btn shrink-0 ${panelOpen ? "is-on" : ""}`}>
                <PanelRight size={16} strokeWidth={1.75} />
              </button>
            </Tip>
          </PageHead>
        </div>
        {options.open && (
          <Popover anchor={options.anchor} onClose={options.close} align="end" className="w-60 p-2">
            <MenuLabel>View</MenuLabel>
            <MenuItem active={!span && view === "5day"} onSelect={() => (setCal({ view: "5day" }), options.close())}>
              5 days <span className="kbd ml-auto">X</span>
            </MenuItem>
            <MenuSeparator />
            <MenuLabel>Color by</MenuLabel>
            <div className="seg mx-1.5 mb-1 flex">
              {(["list", "priority", "tag"] as const).map((c) => (
                <button key={c} type="button" onClick={() => setCal({ colorBy: c })} className={`seg-item flex-1 justify-center capitalize ${cal.colorBy === c ? "is-on" : ""}`}>
                  {c}
                </button>
              ))}
            </div>
            <MenuSeparator />
            <MenuLabel>Show</MenuLabel>
            {(
              [
                ["showCompleted", "Completed tasks"],
                ["showHabits", "Habits"],
                ["showFocus", "Focus records"],
              ] as const
            ).map(([k, label]) => (
              <div key={k} className="menu-item justify-between">
                {label}
                <Switch checked={cal[k]} onChange={(v) => setCal({ [k]: v })} label={label} />
              </div>
            ))}
            <MenuSeparator />
            <MenuLabel>Density</MenuLabel>
            <div className="seg mx-1.5 mb-1 flex">
              {(["comfortable", "compact"] as const).map((d) => (
                <button key={d} type="button" onClick={() => setCal({ density: d })} className={`seg-item flex-1 justify-center capitalize ${cal.density === d ? "is-on" : ""}`}>
                  {d}
                </button>
              ))}
            </div>
            <p className="px-2 pt-1 text-[length:var(--fs-xs)] text-muted">Week start and 12/24-hour time are in Settings.</p>
          </Popover>
        )}
        {span ? (
          <TimeGrid days={days} items={items} onViewDay={openDay} />
        ) : view === "month" ? (
          <MonthView days={days} anchor={anchor} items={items} weekStart={settings.weekStart} onViewDay={openDay} />
        ) : view === "agenda" ? (
          <AgendaView days={days} items={items} />
        ) : view === "day" ? (
          // Grid plus the Day brief, or the grid up to the Arrange panel: both sides filled, never a centred island (D209).
          <div className="@container/day flex min-h-0 flex-1">
            <TimeGrid days={days} items={items} onViewDay={openDay} />
            {!panelOpen && <DayBrief day={days[0]} items={items} />}
          </div>
        ) : (
          <TimeGrid days={days} items={items} onViewDay={openDay} />
        )}
      </div>
      {panelOpen && <SidePanel weekStart={settings.weekStart} visible={days} overlay={isNarrow} onClose={closePanel} />}
    </div>
  );
}
