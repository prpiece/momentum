import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Switch, View } from "react-native";
import { hhmmOf } from "@core/domain/calendar";
import { atLocalTime, durationMinutes, fromLocalDate, hhmm, scheduleDate, timed, toLocalDate } from "@core/domain/dates";
import { scheduleForKey, summarizeSchedule } from "@core/domain/recurrence";
import type { LocalDate, Schedule } from "@core/domain/types";
import { addEvent, updateEvent, useData } from "@core/stores/data";
import { createFromText } from "@core/stores/quickAddSubmit";
import { applySchedule, deleteEvent } from "@core/stores/schedule";
import { useColors } from "@/theme";
import { KeyboardScroll } from "@/ui/KeyboardScroll";
import { Button, Field, Label, Segmented, Text } from "@/ui/kit";
import { pickDate } from "@/ui/pickDate";

const validDay = (d: string | undefined): d is LocalDate =>
  !!d && /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(fromLocalDate(d).getTime()) && toLocalDate(fromLocalDate(d)) === d;

const validOccurrence = (k: string | null, timedSeries: boolean): k is string => {
  if (!k) return false;
  if (timedSeries) {
    const m = /^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d)(?:#2)?$/.exec(k);
    return !!m && validDay(m[1]) && Number(m[2]) < 24 && Number(m[3]) < 60;
  }
  return validDay(k);
};

const goBack = () => (router.canGoBack() ? router.back() : router.replace("/"));

/** `new` (from a calendar tap: a task or an event at that slot) or one event to edit. */
export default function EventScreen() {
  const { id, key, day, minute } = useLocalSearchParams<{ id: string; key?: string; day?: string; minute?: string }>();
  // Deep-link params are untrusted: ignore a malformed or impossible day or minute.
  const okDay: LocalDate = validDay(day) ? day : toLocalDate(new Date());
  const m = minute ? Number(minute) : NaN;
  return id === "new" ? <NewItem day={okDay} minute={Number.isInteger(m) && m >= 0 && m < 1440 ? m : null} /> : <EditEvent id={id} occurrence={key || null} />;
}

function NewItem({ day, minute }: { day: LocalDate; minute: number | null }) {
  const [kind, setKind] = useState<"task" | "event">("event");
  const [title, setTitle] = useState("");
  const schedule: Schedule = minute === null ? { kind: "day", date: day } : timed(atLocalTime(day, hhmmOf(minute)), 60);
  const save = () => {
    if (!title.trim()) return;
    if (kind === "task") createFromText(title, { schedule }, true, () => false);
    else addEvent({ title: title.trim(), schedule });
    goBack();
  };
  return (
    <KeyboardScroll contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: summarizeSchedule(schedule, null) }} />
      <Segmented value={kind} options={[{ value: "event", label: "Event" }, { value: "task", label: "Task" }]} onChange={setKind} />
      <View style={{ height: 12 }} />
      <Field value={title} onChangeText={setTitle} onSubmitEditing={save} autoFocus placeholder={kind === "task" ? "Task (tokens like !high #tag work)" : "Event title"} returnKeyType="done" />
      <View style={{ height: 12 }} />
      <Button label={`Add ${kind}`} onPress={save} disabled={!title.trim()} />
    </KeyboardScroll>
  );
}

