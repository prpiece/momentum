import { useDroppable, useDraggable } from "@dnd-kit/core";
import { ChevronRight, type LucideIcon, MoreHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { Tip } from "../../components/ui/Tip";
import { isViewId } from "../../domain/settings";
import { SMART_LISTS, type SmartListId, type TaskList } from "../../domain/types";
import { justDragged, type DragData, type DropData } from "../../lib/dnd";
import { go, openContextMenu, openMenuAt, useUi, type MenuEntry } from "../../stores/ui";
import { useCounts } from "../tasks/selectors";

export type Side = "left" | "right";

export const iconBtn = "btn btn-ghost icon-btn size-6 text-muted";

export const dragged = (id: string) => {
  const sel = useUi.getState().selection;
  return sel.includes(id) ? sel : [id];
};

export function NavItem(props: {
  /** A view to open, or the key of an action row that brings its own onClick. */
  id: string;
  label: string;
  icon: ReactNode;
  collapsed: boolean;
  side: Side;
  count?: number;
  onClick?: () => void;
  /** A shortcut shown in the count slot, as quiet text (D210). */
  hint?: string;
  /** Live content in the count slot (e.g. the running focus timer). */
  badge?: ReactNode;
  drop?: DropData;
  indent?: boolean;
  menu?: () => MenuEntry[];
  /** A list id: the row can be dragged to reorder it or move it into a folder. */
  dragList?: string;
}) {
  const active = useUi((s) => s.view === props.id);
  const drop = useDroppable({ id: `nav:${props.id}`, data: props.drop, disabled: !props.drop });
  const drag = useDraggable({ id: `listrow:${props.id}`, data: { type: "listrow", id: props.dragList ?? "" } satisfies DragData, disabled: !props.dragList });
  const isOver = drop.isOver && !drag.isDragging;
  const t = drag.transform;
  return (
    <li
      ref={(n) => (drop.setNodeRef(n), drag.setNodeRef(n))}
      style={t ? { transform: `translate3d(${t.x}px, ${t.y}px, 0)`, position: "relative", zIndex: 20 } : undefined}
      className={`group/nav relative rounded-control ${drag.isDragging ? "bg-raised opacity-90 shadow-float ring-1 ring-accent" : ""}`}
    >
      {/* The rail names each icon in a tooltip (D208). */}
      <Tip label={props.label} side={props.side === "left" ? "right" : "left"} disabled={!props.collapsed}>
      <button
        type="button"
        {...(props.dragList ? { ...drag.listeners, onKeyDown: undefined } : {})} /* pointer drag only: the keyboard path is the menu's Move up/down */
        onClick={props.onClick ?? (() => !justDragged() && isViewId(props.id) && go(props.id))}
        onContextMenu={(e) => props.menu && openContextMenu(e, props.menu())}
        aria-current={active ? "page" : undefined}
        aria-label={props.collapsed ? props.label : undefined}
        className={`nav-item w-full ${props.indent ? "pl-6" : ""} ${isOver ? "is-drop" : ""} ${props.collapsed ? "is-rail" : ""}`}
      >
        <span className="ni-icon">{props.icon}</span>
        <span className="ni-label">{props.label}</span>
        {!props.collapsed && props.badge}
        {!props.collapsed && props.hint && <span className="ni-n">{props.hint}</span>}
        {!props.collapsed && props.count ? (
          <span key={props.count} className={`ni-n anim-count ${props.menu ? "group-hover/nav:opacity-0 group-focus-within/nav:opacity-0 [@media(hover:none)]:hidden" : ""}`}>
            {props.count}
          </span>
        ) : null}
      </button>
      </Tip>
      {props.menu && !props.collapsed && (
        <button
          type="button"
          aria-label={`${props.label} options`}
          onClick={(e) => props.menu && openMenuAt(e.currentTarget, props.menu())}
          className={`${iconBtn} pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 opacity-0 focus:pointer-events-auto focus:opacity-100 group-hover/nav:pointer-events-auto group-hover/nav:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100`}
        >
          <MoreHorizontal size={15} />
        </button>
      )}
    </li>
  );
}

export const icon = (I: LucideIcon) => <I size={16} strokeWidth={1.75} />;
/** Lists and courses show their colour as a small dot only (D385). */
export const listIcon = (l: TaskList) => <span aria-hidden className="size-2 rounded-[3px]" style={{ background: l.color ?? "var(--control-border)" }} />;

export function SectionHeader({ label, open, onToggle, actions, tour, count }: { count?: number; label: string; open: boolean; onToggle: () => void; actions?: ReactNode; tour?: string }) {
  return (
    <div data-tour={tour} className="group/sec flex items-center pb-1.5 pl-2.5 pr-1 pt-[18px]">
      <button type="button" onClick={onToggle} aria-expanded={open} className="t-label flex flex-1 items-center gap-1 text-left hover:text-fg">
        {label}
        {count !== undefined && <span className="tabular-nums font-normal">{count}</span>}
        <ChevronRight size={11} className={`transition-transform duration-[var(--dur)] ${open ? "rotate-90" : ""}`} />
      </button>
      <div className="pointer-events-none flex items-center gap-0.5 opacity-0 transition-opacity focus-within:pointer-events-auto focus-within:opacity-100 group-hover/sec:pointer-events-auto group-hover/sec:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">{actions}</div>
    </div>
  );
}

export function InlineName({ initial, onDone }: { initial: string; onDone: (v: string | null) => void }) {
  return (
    <input
      autoFocus
      defaultValue={initial}
      onBlur={(e) => onDone(e.target.value.trim() || null)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") onDone(null);
      }}
      className="input my-0.5"
    />
  );
}

const isSmart = (id: string): id is SmartListId => (SMART_LISTS as readonly string[]).includes(id);

/** A nav row for a view; smart lists get their live count. Shared by the main group, the rail and More. */
export function SmartNavRow({ n, counts, collapsed, side, drop, badge }: { n: { id: string; label: string; icon: LucideIcon }; counts: ReturnType<typeof useCounts>; collapsed: boolean; side: Side; drop?: DropData; badge?: ReactNode }) {
  return <NavItem id={n.id} label={n.label} icon={icon(n.icon)} collapsed={collapsed} side={side} count={isSmart(n.id) ? counts.smart[n.id] || undefined : undefined} drop={drop} badge={badge} />;
}
