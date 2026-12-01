import { type ReactNode, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Renders a view's controls at the right of its PageHead (D385). The last `[data-toolbar-slot]` in the page wins:
 * the PageHead's, or the title bar's for a view without one.
 */
export function ToolbarActions({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => { const all = document.querySelectorAll<HTMLElement>("[data-toolbar-slot]"); setSlot(all[all.length - 1] ?? null); }, []);
  return slot ? createPortal(children, slot) : null;
}
