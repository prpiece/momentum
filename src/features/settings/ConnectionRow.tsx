import { useState, type ReactNode } from "react";
import { relativeDayLabel, todayLocal, toLocalDate } from "../../domain/dates";
import type { ViewId } from "../../domain/types";
import { go } from "../../stores/ui";

/** "Last used: Today", or that it never was. */
export const lastUsedLabel = (iso: string | null) => (iso ? `Last used: ${relativeDayLabel(toLocalDate(new Date(iso)), todayLocal())}` : "Not used yet");

/**
 * The Activity page filtered to one connection's changes. ponytail: the Activity page is another pass's; this is the
 * route agreed for it (`activity?source=<grant or link id>`), cast until that view joins `ViewId`.
 */
export const openActivityFor = (sourceId: string) => go(`activity?source=${encodeURIComponent(sourceId)}` as ViewId);

/** One agent or connection in Settings → Connections: name, what it is, what it may do, Recent changes, Revoke. */
export function ConnectionRow(props: {
  name: string;
  detail: string;
  sourceId: string;
  onRename?: (name: string) => void;
  onRevoke: () => void;
  revokeLabel?: string;
  /** The access picker and anything else to change, behind "Change". */
  children?: ReactNode;
  extra?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const done = (value: string | null) => {
    setRenaming(false);
    if (value !== null && value.trim() && value.trim() !== props.name) props.onRename?.(value.trim());
  };
  return (
    <li className="space-y-3 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-0 flex-1 basis-56">
          {renaming ? (
            <input
              autoFocus
              aria-label={`Name for ${props.name}`}
              defaultValue={props.name}
              maxLength={100}
              className="input w-full max-w-xs"
              onBlur={(e) => done(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") done(e.currentTarget.value);
                if (e.key === "Escape") (e.stopPropagation(), done(null));
              }}
            />
          ) : (
            <b className="block truncate font-medium">{props.name}</b>
          )}
          <span className="block text-[length:var(--fs-xs)] text-muted">{props.detail}</span>
        </span>
        {props.extra}
        {props.onRename && !renaming && (
          <button type="button" className="btn btn-ghost" onClick={() => setRenaming(true)}>
            Rename
          </button>
        )}
        {props.children && (
          <button type="button" className="btn btn-ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? "Done" : "Change"}
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={() => openActivityFor(props.sourceId)}>
          Recent changes
        </button>
        <button type="button" className="btn btn-ghost text-danger" onClick={props.onRevoke}>
          {props.revokeLabel ?? "Revoke"}
        </button>
      </div>
      {open && <div className="rounded-card border border-border p-3">{props.children}</div>}
    </li>
  );
}
