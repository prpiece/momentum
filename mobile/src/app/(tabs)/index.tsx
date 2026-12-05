import { useScope } from "@core/stores/members";
import { useToday } from "@/ui/useToday";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { AppState, FlatList, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatMinutes, formatTime, fromLocalDate } from "@core/domain/dates";
import { derive, inSmartList, inSmartScope, plannedMinutes, sortVMs, type TaskVM } from "@core/domain/taskViews";
import { useData } from "@core/stores/data";
import { useSettings } from "@core/stores/settings";
import { OneThing } from "@/ui/OneThing";
import { GUTTER, useColors } from "@/theme";
import { SyncBanner } from "@/ui/Banner";
import { ApprovalCard } from "@/ui/ApprovalCard";
import { GettingStarted } from "@/ui/GettingStarted";
import { Empty, GroupHeader, Icon, IconButton, Text } from "@/ui/kit";
import { DeadlinesCard, NowCard, useNow } from "@/ui/TodayCards";
import { useQuickAddContext } from "@/ui/QuickAdd";
import { reschedule } from "@/ui/reschedule";
import { TaskRow } from "@/ui/TaskRow";

type Row = { kind: "group"; id: "overdue" | "today" | "done"; count: number } | { kind: "task"; vm: TaskVM };

/** Today (S1): Overdue, Today and a collapsed Done group, with a progress line. New tasks default to today. */
export default function Today() {
  const c = useColors();
  const tasks = useData((s) => s.tasks);
  const lists = useData((s) => s.lists);
  const scope = useScope();
  const today = useToday();
  const insets = useSafeAreaInsets();
  const timeFormat = useSettings((s) => s.settings.timeFormat);
  const [showDone, setShowDone] = useState(false);
  const oneThing = useSettings((s) => s.settings.oneThing);
  useQuickAddContext({ schedule: { kind: "day", date: today } });

  const { overdue, due, done } = useMemo(() => {
    const active = derive(tasks, lists, scope).active;
    const open = sortVMs(active.filter((vm) => inSmartList("today", vm, today)), "date");
    return {
      // Overdue: a planned date or deadline that has passed; the rest (planned today, deadline today, a follow-up) is Today.
      overdue: open.filter((vm) => (vm.date !== null && vm.date < today) || (vm.task.deadline !== null && vm.task.deadline < today)),
      due: open.filter((vm) => !((vm.date !== null && vm.date < today) || (vm.task.deadline !== null && vm.task.deadline < today))),
      done: active.filter((vm) => vm.task.status !== "open" && inSmartScope("today", vm, today)).sort((a, b) => (b.task.completedAt ?? "").localeCompare(a.task.completedAt ?? "")),
    };
  }, [tasks, lists, scope, today]);

  const rows: Row[] = [
    ...(overdue.length ? [{ kind: "group", id: "overdue", count: overdue.length } as const, ...overdue.map((vm) => ({ kind: "task", vm }) as const)] : []),
    ...(due.length ? [{ kind: "group", id: "today", count: due.length } as const, ...due.map((vm) => ({ kind: "task", vm }) as const)] : []),
    ...(done.length ? [{ kind: "group", id: "done", count: done.length } as const, ...(showDone ? done.map((vm) => ({ kind: "task", vm }) as const) : [])] : []),
  ];
  const total = due.length + done.length;
  const date = fromLocalDate(today).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const bump = () => setNow(new Date());
    const i = setInterval(bump, 60_000);
    const sub = AppState.addEventListener("change", (s) => s === "active" && bump());
    return () => (clearInterval(i), sub.remove());
  }, []);
  const nowBlock = useNow(useMemo(() => [...overdue, ...due], [overdue, due]), now);
  const planned = plannedMinutes([...overdue, ...due]);
  const lastEnd = due.reduce((m, vm) => (vm.schedule.kind === "timed" && vm.schedule.end > m ? vm.schedule.end : m), "");
  const progress = total
    ? `${done.length} of ${total} done${planned ? ` · ${formatMinutes(planned)}` : ""}${lastEnd ? ` · done by ${formatTime(new Date(lastEnd), timeFormat)}` : ""}`
    : `Nothing planned today${overdue.length ? ` · ${overdue.length} overdue` : ""}`;
  const toggleOneThing = () => useSettings.getState().update({ oneThing: { ...oneThing, on: !oneThing.on } });

  return (
    <FlatList
      data={oneThing.on ? [] : rows}
      keyExtractor={(r) => (r.kind === "group" ? r.id : `${r.vm.task.id}${r.vm.key ?? ""}`)}
      contentContainerStyle={{ paddingBottom: 24 }}
      ListHeaderComponent={
        <>
          <View style={{ paddingTop: insets.top + 12, paddingHorizontal: GUTTER, paddingBottom: 14, gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Text style={{ flex: 1, fontSize: 13, fontWeight: "600", color: c.fg2 }}>{date}</Text>
              <IconButton icon="crosshair" label={oneThing.on ? "Show all of Today" : "One thing"} onPress={toggleOneThing} />
              <IconButton icon="search" label="Search" onPress={() => router.push("/browse/search")} />
              <Pressable onPress={() => router.push("/account")} accessibilityRole="button" accessibilityLabel="Account" hitSlop={6} style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.fg, alignItems: "center", justifyContent: "center", marginLeft: 4 }}>
                <Icon name="user" size={16} color={c.bg} />
              </Pressable>
            </View>
            <Text variant="display" accessibilityRole="header">
              Today
            </Text>
            <Text style={{ color: c.fg2, fontSize: 14, fontVariant: ["tabular-nums"] }}>{progress}</Text>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: c.surface2, marginTop: 8, overflow: "hidden" }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: total, now: done.length }}>
              <View style={{ width: `${total ? (done.length / total) * 100 : 0}%`, height: "100%", backgroundColor: c.fg, borderRadius: 2 }} />
            </View>
          </View>
          <SyncBanner />
          <ApprovalCard />
          <GettingStarted />
          {oneThing.on ? <OneThing vms={[...overdue, ...due]} /> : null}
          {oneThing.on ? null : (
            <>
              {nowBlock ? <NowCard now={nowBlock} /> : null}
              <DeadlinesCard now={now} />
            </>
          )}
        </>
      }
      ListEmptyComponent={oneThing.on ? undefined : <Empty text="All clear for today" hint="Tap + to add a task. It lands here with today's date." />}
      renderItem={({ item }) =>
        item.kind === "task" ? (
          <TaskRow vm={item.vm} />
        ) : item.id === "overdue" ? (
          <GroupHeader label="Overdue" count={item.count} action={{ label: "Reschedule", onPress: () => void reschedule(overdue.map((vm) => ({ source: "task", id: vm.task.id, key: vm.key }))) }} />
        ) : item.id === "today" ? (
          <GroupHeader label={nowBlock ? "Later today" : "Today"} count={item.count} />
        ) : (
          <GroupHeader label="Done" count={item.count} collapsed={!showDone} onToggle={() => setShowDone(!showDone)} />
        )
      }
    />
  );
}
