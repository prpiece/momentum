import { Ban, ChartNoAxesColumn, Flag, MoreHorizontal, UserMinus, UserPlus, Video } from "lucide-react";
import { useState } from "react";
import { formatTime } from "../../domain/dates";
import * as api from "../../lib/sync/social";
import { useSettings } from "../../stores/settings";
import { toast } from "../../stores/toast";
import { confirm, openMenuAt, type MenuEntry } from "../../stores/ui";
import { InviteToShareDialog } from "./InviteToShareDialog";
import { ReportAccountDialog } from "./ReportAccountDialog";
import { attempt } from "./attempt";
import { FriendProgress } from "./FriendProgress";
import { joinFocus } from "./focusSession";

/** One friend (or a request you sent) as a card: status line, what you share with them, and their menu (invite, remove, block, report). */
export function FriendRow({ friend: f, focusEnds, online, shared }: { friend: api.Friend; /** ISO end of their running focus session, if they share one. */ focusEnds?: string; /** Their app is open and they share that (D399). */ online: boolean; /** Names of what you share with them. */ shared: string[] }) {
  const [dialog, setDialog] = useState<"invite" | "report" | null>(null);
  const [progress, setProgress] = useState(false);
  const fmt = useSettings((s) => s.settings.timeFormat);
  const name = f.displayName || `@${f.handle}`;
  const waiting = f.status === "pending";

  const items = (): MenuEntry[] => [
    ...(waiting ? [] : [{ label: "Invite to a share…", icon: <UserPlus size={14} />, run: () => setDialog("invite") }]),
    ...(waiting ? [] : ["sep" as const]),
    {
      label: waiting ? "Cancel request" : "Remove friend",
      icon: <UserMinus size={14} />,
      run: async () => {
        if (waiting || (await confirm(`Remove ${name}?`, "You stop being friends. Lists you share stay shared until someone leaves.", "Remove"))) void attempt(() => api.removeFriend(f.id));
      },
    },
    {
      label: "Block",
      icon: <Ban size={14} />,
      danger: true,
      run: async () => {
        if (await confirm(`Block ${name}?`, "This ends the friendship and cancels requests both ways, and you stop seeing each other in search. You are also removed from each other's shared lists. You can unblock them later from Friends.", "Block")) {
          if (await attempt(() => api.blockAccount(f.id))) toast(`Blocked ${name}.`);
        }
      },
    },
    { label: "Report…", icon: <Flag size={14} />, danger: true, run: () => setDialog("report") },
  ];

  return (
    <li className="group flex flex-col gap-3 rounded-card border border-border bg-surface px-4 py-3.5">
      <div className="flex items-center gap-3">
        <span aria-hidden className="relative grid size-[38px] shrink-0 place-items-center rounded-full bg-bg text-[length:var(--fs-base)] font-semibold uppercase">
          {f.avatar ? <img src={f.avatar} alt="" className="size-full rounded-full object-cover" /> : (f.displayName || f.handle).slice(0, 1)}
          {(online || focusEnds) && <span className="absolute -bottom-px -right-px size-2.5 rounded-full border-2 border-surface bg-success" />}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-semibold">
            {f.displayName || `@${f.handle}`}
            {f.displayName && <span className="ml-2 font-normal text-muted">@{f.handle}</span>}
          </span>
          <span className="truncate text-[length:var(--fs-sm)] tabular-nums text-fg-2">{waiting ? "Requested" : focusEnds ? `Focusing until ${formatTime(new Date(focusEnds), fmt)}` : online ? "Online" : "Offline"}</span>
        </span>
        {focusEnds && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => joinFocus(focusEnds)}>
            <Video size={14} strokeWidth={1.75} /> Join focus
          </button>
        )}
        {!waiting && (
          <button type="button" aria-expanded={progress} onClick={() => setProgress(!progress)} className={`btn btn-ghost btn-sm ${progress ? "is-on" : ""}`}>
            <ChartNoAxesColumn size={14} strokeWidth={1.75} /> Progress
          </button>
        )}
        <button type="button" aria-label={`Options for ${name}`} onClick={(e) => openMenuAt(e.currentTarget, items())} className="btn btn-ghost icon-btn size-8 text-muted">
          <MoreHorizontal size={16} />
        </button>
      </div>
      {progress && !waiting && (
        <div className="border-t border-border pt-2.5">
          <FriendProgress id={f.id} name={f.displayName || `@${f.handle}`} />
        </div>
      )}
      {!waiting && (
        <div className="flex items-center justify-between gap-2.5 border-t border-border pt-2.5 text-[length:var(--fs-sm)]">
          <span className="min-w-0 truncate text-fg-2">
            You share: <span className="text-fg">{shared.length ? shared.join(", ") : "nothing yet"}</span>
          </span>
          <button type="button" onClick={() => setDialog("invite")} className="shrink-0 rounded-xs font-medium text-accent-text hover:underline">
            Change
          </button>
        </div>
      )}
      {dialog === "invite" && <InviteToShareDialog friend={f} onClose={() => setDialog(null)} />}
      {dialog === "report" && <ReportAccountDialog friend={f} onClose={() => setDialog(null)} />}
    </li>
  );
}
