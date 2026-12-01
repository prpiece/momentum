import type { ReactNode } from "react";

/**
 * A page's title block (D385): the title (26px 650, slight negative tracking), a grey line under it, and the
 * view's controls at the right, bottom-aligned. The right side is also the slot `ToolbarActions` renders into.
 */
export function PageHead({ title, lead, sub, children }: { title: ReactNode; lead?: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1.5">
        <h1 className="t-title flex items-center gap-2.5">
          {lead}
          <span className="truncate">{title}</span>
        </h1>
        {sub && <p className="text-[length:var(--fs-base)] leading-[var(--lh-base)] text-fg-2 tabular-nums">{sub}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {children}
        <div data-toolbar-slot className="@container/tb flex min-w-0 items-center gap-1.5" />
      </div>
    </header>
  );
}
