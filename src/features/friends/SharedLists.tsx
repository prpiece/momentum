import { Folder, List, Settings2 } from "lucide-react";
import { useMemo } from "react";
import { useData } from "../../stores/data";
import { useSocial } from "../../stores/social";
import { go } from "../../stores/ui";
import { openShare } from "./friendsUi";
import type { Member } from "../../lib/sync/social";

/** Lists and folders you are in with friends: who is in them, how many tasks are open, and Open / sharing settings. */
export function SharedLists({ members, meId }: { members: Record<string, Member[]>; meId: string }) {
  const shares = useSocial((s) => s.shares);
  const ready = useData((s) => s.ready);
  const lists = useData((s) => s.lists);
  const folders = useData((s) => s.folders);
  const tasks = useData((s) => s.tasks);
  const active = useMemo(
    () =>
      shares.filter(
        (s) => s.status === "active" && (!ready || (s.kind === "list" ? !!lists[s.containerId] : !!folders[s.containerId])),
      ),
    [shares, ready, lists, folders],
  );
  const open = useMemo(() => {
    const n: Record<string, number> = {};
    for (const t of Object.values(tasks)) if (t.status === "open" && !t.deletedAt && t.listId) n[t.listId] = (n[t.listId] ?? 0) + 1;
    return n;
  }, [tasks]);
  if (!active.length) return null;

  return (
    <section aria-label="Shared lists" className="flex flex-col gap-2">
      <h2 className="text-[length:var(--fs-base)] font-semibold text-fg-2">Shared lists</h2>
      <ul className="overflow-hidden rounded-card border border-border bg-surface [&>li+li]:border-t [&>li+li]:border-border">
        {active.map((s) => {
          const name = s.name ?? (s.kind === "list" ? lists[s.containerId]?.name : folders[s.containerId]?.name) ?? `Shared ${s.kind}`;
          const others = (members[s.shareId] ?? []).filter((m) => m.id !== meId && m.status === "active").map((m) => m.displayName || `@${m.handle}`);
          const people = ["You", ...others].join(", ").replace(/, ([^,]*)$/, " and $1");
          const n = s.kind === "list" ? open[s.containerId] ?? 0 : null;
          const exists = s.kind === "list" ? !!lists[s.containerId] : !!folders[s.containerId];
          return (
            <li key={s.shareId} className="flex items-center gap-3 py-2.5 pl-3.5 pr-3">
              {s.kind === "list" ? <List size={16} strokeWidth={1.75} className="shrink-0 text-fg-2" aria-hidden /> : <Folder size={16} strokeWidth={1.75} className="shrink-0 text-fg-2" aria-hidden />}
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-semibold">{name}</span>
                <span className="truncate text-[length:var(--fs-sm)] text-fg-2">
                  {people}
                  {n !== null && ` · ${n} open`}
                </span>
              </span>
              <button type="button" aria-label={`Sharing settings for ${name}`} title="Sharing settings" onClick={() => openShare(s.kind, s.containerId)} className="btn btn-ghost btn-sm icon-btn text-muted">
                <Settings2 size={15} strokeWidth={1.75} />
              </button>
              {s.kind === "list" && exists && (
                <button type="button" className="btn btn-ghost btn-sm text-fg-2" onClick={() => go(`list:${s.containerId}`)}>
                  Open
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
