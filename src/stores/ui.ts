import type { ReactNode } from "react";
import { toast as sonner } from "sonner";
import { create } from "zustand";
import { onWipe } from "../lib/sync/engine";
import { withTransition } from "../lib/motion";
import { setToast, type ToastAction } from "./toast";
import { setTaskOpener } from "./quickAddSubmit";
import { setScopeAsker } from "./ask";
import { todayLocal } from "../domain/dates";
import type { ImportSource } from "../domain/importExternal";
import type { ImportPlan } from "../domain/importPlan";
import type { ViewId } from "../domain/types";
import type { Scope } from "./data";
import { trackView } from "./analytics";

type ScopeAsk = { verb: "edit" | "delete"; resolve: (s: Scope | null) => void };
/** A right-click menu entry: an item, a labelled row of icon choices (dates, priority), or "sep" for a divider. */
export type MenuEntry =
  | { label: string; icon?: ReactNode; run: () => void; danger?: boolean; hint?: string }
  | { label: string; choices: { title: string; icon: ReactNode; run: () => void; active?: boolean }[] }
  | "sep";
type ConfirmAsk = { title: string; body: string; confirm: string; resolve: (ok: boolean) => void; /** A third choice between Cancel and the confirm button. */ alt?: { label: string; run: () => void } };

type UiStore = {
  view: ViewId;
  /** Task open in the detail drawer, with the occurrence it was opened from (recurring tasks). */
  drawer: { id: string; key: string | null } | null;
  selection: string[];
  paletteOpen: boolean;
  shortcutsOpen: boolean;
  /** Bulk-import dialog (D92). */
  importOpen: boolean;
  /** A parsed Todoist or TickTick export waiting for the preview dialog to confirm it. */
  externalImport: { source: ImportSource; plan: ImportPlan } | null;
  scopeAsk: ScopeAsk | null;
  confirmAsk: ConfirmAsk | null;
  collapsed: Record<string, true>;
  /** Calendar position (session-only; the view type persists in settings). */
  calAnchor: string;
  /** Calendar event open in the event dialog. */
  eventDialog: { id: string; key: string | null } | null;
  /** Calendar showing a day range dragged out on the mini month (days from calAnchor); null = the view's own range. */
  calSpan: number | null;
  /** `from` is the button that opened it, if any: clicks on it toggle the menu rather than count as outside. */
  contextMenu: { x: number; y: number; items: MenuEntry[]; from?: HTMLElement } | null;
  /** Guided tour reopened from Settings (first run is driven by settings.onboarded). */
  tourOpen: boolean;
  /** The guided Plan my day / Shut down dialog (FEAT-03). */
  planning: "plan" | "shutdown" | null;
  /** Filter-bar query per task view (session-only). */
  filters: Partial<Record<ViewId, string>>;
  /** Activity (D378) narrowed to one Connection, by its link id; null shows every source. */
  activityLink: string | null;
};

export const useUi = create<UiStore>(() => ({
  view: "today",
  drawer: null,
  selection: [],
  paletteOpen: false,
  shortcutsOpen: false,
  importOpen: false,
  externalImport: null,
  scopeAsk: null,
  confirmAsk: null,
  collapsed: {},
  calAnchor: todayLocal(),
  eventDialog: null,
  calSpan: null,
  contextMenu: null,
  tourOpen: false,
  planning: null,
  filters: {},
  activityLink: null,
}));
const set = useUi.setState;

// Leaving a view closes what was opened from it (the task drawer would otherwise float over Settings).
export const setFilter = (view: ViewId, query: string) => set((s) => ({ filters: { ...s.filters, [view]: query } }));
/** Settings registers this while open; it resolves false when the user stays (unsaved changes, D232). */
let leaveGuard: (() => Promise<boolean>) | null = null;
export const setLeaveGuard = (g: (() => Promise<boolean>) | null) => (leaveGuard = g);
export const go = (view: ViewId) => {
  trackView(view);
  const change = () => set((s) => ({ view, selection: [], drawer: null, contextMenu: null, activityLink: view === "activity" ? s.activityLink : null }));
  if (!leaveGuard || view === "settings") return change();
  void leaveGuard().then((ok) => ok && change());
};

