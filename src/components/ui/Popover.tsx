import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { exitGhost } from "../../lib/motion";
import { rovingFocus } from "./rovingFocus";
import { keyLabel } from "../../lib/platform";

const FOCUSABLE = "[role=menuitem]:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex='0']";
const visibleFocusable = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !x.hidden && (x.offsetParent !== null || getComputedStyle(x).position === "fixed"));

/**
 * Floating panel anchored to an element (or a point). Portaled so it escapes scroll clipping;
 * flips/clamps to stay on screen; closes on outside click and Escape.
 */
export function Popover(props: {
  /** An element, or a point; a point may name the element that opened it (`from`), which then isn't "outside". */
  anchor: RefObject<HTMLElement | null> | { x: number; y: number; from?: HTMLElement };
  onClose: () => void;
  children: ReactNode;
  align?: "start" | "end";
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // A popover holding menu items is a menu, anything else a dialog (a nested role=menu, as ContextMenu has, keeps it a dialog wrapper).
  const [role, setRole] = useState<"dialog" | "menu">("dialog");
  const [pos, setPos] = useState<{ top: number; left: number; origin: string } | null>(null);
  const { anchor, onClose, align = "start" } = props;
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r =
      "current" in anchor
        ? (anchor.current?.getBoundingClientRect() ?? new DOMRect())
        : new DOMRect(anchor.x, anchor.y, 0, 0);
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left = align === "end" ? r.right - w : r.left;
    const point = !("current" in anchor);
    // Anchored to an element: flip above it. At a point (right-click): just slide up to fit.
    let top = point ? r.top + 2 : r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, point ? window.innerHeight - h - 8 : r.top - h - 6);
    left = Math.min(Math.max(8, left), window.innerWidth - w - 8);
    // Grows from the corner nearest its anchor (transitions.dev menu dropdown, D208).
    setPos({ top, left, origin: `${top < r.top ? "bottom" : "top"} ${align === "end" ? "right" : "left"}` });
  }, [anchor, align]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el?.querySelector("[role=menuitem]") && !el.querySelector("[role=menu]")) setRole("menu");
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    return () => exitGhost(el);
  }, []);

  // Keyboard path (UI-02): focus moves in on open and back to the opener on close; Tab stays inside.
  useEffect(() => {
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) visibleFocusable(el)[0]?.focus({ preventScroll: true });
    const a = anchorRef.current;
    const back = "current" in a ? a.current : a.from;
    return () => {
      if (el && el.contains(document.activeElement)) back?.focus?.({ preventScroll: true });
    };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const el = ref.current;
    if (!el) return;
    if (e.key === "Tab") {
      const items = visibleFocusable(el);
      if (!items.length) {
        e.preventDefault();
        return;
      }
      const [a, b] = [items[0], items[items.length - 1]];
      if (!el.contains(document.activeElement)) (e.preventDefault(), (e.shiftKey ? b : a).focus());
      else if (e.shiftKey && document.activeElement === a) (e.preventDefault(), b.focus());
      else if (!e.shiftKey && document.activeElement === b) (e.preventDefault(), a.focus());
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const items = [...el.querySelectorAll<HTMLElement>("[role=menuitem]:not([disabled])")];
      const i = items.findIndex((x) => x === document.activeElement);
      if (i < 0 && !(document.activeElement === el)) return;
      e.preventDefault();
      rovingFocus(items, e.key, i);
    }
  };

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const el = ref.current;
      if (!el) return;
      const target = e.target as Node;
      const anchorEl = "current" in anchor ? anchor.current : anchor.from;
      if (el.contains(target) || anchorEl?.contains(target)) return;
      // Ignore clicks inside a nested popover/dialog mounted later in DOM order.
      const other = target instanceof Element ? target.closest("[role=dialog], [role=menu]") : null;
      if (other && other !== el && el.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const el = ref.current;
      const top = [...document.querySelectorAll("[role=dialog], [role=menu]")].pop();
      if (!el || (top && top !== el && !el.contains(top))) return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={ref}
      role={role}
      aria-label={("current" in anchor ? anchor.current : anchor.from)?.getAttribute("aria-label") ?? undefined}
      onKeyDown={onKeyDown}
      className={`layer layer-raised anim-pop-in fixed z-50 min-w-[200px] rounded-card p-1 ${props.className ?? ""}`}
      style={pos ? { top: pos.top, left: pos.left, transformOrigin: pos.origin } : { top: -9999, left: -9999 }}
    >
      {props.children}
    </div>,
    document.body,
  );
}

export function MenuItem(props: {
  icon?: ReactNode;
  children: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  active?: boolean;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={props.disabled}
      onClick={props.onSelect}
      className={`menu-item ${props.danger ? "danger" : ""} ${props.active ? "is-on" : ""}`}
    >
      {props.icon && <span className="mi-icon">{props.icon}</span>}
      <span className="min-w-0 flex-1 truncate">{props.children}</span>
      {props.hint && <span className="text-xs text-muted">{keyLabel(props.hint)}</span>}
    </button>
  );
}

export const MenuSeparator = () => <div role="separator" className="menu-sep" />;
export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <div className="t-label px-2 pb-1 pt-1.5 text-muted">{children}</div>
);

/** Anchor-button + popover pair. */
export function useMenu() {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return { anchor, open, setOpen, toggle: () => setOpen((o) => !o), close: () => setOpen(false) };
}
