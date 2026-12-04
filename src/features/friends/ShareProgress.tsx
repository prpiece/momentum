import { useEffect, useState } from "react";
import { STAT_GROUPS, STAT_GROUP_LABEL, type StatGroup } from "../../domain/sharedStats";
import { useSync } from "../../lib/sync/engine";
import * as api from "../../lib/sync/social";
import { toast } from "../../stores/toast";
import { sharedGroupsChanged } from "./progress";

/** Which progress your friends see on your card (D402). Each group is off until turned on. */
export function ShareProgress() {
  const me = useSync((s) => s.account);
  const [on, setOn] = useState<StatGroup[] | null>(null);
  useEffect(() => {
    if (me) api.shareStats(me).then(setOn, () => setOn(null));
  }, [me]);
  if (!me || on === null) return null;
  const change = async (g: StatGroup, checked: boolean) => {
    const next = STAT_GROUPS.filter((x) => (x === g ? checked : on.includes(x)));
    try {
      await api.setShareStats(next, me);
      setOn(next);
      sharedGroupsChanged(next);
    } catch (e) {
      toast(e instanceof api.SocialError ? e.message : "Couldn't change that.");
    }
  };
  return (
    <fieldset className="flex flex-col gap-1.5 text-[length:var(--fs-sm)] text-fg-2">
      <legend className="mb-1 text-fg-2">Friends see my progress:</legend>
      {STAT_GROUPS.map((g) => (
        <label key={g} className="flex items-center gap-2">
          <input type="checkbox" checked={on.includes(g)} onChange={(e) => void change(g, e.target.checked)} />
          {STAT_GROUP_LABEL[g]}
        </label>
      ))}
    </fieldset>
  );
}
