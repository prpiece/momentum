import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, FlatList, View } from "react-native";
import { ago, fieldLabel, filterEntries, groupEntries, kindText, showValue, SOURCE_FILTERS, SOURCE_FILTER_LABEL, sourceName, undoText, type SourceFilter } from "@core/domain/changeHistory";
import type { Activity } from "@core/domain/types";
import { loadFeed, undoChange, undoEntries } from "@core/stores/changeUndo";
import { useData } from "@core/stores/data";
import { toast } from "@core/stores/toast";
import { GUTTER, useColors } from "@/theme";
import { Button, Empty, LoadState, Segmented, Text } from "@/ui/kit";

const OPTIONS = SOURCE_FILTERS.map((value) => ({ value, label: SOURCE_FILTER_LABEL[value] }));

const ask = (title: string, body: string, ok: string) =>
  new Promise<boolean>((resolve) =>
    Alert.alert(title, body, [{ text: "Cancel", style: "cancel", onPress: () => resolve(false) }, { text: ok, onPress: () => resolve(true) }], { onDismiss: () => resolve(false) }),
  );

/** Activity (D378): recent changes to tasks, grouped by source, each with Undo. `?link=<id>` narrows it to one Connection. */
export default function Activity() {
  const c = useColors();
  const { link } = useLocalSearchParams<{ link?: string }>();
  const tasks = useData((s) => s.tasks);
  const lists = useData((s) => s.lists);
  const [feed, setFeed] = useState<Activity[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<SourceFilter>("all");
  const reload = useCallback(() => {
    setFailed(false);
    void loadFeed().then(setFeed, () => setFailed(true));
  }, []);
  useEffect(reload, [reload, tasks]);
  const groups = useMemo(() => groupEntries(filterEntries(feed ?? [], filter, link ?? null)), [feed, filter, link]);
  const listName = (id: string) => lists[id]?.name ?? "a removed list";

  const undoOne = async (id: string) => {
    let plan = await undoChange(id);
    if (plan.kind === "conflict") {
      const n = plan.newer.length;
      if (!(await ask("A later change touched this", `${undoText(plan)}. Undo ${n === 1 ? "that change" : `those ${n} changes`} first?`, `Undo these ${n + 1} changes too`))) return;
      plan = await undoChange(id, true);
    }
    toast(undoText(plan));
    reload();
  };
  const undoGroup = async (ids: string[]) => {
    const n = await undoEntries(ids);
    toast(n === ids.length ? `Undid ${n} changes` : `Undid ${n} of ${ids.length} changes`);
    reload();
  };

  if (!feed) return <LoadState error={failed} onRetry={reload} />;
  return (
    <FlatList
      data={groups}
      keyExtractor={(g) => g.entries[0].id}
      ListEmptyComponent={<Empty text="No changes here" hint={link ? "This Connection hasn't changed any tasks." : "Changes to your tasks show up here."} />}
      ListHeaderComponent={link ? undefined : <Segmented value={filter} options={OPTIONS} onChange={setFilter} style={{ margin: GUTTER }} />}
      renderItem={({ item: g }) => {
        const undoable = g.entries.filter((e) => e.log && !e.log.undoneAt).map((e) => e.id);
        return (
          <View style={{ borderBottomWidth: 1, borderColor: c.border }}>
            <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: GUTTER, paddingTop: 12, gap: 8 }}>
              <Text variant="bodyStrong" style={{ flex: 1 }}>
                {g.source ? sourceName(g.source) : "Older app"}
                {g.entries.length > 1 ? ` · ${g.entries.length} changes` : ""}
              </Text>
              {undoable.length > 1 ? <Button label="Undo all" kind="outline" onPress={() => void undoGroup(undoable)} /> : null}
            </View>
            {g.entries.map((e) => (
              <View key={e.id} style={{ paddingHorizontal: GUTTER, paddingVertical: 8, gap: 2 }}>
                <Text variant="body" numberOfLines={2}>
                  {tasks[e.taskId]?.title ?? "A removed task"}
                </Text>
                <Text variant="secondary" style={{ color: c.muted }}>
                  {e.log ? kindText(e.kind) : `${kindText(e.kind)} ${e.detail}`}
                  {e.log?.undoneAt ? " · Undone" : ""}
                  {e.log?.reason ? ` · "${e.log.reason}"` : ""} · {ago(e.at)}
                </Text>
                {e.log && e.kind !== "created"
                  ? e.log.changes.slice(0, 6).map((ch) => (
                      <Text key={ch.field} variant="secondary">
                        {fieldLabel(ch.field)}: {showValue(ch.field, ch.before, listName)} → {showValue(ch.field, ch.after, listName)}
                      </Text>
                    ))
                  : null}
                {e.log && !e.log.undoneAt ? <Button label="Undo" kind="secondary" onPress={() => void undoOne(e.id)} style={{ alignSelf: "flex-start", marginTop: 4 }} /> : null}
              </View>
            ))}
          </View>
        );
      }}
    />
  );
}
