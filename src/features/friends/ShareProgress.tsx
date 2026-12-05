import { CheckCircle2, Flame, Timer, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Switch } from "../../components/ui/Switch";
import { STAT_GROUPS, STAT_GROUP_LABEL, type StatGroup } from "../../domain/sharedStats";
import { useSync } from "../../lib/sync/engine";
import * as api from "../../lib/sync/social";
import { toast } from "../../stores/toast";
import { sharedGroupsChanged } from "./progress";

const GROUP_META: Record<StatGroup, { icon: LucideIcon; desc: string }> = {
  tasks: { icon: CheckCircle2, desc: "Completed task count for the current week" },
  focus: { icon: Timer, desc: "Total focus time logged this week" },
  streak: { icon: Flame, desc: "Current and best consecutive perfect days" },
};

/** Which progress your friends see on your card (D402). Each group is off until turned on. */
export function ShareProgress() {
  const me = useSync((s) => s.account);
  const [on, setOn] = useState<StatGroup[] | null>(null);
  const onRef = useRef<StatGroup[]>([]);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    let live = true;
    if (me) {
      api.shareStats(me).then(
        (res) => {
          if (!live) return;
          onRef.current = res;
          setOn(res);
        },
        () => live && setOn(null),
      );
    }
    return () => void (live = false);
  }, [me]);
  if (!me || on === null) return null;
  const change = (g: StatGroup, checked: boolean) => {
    queueRef.current = queueRef.current.then(async () => {
      const next = STAT_GROUPS.filter((x) => (x === g ? checked : onRef.current.includes(x)));
      try {
        await api.setShareStats(next, me);
        onRef.current = next;
        setOn(next);
        sharedGroupsChanged(next);
      } catch (e) {
        toast(e instanceof api.SocialError ? e.message : "Couldn't change that.");
      }
    });
  };
  return (
    <section aria-label="Friends see my progress" className="mt-2 flex flex-col gap-2">
      <h2 className="text-[length:var(--fs-base)] font-semibold text-fg-2">Friends see my progress</h2>
      <div className="divide-y divide-border overflow-hidden rounded-card border border-border bg-surface">
        {STAT_GROUPS.map((g) => {
          const { icon: Icon, desc } = GROUP_META[g];
          const label = STAT_GROUP_LABEL[g];
          return (
            <label key={g} className="flex cursor-pointer items-center gap-3 px-3.5 py-3">
              <Icon size={16} strokeWidth={1.75} className="shrink-0 text-fg-2" aria-hidden />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[length:var(--fs-base)] font-medium text-fg">{label}</span>
                <span className="text-[length:var(--fs-xs)] text-muted">{desc}</span>
              </span>
              <Switch checked={on.includes(g)} onChange={(v) => void change(g, v)} label={label} />
            </label>
          );
        })}
      </div>
    </section>
  );
}
