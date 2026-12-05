import type { ReactNode } from "react";

/**
 * A page's title block (D385): the title (26px 650, slight negative tracking), a grey line under it, and the
 * view's controls at the right, bottom-aligned, with the page's own (the filter) after the toolbar's. The right side is also the slot `ToolbarActions` renders into.
 */
export function PageHead({ title, lead, sub, children }: { title: ReactNode; lead?: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="@container/tb flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="flex min-w-0 flex-col gap-1.5">
        <h1 className="t-title flex items-center gap-2.5">
          {lead}
          <span className="truncate">{title}</span>
        </h1>
        {sub && <p className="text-[length:var(--fs-base)] leading-[var(--lh-base)] text-fg-2 tabular-nums">{sub}</p>}
      </div>
      <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1.5">
        <div data-toolbar-slot className="flex max-w-full flex-wrap items-center justify-end gap-1.5 empty:hidden" />
        {children}
      </div>
    </header>
  );
}
