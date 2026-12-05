import { Bell, CalendarDays, Clock, Plus, Repeat, X } from "lucide-react";
import { useState } from "react";
import { addDaysLocal, atLocalTime, durationMinutes, fromLocalDate, hhmm, scheduleDate, timed, todayLocal } from "../../domain/dates";
import { customRule, describeRule, REPEAT_PRESETS, type RuleEnd } from "../../domain/recurrence";
import { BEFORE_PRESETS, DAY_PRESETS, reminderLabel } from "../../domain/reminders";
import type { Recurrence, Reminder, Schedule } from "../../domain/types";
import { useSettings } from "../../stores/settings";

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const END_KINDS: readonly RuleEnd["kind"][] = ["never", "count", "until"];

const sameReminder = (a: Reminder, b: Reminder) => JSON.stringify(a) === JSON.stringify(b);
const field = "input";

export function ScheduleEditor(props: {
  schedule: Schedule;
  recurrence: Recurrence | null;
  reminders: Reminder[];
  onSchedule: (s: Schedule) => void;
  onRecurrence: (r: Recurrence | null) => void;
  onReminders: (r: Reminder[]) => void;
}) {
  const { schedule: s } = props;
  const today = todayLocal();
  const date = scheduleDate(s);
  const start = s.kind === "timed" ? new Date(s.start) : null;
  const dur = durationMinutes(s) ?? 60;
  const [custom, setCustom] = useState(false);

  const setDate = (d: string) => {
    if (!d) return props.onSchedule({ kind: "none" });
    props.onSchedule(start ? timed(atLocalTime(d, hhmm(start)), dur) : { kind: "day", date: d });
  };

  const rule = props.recurrence?.rule ?? "";
  const isPreset = REPEAT_PRESETS.some((p) => p.rule === rule);

  return (
    <div className="space-y-3">
      <Row icon={<CalendarDays size={16} />} label="Date">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            ["Today", today],
            ["Tomorrow", addDaysLocal(today, 1)],
            ["Next week", addDaysLocal(today, 7)],
          ].map(([label, d]) => (
            <button key={label} type="button" onClick={() => setDate(d)} className={`h-7 rounded-full px-2.5 text-xs ${date === d ? "bg-accent text-accent-fg" : "bg-surface-2 text-fg-2 hover:text-fg"}`}>
              {label}
            </button>
          ))}
          <button type="button" aria-pressed={s.kind === "someday"} onClick={() => props.onSchedule({ kind: "someday" })} className={`h-7 rounded-full px-2.5 text-xs ${s.kind === "someday" ? "bg-accent text-accent-fg" : "bg-surface-2 text-fg-2 hover:text-fg"}`}>
            Someday
          </button>
          <input type="date" aria-label="Date" value={date ?? ""} onChange={(e) => { if (!e.target.value && props.recurrence) return; setDate(e.target.value); }} className={field} />
          {s.kind !== "none" && (
            <button type="button" aria-label="Clear date" onClick={() => props.onSchedule({ kind: "none" })} className="btn btn-ghost btn-sm icon-btn text-muted">
              <X size={14} />
            </button>
          )}
        </div>
      </Row>

      {date && (
        <Row icon={<Clock size={16} />} label="Time">
          {start ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="time"
                aria-label="Start time"
                value={hhmm(start)}
                onChange={(e) => e.target.value && props.onSchedule(timed(atLocalTime(date, e.target.value), dur))}
                className={field}
              />
              <select
                aria-label="Duration"
                value={DURATIONS.includes(dur) ? dur : ""}
                onChange={(e) => {
                  const m = Number(e.target.value);
                  if (m > 0) props.onSchedule(timed(start, m));
                }}
                className={field}
              >
                {!DURATIONS.includes(dur) && <option value="">{dur} min</option>}
                {DURATIONS.map((m) => (
                  <option key={m} value={m}>
                    {m < 60 ? `${m} min` : `${m / 60} h`}
                  </option>
                ))}
              </select>
              <button type="button" onClick={() => props.onSchedule({ kind: "day", date })} className="h-7 rounded-full bg-surface-2 px-2.5 text-xs text-fg-2 hover:text-fg">
                All day
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => props.onSchedule(timed(atLocalTime(date, "09:00"), 60))} className="flex h-7 items-center gap-1 rounded-full bg-surface-2 px-2.5 text-xs text-fg-2 hover:text-fg">
              <Plus size={12} /> Add time
            </button>
          )}
        </Row>
      )}

      {date && (
        <Row icon={<Repeat size={16} />} label="Repeat">
          <div className="flex flex-col gap-2">
            <select
              aria-label="Repeat"
              value={custom ? "__custom" : !rule ? "" : isPreset ? rule : "__current"}
              onChange={(e) => {
                const v = e.target.value;
                setCustom(v === "__custom");
                if (v === "__custom" || v === "__current") return;
                // Keep the handled occurrences handled when the rule changes (TIME-02).
                props.onRecurrence(v ? { rule: v, exdates: props.recurrence?.exdates ?? [], tz: props.recurrence?.tz ?? null } : null);
              }}
              className={field}
            >
              <option value="">Does not repeat</option>
              {REPEAT_PRESETS.map((p) => (
                <option key={p.rule} value={p.rule}>
                  {p.label}
                </option>
              ))}
              {rule && !isPreset && <option value="__current">{describeRule(rule)}</option>}
              <option value="__custom">Custom…</option>
            </select>
            {custom && <RuleBuilder date={date} onDone={(r) => (setCustom(false), props.onRecurrence({ rule: r, exdates: props.recurrence?.exdates ?? [], tz: props.recurrence?.tz ?? null }))} />}
          </div>
        </Row>
      )}

      {date && (
        <Row icon={<Bell size={16} />} label="Reminders">
          <div className="flex flex-wrap items-center gap-1.5">
            {props.reminders.map((r, i) => (
              <span key={i} className="inline-flex items-center gap-1 rounded-full bg-accent-soft py-0.5 pl-2.5 pr-1 text-xs">
                {reminderLabel(r)}
                <button type="button" aria-label="Remove reminder" onClick={() => props.onReminders(props.reminders.filter((_, j) => j !== i))} className="rounded-full p-0.5 hover:bg-surface-2">
                  <X size={11} />
                </button>
              </span>
            ))}
            <select
              aria-label="Add reminder"
              value=""
              onChange={(e) => {
                const opts: Reminder[] = start
                  ? BEFORE_PRESETS.map((p) => ({ kind: "before", minutes: p.minutes }))
                  : DAY_PRESETS.map((p) => ({ kind: "dayOf", daysBefore: p.daysBefore, time: p.time }));
                const r = opts[Number(e.target.value)];
                if (r && !props.reminders.some((x) => sameReminder(x, r))) props.onReminders([...props.reminders, r]);
              }}
              className={field}
            >
              <option value="">+ Add</option>
              {(start ? BEFORE_PRESETS : DAY_PRESETS).map((p, i) => (
                <option key={p.label} value={i}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </Row>
      )}
    </div>
  );
}

function RuleBuilder({ date, onDone }: { date: string; onDone: (rule: string) => void }) {
  const [interval, setInterval] = useState(1);
  const [intervalText, setIntervalText] = useState("1");
  const [freq, setFreq] = useState("WEEKLY");
  const [days, setDays] = useState<string[]>([]);
  const ws = useSettings((s) => s.settings.weekStart);
  const d = fromLocalDate(date);
  const [byNth, setByNth] = useState(false);
  const rawNth = Math.ceil(d.getDate() / 7);
  const [nthN, setNthN] = useState(rawNth > 4 ? -1 : rawNth);
  const [nthDay, setNthDay] = useState(WEEKDAYS[(d.getDay() + 6) % 7]);
  const [endKind, setEndKind] = useState<RuleEnd["kind"]>("never");
  const [count, setCount] = useState(10);
  const [countText, setCountText] = useState("10");
  const [until, setUntil] = useState(date);
  const clamp = (s: string, min: number, max: number, fallback: number) => {
    const n = Math.round(Number(s));
    return Number.isFinite(n) && s.trim() !== "" ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const end: RuleEnd = endKind === "count" ? { kind: "count", n: count } : endKind === "until" && until ? { kind: "until", date: until } : { kind: "never" };
  const rule = customRule(freq, interval, days, ws, { end, nth: byNth ? { n: nthN, day: nthDay } : undefined });
  return (
    <div className="space-y-2 rounded-card border border-border p-2.5">
      <div className="flex items-center gap-1.5 text-sm">
        Every
        <input
          type="number"
          min={1}
          max={99}
          value={intervalText}
          onChange={(e) => {
            setIntervalText(e.target.value);
            const n = Math.round(Number(e.target.value));
            if (Number.isFinite(n) && n >= 1 && n <= 99) setInterval(n);
          }}
          onBlur={() => {
            const n = clamp(intervalText, 1, 99, 1);
            setInterval(n);
            setIntervalText(String(n));
          }}
          className={`${field} w-14`}
          aria-label="Interval"
        />
        <select value={freq} onChange={(e) => setFreq(e.target.value)} className={field} aria-label="Unit">
          <option value="DAILY">day(s)</option>
          <option value="WEEKLY">week(s)</option>
          <option value="MONTHLY">month(s)</option>
          <option value="YEARLY">year(s)</option>
        </select>
      </div>
      {freq === "WEEKLY" && (
        <div className="flex gap-1">
          {WEEKDAYS.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days.includes(d)}
              onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}
              className={`size-7 rounded-full text-[length:var(--fs-xs)] font-semibold ${days.includes(d) ? "bg-accent text-accent-fg" : "bg-surface-2 text-fg-2"}`}
            >
              {d.slice(0, 2)}
            </button>
          ))}
        </div>
      )}
      {freq === "MONTHLY" && (
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <select value={byNth ? "nth" : "date"} onChange={(e) => setByNth(e.target.value === "nth")} className={field} aria-label="Monthly on">
            <option value="date">On the same date</option>
            <option value="nth">On the…</option>
          </select>
          {byNth && (
            <>
              <select value={nthN} onChange={(e) => setNthN(Number(e.target.value))} className={field} aria-label="Which">
                {[1, 2, 3, 4, -1].map((n) => (
                  <option key={n} value={n}>
                    {n === -1 ? "last" : ["", "1st", "2nd", "3rd", "4th"][n]}
                  </option>
                ))}
              </select>
              <select value={nthDay} onChange={(e) => setNthDay(e.target.value)} className={field} aria-label="Weekday">
                {WEEKDAYS.map((w, i) => (
                  <option key={w} value={w}>
                    {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][i]}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5 text-sm">
        Ends
        <select value={endKind} onChange={(e) => { const k = END_KINDS.find((x) => x === e.target.value); if (k) setEndKind(k); }} className={field} aria-label="Ends">
          <option value="never">Never</option>
          <option value="until">On a date</option>
          <option value="count">After a number of times</option>
        </select>
        {endKind === "until" && <input type="date" value={until} min={date} onChange={(e) => setUntil(e.target.value)} className={field} aria-label="End date" />}
        {endKind === "count" && (
          <input
            type="number"
            min={1}
            max={999}
            value={countText}
            onChange={(e) => {
              setCountText(e.target.value);
              const n = Math.round(Number(e.target.value));
              if (Number.isFinite(n) && n >= 1 && n <= 999) setCount(n);
            }}
            onBlur={() => {
              const n = clamp(countText, 1, 999, 10);
              setCount(n);
              setCountText(String(n));
            }}
            className={`${field} w-16`}
            aria-label="Occurrences"
          />
        )}
      </div>
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted">{describeRule(rule)}</span>
        <button type="button" onClick={() => onDone(rule)} className="h-7 rounded-control bg-accent px-3 text-xs font-medium text-accent-fg">
          Apply
        </button>
      </div>
    </div>
  );
}

function Row({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-1.5 text-muted" title={label}>
        {icon}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
