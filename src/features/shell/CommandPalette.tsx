import { ListGlyph } from "../../components/ui/AppIcon";
import { Hash, Search, ListFilter, CheckCircle2, LayoutTemplate, CalendarDays, Zap } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Dialog } from "../../components/ui/Dialog";
import { Keys } from "../../components/ui/Keys";
import { matchScore } from "../../domain/taskViews";
import { FEATURES, GO, type PaletteId } from "../../domain/features";
import { relativeDayLabel, todayLocal, toLocalDate } from "../../domain/dates";
import { dayOf } from "../../domain/taskViews";
import { vocab } from "../../domain/weekFill";
import { openPlanStudying } from "../tasks/studyHook";
import type { ViewId } from "../../domain/types";
import { isTauri } from "../../db/client";
import { canEdit, useData } from "../../stores/data";
import { createFromTemplate } from "../../stores/templates";
import { openSettingsPage, useSettings } from "../../stores/settings";
import { trackDone } from "../../stores/analytics";
import { go, openActivity, openEvent, openPlanning, openTask, setImport, setPalette, setShortcuts, toast, useUi } from "../../stores/ui";
import { snippet } from "../../domain/searchExtra";
import { ListDialog } from "../tasks/ListDialog";
import { openTour } from "./Tour";
import { focusQuickAdd } from "../tasks/QuickAdd";
import { useDerived } from "../tasks/selectors";
import { FEATURE_ICON, HELP_SECTION_ID } from "../help/featureIcons";
import { parsePopView } from "../../domain/popout";
import { setUndoHistory } from "../../stores/undo";
import { replanNow } from "../../stores/plan";
import { UndoHistory } from "../undo/UndoHistory";
import { showInCurrentView } from "../tasks/viewOptions";

type Item = { id: string; group: string; label: string; hint?: string; icon: ReactNode; run: () => void; score: number; keys?: string };

/**
 * The keys shown beside a command (mock 05): G then a letter for the views, plus the few global chords. The registry
 * (domain/features.ts) lists them as help text; this is only what the row displays.
 */
const COMMAND_KEYS: Partial<Record<PaletteId, string>> = {
  "plan-day": "Ctrl Shift P",
  replan: "Ctrl R",
  "new-task": "N",
  shortcuts: "?",
  "go-settings": "Ctrl ,",
  "matrix-mode": "G M",
  ...Object.fromEntries(Object.entries(GO).map(([k, view]) => [`go-${view}`, `G ${k.toUpperCase()}`])),
};

/** Extra palette sources (habits, countdowns…) registered by later features. */
type Source = (q: string) => Omit<Item, "score">[];
const sources: Source[] = [];
export const addPaletteSource = (s: Source) => sources.push(s);

export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen);
  const [newList, setNewList] = useState(false);
  return (
    <>
      <UndoHistory />
      {open && <PaletteBody onNewList={() => (setPalette(false), setNewList(true))} />}
      {newList && <ListDialog onClose={() => setNewList(false)} />}
    </>
  );
}

