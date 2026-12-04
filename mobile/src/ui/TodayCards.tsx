import { useMyTasks } from "@core/stores/members";
import { router } from "expo-router";
import { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { currentBlocks } from "@core/domain/autoPlan";
import { formatMinutes, formatTime } from "@core/domain/dates";
import { deadlineOf, deadlineTrack } from "@core/domain/onTrack";
import type { TaskVM } from "@core/domain/taskViews";
import { vocab } from "@core/domain/weekFill";
import { useData } from "@core/stores/data";
import { startFocus } from "@core/stores/focus";
import { usePlan } from "@core/stores/plan";
import { useSettings } from "@core/stores/settings";
import { toggleDone } from "@core/stores/taskActions";
import { askNotificationPermission } from "@/notify";
import { resolveColor, useColors } from "@/theme";
import { tick } from "./haptics";
import { Icon, Text } from "./kit";

type Now = { vm: TaskVM; start: string; end: string; chunk: string | null };

/** What is on now: a timed task whose time covers this moment, else an auto-plan block. */
export function useNow(vms: TaskVM[], now: Date): Now | null {
  const blocks = usePlan((s) => s.blocks);
  return useMemo(() => {
    const t = now.getTime();
    for (const vm of vms) if (vm.schedule.kind === "timed" && Date.parse(vm.schedule.start) <= t && t < Date.parse(vm.schedule.end)) return { vm, start: vm.schedule.start, end: vm.schedule.end, chunk: null };
    const b = currentBlocks(Object.values(blocks)).find((x) => Date.parse(x.start) <= t && t < Date.parse(x.end) && vms.some((v) => v.task.id === x.taskId));
    const vm = b && vms.find((v) => v.task.id === b.taskId);
    return b && vm ? { vm, start: b.start, end: b.end, chunk: b.chunks > 1 ? `Session ${b.chunk + 1} of ${b.chunks}` : null } : null;
  }, [vms, blocks, now]);
}

/** The Now card (mock 01): ink border, one blue action. */
export function NowCard({ now }: { now: Now }) {
  const c = useColors();
  const fmt = useSettings((s) => s.settings.timeFormat);
  const list = useData((s) => s.lists[now.vm.task.listId]);
  const at = (iso: string) => formatTime(new Date(iso), fmt);
  const minutes = Math.round((Date.parse(now.end) - Date.parse(now.start)) / 60000);
  const sub = [list?.name, now.chunk, formatMinutes(minutes)].filter(Boolean).join(" · ");
  return (
    <View style={[s.now, { borderColor: c.fg, backgroundColor: c.surface }]}>
      <View style={s.row}>
        <View style={[s.dotRound, { backgroundColor: c.accent }]} />
        <Text style={{ fontSize: 12, fontWeight: "600", color: c.accentText, fontVariant: ["tabular-nums"] }}>{`Now · ${at(now.start)}–${at(now.end)}`}</Text>
      </View>
      <View style={{ gap: 5 }}>
        <Text variant="heading" numberOfLines={2}>
          {now.vm.task.title}
        </Text>
        <View style={s.row}>
          {list ? <View style={[s.dot, { backgroundColor: resolveColor(c, list.color, c.muted) }]} /> : null}
          <Text variant="meta" style={{ color: c.fg2 }}>
            {sub}
          </Text>
        </View>
      </View>
      <View style={s.row}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            void askNotificationPermission();
            startFocus("pomodoro", now.vm.task.id);
            router.push("/focus");
          }}
          style={({ pressed }) => [s.start, { backgroundColor: c.accent }, pressed && { opacity: 0.85 }]}
        >
          <Icon name="play" size={15} color={c.accentFg} />
          <Text style={{ color: c.accentFg, fontWeight: "600" }}>Start focus</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mark done"
          onPress={() => {
            tick();
            toggleDone(now.vm.task.id, now.vm.key);
          }}
          style={({ pressed }) => [s.done, { borderColor: c.borderStrong, backgroundColor: c.surface }, pressed && { backgroundColor: c.surface2 }]}
        >
          <Icon name="check" size={18} color={c.fg} />
        </Pressable>
      </View>
    </View>
  );
}

/** "Deadlines" (or "Due soon") summary: "2 on track · History essay behind by 1". Hidden when nothing has a deadline. */
export function DeadlinesCard({ now }: { now: Date }) {
  const c = useColors();
  const tasks = useMyTasks();
  const blocks = usePlan((s) => s.blocks);
  const fill = useSettings((s) => s.settings.weekFill);
  const { on, behind } = useMemo(() => {
    const plan = Object.values(blocks);
    let on = 0;
    const behind: { title: string; by: number }[] = [];
    for (const t of Object.values(tasks)) {
      if (t.status !== "open" || t.generatedFrom || !deadlineOf(t)) continue;
      const k = deadlineTrack(t, tasks, plan, now);
      if (k.kind !== "track") continue;
      if (k.state === "on") on++;
      else if (k.state === "behind" || k.state === "passed") behind.push({ title: t.title, by: k.behindBy });
    }
    return { on, behind };
  }, [tasks, blocks, now]);
  if (!on && !behind.length) return null;
  const first = behind[0];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: "/browse/list/[id]", params: { id: "upcoming" } })}
      style={({ pressed }) => [s.deadlines, { borderColor: c.border, backgroundColor: c.surface }, pressed && { backgroundColor: c.surface2 }]}
    >
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={{ fontWeight: "600", fontSize: 14 }}>{vocab(fill).deadlines}</Text>
        <Text style={{ fontSize: 12.5, color: c.fg2 }}>
          {on ? `${on} on track` : ""}
          {on && first ? " · " : ""}
          {first ? <Text style={{ fontSize: 12.5, fontWeight: "600", color: c.danger }}>{`${first.title} behind by ${first.by}${behind.length > 1 ? ` · ${behind.length - 1} more` : ""}`}</Text> : null}
        </Text>
      </View>
      <Icon name="chevron-right" size={16} color={c.muted} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  now: { marginHorizontal: 16, marginTop: 4, padding: 16, gap: 12, borderWidth: 1, borderRadius: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  dotRound: { width: 7, height: 7, borderRadius: 4 },
  dot: { width: 7, height: 7, borderRadius: 2 },
  start: { flex: 1, minHeight: 48, borderRadius: 12, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  done: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  deadlines: { marginHorizontal: 16, marginTop: 10, minHeight: 52, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 12 },
});
