import { useEffect, useState } from "react";
import { Switch, View } from "react-native";
import type { AllDay } from "@core/domain/autoPlan";
import { formatMinutes } from "@core/domain/dates";
import { LEARN_MODES, type LearnMode } from "@core/domain/learnDurations";
import type { Settings } from "@core/domain/types";
import { formatRanges, parseRanges } from "@core/domain/workingHours";
import { useCalendarChoices } from "@core/lib/useCalendarChoices";
import { useColors } from "@/theme";
import { Field, Label, Segmented, Text } from "@/ui/kit";

type Props = { s: Settings; update: (p: Partial<Settings>) => void };
const DAYS: [number, string][] = [[1, "Monday"], [2, "Tuesday"], [3, "Wednesday"], [4, "Thursday"], [5, "Friday"], [6, "Saturday"], [0, "Sunday"]];
const MODE_LABEL: Record<LearnMode, string> = { off: "Off", suggest: "Suggest", plan: "Suggest and plan" };
const NONE = "none";

/** Minute choices, plus the saved value when it isn't a preset; `none` is the null choice. */
function Minutes({ value, presets, none, onChange }: { value: number | null; presets: readonly number[]; none?: string; onChange: (v: number | null) => void }) {
  const opts = [...new Set(value === null ? presets : [...presets, value])].sort((a, b) => a - b);
  return (
    <Segmented
      value={value === null ? NONE : String(value)}
      options={[...(none ? [{ value: NONE, label: none }] : []), ...opts.map((m) => ({ value: String(m), label: formatMinutes(m) }))]}
      onChange={(v) => onChange(v === NONE ? null : Number(v))}
    />
  );
}

function Day({ name, ranges, onChange }: { name: string; ranges: Settings["autoPlan"]["workingHours"][number]; onChange: (r: Settings["autoPlan"]["workingHours"][number]) => void }) {
  const c = useColors();
  const saved = formatRanges(ranges);
  const [text, setText] = useState(saved);
  useEffect(() => setText(saved), [saved]);
  const bad = parseRanges(text) === null;
  return (
    <View style={{ marginBottom: 8, gap: 4 }}>
      <Text variant="meta" style={{ color: bad ? c.danger : c.muted }}>{name}{bad ? ": use 09:00-12:00, 13:00-17:00" : ""}</Text>
      <Field
        value={text}
        placeholder="Day off"
        accessibilityLabel={`${name} working hours`}
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={(t) => {
          setText(t);
          const r = parseRanges(t);
          if (r) onChange(r);
        }}
        onBlur={() => bad && setText(saved)}
      />
    </View>
  );
}

/** Planning on the phone: auto-plan, all-day events, learned durations and study (D368 to D374). They sync with the computer. */
export function PlanningSettings({ s, update }: Props) {
  const c = useColors();
  const calendars = useCalendarChoices();
  const a = s.autoPlan;
  const set = (p: Partial<Settings["autoPlan"]>) => update({ autoPlan: { ...a, ...p } });
  const sw = (label: string, value: boolean, onChange: (v: boolean) => void) => (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 48 }}>
      <Text style={{ color: c.fg, fontSize: 16, flex: 1 }}>{label}</Text>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  );
  const sub = (label: string) => <Text variant="meta" style={{ color: c.muted, marginVertical: 6 }}>{label}</Text>;
  const t = s.study;
  const setStudy = (p: Partial<Settings["study"]>) => update({ study: { ...t, ...p } });
  return (
    <>
      <Label>Auto-plan</Label>
      {sw("Place tasks with a Duration into your working hours", a.on, (on) => set({ on }))}
      {a.on ? (
        <>
          <Text variant="meta" style={{ color: c.muted, marginBottom: 6 }}>Working hours. Blank is a day off; a range may cross midnight.</Text>
          {DAYS.map(([i, name]) => (
            <Day key={i} name={name} ranges={a.workingHours[i]} onChange={(r) => set({ workingHours: a.workingHours.map((d, j) => (j === i ? r : d)) })} />
          ))}
          {sub("Break between plan blocks")}
          <Minutes value={a.bufferMin} presets={[0, 5, 10, 15, 30]} onChange={(v) => set({ bufferMin: v ?? 0 })} />
          {sub("Shortest plan block")}
          <Minutes value={a.minChunkMin} presets={[15, 30, 45, 60]} onChange={(v) => set({ minChunkMin: v ?? 30, maxChunkMin: a.maxChunkMin === null ? null : Math.max(a.maxChunkMin, v ?? 30) })} />
          {sub("Longest plan block")}
          <Minutes value={a.maxChunkMin} presets={[60, 90, 120, 180, 240].filter((m) => m >= a.minChunkMin)} none="No limit" onChange={(v) => set({ maxChunkMin: v })} />
          {sub("Most planned per day")}
          <Minutes value={a.dailyCapMin} presets={[120, 240, 360, 480]} none="No limit" onChange={(v) => set({ dailyCapMin: v })} />
          {sw("Plan late tasks (after their deadline)", a.planLate, (planLate) => set({ planLate }))}
        </>
      ) : null}
      <Label>All-day events</Label>
      {calendars.map((cal) => {
        const value: AllDay = s.calendar.allDay[cal.id] ?? cal.fallback;
        return (
          <View key={cal.id} style={{ marginBottom: 8 }}>
            <Text variant="meta" style={{ color: c.muted, marginBottom: 6 }}>{cal.name}{s.calendar.allDay[cal.id] ? "" : ` (${cal.fallback} by default)`}</Text>
            <Segmented value={value} options={[{ value: "busy", label: "Busy" }, { value: "free", label: "Free" }]} onChange={(v) => update({ calendar: { ...s.calendar, allDay: { ...s.calendar.allDay, [cal.id]: v } } })} />
          </View>
        );
      })}
      <Label>Learn from my finished tasks</Label>
      <Segmented value={s.learn.mode} options={LEARN_MODES.map((m) => ({ value: m, label: MODE_LABEL[m] }))} onChange={(mode) => update({ learn: { ...s.learn, mode } })} />
      {s.learn.mode !== "off" ? sw("Use my all-lists habit for new lists", s.learn.useGlobal, (useGlobal) => update({ learn: { ...s.learn, useGlobal } })) : null}
      <Label>Study</Label>
      {sub("Session length")}
      <Minutes value={t.sessionMin} presets={[25, 30, 45, 60, 90].filter((m) => m >= t.minSessionMin && m <= t.maxSessionMin)} onChange={(v) => setStudy({ sessionMin: v ?? t.sessionMin })} />
      {sub("Most study per day")}
      <Minutes value={t.dailyCapMin} presets={[60, 120, 180, 240, 360]} onChange={(v) => setStudy({ dailyCapMin: v ?? t.dailyCapMin })} />
    </>
  );
}
