import { useScope } from "@core/stores/members";
import { useToday } from "@/ui/useToday";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList } from "react-native";
import { relativeDayLabel } from "@core/domain/dates";
import { derive, inSmartList, sortVMs, type TaskVM } from "@core/domain/taskViews";
import { INBOX_ID } from "@core/domain/types";
import { useData } from "@core/stores/data";
import { useRole } from "@/social/roles";
import { resolveColor, useColors } from "@/theme";
import { Empty, GroupHeader, IconButton, PageHeader } from "@/ui/kit";
import { listMenu } from "@/ui/listActions";
import { useQuickAddContext } from "@/ui/QuickAdd";
import { TaskRow } from "@/ui/TaskRow";

type Row = { kind: "header"; title: string; key: string; count: number } | { kind: "done"; key: string; count: number } | { kind: "task"; vm: TaskVM; depth: number; key: string };

/** Inbox, Upcoming (by day) or one list (by section, subtasks under their parent, D196), each with a collapsed Done group (S12). */
export default function ListScreen() {
  const c = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const tasks = useData((s) => s.tasks);
  const lists = useData((s) => s.lists);
  const scope = useScope();
  const sections = useData((s) => s.sections);
  const [showDone, setShowDone] = useState(false);
  const list = lists[id];
  const smart = id === "someday" || id === "waiting" ? id : null;
  const missing = !smart && id !== "upcoming" && !list;
  const title = id === "upcoming" ? "Upcoming" : smart === "someday" ? "Someday" : smart === "waiting" ? "Waiting" : (list?.name ?? "List");
  const { role, viewer } = useRole(id);
  const today = useToday();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace("/"));
  // A viewer (or a deleted/nonexistent list) can't add here (D262): the + falls back to the default list / Inbox.
  useQuickAddContext(id === "upcoming" || smart === "waiting" || viewer || missing ? {} : smart === "someday" ? { schedule: { kind: "someday" } } : { listId: list ? id : INBOX_ID });

  const { rows, open } = useMemo(() => {
    const d = derive(tasks, lists, scope);
    const task = (vm: TaskVM, depth = 0): Row => ({ kind: "task", vm, depth, key: `${vm.task.id}${vm.key ?? ""}` });
    if (id === "upcoming") {
      const out: Row[] = [];
      const vms = sortVMs(d.active.filter((v) => inSmartList("upcoming", v, today)), "date");
      for (const vm of vms) {
        const last = out.findLast((r) => r.kind === "header");
        if (last?.key !== `h${vm.date}`) out.push({ kind: "header", title: relativeDayLabel(vm.date!, today), key: `h${vm.date}`, count: vms.filter((v) => v.date === vm.date).length });
        out.push(task(vm));
      }
      return { rows: out, open: vms.length };
    }
    if (smart) {
      // Someday and Waiting (D267): open tasks, with their list shown.
      const vms = sortVMs(d.active.filter((v) => inSmartList(smart, v, today)), "manual");
      return { rows: vms.map((v) => task(v)), open: vms.length };
    }
    // A list (Inbox included): open top-level tasks by section, each followed by its open subtasks.
    const isOpen = (vm: TaskVM) => vm.task.status === "open";
    const withKids = (vm: TaskVM, depth: number): Row[] => [task(vm, depth), ...sortVMs(d.childrenOf(vm.task.id).filter(isOpen), "manual").flatMap((k) => withKids(k, depth + 1))];
    const mine = d.all.filter((v) => v.task.listId === id && !v.task.parentId);
    const roots = sortVMs(mine.filter(isOpen), "manual");
    const secs = Object.values(sections).filter((s) => s.listId === id).sort((a, b) => a.sortOrder - b.sortOrder);
    const out: Row[] = roots.filter((v) => !v.task.sectionId || !sections[v.task.sectionId]).flatMap((v) => withKids(v, 0));
    for (const s of secs) {
      const inSec = roots.filter((v) => v.task.sectionId === s.id);
      if (inSec.length) out.push({ kind: "header", title: s.name, key: `s${s.id}`, count: inSec.length }, ...inSec.flatMap((v) => withKids(v, 0)));
    }
    const done = mine.filter((v) => !isOpen(v)).sort((a, b) => (b.task.completedAt ?? "").localeCompare(a.task.completedAt ?? ""));
    if (done.length) out.push({ kind: "done", key: "done", count: done.length }, ...(showDone ? done.map((v) => task(v)) : []));
    return { rows: out, open: d.all.filter((v) => v.task.listId === id && isOpen(v)).length };
  }, [id, tasks, lists, scope, sections, showDone, today]);

  const editable = list && id !== INBOX_ID;
  return (
    <FlatList
      data={rows}
      keyExtractor={(r) => r.key}
      contentContainerStyle={{ paddingBottom: 24 }}
      ListHeaderComponent={
        <PageHeader
          title={title}
          sub={[viewer ? "View only" : role ? "Shared" : "", open ? `${open} open` : ""].filter(Boolean).join(" · ") || undefined}
          back={{ label: "Browse", onPress: goBack }}
          actions={editable ? <IconButton icon="more-horizontal" label={`${title} options`} onPress={() => void listMenu(list, (v) => resolveColor(c, v, c.muted), goBack)} /> : null}
        />
      }
      ListEmptyComponent={<Empty text={missing ? "This list was deleted" : "Nothing here"} hint={missing ? "It was removed on this phone or another device." : id === "upcoming" ? "Tasks with a date after today show up here." : smart === "someday" ? "Tasks with no date yet. Add “someday” to a task to put it here." : smart === "waiting" ? "Tasks waiting for someone or another task. Try “Contract waiting @sam fri”." : `Tap + to add to ${title}.`} />}
      renderItem={({ item }) =>
        item.kind === "header" ? (
          <GroupHeader label={item.title} count={item.count} />
        ) : item.kind === "done" ? (
          <GroupHeader label="Done" count={item.count} collapsed={!showDone} onToggle={() => setShowDone(!showDone)} />
        ) : (
          <TaskRow vm={item.vm} depth={item.depth} showList={id === "upcoming" || !!smart} />
        )
      }
    />
  );
}
