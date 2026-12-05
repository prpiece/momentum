import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { exitGhost } from "../../lib/motion";
import { trackDialog } from "../../lib/openDialogs";
import { lockScroll } from "../../lib/scrollLock";
import { Tip } from "./Tip";

/** Modal with backdrop. Escape and backdrop click close (`modal` keeps it open on backdrop click); focus moves inside and returns on close. */
export function Dialog(props: { onClose: () => void; children: ReactNode; label: string; width?: string; top?: boolean; modal?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // Held in a ref so a caller's inline onClose doesn't re-run the focus effect (UI-01).
  const closeRef = useRef(props.onClose);
  closeRef.current = props.onClose;
  const onClose = () => closeRef.current();

  // The scrim and panel animate out after unmount (D208).
  useLayoutEffect(() => {
    const scrim = ref.current?.parentElement;
    return () => exitGhost(scrim);
  }, []);

  useEffect(() => lockScroll(), []);
  useEffect(() => trackDialog(), []);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first =
      ref.current?.querySelector<HTMLElement>("[autofocus]") ??
      ref.current?.querySelector<HTMLElement>("input:not([disabled]), textarea:not([disabled]), select:not([disabled])") ??
      ref.current;
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      // Stacked dialogs (an image viewer over a task window): only the top one reacts.
      const el = ref.current;
      const top = [...document.querySelectorAll("[role=dialog], [role=menu]")].pop();
      if (!el || (top && top !== el && !el.contains(top))) return;
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
      if (e.key === "Tab") {
        // Minimal focus trap.
        const items = [...el.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex='0']")]
          .filter((x) => !x.hidden && (x.offsetParent !== null || getComputedStyle(x).position === "fixed"));
        if (!items.length) {
          e.preventDefault();
          return;
        }
        const [a, b] = [items[0], items[items.length - 1]];
        if (!el.contains(document.activeElement) || document.activeElement === el) (e.preventDefault(), (e.shiftKey ? b : a).focus());
        else if (e.shiftKey && document.activeElement === a) (e.preventDefault(), b.focus());
        else if (!e.shiftKey && document.activeElement === b) (e.preventDefault(), a.focus());
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, []);

  return createPortal(
    <div
      className={`dialog-scrim anim-fade fixed inset-0 z-50 flex justify-center bg-[var(--scrim)] p-4 backdrop-blur-[6px] ${props.top ? "items-start pt-[12vh]" : "items-center"}`}
      onPointerDown={(e) => !props.modal && e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={props.label}
        tabIndex={-1}
        className={`layer layer-raised anim-dialog max-h-full w-full overflow-auto rounded-panel outline-none ${props.width ?? "max-w-[var(--dialog)]"}`}
      >
        {props.children}
      </div>
    </div>,
    document.body,
  );
}

export function Button(props: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  type?: "button" | "submit";
  disabled?: boolean;
  className?: string;
  title?: string;
  /** Single-key shortcut, exposed to assistive tech. */
  keys?: string;
}) {
  return (
    <button
      type={props.type ?? "button"}
      aria-keyshortcuts={props.keys}
      onClick={props.onClick}
      disabled={props.disabled}
      title={props.title}
      className={`btn btn-${props.variant ?? "ghost"} ${props.className ?? ""}`}
    >
      {props.children}
    </button>
  );
}

export function IconButton(props: {
  label: string;
  children: ReactNode;
  onClick?: (e: React.MouseEvent) => void;
  active?: boolean;
  className?: string;
  buttonRef?: React.Ref<HTMLButtonElement>;
}) {
  return (
    <Tip label={props.label}>
    <button
      ref={props.buttonRef}
      type="button"
      aria-label={props.label}
      onClick={props.onClick}
      className={`btn btn-ghost icon-btn ${props.active ? "is-on" : ""} ${props.className ?? ""}`}
    >
      {props.children}
    </button>
    </Tip>
  );
}
