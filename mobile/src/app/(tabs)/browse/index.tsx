import { useScope } from "@core/stores/members";
import { router } from "expo-router";
import { useMemo, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { derive, inSmartList } from "@core/domain/taskViews";
import { INBOX_ID, type Folder } from "@core/domain/types";
import { useSettings } from "@core/stores/settings";
import { vocab } from "@core/domain/weekFill";
import { updateFolder, useData } from "@core/stores/data";
import { useSocial } from "@core/stores/social";
import { roleFor } from "@/social/roles";
import { GUTTER, INSET, resolveColor, useColors } from "@/theme";
import { Icon, IconButton, Label, NavRow, PageHeader, Text } from "@/ui/kit";
import { archivedMenu, folderMenu, listMenu, newListOrFolder } from "@/ui/listActions";
import { useQuickAddContext } from "@/ui/QuickAdd";
import { useToday } from "@/ui/useToday";

const open = (id: string) => router.push({ pathname: "/browse/list/[id]", params: { id } });

/** Courses or Lists (D254, D385): search, Inbox and Upcoming, folders and lists (managed here, S2). Focus, settings and the account live in More. */
export default function Browse() {
  const c = useColors();
  const fill = useSettings((s) => s.settings.weekFill);
  const tasks = useData((s) => s.tasks);
  const lists = useData((s) => s.lists);
  const scope = useScope();
  const folders = useData((s) => s.folders);
  const shares = useSocial((s) => s.shares);
  const today = useToday();
  useQuickAddContext({});
  const { counts, inbox, upcoming, someday, waiting } = useMemo(() => {
    const d = derive(tasks, lists, scope);
    const counts = new Map<string, number>();
    for (const vm of d.all) if (vm.task.status === "open") counts.set(vm.task.listId, (counts.get(vm.task.listId) ?? 0) + 1);
    const count = (id: "inbox" | "upcoming" | "someday" | "waiting") => d.active.filter((vm) => inSmartList(id, vm, today)).length;
    return { counts, inbox: count("inbox"), upcoming: count("upcoming"), someday: count("someday"), waiting: count("waiting") };
  }, [tasks, lists, scope, today]);
  const n = (k: number | undefined) => (k ? String(k) : undefined);
  const colorOf = (v: string) => resolveColor(c, v, c.muted);
  const archivedCount = Object.values(lists).filter((l) => l.archived).length;
  const visible = Object.values(lists).filter((l) => l.id !== INBOX_ID && !l.archived);

  const tree = (parent: string | null, depth: number, visited = new Set<string>()): ReactNode[] => {
    if (depth > 20) return [];
    return [
      ...Object.values(folders)
        .filter((f) => f.parentId === parent && !visited.has(f.id))
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .flatMap((f: Folder) => {
          const nextVisited = new Set(visited);
          nextVisited.add(f.id);
          return [
            <Pressable
              key={f.id}
              onPress={() => updateFolder(f.id, { collapsed: !f.collapsed })}
              onLongPress={() => void folderMenu(f)}
              accessibilityRole="button"
              accessibilityState={{ expanded: !f.collapsed }}
              accessibilityHint="Press and hold for folder options"
              style={({ pressed }) => [s.folder, { paddingLeft: GUTTER + depth * 28 }, pressed && { backgroundColor: c.surface2 }]}
            >
              <Icon name="folder" color={c.fg2} />
              <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
                {f.name}
              </Text>
              {shares.some((x) => x.status === "active" && x.kind === "folder" && x.containerId === f.id) ? <Icon name="users" size={16} color={c.muted} /> : null}
              <Icon name={f.collapsed ? "chevron-right" : "chevron-down"} size={16} color={c.muted} />
            </Pressable>,
            ...(f.collapsed ? [] : tree(f.id, depth + 1, nextVisited)),
          ];
        }),
      ...visible
        .filter((l) => (l.folderId && folders[l.folderId] ? l.folderId : null) === parent)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((l) => <NavRow key={l.id} dot={resolveColor(c, l.color, c.muted)} title={l.name} sub={roleFor(shares, lists, folders, l.id) ? "Shared" : undefined} detail={n(counts.get(l.id))} indent={depth * 28} onPress={() => open(l.id)} onLongPress={() => void listMenu(l, colorOf)} />),
    ];
  };

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
      <PageHeader title={vocab(fill).lists} />
      <Pressable onPress={() => router.push("/browse/search")} accessibilityRole="search" accessibilityLabel="Search tasks" style={[s.search, { backgroundColor: c.surface2 }]}>
        <Icon name="search" color={c.muted} />
        <Text variant="body" style={{ color: c.muted }}>
          Search tasks
        </Text>
      </Pressable>
      <NavRow icon="inbox" title="Inbox" detail={n(inbox)} onPress={() => open(INBOX_ID)} />
      <NavRow icon="calendar" title="Upcoming" detail={n(upcoming)} onPress={() => open("upcoming")} />
      <NavRow icon="archive" title="Someday" detail={n(someday)} onPress={() => open("someday")} />
      <NavRow icon="pause-circle" title="Waiting" detail={n(waiting)} onPress={() => open("waiting")} />
      <View style={s.listsHead}>
        <View style={{ flex: 1 }}>
          <Label inset>Lists</Label>
        </View>
        <IconButton icon="plus" label="New list or folder" onPress={() => void newListOrFolder()} />
      </View>
      {tree(null, 0)}
      {visible.length ? null : (
        <Text variant="meta" style={{ color: c.muted, paddingHorizontal: GUTTER, paddingVertical: 8 }}>
          Group tasks into lists, like Chemistry or Home. Tap + to make one.
        </Text>
      )}
      {archivedCount ? <NavRow icon="archive" title="Archived lists" detail={String(archivedCount)} onPress={() => void archivedMenu()} /> : null}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  search: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: INSET, marginBottom: 8, paddingHorizontal: 12, height: 44, borderRadius: 12 },
  listsHead: { flexDirection: "row", alignItems: "flex-end", paddingRight: 8 },
  folder: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 48, paddingRight: GUTTER },
});
