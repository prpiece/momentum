import { ArrowDown, ArrowUp, Pin, PinOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { icon, iconBtn } from "./SidebarParts";

/** A row in the sidebar's customise mode (D394): pin it to the main group or back to More, and step it up or down. */
export function NavEditRow({ n, pinned, first, last, onMove, onToggle }: { n: { id: string; label: string; icon: LucideIcon }; pinned: boolean; first: boolean; last: boolean; onMove: (dir: -1 | 1) => void; onToggle: () => void }) {
  return (
    <li className="nav-item gap-2 pr-1">
      <span className="ni-icon">{icon(n.icon)}</span>
      <span className="ni-label">{n.label}</span>
      {pinned && (
        <>
          <button type="button" aria-label={`Move ${n.label} up`} disabled={first} onClick={() => onMove(-1)} className={`${iconBtn} disabled:opacity-30`}>
            <ArrowUp size={14} />
          </button>
          <button type="button" aria-label={`Move ${n.label} down`} disabled={last} onClick={() => onMove(1)} className={`${iconBtn} disabled:opacity-30`}>
            <ArrowDown size={14} />
          </button>
        </>
      )}
      <button type="button" aria-label={pinned ? `Move ${n.label} to More` : `Pin ${n.label} to the main group`} title={pinned ? "Move to More" : "Pin to main"} onClick={onToggle} className={iconBtn}>
        {pinned ? <PinOff size={14} /> : <Pin size={14} />}
      </button>
    </li>
  );
}