/** Unsaved changes: Save, Discard or stay. */
export const askSave = () =>
  new Promise<"save" | "discard" | "stay">((resolve) => {
    const end = (r: "save" | "discard" | "stay") => (set({ confirmAsk: null }), resolve(r));
    useUi.getState().confirmAsk?.resolve(false); // DATA-12: never leave an earlier prompt's promise hanging
    set({
      confirmAsk: {
        title: "Save your changes?",
        body: "You changed settings that aren't saved yet.",
        confirm: "Save",
        resolve: (ok) => end(ok ? "save" : "stay"),
        alt: { label: "Discard", run: () => end("discard") },
      },
    });
  });
// Opening and closing the drawer animate (D207); switching tasks inside an open drawer is instant.
export const openTask = (id: string, key: string | null = null) => {
  const change = () => set({ drawer: { id, key } });
  return useUi.getState().drawer ? change() : withTransition(change);
};
export const closeDrawer = () => useUi.getState().drawer && withTransition(() => set({ drawer: null }));
export const setSelection = (selection: string[]) => set({ selection });
export const setPalette = (paletteOpen: boolean) => set({ paletteOpen });
/** Opens Activity, optionally narrowed to one Connection (its link id): the Connections screen links here. */
export const openActivity = (linkId: string | null = null) => (set({ activityLink: linkId }), go("activity"));
export const setShortcuts = (shortcutsOpen: boolean) => set({ shortcutsOpen });
export const openPlanning = (planning: UiStore["planning"]) => set({ planning, paletteOpen: false });
export const setImport = (importOpen: boolean) => set({ importOpen });
export const setExternalImport = (externalImport: UiStore["externalImport"]) => set({ externalImport });
export const setCalAnchor = (calAnchor: string) => set({ calAnchor });
export const setCalSpan = (calSpan: number | null) => set({ calSpan });
export function openContextMenu(e: { clientX: number; clientY: number; preventDefault: () => void; stopPropagation: () => void }, items: MenuEntry[]) {
  e.preventDefault();
  e.stopPropagation();
  set({ contextMenu: { x: e.clientX, y: e.clientY, items } });
}
/** The same menu, opened under a "…" button. */
export function openMenuAt(el: HTMLElement, items: MenuEntry[]) {
  if (useUi.getState().contextMenu?.from === el) return closeContextMenu();
  const r = el.getBoundingClientRect();
  set({ contextMenu: { x: r.left, y: r.bottom, items, from: el } });
}
export const closeContextMenu = () => set({ contextMenu: null });
export const openEvent = (id: string, key: string | null = null) => set({ eventDialog: { id, key } });
export const closeEvent = () => set({ eventDialog: null });
export const toggleCollapsed = (id: string) =>
  set((s) => {
    const { [id]: was, ...rest } = s.collapsed;
    return { collapsed: was ? rest : { ...rest, [id]: true } };
  });

/** A transient toast through Sonner (D207): stacked, swipe or Esc to dismiss, paused on hover. Undo-style actions stay 6 s. */
export function toast(message: string, action?: ToastAction, ms = action ? 6000 : 3500) {
  sonner(message, { duration: ms, action: action && { label: action.label, onClick: action.run } });
}
// The shared stores and sync toast through stores/toast.ts; on desktop that's this one.
setToast(toast);
setTaskOpener((id) => openTask(id));
// Shared actions ask "which occurrences?" through stores/ask.ts; on desktop that's this dialog.
setScopeAsker((verb) => askScope(verb));
onWipe(() => {
  const s = useUi.getState();
  s.scopeAsk?.resolve(null);
  s.confirmAsk?.resolve(false);
  set({
    drawer: null,
    selection: [],
    paletteOpen: false,
    importOpen: false,
    externalImport: null,
    scopeAsk: null,
    confirmAsk: null,
    eventDialog: null,
    contextMenu: null,
    planning: null,
    filters: {},
    activityLink: null,
  });
});

/** Ask which occurrences a change to a recurring task applies to. Resolves null on cancel. */
export const askScope = (verb: ScopeAsk["verb"]) =>
  new Promise<Scope | null>((resolve) => {
    useUi.getState().scopeAsk?.resolve(null); // DATA-12
    set({
      scopeAsk: {
        verb,
        resolve: (s) => {
          set({ scopeAsk: null });
          resolve(s);
        },
      },
    });
  });

export const confirm = (title: string, body: string, confirmLabel = "Delete") =>
  new Promise<boolean>((resolve) => {
    useUi.getState().confirmAsk?.resolve(false); // DATA-12
    set({
      confirmAsk: {
        title,
        body,
        confirm: confirmLabel,
        resolve: (ok) => {
          set({ confirmAsk: null });
          resolve(ok);
        },
      },
    });
  });
