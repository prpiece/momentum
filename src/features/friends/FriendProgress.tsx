import { formatDistanceToNowStrict } from "date-fns";
import { useEffect, useState } from "react";
import { formatMinutes } from "../../domain/dates";
import { STAT_GROUP_LABEL, type FriendProgress as Progress } from "../../domain/sharedStats";
import * as api from "../../lib/sync/social";

/** A friend's shared progress (D402), loaded when their card opens it. Totals only; never their tasks. */
export function FriendProgress({ id, name }: { id: string; name: string }) {
  const [p, setP] = useState<Progress | null | "loading" | "error">("loading");
  useEffect(() => {
    api.friendStats(id).then(setP, () => setP("error"));
  }, [id]);
  if (p === "loading") return <p className="text-[length:var(--fs-sm)] text-muted">Loading…</p>;
  if (p === "error" || p === null) return <p className="text-[length:var(--fs-sm)] text-muted">Couldn't load {name}'s progress.</p>;
  if (p.groups.length === 0) return <p className="text-[length:var(--fs-sm)] text-muted">{name} doesn't share their progress.</p>;
  const tiles = [
    p.data.tasks && { label: STAT_GROUP_LABEL.tasks, value: String(p.data.tasks.week) },
    p.data.focus && { label: STAT_GROUP_LABEL.focus, value: formatMinutes(p.data.focus.weekMin) || "0m" },
    p.data.streak && { label: STAT_GROUP_LABEL.streak, value: `${p.data.streak.current} ${p.data.streak.current === 1 ? "day" : "days"}`, sub: `best ${p.data.streak.best}` },
  ].filter((t): t is { label: string; value: string; sub?: string } => !!t);
  if (tiles.length === 0) return <p className="text-[length:var(--fs-sm)] text-muted">Nothing yet: {name}'s app hasn't sent it.</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-3 gap-2 max-[719px]:grid-cols-1">
        {tiles.map((t) => (
          <div key={t.label} className="flex flex-col gap-0.5 rounded-control bg-surface-2 px-3 py-2">
            <span className="text-[length:var(--fs-xs)] text-fg-2">{t.label}</span>
            <span className="t-count font-semibold">
              {t.value}
              {t.sub && <span className="ml-1.5 font-normal text-fg-2">· {t.sub}</span>}
            </span>
          </div>
        ))}
      </div>
      {p.updatedAt && <span className="t-count text-[length:var(--fs-xs)] text-muted">Updated {formatDistanceToNowStrict(new Date(p.updatedAt), { addSuffix: true })}</span>}
    </div>
  );
}
