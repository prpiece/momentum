import { CalendarDays, ListFilter, ListTodo, MoreHorizontal, Plus, Search, Sun, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { ListGlyph } from "../../components/ui/AppIcon";
import type { ViewId } from "../../domain/types";
import { vocab } from "../../domain/weekFill";
import { useData } from "../../stores/data";
import { useSettings } from "../../stores/settings";
import { go, openMenuAt, setPalette, useUi, type MenuEntry } from "../../stores/ui";
import { ListDialog } from "../tasks/ListDialog";
import { focusQuickAdd } from "../tasks/QuickAdd";
import { HOME_NAV, MODULE_NAV, SETTINGS_NAV, SMART_LIST_NAV } from "./nav";

const MAIN: { id: ViewId; label: string; icon: LucideIcon }[] = [
  { id: "today", label: "Today", icon: Sun },
  { id: "calendar", label: "Calendar", icon: CalendarDays },
];
const IN_BAR = new Set<ViewId>(MAIN.map((n) => n.id));

const tab = "flex h-full flex-col items-center justify-center gap-[3px] text-[10.5px]";

function Item({ id, label, icon: Icon }: { id: ViewId; label: string; icon: LucideIcon }) {
  const active = useUi((s) => s.view === id);
  return (
    <button type="button" onClick={() => go(id)} aria-current={active ? "page" : undefined} className={`${tab} ${active ? "font-semibold text-fg" : "font-medium text-muted"}`}>
      <Icon size={19} strokeWidth={1.75} />
      {label}
    </button>
  );
}

/**
 * The phone layout's bottom bar (below 720px, D200; mock 01): a floating pill with Today, Calendar, the add button,
 * Courses (or Lists, by "What fills your week") and More. Everything else is in More.
 */
export function PhoneBar() {
  const view = useUi((s) => s.view);
  const lists = useData((s) => s.lists);
  const savedFilters = useSettings((s) => s.settings.savedFilters);
  const words = vocab(useSettings((s) => s.settings.weekFill));
  const [newList, setNewList] = useState(false);
  const userLists = useMemo(() => Object.values(lists).filter((l) => l.id !== "inbox" && !l.archived).sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.sortOrder - b.sortOrder), [lists]);
  const onList = view.startsWith("list:") || view.startsWith("filter:");
  const listMenu = (): MenuEntry[] => [
    ...savedFilters.map((f): MenuEntry => ({ label: f.name, icon: <ListFilter size={16} />, run: () => go(`filter:${f.id}`) })),
    ...(savedFilters.length ? (["sep"] as const) : []),
    ...userLists.map((l): MenuEntry => ({ label: l.name, icon: <ListGlyph icon={l.icon} color={l.color} size={16} />, run: () => go(`list:${l.id}`) })),
    ...(userLists.length ? (["sep"] as const) : []),
    { label: "New list…", icon: <Plus size={16} />, run: () => setNewList(true) },
  ];
  const more = (): MenuEntry[] => [
    ...[HOME_NAV, ...SMART_LIST_NAV, ...MODULE_NAV].filter((n) => !IN_BAR.has(n.id)).map((n): MenuEntry => ({ label: n.label, icon: <n.icon size={16} />, run: () => go(n.id) })),
    "sep",
    { label: "Search", icon: <Search size={16} />, run: () => setPalette(true) },
    { label: SETTINGS_NAV.label, icon: <SETTINGS_NAV.icon size={16} />, run: () => go(SETTINGS_NAV.id) },
  ];
  const moreActive = !IN_BAR.has(view) && !onList;
  return (
    <>
      <div className="shrink-0 px-3.5 pb-[max(22px,env(safe-area-inset-bottom))] pt-1">
        <nav aria-label="Main" className="grid h-16 grid-cols-5 items-center rounded-[22px] border border-border bg-raised px-1.5 shadow-float">
          <Item {...MAIN[0]} />
          <Item {...MAIN[1]} />
          <button type="button" aria-label="New task" onClick={focusQuickAdd} className="grid size-[46px] place-items-center justify-self-center rounded-[15px] bg-fg text-bg">
            <Plus size={20} strokeWidth={2} />
          </button>
          <button type="button" aria-haspopup="menu" aria-current={onList ? "page" : undefined} onClick={(e) => openMenuAt(e.currentTarget, listMenu())} className={`${tab} ${onList ? "font-semibold text-fg" : "font-medium text-muted"}`}>
            <ListTodo size={19} strokeWidth={1.75} />
            {words.lists}
          </button>
          <button type="button" aria-haspopup="menu" aria-current={moreActive ? "page" : undefined} onClick={(e) => openMenuAt(e.currentTarget, more())} className={`${tab} ${moreActive ? "font-semibold text-fg" : "font-medium text-muted"}`}>
            <MoreHorizontal size={19} strokeWidth={1.75} />
            More
          </button>
        </nav>
      </div>
      {newList && <ListDialog onClose={() => setNewList(false)} />}
    </>
  );
}