function PaletteBody({ onNewList }: { onNewList: () => void }) {
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const derived = useDerived();
  const lists = useData((s) => s.lists);
  const events = useData((s) => s.events);
  const tags = useData((s) => s.tags);
  const savedFilters = useSettings((s) => s.settings.savedFilters);
  const update = useSettings((s) => s.update);
  const collapsed = useSettings((s) => s.settings.sidebarCollapsed);
  const showCompleted = useSettings((s) => s.settings.showCompleted);
  const autoPlanOn = useSettings((s) => s.settings.autoPlan.on);
  const templates = useSettings((s) => s.settings.templates);
  const view = useUi((s) => s.view);
  const weekFill = useSettings((s) => s.settings.weekFill);
  const close = () => setPalette(false);
  useEffect(() => trackDone("palette:opened"), []);

  const items = useMemo<Item[]>(() => {
    const navTo = (view: ViewId) => () => (go(view), close());
    const run: Record<PaletteId, () => void> = {
      "new-task": () => (close(), setTimeout(focusQuickAdd, 50)),
      "new-list": onNewList,
      import: () => (close(), setImport(true)),
      "go-home": navTo("home"),
      "go-inbox": navTo("inbox"),
      "go-today": navTo("today"),
      "go-upcoming": navTo("upcoming"),
      "go-calendar": navTo("calendar"),
      "go-habits": navTo("habits"),
      "go-focus": navTo("focus"),
      "go-progress": navTo("progress"),
      "go-friends": navTo("friends"),
      "go-trash": navTo("trash"),
      "go-review": navTo("review"),
      "go-logbook": navTo("logbook"),
      "show-activity": () => (openActivity(), close()),
      "plan-day": () => openPlanning("plan"),
      "shut-down": () => openPlanning("shutdown"),
      "go-settings": navTo("settings"),
      "matrix-mode": () => (close(), showInCurrentView({ mode: "matrix" })),
      "show-completed": () => (update({ showCompleted: !showCompleted }), close()),
      "theme-light": () => (update({ theme: "light" }), close()),
      "theme-dark": () => (update({ theme: "dark" }), close()),
      "theme-system": () => (update({ theme: "system" }), close()),
      sidebar: () => (update({ sidebarCollapsed: !collapsed }), close()),
      tour: () => (close(), openTour()),
      help: () => (openSettingsPage(HELP_SECTION_ID), navTo("settings")()),
      shortcuts: () => (close(), setShortcuts(true)),
      "undo-history": () => (close(), setUndoHistory(true)),
      replan: () => (close(), void replanNow()),
      "pop-out": () => {
        close();
        const v = parsePopView(view);
        void import("@tauri-apps/api/core")
          .then((c) => c.invoke("open_pop_window", { view: v ?? "today" }))
          .catch(() => toast("Couldn't open pop-out window."));
      },
      print: () => (close(), setTimeout(() => window.print(), 100)),
      "from-template": () => {
        if (!templates.length) {
          close();
          toast("No templates yet. Save any task as a template from its menu.");
          return;
        }
        setQ("from template ");
        setCursor(0);
      },
    };
    // Every static command comes from the feature registry (D167), so each has help text.
    const commands: Omit<Item, "score">[] = FEATURES.flatMap((f) =>
      f.commands.flatMap((c) => {
        if (c.kind !== "palette" || (c.id === "replan" && !autoPlanOn) || (c.id === "pop-out" && !isTauri)) return [];
        const Icon = FEATURE_ICON[f.icon];
        const label = c.id === "sidebar" ? (collapsed ? "Expand sidebar" : "Collapse sidebar") : c.text;
        return [{ id: c.id, group: "Commands", label, hint: c.hint, icon: <Icon size={16} />, run: run[c.id], keys: COMMAND_KEYS[c.id] }];
      }),
    );
    // Plan studying for… (mock 05): opens the planner, which asks which deadline.
    commands.push({ id: "plan-studying", group: "Commands", label: `${vocab(weekFill).plan} for…`, hint: "pick a deadline", icon: <Zap size={16} />, run: () => (close(), openPlanStudying()) });
    const listItems = Object.values(lists).map((l) => ({
      id: `list-${l.id}`,
      group: "Lists",
      label: l.name,
      icon: <ListGlyph icon={l.icon} color={l.color} size={16} />,
      run: navTo(l.id === "inbox" ? "inbox" : `list:${l.id}`),
    }));
    const tagItems = Object.values(tags).map((t) => ({ id: `tag-${t.id}`, group: "Tags", label: `#${t.name}`, icon: <Hash size={16} />, run: navTo(`tag:${t.id}`) }));
    const filterItems = savedFilters.map((f) => ({ id: `filter-${f.id}`, group: "Lists", label: f.name, hint: f.query, icon: <ListFilter size={16} />, run: navTo(`filter:${f.id}`) }));
    // New from template (D337): into the list being viewed, otherwise Inbox.
    const templateItems = templates.map((t) => ({
      id: `tpl-${t.id}`,
      group: "Templates",
      label: `New from template: ${t.name}`,
      icon: <LayoutTemplate size={16} />,
      run: () => {
        close();
        const target = view.startsWith("list:") ? view.slice(5) : "inbox";
        const id = createFromTemplate(t.id, canEdit(target) ? target : "inbox");
        if (id) openTask(id);
      },
    }));
    const query = q.trim();
    if (!query) return commands.slice(0, 8).map((c) => ({ ...c, score: 0 }));
    const taskItems = derived.vms.map((vm) => ({
      id: `task-${vm.task.id}`,
      group: "Tasks",
      label: vm.task.title,
      hint: [(vm.task.parentId && derived.byId.get(vm.task.parentId)?.task.title) || lists[vm.task.listId]?.name, dayOf(vm) && relativeDayLabel(dayOf(vm)!, todayLocal())].filter(Boolean).join(" · "),
      icon: vm.task.status !== "open" ? <CheckCircle2 size={16} className="text-success" /> : <span aria-hidden className="size-2 rounded-[2px]" style={{ background: lists[vm.task.listId]?.color ?? "var(--border-strong)" }} />,
      run: () => (close(), openTask(vm.task.id, vm.key)),
      text: vm.task.description,
      done: vm.task.status !== "open",
    }));
    const scored: Item[] = [];
    for (const c of [...commands, ...templateItems, ...listItems, ...filterItems, ...tagItems, ...sources.flatMap((s) => s(query))]) {
      const score = matchScore(c.label, query);
      if (score !== null) scored.push({ ...c, score });
    }
    for (const { text, done, ...t } of taskItems) {
      // Title hits beat note hits (which show the matching line); finished tasks rank below open ones.
      const title = matchScore(t.label, query);
      const note = title === null && matchScore(text, query) !== null ? 10 : null;
      const base = title ?? note;
      if (base !== null) scored.push({ ...t, hint: note !== null ? (snippet(text, query) ?? t.hint) : t.hint, score: base + (done ? 1 : 0) });
    }
    // Events (FEAT-22; habits come from their own source): by name; an event's notes count like a task's.
    for (const e of Object.values(events)) {
      if (e.deletedAt) continue;
      const title = matchScore(e.title, query);
      const note = title === null && matchScore(e.notes, query) !== null ? 10 : null;
      const base = title ?? note;
      const date = e.schedule.kind === "day" ? e.schedule.date : e.schedule.kind === "timed" ? toLocalDate(new Date(e.schedule.start)) : "";
      if (base !== null) scored.push({ id: `event-${e.id}`, group: "Events", label: e.title, hint: note !== null ? (snippet(e.notes, query) ?? date) : date, icon: <CalendarDays size={16} />, run: () => (close(), openEvent(e.id)), score: base });
    }
    // Help (mock 05): the feature registry's own titles, so "how auto-plan decides" is one search away.
    for (const f of FEATURES) {
      const score = matchScore(f.title, query);
      if (score !== null && !f.commands.some((c) => c.kind === "palette")) {
        const Icon = FEATURE_ICON[f.icon];
        scored.push({ id: `help-${f.id}`, group: "Help", label: f.title, icon: <Icon size={16} />, run: run.help, score: score + 5 });
      }
    }
    const order = ["Commands", "Templates", "Lists", "Tags", "Habits", "Events", "Tasks", "Help"];
    return scored
      .sort((a, b) => a.score - b.score || order.indexOf(a.group) - order.indexOf(b.group))
      .slice(0, 40)
      .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  }, [q, derived, lists, tags, events, savedFilters, update, collapsed, showCompleted, autoPlanOn, onNewList, templates, view, weekFill]);

  const pick = (i: number) => items[i]?.run();
  // Keep the highlighted result visible while arrowing through a long list (UI-05).
  useEffect(() => {
    document.getElementById(`pi-${items[cursor]?.id}`)?.scrollIntoView({ block: "nearest" });
  }, [cursor, items]);

  return (
    <Dialog label="Command palette" onClose={close} width="max-w-[var(--palette)]" top>
      <div className="flex h-14 items-center gap-3 border-b border-border px-[18px]">
        <Search size={18} strokeWidth={1.75} className="text-muted" />
        <input
          autoFocus
          value={q}
          onChange={(e) => (setQ(e.target.value), setCursor(0))}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") (e.preventDefault(), setCursor((c) => Math.min(c + 1, items.length - 1)));
            if (e.key === "ArrowUp") (e.preventDefault(), setCursor((c) => Math.max(c - 1, 0)));
            if (e.key === "Enter" && !e.nativeEvent.isComposing) pick(cursor);
          }}
          placeholder="Search tasks, habits, events, or type a command…"
          aria-label="Search"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-results"
          aria-activedescendant={items[cursor] ? `pi-${items[cursor].id}` : undefined}
          className="h-full flex-1 bg-transparent text-[length:var(--fs-lg)] outline-none placeholder:text-muted focus-visible:outline-none"
        />
        <kbd className="kbd">Esc</kbd>
      </div>
      <ul id="palette-results" role="listbox" className="max-h-[50vh] overflow-y-auto px-2 pb-2 pt-1">
        {items.length === 0 && <li className="px-3 py-6 text-center text-[length:var(--fs-sm)] text-muted">No matches for “{q}”.</li>}
        {items.map((it, i) => (
          <li key={it.id} id={`pi-${it.id}`} role="option" aria-selected={i === cursor}>
            {(i === 0 || items[i - 1].group !== it.group) && <div className="t-label px-2.5 pb-1 pt-2.5 text-muted">{it.group}</div>}
            <button
              type="button"
              onMouseMove={() => setCursor(i)}
              onClick={() => pick(i)}
              className={`flex h-10 w-full items-center gap-3 rounded-[10px] px-2.5 text-left ${i === cursor ? "bg-bg" : ""}`}
            >
              <span className="grid size-[26px] shrink-0 place-items-center rounded-[7px] border border-border bg-surface text-fg-2">{it.icon}</span>
              <span className="flex min-w-0 flex-1 items-baseline gap-2.5">
                <span className={`truncate ${i === cursor ? "font-semibold" : "font-medium"}`}>{it.label}</span>
                {it.hint && <span className="max-w-[45%] shrink-0 truncate text-[length:var(--fs-sm)] text-muted">{it.hint}</span>}
              </span>
              {it.keys && <Keys keys={it.keys} />}
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-4 border-t border-border px-[18px] py-2.5 text-[length:var(--fs-xs)] text-muted">
        <span>↑ ↓ to move</span>
        <span>Enter to run</span>
        <span>? for all shortcuts</span>
      </div>
    </Dialog>
  );
}
