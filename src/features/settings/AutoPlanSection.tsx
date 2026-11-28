import { Segmented } from "../../components/ui/Segmented";
import { type AllDay } from "../../domain/autoPlan";
import type { Settings } from "../../domain/types";
import { useCalendarChoices } from "../../lib/useCalendarChoices";
import { DayHours } from "./DayHours";
import { MinutesSelect } from "./MinutesSelect";
import { Row, Toggle } from "./Row";

/** Sunday-first like `workingHours`; shown Monday first. */
const DAYS: [number, string][] = [[1, "Monday"], [2, "Tuesday"], [3, "Wednesday"], [4, "Thursday"], [5, "Friday"], [6, "Saturday"], [0, "Sunday"]];

/** Settings → Planning, first block: auto-plan (D368, D369). Rows only; the page supplies the card. */
export function AutoPlanSection({ s, update }: { s: Settings; update: (p: Partial<Settings>) => void }) {
  const a = s.autoPlan;
  const set = (p: Partial<Settings["autoPlan"]>) => update({ autoPlan: { ...a, ...p } });
  return (
    <>
      <Row label="Auto-plan">
        <Toggle checked={a.on} onChange={(on) => set({ on })} text="Place tasks with a Duration into your working hours" />
      </Row>
      {a.on && (
        <>
          {DAYS.map(([i, name]) => (
            <DayHours key={i} day={name} ranges={a.workingHours[i]} onChange={(r) => set({ workingHours: a.workingHours.map((d, j) => (j === i ? r : d)) })} />
          ))}
          <Row label="Break between plan blocks">
            <MinutesSelect label="Break between plan blocks" value={a.bufferMin} presets={[0, 5, 10, 15, 30]} onChange={(v) => set({ bufferMin: v ?? 0 })} />
          </Row>
          <Row label="Shortest plan block">
            <MinutesSelect label="Shortest plan block" value={a.minChunkMin} presets={[15, 30, 45, 60]} onChange={(v) => set({ minChunkMin: v ?? 30, maxChunkMin: a.maxChunkMin === null ? null : Math.max(a.maxChunkMin, v ?? 30) })} />
          </Row>
          <Row label="Longest plan block">
            <MinutesSelect label="Longest plan block" value={a.maxChunkMin} presets={[60, 90, 120, 180, 240].filter((m) => m >= a.minChunkMin)} none="No limit" onChange={(v) => set({ maxChunkMin: v })} />
          </Row>
          <Row label="Most planned per day">
            <MinutesSelect label="Most planned per day" value={a.dailyCapMin} presets={[120, 240, 360, 480]} none="No limit" onChange={(v) => set({ dailyCapMin: v })} />
          </Row>
          <Row label="Plan late tasks">
            <Toggle checked={a.planLate} onChange={(planLate) => set({ planLate })} text="Place what can't meet its deadline after it" />
          </Row>
        </>
      )}
    </>
  );
}

/** Each calendar's all-day events, busy or free for the plan (D369 `calendar.allDay`). */
export function AllDayChoices({ s, update }: { s: Settings; update: (p: Partial<Settings>) => void }) {
  const calendars = useCalendarChoices();
  return (
    <>
      {calendars.map((c) => {
        const value: AllDay = s.calendar.allDay[c.id] ?? c.fallback;
        return (
          <Row key={c.id} label={c.name}>
            <span className="flex items-center gap-2.5 text-[length:var(--fs-sm)] text-muted">
              {s.calendar.allDay[c.id] ? "" : `${c.fallback === "busy" ? "Busy" : "Free"} by default`}
              <Segmented
                name={`allday-${c.id}`}
                label={`All-day events in ${c.name}`}
                value={value}
                onChange={(v) => update({ calendar: { ...s.calendar, allDay: { ...s.calendar.allDay, [c.id]: v } } })}
                options={[{ value: "busy", label: "Busy" }, { value: "free", label: "Free" }]}
              />
            </span>
          </Row>
        );
      })}
    </>
  );
}
