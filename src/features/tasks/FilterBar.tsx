import { Pin, Search, UserCheck, X } from "lucide-react";
import { MenuItem, Popover, useMenu } from "../../components/ui/Popover";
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
  const who = useMenu();
  const inShare = useSocial((s) => s.shares.length > 0);
  const words = query.split(/\s+/).filter(Boolean);

  useEffect(() => {
    const focus = () => input.current?.focus();
    window.addEventListener(FOCUS_FILTER_EVENT, focus);
    return () => window.removeEventListener(FOCUS_FILTER_EVENT, focus);
  }, []);

  const pin = () => {
    const f = { id: uid(), name: query.trim(), query: query.trim() };
    update({ savedFilters: [...saved, f] });
    setFilter(view, "");
    go(`filter:${f.id}`);
  };

  return (
    <div className={`input-wrap h-8 min-w-0 border-transparent bg-surface-2 transition-[width] duration-[var(--dur)] focus-within:w-60 max-[719px]:focus-within:w-40 ${query ? "w-60 max-[719px]:w-40" : "w-40 max-[719px]:w-28"}`}>
      <Search size={14} className="shrink-0 text-muted" />
      <input
        ref={input}
        value={query}
        onChange={(e) => setFilter(view, e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            if (query) setFilter(view, "");
            else e.currentTarget.blur();
          }
        }}
        placeholder="Filter"
        aria-label="Filter tasks"
        title="Filter with quick-add syntax: #tag !high ~list tomorrow. Also: overdue, nodate, done, wontdo, someday, 30m, by fri, waiting @name. A minus excludes: -#tag -~list -!high"
        className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted"
      />
      {chips.length > 0 && (
        <span className="shrink-0 rounded-full bg-accent-soft px-1.5 tabular-nums text-[length:var(--fs-xs)] text-accent" title={chips.map((c) => c.text).join(" ")}>
          {chips.length}
        </span>
      )}
      {inShare && (
        <>
          <button ref={who.anchor} type="button" aria-label="Filter by assignee" title="Assigned to me, unassigned" aria-haspopup="menu" aria-expanded={who.open} onClick={who.toggle} className={`grid size-5 shrink-0 place-items-center rounded-control hover:bg-surface-2 hover:text-fg ${words.some((w) => ASSIGNEE_TOKENS.includes(w)) ? "text-accent-text" : "text-muted"}`}>
            <UserCheck size={13} />
          </button>
          {who.open && (
            <Popover anchor={who.anchor} onClose={who.close}>
              <div role="menu" aria-label="Assignee">
                {Object.entries(ASSIGNEE).map(([tok, label]) => (
                  <MenuItem key={tok} active={words.includes(tok)} onSelect={() => (who.close(), setFilter(view, [...words.filter((w) => !(ASSIGNEE_TOKENS.includes(w))), ...(words.includes(tok) ? [] : [tok])].join(" ")))}>
                    {label}
                  </MenuItem>
                ))}
              </div>
            </Popover>
          )}
        </>
      )}
      {query && (
        <button type="button" aria-label="Clear filter" onClick={() => setFilter(view, "")} className="grid size-5 shrink-0 place-items-center rounded-control text-muted hover:bg-surface-2 hover:text-fg">
          <X size={13} />
        </button>
      )}
      {canPin && (
        <button type="button" aria-label="Pin filter to sidebar" title="Pin to sidebar" onClick={pin} className="grid size-5 shrink-0 place-items-center rounded-control text-muted hover:bg-surface-2 hover:text-accent">
          <Pin size={13} />
        </button>
      )}
    </div>
  );
}
