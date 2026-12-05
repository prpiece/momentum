import { useEffect, useMemo, useState } from "react";
import { Switch } from "../../components/ui/Switch";
import { formatTime } from "../../domain/dates";
import { useSync } from "../../lib/sync/engine";
import { setShareFocus, SocialError } from "../../lib/sync/social";
import { supabase } from "../../lib/sync/supabase";
import { useFocus } from "../../stores/focus";
import { useSettings } from "../../stores/settings";
import { useSocial } from "../../stores/social";
import { toast } from "../../stores/toast";
import { useNow } from "../focus/FocusView";
import { joinFocus, publishFocus } from "./focusSession";

/** Friends with a session running, with a Join that starts yours ending when theirs does (D260). Signed-in only. */
export function FocusingNow() {
  const me = useSync((s) => s.account);
  const friends = useSocial((s) => s.friends);
  const focusing = useSocial((s) => s.focusing);
  const idle = useFocus((s) => s.timer.status === "idle" || s.timer.status === "done");
  const fmt = useSettings((s) => s.settings.timeFormat);
  const now = useNow(!!me, 30_000);
  const rows = useMemo(
    () =>
      Object.entries(focusing)
        .map(([id, endsAt]) => ({ friend: friends.find((f) => f.id === id), endsAt }))
        .filter((r): r is { friend: NonNullable<typeof r.friend>; endsAt: string } => !!r.friend && Date.parse(r.endsAt) > now),
    [focusing, friends, now],
  );
  if (!me) return null;
  return (
    <section aria-label="Focusing now" className="flex flex-col gap-3">
      <h2 className="text-[length:var(--fs-base)] font-semibold">Focusing now</h2>
      {rows.length === 0 && <p className="text-[length:var(--fs-sm)] text-muted">No friends are focusing right now.</p>}
      {rows.map(({ friend, endsAt }) => {
        const name = friend.displayName || `@${friend.handle}`;
        return (
          <div key={friend.id} className="flex items-center gap-3 rounded-card border border-border px-3 py-2.5">
            <span aria-hidden className="relative grid size-[34px] shrink-0 place-items-center rounded-full bg-fg text-[length:var(--fs-sm)] font-semibold uppercase text-bg">
              {friend.avatar ? <img src={friend.avatar} alt="" className="size-full rounded-full object-cover" /> : (friend.displayName || friend.handle).slice(0, 2)}
              <span className="absolute -bottom-px -right-px size-2.5 rounded-full border-2 border-surface bg-success" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-semibold">{name}</span>
              <span className="text-[length:var(--fs-xs)] tabular-nums text-fg-2">until {formatTime(new Date(endsAt), fmt)}</span>
            </span>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!idle} title={idle ? "Start a session that ends when theirs does" : "Stop your current session first"} onClick={() => joinFocus(endsAt)}>
              Join
            </button>
          </div>
        );
      })}
    </section>
  );
}

/** "Let friends see I'm focusing": the share_focus flag on your profile (off by default). */
export function ShareFocusToggle() {
  const me = useSync((s) => s.account);
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    if (!me) return;
    let live = true;
    void supabase
      .from("profiles")
      .select("share_focus")
      .eq("id", me)
      .maybeSingle()
      .then(({ data }) => live && setOn(data?.share_focus === true));
    return () => void (live = false);
  }, [me]);
  if (!me) return null;
  const toggle = async (v: boolean) => {
    try {
      await setShareFocus(v, me);
      setOn(v);
      publishFocus(true);
    } catch (e) {
      toast(e instanceof SocialError ? e.message : "Couldn't change that.");
    }
  };
  return (
    <label className="flex items-center justify-between gap-3 border-t border-border px-3 py-3 first:border-t-0">
      <span className="flex flex-col gap-0.5">
        <span className="font-medium">Let friends see I'm focusing</span>
        <span className="text-[length:var(--fs-xs)] text-muted">Only that you are, and until when</span>
      </span>
      <Switch checked={on === true} onChange={(v) => void toggle(v)} label="Let friends see I'm focusing" />
    </label>
  );
}
