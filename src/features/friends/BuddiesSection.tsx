import { Bell } from "lucide-react";
import * as api from "../../lib/sync/social";
import { useSocial } from "../../stores/social";
import { toast } from "../../stores/toast";
import { attempt } from "./attempt";

/** Habits friends have shared with you as their check-in buddy: the name and today's check-in, nothing else (D260). */
export function BuddiesSection() {
  const habits = useSocial((s) => s.buddyHabits);
  if (!habits.length) return null;

  const nudge = async (h: api.BuddyHabit) => {
    if (await attempt(() => api.nudge(h.owner.id, h.habitId))) toast(`Nudged @${h.owner.handle}.`);
  };

  return (
    <section aria-label="Check-in buddies" className="flex flex-col gap-2">
      <h2 className="text-[length:var(--fs-base)] font-semibold text-fg-2">Check-in buddies</h2>
      <ul className="overflow-hidden rounded-card border border-border bg-surface [&>li+li]:border-t [&>li+li]:border-border">
        {habits.map((h) => (
          <li key={`${h.owner.id}:${h.habitId}`} className="flex items-center gap-3 py-2.5 pl-3.5 pr-3">
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate font-semibold">
                {h.name} <span className="font-normal text-muted">@{h.owner.handle}</span>
              </span>
              <span className="truncate text-[length:var(--fs-sm)] text-fg-2">{h.today > 0 ? `${h.owner.displayName || `@${h.owner.handle}`} checked in today` : "Not checked in yet today"}</span>
            </span>
            <button type="button" className="btn btn-ghost btn-sm text-fg-2" disabled={!h.canNudge} title={h.canNudge ? "Send a nudge" : "Nudged today, or nudges are off"} onClick={() => void nudge(h)}>
              <Bell size={14} strokeWidth={1.75} /> Nudge
            </button>
            <button type="button" className="btn btn-ghost btn-sm text-muted" title="Stop being their check-in buddy for this habit" onClick={() => void attempt(() => api.buddyDecline(h.owner.id, h.habitId))}>
              Leave
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
