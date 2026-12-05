import { Pin, Search, UserCheck, X } from "lucide-react";
import { Popover, useMenu } from "../../components/ui/Popover";
import { useSocial } from "../../stores/social";
import { useEffect, useMemo, useRef } from "react";
import { parseFilter } from "../../domain/filter";
import type { ViewId } from "../../domain/types";
import { uid } from "../../stores/data";
import { useSettings } from "../../stores/settings";
import { go, setFilter, useUi } from "../../stores/ui";

const ASSIGNEE: Record<string, string> = { "@me": "Assigned to me", "@unassigned": "Unassigned" };
const ASSIGNEE_TOKENS = Object.keys(ASSIGNEE);
const FOCUS_FILTER_EVENT = "momentum:focus-filter";
export const focusFilter = () => window.dispatchEvent(new Event(FOCUS_FILTER_EVENT));

/** Narrows the current task view with quick-add syntax: `#work !high ~home tomorrow overdue`. */
export function FilterBar({ view }: { view: ViewId }) {
  const query = useUi((s) => s.filters[view] ?? "");
  const saved = useSettings((s) => s.settings.savedFilters);
  const update = useSettings((s) => s.update);
  const chips = useMemo(() => parseFilter(query, new Date()).chips, [query]);
  const canPin = query.trim() !== "" && !view.startsWith("filter:");
  const input = useRef<HTMLInputElement>(null);
  const menu = useMenu();
  const inShare = useSocial((s) => s.shares.length > 0);
  const words = query.split(/\s+/).filter(Boolean);
  const active = query.trim() !== "";

  useEffect(() => {
    const focus = () => (menu.setOpen(true), requestAnimationFrame(() => input.current?.focus()));
    window.addEventListener(FOCUS_FILTER_EVENT, focus);
    return () => window.removeEventListener(FOCUS_FILTER_EVENT, focus);
  }, []);

  const pin = () => {
    const f = { id: uid(), name: query.trim(), query: query.trim() };
    update({ savedFilters: [...saved, f] });
    setFilter(view, "");
    menu.close();
    go(`filter:${f.id}`);
  };

  const toggleAssignee = (tok: string) => {
    setFilter(view, [...words.filter((w) => !ASSIGNEE_TOKENS.includes(w)), ...(words.includes(tok) ? [] : [tok])].join(" "));
    input.current?.focus();
  };

  return (
    <>
      <button
        ref={menu.anchor}
        type="button"
        aria-label={active ? `Filter tasks: ${query}` : "Filter tasks"}
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        title={active ? `Filter: ${query}` : "Filter"}
        onClick={menu.toggle}
        className={
          active
            ? "btn btn-ghost btn-sm bg-accent-soft text-accent-text"
            : `btn btn-ghost btn-sm icon-btn ${menu.open ? "is-on text-fg" : "text-muted"}`
        }
      >
        <Search size={15} strokeWidth={1.75} />
        {active && <span className="tabular-nums text-[length:var(--fs-xs)] font-semibold">{chips.length || 1}</span>}
      </button>
      {menu.open && (
        <Popover anchor={menu.anchor} onClose={menu.close} align="end" className="w-72 max-w-[calc(100vw-1rem)] p-2">
          <div className="input-wrap h-8 border-transparent bg-surface-2">
            <Search size={14} className="shrink-0 text-muted" />
            <input
              ref={input}
              value={query}
              onChange={(e) => setFilter(view, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") menu.close();
              }}
              placeholder="Filter tasks…"
              aria-label="Filter tasks"
              title="Filter with quick-add syntax: #tag !high ~list tomorrow. Also: overdue, nodate, done, wontdo, someday, 30m, by fri, waiting @name. A minus excludes: -#tag -~list -!high"
              className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted"
            />
            {chips.length > 0 && (
              <span className="shrink-0 rounded-full bg-accent-soft px-1.5 tabular-nums text-[length:var(--fs-xs)] text-accent" title={chips.map((c) => c.text).join(" ")}>
                {chips.length}
              </span>
            )}
            {query && (
              <button
                type="button"
                aria-label="Clear filter"
                onClick={() => (setFilter(view, ""), input.current?.focus())}
                className="grid size-5 shrink-0 place-items-center rounded-control text-muted hover:bg-surface-2 hover:text-fg"
              >
                <X size={13} />
              </button>
            )}
            {canPin && (
              <button
                type="button"
                aria-label="Pin filter to sidebar"
                title="Pin to sidebar"
                onClick={pin}
                className="grid size-5 shrink-0 place-items-center rounded-control text-muted hover:bg-surface-2 hover:text-accent"
              >
                <Pin size={13} />
              </button>
            )}
          </div>
          {inShare && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1" role="group" aria-label="Filter by assignee">
              {Object.entries(ASSIGNEE).map(([tok, label]) => {
                const on = words.includes(tok);
                return (
                  <button
                    key={tok}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleAssignee(tok)}
                    className={`chip ${on ? "bg-accent-soft text-accent-text" : "hover:bg-border hover:text-fg"}`}
                  >
                    <UserCheck size={12} />
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </Popover>
      )}
    </>
  );
}