function EditEvent({ id, occurrence }: { id: string; occurrence: string | null }) {
  const c = useColors();
  const e = useData((s) => s.events[id]);
  const [title, setTitle] = useState(e?.title ?? "");
  const [notes, setNotes] = useState(e?.notes ?? "");
  // Same pattern as the task screen (MOB-03/MOB-04): `draft` holds unsaved edits, saved shortly after typing, on blur and on unmount;
  // fields follow the store only when untouched and unfocused, so a stale blur can't overwrite a newer remote edit.
  const draft = useRef<{ title?: string; notes?: string }>({});
  const focused = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flush = useRef(() => {});
  flush.current = () => {
    clearTimeout(timer.current);
    const { title: nt, notes: nn } = draft.current;
    draft.current = {};
    if (!e || e.deletedAt || e.source === "ics") return;
    if (nt !== undefined) {
      if (nt.trim() && nt.trim() !== e.title) updateEvent(id, { title: nt.trim() });
      else if (!nt.trim()) setTitle(e.title);
    }
    if (nn !== undefined && nn !== (e.notes ?? "")) updateEvent(id, { notes: nn });
  };
  const edited = (patch: { title?: string; notes?: string }) => {
    draft.current = { ...draft.current, ...patch };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush.current(), 800);
  };
  useEffect(() => () => flush.current(), []);
  useEffect(() => {
    if (draft.current.title === undefined && !focused.current) setTitle(e?.title ?? "");
  }, [e?.title]);
  useEffect(() => {
    if (draft.current.notes === undefined && !focused.current) setNotes(e?.notes ?? "");
  }, [e?.notes]);
  if (!e || e.deletedAt) return <Text style={{ color: c.muted, padding: 16 }}>This event was deleted.</Text>;
  const readOnly = e.source === "ics";
  const validKey = e.recurrence && validOccurrence(occurrence, e.schedule.kind === "timed") ? occurrence : null;
  const ref = { source: "event" as const, id, key: validKey };
  const schedule = validKey ? scheduleForKey(e.schedule, validKey) : e.schedule;
  const date = scheduleDate(schedule) ?? toLocalDate(new Date());

  const chooseDate = async () => {
    const picked = await pickDate("date", fromLocalDate(date));
    if (!picked) return;
    const d = toLocalDate(picked);
    void applySchedule(ref, schedule.kind === "timed" ? timed(atLocalTime(d, hhmm(new Date(schedule.start))), durationMinutes(schedule) ?? 60) : { kind: "day", date: d });
  };
  const chooseTime = async (edge: "start" | "end") => {
    if (schedule.kind !== "timed") return;
    const picked = await pickDate("time", new Date(edge === "start" ? schedule.start : schedule.end));
    if (!picked) return;
    if (edge === "start") void applySchedule(ref, timed(atLocalTime(date, hhmm(picked)), durationMinutes(schedule) ?? 60));
    else {
      const end = atLocalTime(date, hhmm(picked));
      if (end > new Date(schedule.start)) void applySchedule(ref, { kind: "timed", start: schedule.start, end: end.toISOString() });
    }
  };

  return (
    <KeyboardScroll contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <Field value={title} editable={!readOnly} onChangeText={(v) => (setTitle(v), edited({ title: v }))} onFocus={() => (focused.current = true)} onBlur={() => (focused.current = false)} onEndEditing={() => flush.current()} multiline style={{ fontSize: 20, fontWeight: "600", paddingVertical: 10 }} />
      {readOnly ? <Text style={{ color: c.muted, marginTop: 8 }}>Imported events are read-only.</Text> : null}
      <Label>When</Label>
      <Text style={{ color: c.fg, fontSize: 16, marginBottom: 8 }}>{summarizeSchedule(schedule, e.recurrence?.rule ?? null).replace(/\d\d:\d\d/, (t) => (schedule.kind === "timed" ? `${t} – ${hhmm(new Date(schedule.end))}` : t))}</Text>
      {!readOnly ? (
        <>
          <View style={s.row}>
            <View style={s.flex}>
              <Button label="Date" icon="calendar" kind="secondary" onPress={chooseDate} />
            </View>
            {schedule.kind === "timed" ? (
              <>
                <View style={s.flex}>
                  <Button label="Start" icon="clock" kind="secondary" onPress={() => chooseTime("start")} />
                </View>
                <View style={s.flex}>
                  <Button label="End" kind="secondary" onPress={() => chooseTime("end")} />
                </View>
              </>
            ) : null}
          </View>
          <View style={[s.row, { alignItems: "center", marginTop: 12 }]}>
            <Text style={{ color: c.fg, fontSize: 16, flex: 1 }}>All day</Text>
            <Switch
              value={schedule.kind === "day"}
              onValueChange={(allDay) => void applySchedule(ref, allDay ? { kind: "day", date } : timed(atLocalTime(date, "09:00"), 60))}
              accessibilityLabel="All day"
            />
          </View>
          <Label>Notes</Label>
          <Field value={notes} onChangeText={(v) => (setNotes(v), edited({ notes: v }))} onFocus={() => (focused.current = true)} onBlur={() => (focused.current = false)} onEndEditing={() => flush.current()} multiline placeholder="Add notes" style={{ minHeight: 100, paddingTop: 12, textAlignVertical: "top" }} />
          <View style={{ height: 24 }} />
          <Button label="Delete event" icon="trash-2" kind="danger" onPress={async () => (await deleteEvent(id, validKey)) && goBack()} />
        </>
      ) : null}
    </KeyboardScroll>
  );
}

const s = StyleSheet.create({
  page: { padding: 16, paddingBottom: 48 },
  row: { flexDirection: "row", gap: 8 },
  flex: { flex: 1 },
});
