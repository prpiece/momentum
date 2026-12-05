/*
 * Publishes the progress you share with friends (D402). Main window only: computes this week's totals with the
 * Progress page's selectors and sends just the groups you chose, when they changed. The server drops anything else.
 */
import { todayLocal } from "../../domain/dates";
import { pickShared, progressSnapshot, type StatGroup } from "../../domain/sharedStats";
import { useSync } from "../../lib/sync/engine";
import * as api from "../../lib/sync/social";
import { useData } from "../../stores/data";
import { useFocus } from "../../stores/focus";
import { usePlan } from "../../stores/plan";
import { useSettings } from "../../stores/settings";

let groups: StatGroup[] | null = null;
let sent = "";

async function publish() {
  const me = useSync.getState().account;
  if (!me) return;
  if (groups === null) {
    const fetched = await api.shareStats(me).catch(() => null);
    if (groups === null && useSync.getState().account === me) groups = fetched;
  }
  if (useSync.getState().account !== me || !groups || groups.length === 0) return; // nothing shared: the server keeps nothing either
  const snap = pickShared(
    progressSnapshot(useData.getState().tasks, Object.values(useFocus.getState().sessions), Object.values(usePlan.getState().blocks), todayLocal(), useSettings.getState().settings.weekStart),
    groups,
  );
  const body = JSON.stringify(snap);
  if (body === sent) return;
  await api.publishStats(snap).then(() => void (sent = body), () => undefined);
}

/** Friends → Share my progress changed: send at once. */
export function sharedGroupsChanged(next: StatGroup[]) {
  groups = next;
  sent = "";
  void publish();
}

/** Call once at startup: publishes after sign-in, then every 5 minutes while something changed. */
export function watchProgress() {
  let account: string | null = null;
  let bootTimer: ReturnType<typeof setTimeout> | undefined;
  const follow = (a: string | null) => {
    if (a === account) return;
    account = a;
    groups = null;
    sent = "";
    clearTimeout(bootTimer);
    if (a) bootTimer = setTimeout(() => void publish(), 20_000); // after the stores have loaded
  };
  follow(useSync.getState().account);
  useSync.subscribe((s) => follow(s.account));
  setInterval(() => void publish(), 300_000);
}
